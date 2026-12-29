import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lastValueFrom, toArray } from 'rxjs';

import { LambforgeClient } from '../src';
import { STORAGE_DOCS } from '../src/documents';
import { BytesFetch, readLink, sendFile, StorageUpload } from '../src/storage';
import * as browser from '../src/storage';
import { StorageApi, storageProblemOf } from '../src/storage-api';
import { fakeFetch, op, work } from './helpers';

const data = (field: string, value: unknown) => ({ data: { [field]: value } });

/** A storage in memory; `fail` = how many answers of 503 come first. */
const memory = (fail = 0) => {
  const puts: { url: string; bytes: string; type?: string }[] = [];
  let left = fail;
  const fetch: BytesFetch = async (url, init) => {
    if (init.method === 'PUT') {
      if (left-- > 0) return { status: 503, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0) };
      puts.push({ url, bytes: await (init.body as Blob).text(), type: init.headers?.['content-type'] });
    }
    return {
      status: url.includes('gone') ? 403 : 200,
      headers: { get: (name) => (name === 'etag' ? `"${url}"` : null) },
      arrayBuffer: async () => new TextEncoder().encode('hello').buffer as ArrayBuffer,
    };
  };
  return { fetch, puts };
};

const upload = (...sizes: number[]): StorageUpload => ({
  id: 'u1',
  type: 'text/plain',
  expiresAt: '2026-12-30T00:00:00.000Z',
  parts: sizes.map((size, i) => ({ number: i + 1, size, url: `https://s/${i + 1}` })),
});

describe('sendFile - the bytes, straight to the storage', () => {
  it('needs nothing of the server half', () => {
    assert.deepEqual(Object.keys(browser).sort(), ['readLink', 'sendFile']);
  });

  it('a file in one part goes with its type', async () => {
    const { fetch, puts } = memory();
    const all = await lastValueFrom(sendFile(new TextEncoder().encode('hello'), upload(5), { fetch }).pipe(toArray()));
    assert.deepEqual(puts, [{ url: 'https://s/1', bytes: 'hello', type: 'text/plain' }]);
    assert.deepEqual(all, [
      { sent: 0, size: 5, parts: null },
      { sent: 5, size: 5, parts: [{ number: 1, etag: '"https://s/1"' }] },
    ]);
  });

  it('parts: each its own bytes, no type, in order in the answer', async () => {
    const { fetch, puts } = memory();
    const last = await lastValueFrom(sendFile(new Blob(['abcdefgh'], { type: 'text/plain' }), upload(3, 3, 2), { fetch }));
    assert.deepEqual(puts.map((p) => p.bytes).sort(), ['abc', 'def', 'gh']);
    assert.ok(puts.every((p) => p.type === undefined));
    assert.deepEqual(last.parts?.map((p) => p.number), [1, 2, 3]);
    assert.equal(last.sent, 8);
  });

  it('a view of a bigger buffer sends only itself', async () => {
    const { fetch, puts } = memory();
    const view = new TextEncoder().encode('secret hello').subarray(7);
    await lastValueFrom(sendFile(view, upload(5), { fetch }));
    assert.equal(puts[0].bytes, 'hello');
  });

  it('tries a busy storage again, a refused link never', async () => {
    const busy = memory(1);
    await lastValueFrom(sendFile(new Blob(['hello']), upload(5), busy));
    assert.equal(busy.puts.length, 1);
    let asked = 0;
    const refused: BytesFetch = async () => {
      asked++;
      return { status: 403, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0) };
    };
    await assert.rejects(lastValueFrom(sendFile(new Blob(['hello']), upload(5), { fetch: refused })), /refused \(403\)/);
    assert.equal(asked, 1);
  });

  it('in a browser: XMLHttpRequest, its progress and a clean etag', async () => {
    const sent: { url: string; type?: string; credentials: boolean }[] = [];
    /** as much of it as rxjs uses */
    class FakeXhr extends EventTarget {
      upload = new EventTarget();
      status = 200;
      response = '';
      responseType = '';
      timeout = 0;
      withCredentials = false;
      #headers: Record<string, string> = {};
      #url = '';
      open(_method: string, url: string) { this.#url = url; }
      setRequestHeader(name: string, value: string) { this.#headers[name] = value; }
      getAllResponseHeaders() { return 'content-length: 0\r\netag: "abc"\r\n'; }
      abort() {}
      send() {
        sent.push({ url: this.#url, type: this.#headers['content-type'], credentials: this.withCredentials });
        const event = (type: string, loaded: number) => Object.assign(new Event(type), { loaded, total: 5 });
        this.upload.dispatchEvent(event('progress', 3));
        this.dispatchEvent(event('load', 0));
      }
    }
    const scope = globalThis as { XMLHttpRequest?: unknown };
    scope.XMLHttpRequest = FakeXhr;
    try {
      const all = await lastValueFrom(sendFile(new Blob(['hello']), upload(5)).pipe(toArray()));
      assert.deepEqual(all.map((p) => p.sent), [0, 3, 5]);
      assert.deepEqual(all[2].parts, [{ number: 1, etag: '"abc"' }]);
      assert.deepEqual(sent, [{ url: 'https://s/1', type: 'text/plain', credentials: false }]);
    } finally {
      delete scope.XMLHttpRequest;
    }
  });

  it('another size than asked is refused before anything is sent', async () => {
    const { fetch, puts } = memory();
    await assert.rejects(lastValueFrom(sendFile(new Blob(['hello!']), upload(5), { fetch })), /for 5 bytes, not 6/);
    assert.equal(puts.length, 0);
  });
});

describe('lf.storage - the files of the project (scopes storage:*)', () => {
  const file = { key: 'a/b.txt', size: 5, updatedAt: '2026-12-29T00:00:00.000Z' };
  const lfWith = (answer: Parameters<typeof fakeFetch>[0]) => {
    const { fetch, calls } = fakeFetch(answer);
    const bytes = memory();
    const api = new StorageApi(new LambforgeClient({ apiKey: 'lfk_x', fetch }), { fetch: bytes.fetch });
    return { api, calls, bytes };
  };

  it('wire operations', () => {
    assert.deepEqual(Object.values(STORAGE_DOCS).map(op), [
      'projectObjectStorage', 'createProjectBucket', 'startProjectUpload', 'finishProjectUpload',
      'cancelProjectUpload', 'projectStorageFiles', 'projectStorageLink', 'projectStorageLinks', 'deleteProjectFiles',
    ]);
  });

  it('upload = start, send, finish', async () => {
    const { type: _type, ...started } = upload(5);
    const { api, calls, bytes } = lfWith((c) =>
      op(c.query) === 'startProjectUpload' ? data('startProjectUpload', started) : data('finishProjectUpload', file),
    );
    const saved = await lastValueFrom(api.bucket('files').upload('a/b.txt', 'hello', { type: 'text/plain' }));
    assert.deepEqual(saved, file);
    assert.deepEqual(bytes.puts, [{ url: 'https://s/1', bytes: 'hello', type: 'text/plain' }]);
    const [start, finish] = work(calls);
    assert.deepEqual(start.variables, { projectId: 'p1', bucket: 'files', key: 'a/b.txt', size: 5, type: 'text/plain' });
    assert.deepEqual(finish.variables, { projectId: 'p1', id: 'u1', parts: [{ number: 1, etag: '"https://s/1"' }] });
  });

  it('the size is in bytes, not letters', async () => {
    const { api, calls } = lfWith(() => data('startProjectUpload', { ...upload(12), id: 'u' }));
    await lastValueFrom(api.bucket('files').upload('x', 'здраве')).catch(() => null);
    assert.equal(work(calls)[0].variables.size, 12);
    assert.equal(work(calls)[0].variables.type, 'application/octet-stream');
  });

  it('read, list, link, delete', async () => {
    const { api, calls } = lfWith((c) =>
      ({
        projectStorageLink: data('projectStorageLink', { url: 'https://s/x', expiresAt: '' }),
        projectStorageFiles: data('projectStorageFiles', { folders: [], files: [file], next: null }),
        deleteProjectFiles: data('deleteProjectFiles', 2),
      })[op(c.query)],
    );
    const files = api.bucket('files');
    assert.equal(new TextDecoder().decode(await lastValueFrom(files.read('a/b.txt'))), 'hello');
    await lastValueFrom(files.list({ folder: 'a/', first: 10 }));
    await lastValueFrom(files.link('a/b.txt', { seconds: 60, saveAs: 'b.txt' }));
    assert.equal(await lastValueFrom(files.delete('a', 'b')), 2);
    const [, list, link, remove] = work(calls).map((c) => c.variables);
    assert.deepEqual(list, { projectId: 'p1', bucket: 'files', folder: 'a/', first: 10 });
    assert.deepEqual(link, { projectId: 'p1', bucket: 'files', key: 'a/b.txt', seconds: 60, saveAs: 'b.txt' });
    assert.deepEqual(remove, { projectId: 'p1', bucket: 'files', keys: ['a', 'b'] });
    await assert.rejects(lastValueFrom(files.delete()), /which files/);
    await assert.rejects(lastValueFrom(readLink('https://s/gone', memory())), /did not open \(403\)/);
  });

  it('many links with one request, none for none', async () => {
    const { api, calls } = lfWith(() => data('projectStorageLinks', [{ url: 'https://s/1', expiresAt: '' }]));
    const files = api.bucket('files');
    assert.deepEqual(await lastValueFrom(files.links([])), []);
    assert.equal(work(calls).length, 0);
    await lastValueFrom(files.links([{ key: 'a', type: 'image/png' }, { key: 'b', saveAs: '' }], { seconds: 60 }));
    assert.deepEqual(work(calls)[0].variables, {
      projectId: 'p1',
      bucket: 'files',
      files: [{ key: 'a', type: 'image/png' }, { key: 'b' }],
      seconds: 60,
    });
  });

  it('the start of a file asks for no more than that', async () => {
    const asked: unknown[] = [];
    const answering = (status: number): BytesFetch => async (_, init) => {
      asked.push(init.headers);
      return { status, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(16) };
    };
    const first = (status: number) => lastValueFrom(readLink('https://s/x', { fetch: answering(status), first: 16 }));
    assert.equal((await first(206)).length, 16);
    assert.deepEqual(asked, [{ range: 'bytes=0-15' }]);
    // an empty file
    assert.equal((await first(416)).length, 0);
    const gone = await first(404).catch((e) => e);
    assert.equal(gone.status, 404);
  });

  it('a refusal carries its problem', async () => {
    const { api } = lfWith(() => ({ errors: [{ message: 'storage-full: the plan has up to 1 GB' }] }));
    const error = await lastValueFrom(api.bucket('files').upload('a', 'b')).catch((e) => e);
    assert.equal(storageProblemOf(error), 'full');
    assert.equal(error.problem, 'full');
    assert.equal(storageProblemOf(new Error('boom')), null);
  });
});
