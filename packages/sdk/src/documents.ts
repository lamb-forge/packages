/**
 * The GraphQL operations this package sends. The AI, webhook and agent
 * operations are COPIES of `@lambforge/agents`' documents (same wire
 * operations, field selections and variable types) - test/documents.test.ts
 * fails when the two drift apart.
 */

const AGENT = `id name type description instructions tools isActive modelName fallbackModelName mcpLambdaId mcpLambdaName instructionVersion experiment { active versionB split startedAt } createdAt updatedAt
  embed { published identity allowedOrigins welcome suggestions showToolDetails maxMessagesPerConversation maxMessageLength allowAttachments allowFeedback maxToolCalls runTimeoutSeconds retentionDays liveAnswer sessionModels variables { name description default } publishedAt }`;
const EMBED_AGENT =
  'id name description welcome suggestions allowAttachments allowFeedback';
const SESSION = `token expiresAt agents { ${EMBED_AGENT} }`;
const USAGE_TOTALS =
  'totalTokens promptTokens completionTokens cachedTokens costAmount listCostAmount conversations requests';
const CONVERSATION_USAGE = `id agentId subject tags title kind instructionVersion messageCount models createdAt lastMessageAt usage { ${USAGE_TOTALS} }`;
const BUDGET = 'id scope subject tagKey tagValue daily monthly updatedAt';
const DELIVERY =
  'id webhookId eventId event status attempts lastStatus lastError durationMs createdAt deliveredAt nextAttemptAt payload';
const WEBHOOK = `id name url kind options targetLambda breakerOpen events agentIds includeText active secretPrefix failureCount disabledReason lastDelivery { ${DELIVERY} } createdAt updatedAt`;
const FEEDBACK_TOTALS = 'up down satisfaction';

// plan 68 billing (V4): API key with billing:read. Optional arguments (month,
// from, to, limit, after) are nullable on the server and sent only when given;
// projectId and groupBy are required. months is always sent (default 12).
const BILL = `currency periodStart periodEnd plan { tierKey name monthlyFee addons { key name amount } } sections { kind amount rows { product name quantity unit unitPrice amount } } included { resource included used unit } usageAmount markupAmount discountAmount discount { percent scope label fromMonth toMonth } creditsAmount taxAmount subtotal total estimate monthToDate forecast spendLimit usedPercent paused`;
const SECTION_AMOUNTS = 'sections { kind amount }';
const INVOICE = 'id number periodStart periodEnd status total currency pdfUrl issuedAt paidAt';

/** What the key is (contract v1): resolved once per Lambforge instance. */
export const KEY_DOCS = {
  currentKey: `query { currentKey { keyId projectId role scopes agents secret } }`,
};

export const BILLING_DOCS = {
  bill: `query ($projectId: String!, $month: String) { projectBill(projectId: $projectId, month: $month) { ${BILL} } }`,
  daily: `query ($projectId: String!, $from: String, $to: String, $fillDays: Boolean) { projectCostDaily(projectId: $projectId, from: $from, to: $to, fillDays: $fillDays) { date total ${SECTION_AMOUNTS} } }`,
  monthly: `query ($projectId: String!, $months: Int!) { projectCostMonthly(projectId: $projectId, months: $months) { month total ${SECTION_AMOUNTS} invoiceStatus } }`,
  csv: `query ($projectId: String!, $from: String, $to: String, $groupBy: String!) { projectBillCsv(projectId: $projectId, from: $from, to: $to, groupBy: $groupBy) }`,
  invoices: `query ($projectId: String!, $limit: Int, $after: String) { projectInvoices(projectId: $projectId, limit: $limit, after: $after) { items { ${INVOICE} } nextCursor } }`,
};

export const AI_DOCS = {
  usage: `query ($projectId: String!, $agentId: String, $subject: String, $days: Int, $from: String, $to: String, $tag: String, $groupByTag: String, $fillDays: Boolean) { projectAgentUsage(projectId: $projectId, agentId: $agentId, subject: $subject, days: $days, from: $from, to: $to, tag: $tag, groupByTag: $groupByTag, fillDays: $fillDays) { from to currency totals { ${USAGE_TOTALS} } days { date ${USAGE_TOTALS} } agents { agentId name modelName ${USAGE_TOTALS} } models { modelName ${USAGE_TOTALS} } subjects { subject ${USAGE_TOTALS} } tags { key value ${USAGE_TOTALS} } month { spent reserved cap } today { spent reserved cap } subjectDailyCap includedTokensPerMonth monthTokens feedback { ${FEEDBACK_TOTALS} } feedbackByAgent { agentId name ${FEEDBACK_TOTALS} } } }`,
  usageCsv: `query ($projectId: String!, $agentId: String, $subject: String, $tag: String, $days: Int, $from: String, $to: String, $groupBy: String!) { projectAgentUsageCsv(projectId: $projectId, agentId: $agentId, subject: $subject, tag: $tag, days: $days, from: $from, to: $to, groupBy: $groupBy) }`,
  conversationUsage: `query ($projectId: String!, $agentId: String, $subject: String, $tag: String, $from: String, $to: String, $limit: Int, $after: String) { projectAgentConversationUsage(projectId: $projectId, agentId: $agentId, subject: $subject, tag: $tag, from: $from, to: $to, limit: $limit, after: $after) { items { ${CONVERSATION_USAGE} } nextCursor } }`,
  budgets: `query ($projectId: String!) { agentBudgets(projectId: $projectId) { ${BUDGET} } }`,
  setBudget: `mutation ($projectId: String!, $budget: AgentBudgetInput!) { setAgentBudget(projectId: $projectId, budget: $budget) { ${BUDGET} } }`,
  deleteBudget: `mutation ($projectId: String!, $id: String!) { deleteAgentBudget(projectId: $projectId, id: $id) }`,
  budgetStatus: `query ($projectId: String!, $subject: String, $tags: JSON) { agentBudgetStatus(projectId: $projectId, subject: $subject, tags: $tags) { currency windows { scope target period spent reserved cap remaining } } }`,
};

export const WEBHOOK_DOCS = {
  webhooks: `query ($projectId: String!) { agentWebhooks(projectId: $projectId) { ${WEBHOOK} } }`,
  createWebhook: `mutation ($projectId: String!, $webhook: AgentWebhookInput!) { createAgentWebhook(projectId: $projectId, webhook: $webhook) { secret webhook { ${WEBHOOK} } } }`,
  updateWebhook: `mutation ($projectId: String!, $id: String!, $webhook: AgentWebhookInput!) { updateAgentWebhook(projectId: $projectId, id: $id, webhook: $webhook) { ${WEBHOOK} } }`,
  rotateWebhook: `mutation ($projectId: String!, $id: String!) { rotateAgentWebhookSecret(projectId: $projectId, id: $id) { secret webhook { ${WEBHOOK} } } }`,
  deleteWebhook: `mutation ($projectId: String!, $id: String!) { deleteAgentWebhook(projectId: $projectId, id: $id) }`,
  testWebhook: `mutation ($projectId: String!, $id: String!) { testAgentWebhook(projectId: $projectId, id: $id) { ${DELIVERY} } }`,
  webhookDeliveries: `query ($projectId: String!, $webhookId: String, $limit: Int, $after: String) { agentWebhookDeliveries(projectId: $projectId, webhookId: $webhookId, limit: $limit, after: $after) { items { ${DELIVERY} } nextCursor } }`,
  redeliverWebhook: `mutation ($projectId: String!, $deliveryId: String!) { redeliverAgentWebhook(projectId: $projectId, deliveryId: $deliveryId) { ${DELIVERY} } }`,
};

export const WEBHOOK_CATALOGUE_DOC = `query { webhookEventCatalogue { event group groupId description } }`;

export const AGENT_DOCS = {
  listAgents: `query ($projectId: String!) { listProjectAgents(projectId: $projectId) { ${AGENT} } }`,
  createSession: `mutation ($subject: String!, $agents: [String], $claims: JSON, $ttlSeconds: Int, $origin: String, $tags: JSON, $options: AgentSessionOptionsInput) { createAgentSession(subject: $subject, agents: $agents, claims: $claims, ttlSeconds: $ttlSeconds, origin: $origin, tags: $tags, options: $options) { ${SESSION} } }`,
  createEmbeddings: `mutation ($projectId: String!, $input: [String!]!, $kind: String, $model: String, $dimensions: Int, $instruction: String) { createEmbeddings(projectId: $projectId, input: $input, kind: $kind, model: $model, dimensions: $dimensions, instruction: $instruction) { model dimensions vectors tokens } }`,
};

const AUTH_USER = 'uid email displayName disabled emailVerified providers createdAt lastSignInAt mfa';
export const AUTH_USER_DOCS = {
  status: `query ($projectId: String!) { projectAuth(projectId: $projectId) { projectId allowed enabled } }`,
  list: `query ($projectId: String!, $pageToken: String) { projectAuthUsers(projectId: $projectId, pageToken: $pageToken) { users { ${AUTH_USER} } nextPageToken } }`,
  create: `mutation ($projectId: String!, $email: String!, $password: String, $displayName: String, $uid: String) { createProjectAuthUser(projectId: $projectId, email: $email, password: $password, displayName: $displayName, uid: $uid) { ${AUTH_USER} } }`,
  signInToken: `mutation ($projectId: String!, $uid: String!) { createProjectAuthCustomToken(projectId: $projectId, uid: $uid) { token } }`,
  setDisabled: `mutation ($projectId: String!, $uid: String!, $disabled: Boolean!) { setProjectAuthUserDisabled(projectId: $projectId, uid: $uid, disabled: $disabled) { ${AUTH_USER} } }`,
  remove: `mutation ($projectId: String!, $uid: String!) { deleteProjectAuthUser(projectId: $projectId, uid: $uid) }`,
  update: `mutation ($projectId: String!, $uid: String!, $email: String, $password: String, $displayName: String, $emailVerified: Boolean) { updateProjectAuthUser(projectId: $projectId, uid: $uid, email: $email, password: $password, displayName: $displayName, emailVerified: $emailVerified) { ${AUTH_USER} } }`,
  byEmail: `query ($projectId: String!, $email: String!) { projectAuthUserByEmail(projectId: $projectId, email: $email) { ${AUTH_USER} } }`,
};

const STORAGE = 'projectId allowed maxBytes maxBuckets usedBytes files buckets { name createdAt removing }';
const STORED_FILE = 'key size updatedAt';

// Storage (plan 100): storage:read, storage:write, storage:delete
export const STORAGE_DOCS = {
  status: `query ($projectId: String!) { projectObjectStorage(projectId: $projectId) { ${STORAGE} } }`,
  createBucket: `mutation ($projectId: String!, $name: String!) { createProjectBucket(projectId: $projectId, name: $name) { ${STORAGE} } }`,
  start: `mutation ($projectId: String!, $bucket: String!, $key: String!, $size: Float!, $type: String!) { startProjectUpload(projectId: $projectId, bucket: $bucket, key: $key, size: $size, type: $type) { id expiresAt parts { number size url } } }`,
  finish: `mutation ($projectId: String!, $id: String!, $parts: [ObjectStorageUploadedPart!]) { finishProjectUpload(projectId: $projectId, id: $id, parts: $parts) { ${STORED_FILE} } }`,
  cancel: `mutation ($projectId: String!, $id: String!) { cancelProjectUpload(projectId: $projectId, id: $id) }`,
  list: `query ($projectId: String!, $bucket: String!, $folder: String, $first: Int, $after: String) { projectStorageFiles(projectId: $projectId, bucket: $bucket, folder: $folder, first: $first, after: $after) { folders files { ${STORED_FILE} } next } }`,
  link: `query ($projectId: String!, $bucket: String!, $key: String!, $seconds: Int, $saveAs: String, $type: String) { projectStorageLink(projectId: $projectId, bucket: $bucket, key: $key, seconds: $seconds, saveAs: $saveAs, type: $type) { url expiresAt } }`,
  links: `query ($projectId: String!, $bucket: String!, $files: [ObjectStorageLinkFor!]!, $seconds: Int) { projectStorageLinks(projectId: $projectId, bucket: $bucket, files: $files, seconds: $seconds) { url expiresAt } }`,
  remove: `mutation ($projectId: String!, $bucket: String!, $keys: [String!]!) { deleteProjectFiles(projectId: $projectId, bucket: $bucket, keys: $keys) }`,
};
