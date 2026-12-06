import type {
  AgentErrorCode,
  AgentEvent,
  ConversationDetail,
  EmbedAgent,
  FeedbackRating,
} from '@lambforge/agents';
import { action, payload } from 'ts-action';

// --- shell ---
/** The panel is on screen (nothing loads before the first time). */
export const shown = action('[chat] shown', payload<boolean>());
export const connecting = action('[chat] connecting');
export const failed = action('[chat] failed', payload<AgentErrorCode | string>());
export const verifying = action('[chat] verifying', payload<boolean>());

// --- agents and conversations ---
export const agentsLoaded = action(
  '[chat] agents loaded',
  payload<{ agents: EmbedAgent[]; agentId: string | null }>(),
);
export const pickAgent = action('[chat] pick agent', payload<string>());
export const historyLoaded = action(
  '[chat] history loaded',
  payload<{ agentId: string; detail: ConversationDetail }>(),
);
export const newConversation = action('[chat] new conversation');

// --- runs ---
/** Where a message goes / what to stop (from the state the view shows). */
export interface RunTarget {
  agentId: string;
  /** null = a new conversation */
  conversationId: string | null;
}
/** The visitor sends a message (shown at once; the run effect sends it). */
export const sendMessage = action(
  '[chat] send',
  payload<RunTarget & { text: string; files?: File[] }>(),
);
/** The visitor picked files for the next message (checked by the reducer). */
export const addFiles = action('[chat] add files', payload<File[]>());
export const removeFile = action('[chat] remove file', payload<number>());
/** Follow an answer that was already running (a page reload). */
export const resume = action(
  '[chat] resume',
  payload<{ agentId: string; conversationId: string; afterSeq: number }>(),
);
export const agentEvent = action('[chat] event', payload<AgentEvent>());
export const runEnded = action('[chat] run ended');
/** Stop the answer in progress (the abort effect tells the server). */
export const stop = action('[chat] stop', payload<RunTarget>());

// --- feedback (plan 51 §15 #7) ---
export interface RateTarget {
  agentId: string;
  conversationId: string;
  messageId: string;
  /** null = clear */
  rating: FeedbackRating | null;
  comment?: string;
  /** the rating before, put back if the server refuses */
  previous: FeedbackRating | null;
}
/** The visitor rates an answer (shown at once; the rate effect sends it). */
export const rate = action('[chat] rate', payload<RateTarget>());
export const rateFailed = action(
  '[chat] rate failed',
  payload<{ messageId: string; previous: FeedbackRating | null }>(),
);
/** Close the "what was wrong" box without a comment. */
export const closeComment = action('[chat] close comment');

export type ChatAction = ReturnType<
  | typeof shown
  | typeof connecting
  | typeof failed
  | typeof verifying
  | typeof agentsLoaded
  | typeof pickAgent
  | typeof historyLoaded
  | typeof newConversation
  | typeof sendMessage
  | typeof addFiles
  | typeof removeFile
  | typeof resume
  | typeof agentEvent
  | typeof runEnded
  | typeof stop
  | typeof rate
  | typeof rateFailed
  | typeof closeComment
>;
