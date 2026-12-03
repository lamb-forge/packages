import type { AgentErrorCode } from '@lambforge/agents';

/** Every text the chat shows - override any with `.strings`. */
export interface ChatStrings {
  title: string;
  open: string;
  close: string;
  newChat: string;
  placeholder: string;
  send: string;
  stop: string;
  thinking: string;
  connecting: string;
  pickAgent: string;
  usedTools: string;
  verifying: string;
  errors: Record<AgentErrorCode | 'default', string>;
}

const en: ChatStrings = {
  title: 'Chat',
  open: 'Open chat',
  close: 'Close chat',
  newChat: 'New conversation',
  placeholder: 'Type a message',
  send: 'Send',
  stop: 'Stop',
  thinking: 'Thinking',
  connecting: 'Connecting',
  pickAgent: 'Assistant',
  usedTools: 'Used',
  verifying: 'Checking that you are human',
  errors: {
    'limit-reached': 'This conversation is full - start a new one.',
    'cap-reached': 'The assistant is not available right now - try again later.',
    'agent-unavailable': 'This assistant is not available.',
    'session-expired': 'Your session ended - reload the page.',
    'credential-expired': 'Please sign in again.',
    aborted: 'Stopped.',
    internal: 'Something went wrong - try again.',
    unauthorized: 'This chat is not allowed here.',
    'bad-request': 'That did not work - try again.',
    network: 'No connection - try again.',
    default: 'Something went wrong - try again.',
  },
};

const bg: ChatStrings = {
  title: 'Чат',
  open: 'Отвори чата',
  close: 'Затвори чата',
  newChat: 'Нов разговор',
  placeholder: 'Напишете съобщение',
  send: 'Изпрати',
  stop: 'Спри',
  thinking: 'Мисля',
  connecting: 'Свързване',
  pickAgent: 'Асистент',
  usedTools: 'Използвано',
  verifying: 'Проверка, че сте човек',
  errors: {
    'limit-reached': 'Разговорът е пълен - започнете нов.',
    'cap-reached': 'Асистентът не е достъпен в момента - опитайте по-късно.',
    'agent-unavailable': 'Този асистент не е достъпен.',
    'session-expired': 'Сесията изтече - презаредете страницата.',
    'credential-expired': 'Моля, влезте отново.',
    aborted: 'Спряно.',
    internal: 'Нещо се обърка - опитайте отново.',
    unauthorized: 'Този чат не е разрешен тук.',
    'bad-request': 'Не се получи - опитайте отново.',
    network: 'Няма връзка - опитайте отново.',
    default: 'Нещо се обърка - опитайте отново.',
  },
};

export const LOCALES: Record<string, ChatStrings> = { en, bg };

/** The locale's strings (by language, `bg-BG` -> `bg`) with overrides. */
export function stringsFor(
  locale: string | null | undefined,
  overrides: Partial<ChatStrings> = {},
): ChatStrings {
  const lang = String(locale || 'en').toLowerCase().split('-')[0];
  const base = LOCALES[lang] ?? en;
  return {
    ...base,
    ...overrides,
    errors: { ...base.errors, ...(overrides.errors ?? {}) },
  };
}
