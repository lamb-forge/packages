import type { AgentClient, AgentConversation, AgentEvent, EmbedAgent } from '@lambforge/agents';
import { createEffect, ofType } from '@rxdi/redux-store';
import { concat, EMPTY, from, merge, Observable, of } from 'rxjs';
import {
  catchError,
  endWith,
  filter,
  ignoreElements,
  map,
  mergeMap,
  switchMap,
  take,
  takeUntil,
  takeWhile,
  tap,
} from 'rxjs/operators';

import {
  agentEvent,
  agentsLoaded,
  ChatAction,
  connecting,
  failed,
  historyLoaded,
  newConversation,
  pickAgent,
  rate,
  rateFailed,
  resume,
  runEnded,
  sendMessage,
  stop,
} from './chat-actions';
import type { ChatState } from './chat-state';

type State$ = Observable<ChatState>;
type Action$ = Observable<ChatAction>;

/** What the effects need from the element (no DI: one store per chat). */
export interface ChatContext {
  /** null = no session source configured */
  client: AgentClient | null;
  /** preferred agent (id or name) */
  agent: string;
  /** only these agents (ids or names); empty = all the session allows */
  agents: string[];
  /** DOM events on the element */
  emit(type: 'answer' | 'error', detail: Record<string, unknown>): void;
}

export const errorCode = (e: unknown): string => (e as { code?: string })?.code || 'internal';
const fail = (e: unknown) => of(failed(errorCode(e)));

export function pickAgents(all: EmbedAgent[], ctx: Pick<ChatContext, 'agent' | 'agents'>) {
  const agents = ctx.agents.length
    ? all.filter((a) => ctx.agents.includes(a.id) || ctx.agents.includes(a.name))
    : all;
  const preferred = agents.find((a) => a.id === ctx.agent || a.name === ctx.agent) ?? agents[0];
  return { agents, agentId: preferred?.id ?? null };
}

/**
 * The chat's side effects: every request goes through here (the element
 * only dispatches). Registered in ChatStore's `createEpicRegistry(...)` -
 * an effect not listed there never runs.
 */
export class ChatEffects {
  constructor(private readonly ctx: ChatContext) {}

  /** The first time the panel is on screen: the agents this session may use. */
  connect$ = createEffect<ChatState, ChatAction>()((_action$: Action$, state$: State$) =>
    state$.pipe(
      filter((s) => s.shown),
      take(1),
      switchMap(() => {
        const client = this.ctx.client;
        if (!client) return of(failed('unauthorized'));
        return concat(
          of(connecting()),
          client.agents().pipe(
            take(1),
            map((all) => agentsLoaded(pickAgents(all, this.ctx))),
            catchError(fail),
          ),
        );
      }),
    ),
  );

  /** The selected agent's latest conversation (resuming a running answer). */
  select$ = createEffect<ChatState, ChatAction>()((action$: Action$) =>
    merge(
      action$.pipe(
        ofType(agentsLoaded),
        map(({ payload }) => payload.agentId),
      ),
      action$.pipe(
        ofType(pickAgent),
        map(({ payload }) => payload),
      ),
    ).pipe(
      filter((id): id is string => !!id),
      switchMap((agentId) => {
        const client = this.ctx.client!;
        return client.conversations(agentId).pipe(
          take(1),
          switchMap((list) => {
            const latest = list?.[0];
            if (!latest) return EMPTY;
            return client
              .agent(agentId)
              .conversation(latest.id)
              .history()
              .pipe(
                mergeMap((detail) =>
                  from<ChatAction[]>([
                    historyLoaded({ agentId, detail }),
                    ...(detail.answering
                      ? [resume({ agentId, conversationId: detail.id, afterSeq: detail.lastSeq ?? 0 })]
                      : []),
                  ]),
                ),
              );
          }),
          catchError(fail),
        );
      }),
    ),
  );

  /**
   * One run at a time: a sent message or a resumed answer, its events as
   * actions until done / error, cancelled by stop, another agent or a new
   * conversation.
   */
  run$ = createEffect<ChatState, ChatAction>()((action$: Action$) =>
    merge(
      action$.pipe(
        ofType(sendMessage),
        map(({ payload }) => {
          const { agentId, conversationId, text, files } = payload;
          const c = this.conversation(agentId, conversationId);
          // files go straight to storage first (the SDK), then the message
          const attachments = (files ?? []).map((file) => ({
            name: file.name,
            mimeType: file.type || undefined,
            data: file,
          }));
          return { c, events: attachments.length ? c.send(text, { attachments }) : c.send(text) };
        }),
      ),
      action$.pipe(
        ofType(resume),
        map(({ payload }) => {
          const { agentId, conversationId, afterSeq } = payload;
          const c = this.conversation(agentId, conversationId);
          return { c, events: c.events(afterSeq) };
        }),
      ),
    ).pipe(
      switchMap(({ c, events }) =>
        this.follow$(c, events).pipe(
          takeUntil(action$.pipe(ofType(stop, pickAgent, newConversation))),
          endWith(runEnded()),
        ),
      ),
    ),
  );

  /** Tell the server to stop the answer. */
  abort$ = createEffect<ChatState, ChatAction>()((action$: Action$) =>
    action$.pipe(
      ofType(stop),
      mergeMap(({ payload }) => {
        const { agentId, conversationId } = payload;
        if (!conversationId || !this.ctx.client) return EMPTY;
        return this.conversation(agentId, conversationId).abort().pipe(
          ignoreElements(),
          catchError(() => EMPTY),
        );
      }),
    ),
  );

  /** Send a rating; a refusal puts the earlier one back. */
  rate$ = createEffect<ChatState, ChatAction>()((action$: Action$) =>
    action$.pipe(
      ofType(rate),
      mergeMap(({ payload }) => {
        const { agentId, conversationId, messageId, rating, comment, previous } = payload;
        if (!this.ctx.client) return EMPTY;
        return this.conversation(agentId, conversationId)
          .rate(messageId, rating, comment)
          .pipe(
            ignoreElements(),
            catchError(() => of(rateFailed({ messageId, previous }))),
          );
      }),
    ),
  );

  /** Failures also reach the page as an `error` event. */
  failures$ = createEffect<ChatState, ChatAction>()((action$: Action$) =>
    action$.pipe(
      ofType(failed),
      tap(({ payload }) => this.ctx.emit('error', { code: payload })),
      ignoreElements(),
    ),
  );

  private conversation(agentId: string, conversationId: string | null) {
    return this.ctx.client!.agent(agentId).conversation(conversationId ?? undefined);
  }

  private follow$(c: AgentConversation, events: Observable<AgentEvent>): Action$ {
    const announced = new Set<string>();
    return events.pipe(
      takeWhile((e) => e.type !== 'done' && e.type !== 'error', true),
      tap((e) => {
        if (e.type === 'message' && e.data?.role === 'assistant' && !announced.has(e.data.id)) {
          announced.add(e.data.id);
          this.ctx.emit('answer', { text: e.data.text, agent: c.agent, conversationId: e.conversationId });
        }
        if (e.type === 'error') this.ctx.emit('error', { code: e.data?.code ?? 'internal' });
      }),
      map((e): ChatAction => agentEvent(e)),
      catchError(fail),
    );
  }
}
