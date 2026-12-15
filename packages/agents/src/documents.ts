/** The GraphQL operations this package sends (one place to keep in sync). */

const AGENT = `id name type description instructions tools isActive modelName mcpLambdaId mcpLambdaName createdAt updatedAt
  embed { published identity allowedOrigins welcome suggestions showToolDetails maxMessagesPerConversation maxMessageLength allowAttachments allowFeedback maxToolCalls runTimeoutSeconds retentionDays publishedAt }`;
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
  createSession: `mutation ($subject: String!, $agents: [String], $claims: JSON, $ttlSeconds: Int, $origin: String) { createAgentSession(subject: $subject, agents: $agents, claims: $claims, ttlSeconds: $ttlSeconds, origin: $origin) { ${SESSION} } }`,
  exchangeSession: `mutation ($projectId: String!, $token: String!, $agents: [String]) { exchangeAgentSession(projectId: $projectId, token: $token, agents: $agents) { ${SESSION} } }`,
  anonymousSession: `mutation ($deviceId: String!, $turnstileToken: String!, $agents: [String]) { createAnonymousAgentSession(deviceId: $deviceId, turnstileToken: $turnstileToken, agents: $agents) { ${SESSION} } }`,
  sessionAgents: `query { sessionAgents { ${EMBED_AGENT} } }`,
  conversations: `query ($agent: String, $kind: String) { agentConversations(agent: $agent, kind: $kind) { ${SUMMARY} } }`,
  conversation: `query ($id: String!) { agentConversation(id: $id) { ${SUMMARY} messages { ${MESSAGE} } } }`,
  events: `query ($conversationId: String!, $afterSeq: Int) { agentConversationEvents(conversationId: $conversationId, afterSeq: $afterSeq) { ${EVENT} } }`,
  send: `mutation ($agent: String!, $conversationId: String, $text: String!, $credential: String, $attachments: [String!], $kind: String) { sendAgentMessage(agent: $agent, conversationId: $conversationId, text: $text, credential: $credential, attachments: $attachments, kind: $kind) { conversationId runId seq } }`,
  uploadAttachment: `mutation ($agent: String!, $name: String!, $mimeType: String!, $size: Int!) { createAgentAttachmentUpload(agent: $agent, name: $name, mimeType: $mimeType, size: $size) { id uploadUrl method contentType expiresAt maxBytes } }`,
  rate: `mutation ($conversationId: String!, $messageId: String!, $rating: String, $comment: String) { rateAgentMessage(conversationId: $conversationId, messageId: $messageId, rating: $rating, comment: $comment) }`,
  abort: `mutation ($conversationId: String!) { abortAgentRun(conversationId: $conversationId) }`,
  createEmbeddings: `mutation ($projectId: String!, $input: [String!]!, $kind: String, $model: String, $dimensions: Int, $instruction: String) { createEmbeddings(projectId: $projectId, input: $input, kind: $kind, model: $model, dimensions: $dimensions, instruction: $instruction) { model dimensions vectors tokens } }`,
  // usage for your own statistics: a secret key with usage:read
  usage: `query ($projectId: String!, $agentId: String, $subject: String, $days: Int, $from: String, $to: String) { projectAgentUsage(projectId: $projectId, agentId: $agentId, subject: $subject, days: $days, from: $from, to: $to) { from to currency totals { ${USAGE_TOTALS} } days { date ${USAGE_TOTALS} } agents { agentId ${USAGE_TOTALS} } models { modelName ${USAGE_TOTALS} } subjects { subject ${USAGE_TOTALS} } month { spent reserved cap } today { spent reserved cap } subjectDailyCap includedTokensPerMonth monthTokens feedback { up down satisfaction } feedbackByAgent { agentId up down satisfaction } } }`,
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
