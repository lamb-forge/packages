/** The GraphQL operations this package sends (one place to keep in sync). */

const AGENT = `id name type description instructions tools isActive modelName fallbackModelName mcpLambdaId mcpLambdaName instructionVersion experiment { active versionB split startedAt } createdAt updatedAt
  embed { published identity allowedOrigins welcome suggestions showToolDetails maxMessagesPerConversation maxMessageLength allowAttachments allowFeedback maxToolCalls runTimeoutSeconds retentionDays liveAnswer sessionModels variables { name description default } publishedAt }`;
const EMBED_AGENT =
  'id name description welcome suggestions allowAttachments allowFeedback';
const SESSION = `token expiresAt agents { ${EMBED_AGENT} }`;
const SUMMARY =
  'id agentId kind title messageCount lastSeq answering lastMessageAt createdAt';
const MESSAGE =
  'id role text attachments { id name mimeType size } toolCalls { name status } feedback { rating comment } createdAt';
const EVENT = 'conversationId seq type runId data createdAt';
const USAGE_TOTALS =
  'totalTokens promptTokens completionTokens cachedTokens costAmount listCostAmount conversations requests';
const CONVERSATION_USAGE = `id agentId subject tags title kind instructionVersion messageCount models createdAt lastMessageAt usage { ${USAGE_TOTALS} }`;
const BUDGET = 'id scope subject tagKey tagValue daily monthly updatedAt';
const DELIVERY =
  'id webhookId eventId event status attempts lastStatus lastError durationMs createdAt deliveredAt nextAttemptAt payload';
const WEBHOOK = `id name url kind options targetLambda breakerOpen events agentIds includeText active secretPrefix failureCount disabledReason lastDelivery { ${DELIVERY} } createdAt updatedAt`;
const FEEDBACK_TOTALS = 'up down satisfaction';

const SKILL =
  'id projectId name title description instructions examples projectDefault knowledge version usedBy updatedAt';
const COLLECTION =
  'id name title description builtIn items usedByAgents usedBySkills updatedAt';
const ITEM = 'id collection title text label updatedAt';

export const DOCS = {
  listAgents: `query ($projectId: String!) { listProjectAgents(projectId: $projectId) { ${AGENT} } }`,
  getAgent: `query ($id: String!) { getProjectAgent(id: $id) { ${AGENT} } }`,
  createAgent: `mutation ($projectId: String!, $payload: CreateProjectAgentInput!) { createProjectAgent(projectId: $projectId, payload: $payload) { ${AGENT} } }`,
  updateAgent: `mutation ($id: String!, $payload: UpdateProjectAgentInput!) { updateProjectAgent(id: $id, payload: $payload) { ${AGENT} } }`,
  deleteAgent: `mutation ($id: String!) { deleteProjectAgent(id: $id) }`,
  updateEmbed: `mutation ($agentId: String!, $embed: AgentEmbedInput!) { updateAgentEmbed(agentId: $agentId, embed: $embed) { ${AGENT} } }`,
  createSession: `mutation ($subject: String!, $agents: [String], $claims: JSON, $ttlSeconds: Int, $origin: String, $tags: JSON, $options: AgentSessionOptionsInput) { createAgentSession(subject: $subject, agents: $agents, claims: $claims, ttlSeconds: $ttlSeconds, origin: $origin, tags: $tags, options: $options) { ${SESSION} } }`,
  exchangeSession: `mutation ($projectId: String!, $token: String!, $agents: [String]) { exchangeAgentSession(projectId: $projectId, token: $token, agents: $agents) { ${SESSION} } }`,
  anonymousSession: `mutation ($deviceId: String!, $turnstileToken: String!, $agents: [String]) { createAnonymousAgentSession(deviceId: $deviceId, turnstileToken: $turnstileToken, agents: $agents) { ${SESSION} } }`,
  sessionAgents: `query { sessionAgents { ${EMBED_AGENT} } }`,
  conversations: `query ($agent: String, $kind: String) { agentConversations(agent: $agent, kind: $kind) { ${SUMMARY} } }`,
  conversation: `query ($id: String!) { agentConversation(id: $id) { ${SUMMARY} messages { ${MESSAGE} } } }`,
  events: `query ($conversationId: String!, $afterSeq: Int) { agentConversationEvents(conversationId: $conversationId, afterSeq: $afterSeq) { ${EVENT} } }`,
  send: `mutation ($agent: String!, $conversationId: String, $text: String!, $credential: String, $attachments: [String!], $kind: String, $output: JSON) { sendAgentMessage(agent: $agent, conversationId: $conversationId, text: $text, credential: $credential, attachments: $attachments, kind: $kind, output: $output) { conversationId runId seq } }`,
  uploadAttachment: `mutation ($agent: String!, $name: String!, $mimeType: String!, $size: Int!) { createAgentAttachmentUpload(agent: $agent, name: $name, mimeType: $mimeType, size: $size) { id uploadUrl method contentType expiresAt maxBytes } }`,
  rate: `mutation ($conversationId: String!, $messageId: String!, $rating: String, $comment: String) { rateAgentMessage(conversationId: $conversationId, messageId: $messageId, rating: $rating, comment: $comment) }`,
  abort: `mutation ($conversationId: String!) { abortAgentRun(conversationId: $conversationId) }`,
  createEmbeddings: `mutation ($projectId: String!, $input: [String!]!, $kind: String, $model: String, $dimensions: Int, $instruction: String) { createEmbeddings(projectId: $projectId, input: $input, kind: $kind, model: $model, dimensions: $dimensions, instruction: $instruction) { model dimensions vectors tokens } }`,
  // usage for your own statistics: a secret key with usage:read
  usage: `query ($projectId: String!, $agentId: String, $subject: String, $days: Int, $from: String, $to: String, $tag: String, $groupByTag: String, $fillDays: Boolean) { projectAgentUsage(projectId: $projectId, agentId: $agentId, subject: $subject, days: $days, from: $from, to: $to, tag: $tag, groupByTag: $groupByTag, fillDays: $fillDays) { from to currency totals { ${USAGE_TOTALS} } days { date ${USAGE_TOTALS} } agents { agentId name modelName ${USAGE_TOTALS} } models { modelName ${USAGE_TOTALS} } subjects { subject ${USAGE_TOTALS} } tags { key value ${USAGE_TOTALS} } month { spent reserved cap } today { spent reserved cap } subjectDailyCap includedTokensPerMonth monthTokens feedback { ${FEEDBACK_TOTALS} } feedbackByAgent { agentId name ${FEEDBACK_TOTALS} } } }`,
  usageCsv: `query ($projectId: String!, $agentId: String, $subject: String, $tag: String, $days: Int, $from: String, $to: String, $groupBy: String!) { projectAgentUsageCsv(projectId: $projectId, agentId: $agentId, subject: $subject, tag: $tag, days: $days, from: $from, to: $to, groupBy: $groupBy) }`,
  conversationUsage: `query ($projectId: String!, $agentId: String, $subject: String, $tag: String, $from: String, $to: String, $limit: Int, $after: String) { projectAgentConversationUsage(projectId: $projectId, agentId: $agentId, subject: $subject, tag: $tag, from: $from, to: $to, limit: $limit, after: $after) { items { ${CONVERSATION_USAGE} } nextCursor } }`,
  // budgets (plan 67 E): reads with usage:read or budgets:manage, writes with budgets:manage
  budgets: `query ($projectId: String!) { agentBudgets(projectId: $projectId) { ${BUDGET} } }`,
  setBudget: `mutation ($projectId: String!, $budget: AgentBudgetInput!) { setAgentBudget(projectId: $projectId, budget: $budget) { ${BUDGET} } }`,
  deleteBudget: `mutation ($projectId: String!, $id: String!) { deleteAgentBudget(projectId: $projectId, id: $id) }`,
  budgetStatus: `query ($projectId: String!, $subject: String, $tags: JSON) { agentBudgetStatus(projectId: $projectId, subject: $subject, tags: $tags) { currency windows { scope target period spent reserved cap remaining } } }`,
  // webhooks (plan 67 F): webhooks:manage
  webhooks: `query ($projectId: String!) { agentWebhooks(projectId: $projectId) { ${WEBHOOK} } }`,
  createWebhook: `mutation ($projectId: String!, $webhook: AgentWebhookInput!) { createAgentWebhook(projectId: $projectId, webhook: $webhook) { secret webhook { ${WEBHOOK} } } }`,
  updateWebhook: `mutation ($projectId: String!, $id: String!, $webhook: AgentWebhookInput!) { updateAgentWebhook(projectId: $projectId, id: $id, webhook: $webhook) { ${WEBHOOK} } }`,
  rotateWebhook: `mutation ($projectId: String!, $id: String!) { rotateAgentWebhookSecret(projectId: $projectId, id: $id) { secret webhook { ${WEBHOOK} } } }`,
  deleteWebhook: `mutation ($projectId: String!, $id: String!) { deleteAgentWebhook(projectId: $projectId, id: $id) }`,
  testWebhook: `mutation ($projectId: String!, $id: String!) { testAgentWebhook(projectId: $projectId, id: $id) { ${DELIVERY} } }`,
  webhookDeliveries: `query ($projectId: String!, $webhookId: String, $limit: Int, $after: String) { agentWebhookDeliveries(projectId: $projectId, webhookId: $webhookId, limit: $limit, after: $after) { items { ${DELIVERY} } nextCursor } }`,
  redeliverWebhook: `mutation ($projectId: String!, $deliveryId: String!) { redeliverAgentWebhook(projectId: $projectId, deliveryId: $deliveryId) { ${DELIVERY} } }`,
  // instruction versions and A/B experiments (plan 67 B): agents:manage
  instructionVersions: `query ($agentId: String!) { projectAgentInstructionVersions(agentId: $agentId) { version instructions note createdBy createdAt current } }`,
  restoreInstructions: `mutation ($agentId: String!, $version: Int!, $note: String) { restoreProjectAgentInstructions(agentId: $agentId, version: $version, note: $note) { ${AGENT} } }`,
  setExperiment: `mutation ($agentId: String!, $active: Boolean!, $versionB: Int, $split: Int) { setProjectAgentExperiment(agentId: $agentId, active: $active, versionB: $versionB, split: $split) { ${AGENT} } }`,
  experiment: `query ($agentId: String!, $days: Int) { projectAgentExperiment(agentId: $agentId, days: $days) { active versionA versionB split startedAt arms { version conversations answers totalTokens costAmount listCostAmount costPerAnswer feedback { ${FEEDBACK_TOTALS} } } } }`,
  liveEvents: `subscription ($conversationId: String!) { agentEvents(conversationId: $conversationId) { ${EVENT} } }`,
  // skills and knowledge (plan 52 S3): a secret key with skills:manage / knowledge:manage
  skills: `query ($projectId: String!) { projectSkills(projectId: $projectId) { ${SKILL} } }`,
  skill: `query ($id: String!) { projectSkill(id: $id) { ${SKILL} } }`,
  skillVersions: `query ($id: String!) { projectSkillVersions(id: $id) { id skillId name title description instructions examples projectDefault knowledge version createdAt } }`,
  createSkill: `mutation ($projectId: String!, $skill: SkillInput!) { createProjectSkill(projectId: $projectId, skill: $skill) { ${SKILL} } }`,
  updateSkill: `mutation ($id: String!, $skill: SkillInput!) { updateProjectSkill(id: $id, skill: $skill) { ${SKILL} } }`,
  restoreSkill: `mutation ($id: String!, $version: Int!) { restoreProjectSkillVersion(id: $id, version: $version) { ${SKILL} } }`,
  deleteSkill: `mutation ($id: String!) { deleteProjectSkill(id: $id) }`,
  setAgentSkills: `mutation ($agentId: String!, $skills: [AgentSkillInput!]!, $useProjectSkills: Boolean) { setAgentSkills(agentId: $agentId, skills: $skills, useProjectSkills: $useProjectSkills) }`,
  collections: `query ($projectId: String!) { knowledgeCollections(projectId: $projectId) { ${COLLECTION} } }`,
  createCollection: `mutation ($projectId: String!, $collection: KnowledgeCollectionInput!) { createKnowledgeCollection(projectId: $projectId, collection: $collection) { ${COLLECTION} } }`,
  updateCollection: `mutation ($projectId: String!, $name: String!, $collection: KnowledgeCollectionInput!) { updateKnowledgeCollection(projectId: $projectId, name: $name, collection: $collection) }`,
  deleteCollection: `mutation ($projectId: String!, $name: String!) { deleteKnowledgeCollection(projectId: $projectId, name: $name) }`,
  items: `query ($projectId: String!, $collection: String!) { knowledgeItems(projectId: $projectId, collection: $collection) { ${ITEM} } }`,
  addItems: `mutation ($projectId: String!, $collection: String!, $items: [KnowledgeItemInput!]!) { addKnowledgeItems(projectId: $projectId, collection: $collection, items: $items) }`,
  syncItems: `mutation ($projectId: String!, $collection: String!, $items: [KnowledgeItemInput!]!, $prune: Boolean) { syncKnowledgeItems(projectId: $projectId, collection: $collection, items: $items, prune: $prune) { added updated removed unchanged } }`,
  updateItem: `mutation ($projectId: String!, $id: String!, $item: KnowledgeItemInput!) { updateKnowledgeItem(projectId: $projectId, id: $id, item: $item) }`,
  deleteItem: `mutation ($projectId: String!, $id: String!) { deleteKnowledgeItem(projectId: $projectId, id: $id) }`,
  search: `query ($projectId: String!, $query: String!, $collections: [String!]!, $limit: Int) { searchKnowledge(projectId: $projectId, query: $query, collections: $collections, limit: $limit) { id collection title text score } }`,
  setAgentKnowledge: `mutation ($agentId: String!, $collections: [String!]!) { setAgentKnowledge(agentId: $agentId, collections: $collections) }`,
};
