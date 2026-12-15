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
  /** under "thinking" while the agent runs tools it does not name */
  checking: string;
  /** before the tool's name, when the agent shows tool details */
  lookingAt: string;
  connecting: string;
  pickAgent: string;
  usedTools: string;
  verifying: string;
  /** the paperclip */
  attach: string;
  /** the list of picked files */
  attached: string;
  removeFile: string;
  /** sent as the message when the visitor sends files without text */
  filesOnly: string;
  /** thumbs on an answer (agents that take ratings) */
  helpful: string;
  notHelpful: string;
  /** the box after a thumbs down */
  whatWentWrong: string;
  sendFeedback: string;
  skipFeedback: string;
  thanks: string;
  /** after the token count under an answer (show-cost) */
  tokens: string;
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
  checking: 'Checking the data',
  lookingAt: 'Looking at',
  connecting: 'Connecting',
  pickAgent: 'Assistant',
  usedTools: 'Used',
  verifying: 'Checking that you are human',
  attach: 'Attach files',
  attached: 'Attached files',
  removeFile: 'Remove',
  filesOnly: 'Please look at the attached files.',
  helpful: 'Helpful',
  notHelpful: 'Not helpful',
  whatWentWrong: 'What was wrong? (optional)',
  sendFeedback: 'Send',
  skipFeedback: 'Skip',
  thanks: 'Thanks for the feedback',
  tokens: 'tokens',
  errors: {
    'limit-reached': 'This conversation is full - start a new one.',
    'cap-reached': 'The assistant is not available right now - try again later.',
    'agent-unavailable': 'This assistant is not available.',
    'session-expired': 'Your session ended - reload the page.',
    'credential-expired': 'Please sign in again.',
    aborted: 'Stopped.',
    timeout: 'The answer took too long - try again or ask something shorter.',
    'embeddings-off': 'Something went wrong - try again.',
    'embeddings-cap-reached': 'Something went wrong - try again.',
    internal: 'Something went wrong - try again.',
    unauthorized: 'This chat is not allowed here.',
    'bad-request': 'That did not work - try again.',
    network: 'No connection - try again.',
    'attachments-off': 'This assistant does not take files.',
    'attachments-unsupported': 'This assistant cannot read that kind of file.',
    'attachment-invalid': 'Only images, PDF and text files can be attached.',
    'attachment-too-large': 'That file is too large (images 5 MB, PDF 10 MB, text 1 MB).',
    'attachment-limit': 'At most 5 files and 15 MB in one message.',
    'attachment-missing': 'A file was lost - attach it again.',
    'attachment-not-uploaded': 'A file did not finish uploading - attach it again.',
    'budget-reached': 'You have reached your usage limit for now - try again later.',
    'output-invalid': 'The answer came out wrong - try again.',
    'session-option-refused': 'This chat is not set up correctly.',
    'webhook-invalid': 'Something went wrong - try again.',
    'scope-missing': 'This chat is not allowed here.',
    'wrong-key-kind': 'This chat is not allowed here.',
    'wrong-project': 'This chat is not allowed here.',
    'unknown-agent': 'This assistant is not available.',
    'origin-not-allowed': 'This chat is not allowed here.',
    'pass-agent-id': 'This chat is not set up correctly.',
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
  checking: 'Проверявам данните',
  lookingAt: 'Гледам',
  connecting: 'Свързване',
  pickAgent: 'Асистент',
  usedTools: 'Използвано',
  verifying: 'Проверка, че сте човек',
  attach: 'Прикачи файлове',
  attached: 'Прикачени файлове',
  removeFile: 'Премахни',
  filesOnly: 'Моля, разгледайте прикачените файлове.',
  helpful: 'Полезно',
  notHelpful: 'Не е полезно',
  whatWentWrong: 'Какво не беше наред? (по желание)',
  sendFeedback: 'Изпрати',
  skipFeedback: 'Пропусни',
  thanks: 'Благодарим за отзива',
  tokens: 'токена',
  errors: {
    'limit-reached': 'Разговорът е пълен - започнете нов.',
    'cap-reached': 'Асистентът не е достъпен в момента - опитайте по-късно.',
    'agent-unavailable': 'Този асистент не е достъпен.',
    'session-expired': 'Сесията изтече - презаредете страницата.',
    'credential-expired': 'Моля, влезте отново.',
    aborted: 'Спряно.',
    timeout: 'Отговорът отне твърде дълго - опитайте отново или попитайте по-кратко.',
    'embeddings-off': 'Нещо се обърка - опитайте отново.',
    'embeddings-cap-reached': 'Нещо се обърка - опитайте отново.',
    internal: 'Нещо се обърка - опитайте отново.',
    unauthorized: 'Този чат не е разрешен тук.',
    'bad-request': 'Не се получи - опитайте отново.',
    network: 'Няма връзка - опитайте отново.',
    'attachments-off': 'Този асистент не приема файлове.',
    'attachments-unsupported': 'Този асистент не може да чете такъв файл.',
    'attachment-invalid': 'Може да прикачите само изображения, PDF и текстови файлове.',
    'attachment-too-large': 'Файлът е твърде голям (изображения 5 MB, PDF 10 MB, текст 1 MB).',
    'attachment-limit': 'Най-много 5 файла и 15 MB в едно съобщение.',
    'attachment-missing': 'Файл се изгуби - прикачете го отново.',
    'attachment-not-uploaded': 'Файл не се качи докрай - прикачете го отново.',
    'budget-reached': 'Достигнахте лимита си засега - опитайте по-късно.',
    'output-invalid': 'Отговорът излезе грешен - опитайте отново.',
    'session-option-refused': 'Чатът не е настроен правилно.',
    'webhook-invalid': 'Нещо се обърка - опитайте отново.',
    'scope-missing': 'Този чат не е разрешен тук.',
    'wrong-key-kind': 'Този чат не е разрешен тук.',
    'wrong-project': 'Този чат не е разрешен тук.',
    'unknown-agent': 'Този асистент не е достъпен.',
    'origin-not-allowed': 'Този чат не е разрешен тук.',
    'pass-agent-id': 'Чатът не е настроен правилно.',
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

/** Every text <lambforge-agent-usage> shows - override any with `.strings`. */
export interface UsageStrings {
  title: string;
  cost: string;
  conversations: string;
  /** model calls (one answer can take several) */
  requests: string;
  tokens: string;
  perDay: string;
  models: string;
  agents: string;
  model: string;
  agent: string;
  loading: string;
  /** a report without any usage */
  empty: string;
  error: string;
}

const usageEn: UsageStrings = {
  title: 'Agent usage',
  cost: 'Cost',
  conversations: 'Conversations',
  requests: 'Model calls',
  tokens: 'Tokens',
  perDay: 'Per day',
  models: 'Models',
  agents: 'Agents',
  model: 'Model',
  agent: 'Agent',
  loading: 'Loading usage',
  empty: 'No usage in this period yet.',
  error: 'The usage could not be loaded - try again.',
};

const usageBg: UsageStrings = {
  title: 'Използване на агентите',
  cost: 'Цена',
  conversations: 'Разговори',
  requests: 'Извиквания на модела',
  tokens: 'Токени',
  perDay: 'По дни',
  models: 'Модели',
  agents: 'Агенти',
  model: 'Модел',
  agent: 'Агент',
  loading: 'Зареждане',
  empty: 'Все още няма използване в този период.',
  error: 'Използването не можа да се зареди - опитайте отново.',
};

export const USAGE_LOCALES: Record<string, UsageStrings> = { en: usageEn, bg: usageBg };

/** The usage element's strings for a locale (`bg-BG` -> `bg`) with overrides. */
export function usageStringsFor(
  locale: string | null | undefined,
  overrides: Partial<UsageStrings> = {},
): UsageStrings {
  const lang = String(locale || 'en').toLowerCase().split('-')[0];
  return { ...(USAGE_LOCALES[lang] ?? usageEn), ...overrides };
}
