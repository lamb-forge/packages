/**
 * Storage from your server: the project's own files, with ONE project API key
 * (`lfk_...`) holding `storage:read`, `storage:write` or `storage:delete`. A
 * key may be limited to buckets or folders. Bytes go straight to the storage,
 * never through Lambforge.
 *
 *   const files = new Lambforge({ apiKey }).storage.bucket('files');
 *   files.upload('reports/2026-12.pdf', bytes, { type: 'application/pdf' });
 *   files.link('reports/2026-12.pdf', { seconds: 600 });
 */
import { Observable, of, throwError } from 'rxjs';
import { catchError, filter, map, switchMap, take } from 'rxjs/operators';

import { given, LambforgeClient } from './client';
import { STORAGE_DOCS } from './documents';
import {
  BytesFetch,
  readLink,
  SendOptions,
  sendFile,
  SentPart,
  StorageUpload,
} from './storage';

/** Sizes are in bytes. */
export interface StorageStatus {
  projectId: string;
  /** the plan includes Storage */
  allowed: boolean;
  /** null = unlimited */
  maxBytes: number | null;
  maxBuckets: number | null;
  usedBytes: number;
  files: number;
  buckets: { name: string; createdAt: string; removing: boolean }[];
}

export interface StoredFile {
  /** the name, with its folders */
  key: string;
  size: number;
  updatedAt: string;
}

export interface StoragePage {
  /** each with a slash at the end */
  folders: string[];
  files: StoredFile[];
  /** for `after`; null = the last page */
  next: string | null;
}

export interface StorageLink {
  url: string;
  expiresAt: string;
}

/** How the browser takes a file. */
export interface OpenAs {
  /** saved under this name; nothing = opened */
  saveAs?: string;
  /** opened as this media type; nothing = the one it was uploaded with */
  type?: string;
}

export interface NewUpload {
  key: string;
  /** in bytes */
  size: number;
  /** `image/png` */
  type: string;
}

/** Why Storage refused, on `error.problem`. */
export type StorageProblem =
  | 'full'
  | 'not-in-plan'
  | 'paused'
  | 'no-bucket'
  | 'bucket-exists'
  | 'buckets-full'
  | 'other-folder'
  | 'invalid-input';

const PROBLEMS: Array<[RegExp, StorageProblem]> = [
  [/storage-full/, 'full'],
  [/storage-not-in-plan/, 'not-in-plan'],
  [/storage: the project is paused/, 'paused'],
  [/storage: no bucket/, 'no-bucket'],
  [/storage-bucket-exists/, 'bucket-exists'],
  [/storage-buckets-full/, 'buckets-full'],
  [/storage: this key is for/, 'other-folder'],
  [/storage-(bucket-name|key|size|type|folder)/, 'invalid-input'],
];

/** The Storage problem of an error (null = another failure). */
export const storageProblemOf = (error: unknown): StorageProblem | null => {
  const known = (error as { problem?: StorageProblem })?.problem;
  if (known) return known;
  const message = String((error as { message?: string })?.message ?? '');
  return PROBLEMS.find(([re]) => re.test(message))?.[1] ?? null;
};

const withProblem = <T>(source: Observable<T>): Observable<T> =>
  source.pipe(
    catchError((error) => {
      const problem = storageProblemOf(error);
      if (problem && error && typeof error === 'object') {
        (error as { problem?: StorageProblem }).problem = problem;
      }
      return throwError(() => error);
    }),
  );

const bytesOf = (data: string | Uint8Array | Blob): Uint8Array | Blob =>
  typeof data === 'string' ? new TextEncoder().encode(data) : data;
const sizeOf = (data: Uint8Array | Blob) => (data instanceof Blob ? data.size : data.byteLength);

/** One bucket: a name of yours for a set of files. */
export class StorageBucket {
  constructor(
    private readonly client: LambforgeClient,
    readonly name: string,
    private readonly fetch?: BytesFetch,
  ) {}

  /** Puts a file; one with the same name is replaced. */
  upload(
    key: string,
    data: string | Uint8Array | Blob,
    options: { type?: string } & Pick<SendOptions, 'parallel' | 'retries'> = {},
  ): Observable<StoredFile> {
    const bytes = bytesOf(data);
    const type = options.type || (data instanceof Blob && data.type) || 'application/octet-stream';
    return this.startUpload({ key, size: sizeOf(bytes), type }).pipe(
      switchMap((upload) =>
        sendFile(bytes, upload, { ...options, fetch: this.fetch }).pipe(
          filter(({ parts }) => parts !== null),
          take(1),
          switchMap(({ parts }) => this.finishUpload(upload.id, parts ?? [])),
        ),
      ),
    );
  }

  /**
   * The whole file, or its `first` bytes (what is it really?). A big one:
   * `link()` and read it as a stream. Not there = an error with `status` 404.
   */
  read(key: string, { first }: { first?: number } = {}): Observable<Uint8Array> {
    return this.link(key).pipe(switchMap(({ url }) => readLink(url, { fetch: this.fetch, first })));
  }

  /**
   * An upload for somebody's browser: check who asks, then answer with this;
   * the browser gives it to `sendFile` of `@lambforge/sdk/storage`.
   */
  startUpload({ key, size, type }: NewUpload): Observable<StorageUpload> {
    return withProblem(
      this.client.project$<Omit<StorageUpload, 'type'>>(
        STORAGE_DOCS.start,
        { bucket: this.name, key, size, type },
        'startProjectUpload',
      ),
    ).pipe(map((upload) => ({ ...upload, type })));
  }

  /** Looks at what arrived. `parts` are those of the last value of `sendFile`. */
  finishUpload(id: string, parts: SentPart[] = []): Observable<StoredFile> {
    return withProblem(
      this.client.project$(
        STORAGE_DOCS.finish,
        { id, parts: parts.map(({ number, etag }) => ({ number, etag })) },
        'finishProjectUpload',
      ),
    );
  }

  /** Gives the place back that a started upload keeps. */
  cancelUpload(id: string): Observable<boolean> {
    return withProblem(this.client.project$(STORAGE_DOCS.cancel, { id }, 'cancelProjectUpload'));
  }

  /** The files and folders of one folder (`'photos/2026/'`, '' = the top). */
  list(options: { folder?: string; first?: number; after?: string } = {}): Observable<StoragePage> {
    return withProblem(
      this.client.project$(STORAGE_DOCS.list, { bucket: this.name, ...given(options) }, 'projectStorageFiles'),
    );
  }

  /** Opens a file without a key, for an hour or `seconds` (7 days at most). */
  link(key: string, options: { seconds?: number } & OpenAs = {}): Observable<StorageLink> {
    return withProblem(
      this.client.project$(STORAGE_DOCS.link, { bucket: this.name, key, ...given(options) }, 'projectStorageLink'),
    );
  }

  /** The same for many files (200 at most) with one request, in the order given. */
  links(files: ({ key: string } & OpenAs)[], options: { seconds?: number } = {}): Observable<StorageLink[]> {
    if (!files.length) return of([]);
    return withProblem(
      this.client.project$(
        STORAGE_DOCS.links,
        { bucket: this.name, files: files.map((file) => given(file)), ...given(options) },
        'projectStorageLinks',
      ),
    );
  }

  /** Deletes files for good (1000 at most); emits how many there were. */
  delete(...keys: string[]): Observable<number> {
    if (!keys.length) return this.client.refuse('storage.delete: which files?');
    return withProblem(
      this.client.project$(STORAGE_DOCS.remove, { bucket: this.name, keys }, 'deleteProjectFiles'),
    );
  }
}

export class StorageApi {
  constructor(
    private readonly client: LambforgeClient,
    private readonly options: { fetch?: BytesFetch } = {},
  ) {}

  /** What the project has, and what its plan allows. */
  status(): Observable<StorageStatus> {
    return withProblem(this.client.project$(STORAGE_DOCS.status, {}, 'projectObjectStorage'));
  }

  /** A new bucket: 3 to 63 of a-z, 0-9 and "-". */
  createBucket(name: string): Observable<StorageStatus> {
    return withProblem(this.client.project$(STORAGE_DOCS.createBucket, { name }, 'createProjectBucket'));
  }

  bucket(name: string): StorageBucket {
    return new StorageBucket(this.client, name, this.options.fetch);
  }
}
