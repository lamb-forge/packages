/** The GraphQL operations this package sends (one place to keep in sync). */

const AGENT = `id name type description instructions tools isActive modelName mcpLambdaId mcpLambdaName createdAt updatedAt
  embed { published identity allowedOrigins welcome suggestions showToolDetails maxMessagesPerConversation maxMessageLength allowAttachments retentionDays publishedAt }`;
const EMBED_AGENT = 'id name description welcome suggestions allowAttachments';
const SESSION = `token expiresAt agents { ${EMBED_AGENT} }`;
const SUMMARY =
  'id agentId title messageCount lastSeq answering lastMessageAt createdAt';
const MESSAGE =
  'id role text attachments { id name mimeType size } toolCalls { name status } createdAt';
const EVENT = 'conversationId seq type runId data createdAt';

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
  conversations: `query ($agent: String) { agentConversations(agent: $agent) { ${SUMMARY} } }`,
  conversation: `query ($id: String!) { agentConversation(id: $id) { ${SUMMARY} messages { ${MESSAGE} } } }`,
  events: `query ($conversationId: String!, $afterSeq: Int) { agentConversationEvents(conversationId: $conversationId, afterSeq: $afterSeq) { ${EVENT} } }`,
  send: `mutation ($agent: String!, $conversationId: String, $text: String!, $credential: String, $attachments: [String!]) { sendAgentMessage(agent: $agent, conversationId: $conversationId, text: $text, credential: $credential, attachments: $attachments) { conversationId runId seq } }`,
  uploadAttachment: `mutation ($agent: String!, $name: String!, $mimeType: String!, $size: Int!) { createAgentAttachmentUpload(agent: $agent, name: $name, mimeType: $mimeType, size: $size) { id uploadUrl method contentType expiresAt maxBytes } }`,
  abort: `mutation ($conversationId: String!) { abortAgentRun(conversationId: $conversationId) }`,
  liveEvents: `subscription ($conversationId: String!) { agentEvents(conversationId: $conversationId) { ${EVENT} } }`,
};
