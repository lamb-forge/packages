import { ACCEPTED_ATTACHMENT_TYPES, AgentClient, SessionToken } from '@lambforge/agents';
import { Component } from '@rhtml/component';
import { html, LitElement, property, svg, unsafeCSS } from '@rxdi/lit-html';
import { defer, Observable } from 'rxjs';
import { finalize } from 'rxjs/operators';

import { formatMoney, formatNumber } from './format';
import { renderMarkdown } from './markdown';
import {
  addFiles,
  ChatAction,
  closeComment,
  ChatMessage,
  ChatState,
  ChatStore,
  newConversation,
  Notice,
  pickAgent,
  rate,
  removeFile,
  sendMessage,
  shown,
  stop,
  verifying,
} from './store';
import { ChatStrings, stringsFor } from './strings';
import { STYLES } from './styles';
import { turnstileToken } from './turnstile';

export const TAG = 'lambforge-agent-chat';

/** An action that needs things from the render (`Reader` of @rhtml/di). */
export type Reader<T extends unknown[], R> = (deps: T) => R;

const ICON_CHAT = svg`<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>`;
const ICON_CLOSE = svg`<path d="M18 6 6 18M6 6l12 12"/>`;
const ICON_NEW = svg`<path d="M12 5v14M5 12h14"/>`;
const ICON_UP = svg`<path d="M7 10v12M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>`;
const ICON_DOWN = svg`<path d="M17 14V2M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/>`;
const ICON_ATTACH = svg`<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>`;
/** what the file picker offers (the API's types, plus extensions browsers may not map) */
const ACCEPT = [...ACCEPTED_ATTACHMENT_TYPES, '.md', '.csv', '.yaml', '.yml', '.json', '.txt'].join(',');
const icon = (paths: unknown) =>
  html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

/**
 * A visitor chat with a Lambforge agent (plan 51): a launcher + panel
 * (drawer), a block in the page (inline) or the whole screen.
 *
 * Style A (`@rhtml/component`) over its own `@rxdi/redux-store` store
 * (store/): `State` is the store's state, the view only renders it and
 * dispatches; requests live in ChatEffects. The store is created when
 * `State` starts and destroyed with the element.
 *
 * Give it ONE session source: `publishable-key` (anonymous visitors),
 * `token-url`, `.getToken` or `.client`.
 *
 * @customElement lambforge-agent-chat
 *
 * @attr {string} publishable-key - `lfp_...` key: anonymous visitors (Turnstile bot check)
 * @attr {string} token-url - your endpoint answering `{ token, expiresAt }` (signed-in visitors)
 * @attr {string} agent - the agent to start with (id or name)
 * @attr {string} agents - only these agents, comma list of ids or names (a picker when more than one)
 * @attr {'drawer'|'inline'|'fullscreen'} mode - default `drawer`
 * @attr {'bottom-right'|'bottom-left'} position - where the drawer's launcher sits
 * @attr {boolean} open - the drawer is open
 * @attr {'light'|'dark'} theme
 * @attr {string} locale - `en`, `bg` (default: the page's `lang`)
 * @attr {string} title - the header (default: the agent's name)
 * @attr {string} url - the API (default `https://api.lambforge.com`)
 * @attr {string} turnstile-sitekey - your own Turnstile widget instead of the hosted one
 * @attr {string} turnstile-url - the hosted bot check page
 * @attr {boolean} show-cost - under each answer what it cost (sessions whose `done` events carry a cost: the dashboard preview)
 *
 * @prop {AgentClient} client - an AgentClient you built yourself (wins over the attributes)
 * @prop {() => Promise<SessionToken | string>} getToken - your token source
 * @prop {Partial<ChatStrings>} strings - override any text
 *
 * @fires open-change - `{ open }` the drawer opened or closed
 * @fires answer - `{ text, agent, conversationId }` an answer arrived
 * @fires error - `{ code }` something failed (`cap-reached`, `limit-reached`, ...)
 *
 * @slot launcher - the drawer button's content (default: a chat icon)
 *
 * @csspart launcher
 * @csspart panel
 * @csspart header
 * @csspart picker
 * @csspart new
 * @csspart close
 * @csspart messages
 * @csspart message - every bubble (also `user` / `assistant`)
 * @csspart suggestion
 * @csspart status
 * @csspart composer
 * @csspart input
 * @csspart attach - the paperclip (agents that take files)
 * @csspart files - the files picked for the next message
 * @csspart file - one of them
 * @csspart send
 * @csspart rate - the thumbs under an answer
 * @csspart thumb-up
 * @csspart thumb-down
 * @csspart feedback-comment - the "what was wrong" box after a thumbs down
 * @csspart cost - "€0.0042 · 1,234 tokens · model" under an answer (show-cost)
 *
 * @cssprop --lf-chat-accent - buttons, the visitor's bubbles (#4f46e5)
 * @cssprop --lf-chat-accent-fg
 * @cssprop --lf-chat-bg
 * @cssprop --lf-chat-fg
 * @cssprop --lf-chat-muted
 * @cssprop --lf-chat-border
 * @cssprop --lf-chat-bot-bg
 * @cssprop --lf-chat-bot-fg
 * @cssprop --lf-chat-user-bg
 * @cssprop --lf-chat-user-fg
 * @cssprop --lf-chat-error
 * @cssprop --lf-chat-radius
 * @cssprop --lf-chat-font
 * @cssprop --lf-chat-width - drawer width (380px)
 * @cssprop --lf-chat-height
 * @cssprop --lf-chat-offset - distance from the corner (20px)
 * @cssprop --lf-chat-z-index
 * @cssprop --lf-chat-launcher-size
 * @cssprop --lf-chat-shadow
 */
@Component<ChatState, [], LambforgeAgentChat>({
  Settings: { selector: TAG, styles: [unsafeCSS(STYLES)] },
  Loading: () => html``,
  Error: () => html``,
  State(this: LambforgeAgentChat) {
    return this.connect();
  },
  Render: () =>
    function (this: LambforgeAgentChat, state: ChatState) {
      return this.view(state);
    },
})
export class LambforgeAgentChat extends LitElement {
  /** drawer only: the panel is open */
  @property({ type: Boolean, reflect: true }) open = false;
  /** drawer (launcher + panel) | inline | fullscreen */
  @property({ reflect: true }) mode: 'drawer' | 'inline' | 'fullscreen' = 'drawer';
  @property({ reflect: true }) position: 'bottom-right' | 'bottom-left' = 'bottom-right';
  @property({ reflect: true }) theme: 'light' | 'dark' = 'light';
  /** preferred agent (id or name) */
  @property() agent = '';
  /** only these agents (comma list of ids or names); a picker when > 1 */
  @property() agents = '';
  @property() locale = '';
  /** the header text (default: the agent's name) */
  @property({ attribute: 'title' }) heading = '';
  @property() url = '';
  @property({ attribute: 'publishable-key' }) publishableKey = '';
  @property({ attribute: 'token-url' }) tokenUrl = '';
  @property({ attribute: 'turnstile-sitekey' }) turnstileSitekey = '';
  @property({ attribute: 'turnstile-url' }) turnstileUrl = '';
  /** under each answer what it cost (when the done event carries it) */
  @property({ type: Boolean, attribute: 'show-cost', reflect: true }) showCost = false;

  /** An AgentClient you built yourself (wins over the attributes). */
  @property({ attribute: false }) client?: AgentClient;
  /** Your token source, when not using `token-url`. */
  @property({ attribute: false }) getToken?: () =>
    | Promise<SessionToken | string>
    | SessionToken
    | string;
  /** Override any text (see ChatStrings). */
  @property({ attribute: false }) strings: Partial<ChatStrings> = {};

  private store?: ChatStore;
  /** messages + live text length: scroll when either grows */
  private lastSize = '';

  private get shown(): boolean {
    return this.mode !== 'drawer' || this.open;
  }

  get t(): ChatStrings {
    return stringsFor(
      this.locale || this.ownerDocument.documentElement.lang || 'en',
      this.strings,
    );
  }

  /** Cold: <r-renderer> subscribes once; the store lives as long as that. */
  connect(): Observable<ChatState> {
    return defer(() => {
      const store = new ChatStore(
        {
          client: this.resolveClient(),
          agent: this.agent,
          agents: this.agents.split(',').map((s) => s.trim()).filter(Boolean),
          emit: (type, detail) => this.emit(type, detail),
        },
        { shown: this.shown },
      );
      this.store = store;
      return store.state$.pipe(
        finalize(() => {
          store.destroy();
          if (this.store === store) this.store = undefined;
        }),
      );
    });
  }

  dispatch(action: ChatAction) {
    this.store?.dispatch(action);
  }

  OnUpdate() {
    if (this.shown) this.dispatch(shown(true));
  }

  private resolveClient(): AgentClient | null {
    if (this.client) return this.client;
    const url = this.url || undefined;
    if (this.getToken) {
      const source = this.getToken;
      this.client = new AgentClient({ url, getToken: () => source() });
    } else if (this.tokenUrl) {
      const tokenUrl = this.tokenUrl;
      this.client = new AgentClient({
        url,
        getToken: () =>
          fetch(tokenUrl, {
            credentials: 'include',
            headers: { accept: 'application/json' },
          }).then((r) => {
            if (!r.ok) throw new Error(`token-url answered ${r.status}`);
            return r.json() as Promise<SessionToken>;
          }),
      });
    } else if (this.publishableKey) {
      this.client = new AgentClient({
        url,
        anonymous: {
          publishableKey: this.publishableKey,
          turnstileToken: () => this.verifyHuman(),
        },
      });
    } else {
      console.error(`[${TAG}] give it a session: token-url, publishable-key, .getToken or .client`);
      return null;
    }
    return this.client;
  }

  private verifyHuman(): Promise<string> {
    this.dispatch(verifying(true));
    return this.turnstileBox()
      .then((host) =>
        turnstileToken({
          host,
          sitekey: this.turnstileSitekey || null,
          hostedUrl: this.turnstileUrl || null,
        }),
      )
      .finally(() => this.dispatch(verifying(false)));
  }

  /** The (rendered) box the challenge goes into. */
  private async turnstileBox(): Promise<HTMLElement> {
    for (let i = 0; i < 100; i++) {
      const box = this.shadowRoot?.querySelector<HTMLElement>('.turnstile');
      if (box) return box;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('turnstile: the chat is not rendered');
  }

  // ------------------------------------------------------------ actions

  /** Send a message (with the picked files) to the selected agent. */
  send(text: string): Reader<[ChatState], void> {
    return ([state]) => {
      const files = state.files;
      // files alone still need a message: the API takes none without text
      const clean = String(text ?? '').trim() || (files.length ? this.t.filesOnly : '');
      if (!clean || state.answering || !state.agentId) return;
      this.dispatch(
        sendMessage({
          agentId: state.agentId,
          conversationId: state.conversationId,
          text: clean,
          ...(files.length ? { files } : {}),
        }),
      );
    };
  }

  /** Files for the next message (the reducer refuses what the API would). */
  attach(files: File[] | FileList | null | undefined) {
    const list = Array.from(files ?? []);
    if (list.length) this.dispatch(addFiles(list));
  }

  detach(index: number) {
    this.dispatch(removeFile(index));
  }

  private onPaste(ev: ClipboardEvent, allowed: boolean) {
    const files = Array.from(ev.clipboardData?.files ?? []);
    if (!allowed || !files.length) return;
    ev.preventDefault();
    this.attach(files);
  }

  /** Stop the answer in progress. */
  stopAnswer(): Reader<[ChatState], void> {
    return ([state]) => {
      if (!state.agentId) return;
      this.dispatch(stop({ agentId: state.agentId, conversationId: state.conversationId }));
    };
  }

  pick(agentId: string) {
    this.dispatch(pickAgent(agentId));
  }

  startOver() {
    this.dispatch(newConversation());
    this.focusInput();
  }

  setOpen(open: boolean) {
    if (open === this.open) return;
    this.open = open;
    this.emit('open-change', { open });
    if (open) this.focusInput();
    else this.shadowRoot?.querySelector<HTMLElement>('.launcher')?.focus();
  }

  private focusInput() {
    this.updateComplete.then(() =>
      requestAnimationFrame(() =>
        this.shadowRoot?.querySelector<HTMLTextAreaElement>('textarea')?.focus(),
      ),
    );
  }

  private submit(ev: Event, state: ChatState) {
    ev.preventDefault();
    if (state.answering) return this.stopAnswer()([state]);
    const input = this.shadowRoot?.querySelector<HTMLTextAreaElement>('textarea');
    if (!input) return;
    this.send(input.value)([state]);
    input.value = '';
    this.autosize(input);
  }

  private onInputKey(ev: KeyboardEvent, state: ChatState) {
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      if (!state.answering) this.submit(ev, state);
    }
  }

  private autosize(input: HTMLTextAreaElement) {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 140)}px`;
  }

  /** Escape closes the drawer; Tab stays inside the open dialog. */
  private onPanelKey(ev: KeyboardEvent) {
    if (ev.key === 'Escape' && this.mode === 'drawer') {
      ev.stopPropagation();
      this.setOpen(false);
      return;
    }
    if (ev.key !== 'Tab' || this.mode === 'inline') return;
    const panel = this.shadowRoot?.querySelector('.panel');
    const focusable = Array.from(
      panel?.querySelectorAll<HTMLElement>('button:not([disabled]), select, textarea, a[href]') ?? [],
    ).filter((el) => !el.closest('[hidden]'));
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = this.shadowRoot?.activeElement;
    if (ev.shiftKey && active === first) {
      ev.preventDefault();
      last.focus();
    } else if (!ev.shiftKey && active === last) {
      ev.preventDefault();
      first.focus();
    }
  }

  private emit(type: string, detail: Record<string, unknown>) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  // --------------------------------------------------------------- view

  noticeText(notice: Notice | null): string {
    if (!notice) return '';
    const t = this.t;
    if (notice.kind === 'busy') {
      const step = notice.what === 'thinking' ? notice.step : undefined;
      if (!step) return t[notice.what];
      return `${t[notice.what]} - ${step.tool ? `${t.lookingAt}: ${toolLabel(step.tool)}` : t.checking}`;
    }
    if (notice.kind === 'info') return t.errors.aborted;
    return (t.errors as Record<string, string>)[notice.code] ?? t.errors.default;
  }

  view(state: ChatState) {
    const t = this.t;
    const drawer = this.mode === 'drawer';
    const agent = state.agents.find((a) => a.id === state.agentId) ?? null;
    const title = this.heading || agent?.name || t.title;
    const canAttach = !!agent?.allowAttachments;
    const live = state.live?.text ? state.live : null;
    // the answer being written replaces "thinking"
    const notice = live && state.notice?.kind === 'busy' ? null : state.notice;
    const size = `${state.messages.length}:${live?.text.length ?? 0}`;
    if (size !== this.lastSize) {
      // a new message always scrolls; live text only follows a reader at the bottom
      const newMessage = size.split(':')[0] !== this.lastSize.split(':')[0];
      this.lastSize = size;
      const follow = newMessage || this.atBottom();
      if (follow) this.updateComplete.then(() => requestAnimationFrame(() => this.scrollDown()));
    }
    return html`
      <button
        class="launcher"
        part="launcher"
        type="button"
        aria-haspopup="dialog"
        aria-expanded=${String(this.open)}
        aria-label=${t.open}
        ?hidden=${!drawer}
        @click=${() => this.setOpen(!this.open)}
      >
        <slot name="launcher">${icon(ICON_CHAT)}</slot>
      </button>
      <section
        class="panel"
        part="panel"
        role="dialog"
        aria-label=${title}
        aria-modal=${String(drawer)}
        ?hidden=${!this.shown}
        @keydown=${(ev: KeyboardEvent) => this.onPanelKey(ev)}
      >
        <header part="header">
          <span class="title">${title}</span>
          <select
            class="picker"
            part="picker"
            aria-label=${t.pickAgent}
            ?hidden=${state.agents.length < 2}
            @change=${(ev: Event) => this.pick((ev.target as HTMLSelectElement).value)}
          >
            ${state.agents.map(
              (a) => html`<option value=${a.id} ?selected=${a.id === state.agentId}>${a.name}</option>`,
            )}
          </select>
          <button class="icon new" part="new" type="button" title=${t.newChat} aria-label=${t.newChat} @click=${() => this.startOver()}>
            ${icon(ICON_NEW)}
          </button>
          <button class="icon close" part="close" type="button" title=${t.close} aria-label=${t.close} @click=${() => this.setOpen(false)}>
            ${icon(ICON_CLOSE)}
          </button>
        </header>
        <div
          class="messages"
          part="messages"
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          aria-busy=${String(!!live)}
        >
          ${state.messages.length ? state.messages.map((m) => this.bubble(m, state)) : this.intro(state)}
          ${live
            ? html`<div class="msg assistant live" part="message assistant live">${renderMarkdown(live.text)}</div>`
            : ''}
        </div>
        <div class="turnstile" ?hidden=${notice?.kind !== 'busy' || notice.what !== 'verifying'}></div>
        <div
          class="status ${notice?.kind === 'error' ? 'error' : ''} ${notice?.kind === 'busy' ? 'dots' : ''}"
          part="status"
          role="status"
        >${this.noticeText(notice)}</div>
        ${canAttach && state.files.length
          ? html`<ul class="files" part="files" aria-label=${t.attached}>
              ${state.files.map(
                (f, i) => html`<li class="file" part="file">
                  <span class="file-name" title=${f.name}>${f.name}</span>
                  <button type="button" class="file-remove" aria-label=${`${t.removeFile}: ${f.name}`} @click=${() => this.detach(i)}>
                    ${icon(ICON_CLOSE)}
                  </button>
                </li>`,
              )}
            </ul>`
          : ''}
        <form part="composer" @submit=${(ev: Event) => this.submit(ev, state)}>
          ${canAttach
            ? html`<input
                  class="file-input"
                  type="file"
                  multiple
                  accept=${ACCEPT}
                  hidden
                  @change=${(ev: Event) => {
                    const input = ev.target as HTMLInputElement;
                    this.attach(input.files);
                    input.value = '';
                  }}
                />
                <button
                  class="icon attach"
                  part="attach"
                  type="button"
                  title=${t.attach}
                  aria-label=${t.attach}
                  ?disabled=${state.answering}
                  @click=${() => this.shadowRoot?.querySelector<HTMLInputElement>('.file-input')?.click()}
                >
                  ${icon(ICON_ATTACH)}
                </button>`
            : ''}
          <label class="sr-only" for="lf-input">${t.placeholder}</label>
          <textarea
            id="lf-input"
            part="input"
            rows="1"
            placeholder=${t.placeholder}
            @keydown=${(ev: KeyboardEvent) => this.onInputKey(ev, state)}
            @input=${(ev: Event) => this.autosize(ev.target as HTMLTextAreaElement)}
            @paste=${(ev: ClipboardEvent) => this.onPaste(ev, canAttach && !state.answering)}
          ></textarea>
          <button class="send" part="send" type="submit" aria-label=${state.answering ? t.stop : t.send}>
            ${state.answering ? t.stop : t.send}
          </button>
        </form>
      </section>
    `;
  }

  /**
   * Rate an answer: the same thumb again clears it. Only stored answers of
   * an agent that takes ratings (plan 51 §15 #7).
   */
  rateAnswer(m: ChatMessage, rating: 'up' | 'down', comment?: string): Reader<[ChatState], void> {
    return ([state]) => {
      if (!state.agentId || !state.conversationId) return;
      const next = comment === undefined && m.feedback === rating ? null : rating;
      this.dispatch(
        rate({
          agentId: state.agentId,
          conversationId: state.conversationId,
          messageId: m.id,
          rating: next,
          ...(comment !== undefined ? { comment } : {}),
          previous: m.feedback,
        }),
      );
    };
  }

  private sendComment(ev: Event, m: ChatMessage, state: ChatState) {
    ev.preventDefault();
    const input = (ev.target as HTMLFormElement).querySelector('input');
    const text = input?.value.trim() ?? '';
    if (!text) {
      this.dispatch(closeComment());
      return;
    }
    this.rateAnswer(m, 'down', text)([state]);
  }

  private feedback(m: ChatMessage, state: ChatState) {
    const agent = state.agents.find((a) => a.id === state.agentId);
    if (agent?.allowFeedback === false || m.id.startsWith('local:') || !state.conversationId) return '';
    const t = this.t;
    return html`
      <div class="rate" part="rate">
        <button type="button" class="thumb ${m.feedback === 'up' ? 'on' : ''}" part="thumb-up"
          title=${t.helpful} aria-label=${t.helpful} aria-pressed=${m.feedback === 'up' ? 'true' : 'false'}
          @click=${() => this.rateAnswer(m, 'up')([state])}>${icon(ICON_UP)}</button>
        <button type="button" class="thumb ${m.feedback === 'down' ? 'on' : ''}" part="thumb-down"
          title=${t.notHelpful} aria-label=${t.notHelpful} aria-pressed=${m.feedback === 'down' ? 'true' : 'false'}
          @click=${() => this.rateAnswer(m, 'down')([state])}>${icon(ICON_DOWN)}</button>
        ${m.feedback && state.commentFor !== m.id ? html`<span class="thanks" aria-live="polite">${t.thanks}</span>` : ''}
      </div>
      ${state.commentFor === m.id
        ? html`<form class="comment" part="feedback-comment" @submit=${(ev: Event) => this.sendComment(ev, m, state)}>
            <input type="text" maxlength="1000" placeholder=${t.whatWentWrong} aria-label=${t.whatWentWrong}
              @keydown=${(ev: KeyboardEvent) => ev.key === 'Escape' && this.dispatch(closeComment())} />
            <button type="submit">${t.sendFeedback}</button>
            <button type="button" class="skip" @click=${() => this.dispatch(closeComment())}>${t.skipFeedback}</button>
          </form>`
        : ''}
    `;
  }

  /** `€0.0042 · 1,234 tokens · model` (Intl, the chat's locale) */
  costLine(m: ChatMessage): string {
    const c = m.cost;
    if (!c) return '';
    const locale = this.locale || this.ownerDocument.documentElement.lang || 'en';
    return [
      formatMoney(c.costAmount, c.currency, locale),
      `${formatNumber(c.totalTokens, locale)} ${this.t.tokens}`,
      c.model,
    ]
      .filter(Boolean)
      .join(' · ');
  }

  private bubble(m: ChatMessage, state: ChatState) {
    if (m.role === 'user') {
      return html`<div class="msg user" part="message user">${m.text}${m.attachments?.length
        ? html`<div class="msg-files">${m.attachments.map((name) => html`<span class="msg-file">${name}</span>`)}</div>`
        : ''}</div>`;
    }
    return html`<div class="msg assistant" part="message assistant">
      ${renderMarkdown(m.text)}
      ${m.tools.length ? html`<div class="tools">${this.t.usedTools}: ${m.tools.join(', ')}</div>` : ''}
      ${this.showCost && m.cost ? html`<div class="cost" part="cost">${this.costLine(m)}</div>` : ''}
    </div>
    ${this.feedback(m, state)}`;
  }

  private intro(state: ChatState) {
    const agent = state.agents.find((a) => a.id === state.agentId);
    if (!agent?.welcome && !agent?.suggestions?.length) return '';
    return html`
      ${agent.welcome
        ? html`<div class="msg assistant welcome">${renderMarkdown(agent.welcome)}</div>`
        : ''}
      ${agent.suggestions?.length
        ? html`<div class="suggestions">
            ${agent.suggestions.map(
              (s) => html`<button type="button" part="suggestion" @click=${() => this.send(s)([state])}>${s}</button>`,
            )}
          </div>`
        : ''}
    `;
  }

  private atBottom() {
    const m = this.shadowRoot?.querySelector('.messages');
    return !m || m.scrollHeight - m.scrollTop - m.clientHeight < 80;
  }

  private scrollDown() {
    const m = this.shadowRoot?.querySelector('.messages');
    if (m) m.scrollTop = m.scrollHeight;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'lambforge-agent-chat': LambforgeAgentChat;
  }
}

/**
 * A tool name as a visitor reads it: without its server prefix
 * (`billing__ListInvoices`), words split (`ListInvoices` -> `List invoices`).
 */
export function toolLabel(name: string): string {
  const bare = String(name).split('__').pop() ?? '';
  const words = bare
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim()
    .toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : '';
}
