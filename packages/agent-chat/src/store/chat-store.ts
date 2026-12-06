import { createEpicRegistry, createStore, Store } from '@rxdi/redux-store';
import { Observable, of, Subject } from 'rxjs';
import { distinctUntilChanged } from 'rxjs/operators';

import { ChatAction } from './chat-actions';
import { ChatContext, ChatEffects } from './chat-effects';
import { chatReducer } from './chat-reducer';
import { ChatState, initialChatState } from './chat-state';

/**
 * One chat's store (`@rxdi/redux-store`, like legends' AdminStore): one
 * reducer, the effects in ChatEffects. One per element - a page may show
 * several chats - created when the element's State stream starts and
 * destroyed when it ends.
 */
export class ChatStore {
  private readonly destroy$ = new Subject<void>();
  private readonly store: Store<ChatState, ChatAction>;
  readonly state$: Observable<ChatState>;

  constructor(ctx: ChatContext, initial: Partial<ChatState> = {}) {
    const effects = new ChatEffects(ctx);
    this.store = createStore<ChatState, ChatAction>({
      reducer$: of(chatReducer),
      initialState$: of({ ...initialChatState, ...initial }),
      // RULE: every effect must be listed here or it never runs.
      // connect$ LAST: it can start at once (an inline chat is shown from
      // the first state) and the others must already listen to its actions.
      epic$: createEpicRegistry<ChatState, ChatAction>(
        effects.select$,
        effects.run$,
        effects.abort$,
        effects.rate$,
        effects.failures$,
        effects.connect$,
      ),
      destroy$: this.destroy$,
    });
    this.state$ = this.store.state$.pipe(distinctUntilChanged());
  }

  dispatch(action: ChatAction): void {
    this.store.dispatch(action);
  }

  destroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
