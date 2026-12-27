import {
  defer,
  from,
  isObservable,
  Observable,
  of,
  Subscription,
  throwError,
  timer,
} from 'rxjs';
import {
  catchError,
  concatMap,
  finalize,
  map,
  retry,
  shareReplay,
  switchMap,
  take,
  takeWhile,
  tap,
  toArray,
} from 'rxjs/operators';

import {
  attachmentBytes,
  attachmentTypeFromName,
  bareType,
  putAttachment$,
} from './attachments';
import { DOCS } from './documents';
import { LambforgeError } from './errors';
import {
  DEFAULT_URL,
  Endpoint,
  FetchLike,
  request$,
  subscriptionsUrl,
} from './http';
import {
  AgentEvent,
  AttachmentInput,
  AttachmentUpload,
  ConversationDetail,
  ConversationKind,
  ConversationSummary,
  EmbedAgent,
  FeedbackRating,
  SendOptions,
  SentMessage,
  SessionToken,
} from './types';
import { subscription$, WebSocketConstructor } from './ws';

/** A value now, later (Promise) or as an Observable. */
export type Lazy<T> = () => T | Promise<T> | Observable<T>;

const lazy$ = <T>(source: Lazy<T>): Observable<T> =>
  defer(() => {
    const value = source();
    return isObservable(value) ? value.pipe(take(1)) : from(Promise.resolve(value));
  });

export interface AgentClientOptions {
  /** default https://api.lambforge.com */
  url?: string;
  /** Your backend mints the session (`Lambforge.sessions.create`) and returns it. */
  getToken?: Lazy<SessionToken | string>;
  /** The visitor's own sign-in token -> a session (an identity provider of the project). */
  exchange?: {
    projectId: string;
    idToken: Lazy<string>;
    agents?: string[];
  };
  /** Anonymous visitors: a publishable key (`lfp_`) + a Turnstile token. */
  anonymous?: {
    publishableKey: string;
    turnstileToken: Lazy<string>;
    /** 16-128 of A-Z a-z 0-9 _ - ; default: one per browser (localStorage) */
    deviceId?: string;
    agents?: string[];
  };
  /**
   * The visitor's own token, sent with every message so an agent whose MCP
   * server receives `forward` (or `auto`) gets it. Default with `exchange`:
   * its `idToken` (fetched fresh per message). `false` = never send one.
   */
  credential?: Lazy<string | null | undefined> | false;
  fetch?: FetchLike;
  /** WebSocket implementation (Node < 22: `require('ws')`); `false` = poll */
  WebSocket?: WebSocketConstructor | false;
  /** polling interval without a WebSocket, default 1500 ms */
  pollIntervalMs?: number;
}

/** Renew this long before the session expires. */
const RENEW_BEFORE_MS = 60_000;
const DEVICE_KEY = 'lambforge.agents.device';
const RECONNECT_MAX_MS = 15_000;
/** Reading events again after a lost request: about 45 s in all. */
const READ_TRIES = 6;

const backoff = (attempt: number): number =>
  Math.min(RECONNECT_MAX_MS, 1000 * 2 ** attempt) * (0.75 + Math.random() / 2);

/** The request was lost on the way; the server refused nothing. */
const isLost = (e: LambforgeError): boolean =>
  e?.code === 'network' && (!e.status || e.status >= 500);

/**
 * The visitor side, browser or Node: the agents of a session, their
 * conversations and live events. Holds the session token and renews it
 * shortly before it expires (or once when the server says it expired).
 * Never give it a secret key - mint sessions on your server.
 */
export class AgentClient {
  readonly endpoint: Endpoint;
  private current: { token: string; renewAt: number } | null = null;
  private pending$: Observable<string> | null = null;

  constructor(private readonly options: AgentClientOptions) {
    const sources = [options.getToken, options.exchange, options.anonymous].filter(
      Boolean,
    ).length;
    if (sources !== 1) {
      throw new LambforgeError(
        'AgentClient: give exactly one of getToken, exchange or anonymous',
        'bad-request',
      );
    }
    if (options.anonymous && !options.anonymous.publishableKey.startsWith('lfp_')) {
      throw new LambforgeError(
        'AgentClient: anonymous visitors need a publishable key (lfp_...)',
        'bad-request',
      );
    }
    this.endpoint = { url: options.url ?? DEFAULT_URL, fetch: options.fetch };
  }

  // ------------------------------------------------------------- session

  /** The current session token (renewed when needed). */
  token$(): Observable<string> {
    if (this.current && Date.now() < this.current.renewAt) {
      return of(this.current.token);
    }
    if (!this.pending$) {
      this.pending$ = this.session$().pipe(
        tap((s) => {
          const expires = s.expiresAt ? Date.parse(s.expiresAt) : NaN;
          this.current = {
            token: s.token,
            renewAt: Number.isFinite(expires)
              ? Math.max(Date.now() + 30_000, expires - RENEW_BEFORE_MS)
              : Date.now() + 50 * 60_000,
          };
        }),
        map((s) => s.token),
        finalize(() => (this.pending$ = null)),
        shareReplay(1),
      );
    }
    return this.pending$;
  }

  /** Forget the session (the next call gets a new one). */
  invalidate(): void {
    this.current = null;
  }

  /** The credential for one message (see `credential`); undefined = none. */
  credential$(): Observable<string | undefined> {
    const o = this.options;
    const source =
      o.credential === false
        ? null
        : o.credential ?? (o.exchange ? o.exchange.idToken : null);
    if (!source) return of(undefined);
    return lazy$(source).pipe(map((t) => t || undefined));
  }

  private session$(): Observable<SessionToken> {
    const o = this.options;
    if (o.getToken) {
      return lazy$(o.getToken).pipe(
        map((t) => (typeof t === 'string' ? { token: t } : t)),
      );
    }
    if (o.exchange) {
      const { projectId, idToken, agents } = o.exchange;
      return lazy$(idToken).pipe(
        switchMap((token) =>
          request$<SessionToken>(
            this.endpoint,
            null,
            DOCS.exchangeSession,
            { projectId, token, agents },
            'exchangeAgentSession',
          ),
        ),
      );
    }
    const a = o.anonymous!;
    return lazy$(a.turnstileToken).pipe(
      switchMap((turnstileToken) =>
        request$<SessionToken>(
          this.endpoint,
          a.publishableKey,
          DOCS.anonymousSession,
          {
            deviceId: a.deviceId ?? deviceId(),
            turnstileToken,
            agents: a.agents,
          },
          'createAnonymousAgentSession',
        ),
      ),
    );
  }

  /** One operation with the session; a refused session is renewed once. */
  call$<T>(query: string, variables: Record<string, unknown>, field: string) {
    const once = () =>
      this.token$().pipe(
        switchMap((token) =>
          request$<T>(this.endpoint, token, query, variables, field),
        ),
      );
    return once().pipe(
      catchError((e: LambforgeError) => {
        if (e?.code !== 'session-expired' && e?.code !== 'unauthorized') {
          return throwError(() => e);
        }
        this.invalidate();
        return once();
      }),
    );
  }

  /**
   * Upload one file for a message to `agent` (id or name): a signed slot
   * from the API, then the bytes straight to storage. Emits the slot -
   * pass its `id` in `send(text, { attachmentIds })`, or let
   * `send(text, { attachments })` do both. The agent must allow
   * attachments.
   */
  uploadAttachment(agent: string, file: AttachmentInput): Observable<AttachmentUpload> {
    return defer(() => {
      const bytes = attachmentBytes(file.data);
      const mimeType =
        bareType(file.mimeType) || bytes.type || attachmentTypeFromName(file.name);
      if (!mimeType) {
        throw new LambforgeError(
          `Attachment ${file.name}: give its mimeType`,
          'bad-request',
        );
      }
      return this.call$<AttachmentUpload>(
        DOCS.uploadAttachment,
        { agent, name: file.name, mimeType, size: bytes.size },
        'createAgentAttachmentUpload',
      ).pipe(
        switchMap((upload) =>
          putAttachment$(upload, bytes, file.name, this.options.fetch as never),
        ),
      );
    });
  }

  // -------------------------------------------------------------- reading

  /** The agents this session may use. */
  agents(): Observable<EmbedAgent[]> {
    return this.call$<EmbedAgent[]>(DOCS.sessionAgents, {}, 'sessionAgents');
  }

  /**
   * The visitor's conversations (newest first), optionally of one agent.
   * `kind`: `chat` (default - what a chat widget resumes), `task` (started
   * by your page code) or `all`.
   */
  conversations(
    agent?: string,
    kind?: ConversationKind | 'all',
  ): Observable<ConversationSummary[]> {
    return this.call$<ConversationSummary[]>(
      DOCS.conversations,
      { agent, ...(kind ? { kind } : {}) },
      'agentConversations',
    );
  }

  /**
   * A chat with one agent (id or name). `conversation(id)` continues one;
   * `conversation({ kind: 'task' })` starts one your page code owns (e.g.
   * "read this document") that the chat widget never resumes.
   */
  agent(agent: string) {
    return {
      conversation: (
        idOrOptions?: string | { id?: string; kind?: ConversationKind },
      ) => {
        const o =
          typeof idOrOptions === 'string'
            ? { id: idOrOptions }
            : (idOrOptions ?? {});
        return new AgentConversation(this, agent, o.id ?? null, o.kind);
      },
      conversations: (kind?: ConversationKind | 'all') =>
        this.conversations(agent, kind),
    };
  }

  // --------------------------------------------------------------- events

  /**
   * Every event of a conversation after `afterSeq`, in order, without
   * duplicates and without gaps: live over the WebSocket (reconnecting with
   * backoff, catching up after each start) or polled without one. Never
   * completes by itself.
   */
  events(conversationId: string, afterSeq = 0): Observable<AgentEvent> {
    return new Observable<AgentEvent>((subscriber) => {
      let last = afterSeq;
      const held = new Map<number, AgentEvent>();
      const subs = new Subscription();
      let catching = false;
      let again = false;

      const flush = () => {
        while (held.has(last + 1)) {
          const e = held.get(last + 1)!;
          held.delete(last + 1);
          last = e.seq;
          subscriber.next(e);
        }
      };
      const accept = (e: AgentEvent) => {
        if (!e) return;
        // live answer text and progress: no seq, not stored - passed through
        if (e.type === 'delta' || e.type === 'step') {
          subscriber.next(e);
          return;
        }
        if (e.seq <= last) return;
        held.set(e.seq, e);
        flush();
        if (held.size) catchUp(); // a gap: ask the server what is missing
      };
      const catchUp = () => {
        if (catching) {
          again = true;
          return;
        }
        catching = true;
        subs.add(
          this.call$<AgentEvent[]>(
            DOCS.events,
            { conversationId, afterSeq: last },
            'agentConversationEvents',
          )
            // a read may be repeated: the run goes on without us
            .pipe(
              retry({
                count: READ_TRIES,
                delay: (e, n) =>
                  isLost(e) ? timer(backoff(n - 1)) : throwError(() => e),
              }),
            )
            .subscribe({
              next: (list) => {
                list.forEach((e) => held.set(e.seq, e));
                flush();
                // the server has nothing in between: deliver what is held
                if (held.size && !list.length) {
                  last = Math.min(...held.keys()) - 1;
                  flush();
                }
              },
              error: (e) => {
                catching = false;
                subscriber.error(e);
              },
              complete: () => {
                catching = false;
                if (again) {
                  again = false;
                  catchUp();
                }
              },
            }),
        );
      };

      const WS = this.webSocket();
      if (!WS) {
        catchUp();
        subs.add(
          timer(this.options.pollIntervalMs ?? 1500, this.options.pollIntervalMs ?? 1500).subscribe(
            () => catchUp(),
          ),
        );
        return subs;
      }

      let attempt = 0;
      let renewed = false;
      const connect = () => {
        subs.add(
          this.token$()
            .pipe(
              switchMap((token) =>
                subscription$<AgentEvent>({
                  url: subscriptionsUrl(this.endpoint.url),
                  WebSocket: WS,
                  connectionParams: { agentSession: token },
                  query: DOCS.liveEvents,
                  variables: { conversationId },
                  field: 'agentEvents',
                  onStarted: () => {
                    attempt = 0;
                    renewed = false;
                    catchUp();
                  },
                }),
              ),
            )
            .subscribe({
              next: accept,
              error: (e: LambforgeError) => {
                if (e?.code === 'unauthorized' && !renewed) {
                  renewed = true;
                  this.invalidate();
                  connect();
                  return;
                }
                if (e?.code !== 'network') {
                  subscriber.error(e);
                  return;
                }
                subs.add(timer(backoff(attempt++)).subscribe(connect));
              },
              complete: () => subscriber.complete(),
            }),
        );
      };
      connect();
      return subs;
    });
  }

  private webSocket(): WebSocketConstructor | null {
    if (this.options.WebSocket === false) return null;
    return (
      this.options.WebSocket ??
      ((globalThis as { WebSocket?: WebSocketConstructor }).WebSocket || null)
    );
  }
}

/** One conversation with one agent. */
export class AgentConversation {
  constructor(
    private readonly client: AgentClient,
    readonly agent: string,
    /** null until the first message creates it */
    public id: string | null,
    /** a NEW conversation's kind (sent with its first message) */
    readonly kind?: ConversationKind,
  ) {}

  /**
   * Send a message; emits the events of THAT run - the stored visitor
   * message, `run-started`, `delta`s while the answer is written (over the
   * WebSocket only), the answer, then `done` or `error` - and completes. A failed send (limits, caps, an unavailable agent) errors
   * instead. Nothing is resent automatically. With `output` (a JSON
   * Schema) the answer's `message` event carries `data`.
   */
  send(text: string, options: SendOptions = {}): Observable<AgentEvent> {
    const credential$ =
      options.credential !== undefined
        ? of(options.credential)
        : this.client.credential$();
    const uploads$: Observable<string[]> = options.attachments?.length
      ? from(options.attachments).pipe(
          // one at a time: the files keep their order
          concatMap((file) => this.client.uploadAttachment(this.agent, file)),
          map((upload) => upload.id),
          toArray(),
        )
      : of([]);
    return uploads$
      .pipe(
        switchMap((uploaded) =>
          credential$.pipe(
            map((credential) => ({
              credential,
              attachments: [...(options.attachmentIds ?? []), ...uploaded],
            })),
          ),
        ),
        switchMap(({ credential, attachments }) =>
          this.client.call$<SentMessage>(
            DOCS.send,
            {
              agent: this.agent,
              conversationId: this.id,
              text,
              credential,
              ...(attachments.length ? { attachments } : {}),
              ...(!this.id && this.kind ? { kind: this.kind } : {}),
              ...(options.output ? { output: options.output } : {}),
            },
            'sendAgentMessage',
          ),
        ),
      )
      .pipe(
        tap((sent) => (this.id = sent.conversationId)),
        switchMap((sent) =>
          // seq = run-started; seq - 1 = the visitor's message
          this.client.events(sent.conversationId, Math.max(0, sent.seq - 2)).pipe(
            takeWhile(
              (e) =>
                !(
                  (e.type === 'done' || e.type === 'error') &&
                  e.runId === sent.runId
                ),
              true,
            ),
          ),
        ),
      );
  }

  /** Live events from now on (or after `afterSeq`). */
  events(afterSeq?: number): Observable<AgentEvent> {
    if (!this.id) {
      return throwError(
        () => new LambforgeError('No conversation yet - send a message first', 'bad-request'),
      );
    }
    return afterSeq === undefined
      ? this.history().pipe(
          switchMap((c) => this.client.events(this.id!, c.lastSeq ?? 0)),
        )
      : this.client.events(this.id, afterSeq);
  }

  /** The stored messages (and `lastSeq` / `answering` to resume). */
  history(): Observable<ConversationDetail> {
    if (!this.id) {
      return throwError(
        () => new LambforgeError('No conversation yet - send a message first', 'bad-request'),
      );
    }
    return this.client.call$<ConversationDetail>(
      DOCS.conversation,
      { id: this.id },
      'agentConversation',
    );
  }

  /**
   * Rate an answer of this conversation: `'up'`, `'down'` (with an
   * optional comment on what was wrong, max 1000 characters) or `null` to
   * clear it. Rating again replaces the earlier rating.
   */
  rate(
    messageId: string,
    rating: FeedbackRating | null,
    comment?: string,
  ): Observable<boolean> {
    if (!this.id) {
      return throwError(
        () => new LambforgeError('No conversation yet - send a message first', 'bad-request'),
      );
    }
    return this.client.call$<boolean>(
      DOCS.rate,
      {
        conversationId: this.id,
        messageId,
        rating,
        ...(rating === 'down' && comment ? { comment } : {}),
      },
      'rateAgentMessage',
    );
  }

  /** Stop the answer in progress. */
  abort(): Observable<boolean> {
    if (!this.id) return of(false);
    return this.client.call$<boolean>(
      DOCS.abort,
      { conversationId: this.id },
      'abortAgentRun',
    );
  }
}

/** One id per browser (localStorage), else a fresh one per client. */
export function deviceId(): string {
  const storage = (globalThis as { localStorage?: StorageLike }).localStorage;
  try {
    const stored = storage?.getItem(DEVICE_KEY);
    if (stored && /^[A-Za-z0-9_-]{16,128}$/.test(stored)) return stored;
  } catch {
    /* storage blocked */
  }
  const id = globalThis.crypto.randomUUID().replace(/-/g, '');
  try {
    storage?.setItem(DEVICE_KEY, id);
  } catch {
    /* storage blocked */
  }
  return id;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
