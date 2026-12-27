import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { firstValueFrom, lastValueFrom, toArray } from 'rxjs';

import { AgentClient, LambforgeError } from '../src';
import { attachmentBytes } from '../src/attachments';
import {
  ACCEPTED_ATTACHMENT_TYPES,
  attachmentsProblem,
  attachmentTypeFromName,
} from '../src';
import { errorFromGraphQL } from '../src/errors';
import { fakeFetch, op } from './helpers';

const session = { token: 't1', expiresAt: new Date(Date.now() + 3_600_000).toISOString(), agents: [] };

/** GraphQL answered by `answer`; PUTs to the signed URL recorded. */
function harness(answer: (c: { query: string; variables: Record<string, unknown> }) => unknown) {
  const gql = fakeFetch((c) => ({ data: answer(c) }) as never);
  const puts: { url: string; headers: Record<string, string>; body: unknown }[] = [];
  let putStatus = 200;
  const fetch = (url: string, init: { method: string; headers: Record<string, string>; body: unknown }) => {
    if (init.method === 'PUT') {
      puts.push({ url, headers: init.headers, body: init.body });
      return Promise.resolve({ status: putStatus, json: async () => ({}) });
    }
    return gql.fetch(url, init as never);
  };
  return {
    fetch,
    calls: gql.calls,
    puts,
    failPuts: (status: number) => (putStatus = status),
  };
}

const RUN = [
  { conversationId: 'c1', seq: 1, type: 'message', runId: 'r1', data: { id: 'm1', role: 'user', text: 'x' } },
  { conversationId: 'c1', seq: 2, type: 'run-started', runId: 'r1', data: {} },
  { conversationId: 'c1', seq: 3, type: 'done', runId: 'r1', data: {} },
];
const eventsAfter = (after: unknown) => RUN.filter((e) => e.seq > Number(after ?? 0));

let n = 0;
const slot = (mimeType: string) => ({
  id: `f${++n}`,
  uploadUrl: `https://storage.example/put/${n}`,
  method: 'PUT',
  contentType: mimeType,
  expiresAt: new Date().toISOString(),
  maxBytes: 5_000_000,
});

describe('attachments (feature chat-attachments)', () => {
  it('turns every kind of data into bytes with a size', () => {
    assert.equal(attachmentBytes(Buffer.from('hello')).size, 5);
    assert.equal(attachmentBytes(new Uint8Array([1, 2, 3]).buffer).size, 3);
    const fromBase64 = attachmentBytes(Buffer.from('hello').toString('base64'));
    assert.equal(fromBase64.size, 5);
    const dataUrl = attachmentBytes('data:image/png;base64,' + Buffer.from('png').toString('base64'));
    assert.equal(dataUrl.type, 'image/png');
    assert.equal(attachmentBytes(new Blob(['abc'], { type: 'text/plain' })).type, 'text/plain');
    assert.throws(() => attachmentBytes(42 as never), LambforgeError);
  });

  it('send uploads the files in order, PUTs them to storage, then sends their ids', async () => {
    const h = harness((c) => {
      if (op(c.query) === 'createAgentAttachmentUpload') {
        return { createAgentAttachmentUpload: slot(String(c.variables.mimeType)) };
      }
      if (op(c.query) === 'sendAgentMessage') {
        return { sendAgentMessage: { conversationId: 'c1', runId: 'r1', seq: 2 } };
      }
      if (op(c.query) === 'agentConversationEvents') {
        return { agentConversationEvents: eventsAfter(c.variables.afterSeq) };
      }
      return {};
    });
    const client = new AgentClient({
      getToken: () => session,
      fetch: h.fetch as never,
      WebSocket: false,
      pollIntervalMs: 5,
    });
    const events = await lastValueFrom(
      client
        .agent('READER')
        .conversation()
        .send('read the receipt', {
          attachments: [
            { name: 'r.jpg', mimeType: 'image/jpeg', data: Buffer.from('jpeg') },
            { name: 'n.csv', data: new Blob(['a,b'], { type: 'text/csv' }) },
          ],
        })
        .pipe(toArray()),
    );
    assert.equal(events.at(-1)?.type, 'done');
    const uploads = h.calls.filter((c) => op(c.query) === 'createAgentAttachmentUpload');
    assert.deepEqual(
      uploads.map((u) => u.variables),
      [
        { agent: 'READER', name: 'r.jpg', mimeType: 'image/jpeg', size: 4 },
        { agent: 'READER', name: 'n.csv', mimeType: 'text/csv', size: 3 },
      ],
    );
    assert.equal(h.puts.length, 2);
    assert.equal(h.puts[0].headers['Content-Type'], 'image/jpeg');
    const sent = h.calls.find((c) => op(c.query) === 'sendAgentMessage');
    assert.deepEqual(sent?.variables.attachments, uploads.map((_, i) => `f${n - 1 + i}`));
    assert.equal(sent?.variables.text, 'read the receipt');
  });

  it('takes a recording as the browser names it, with its limit (audio agents)', () => {
    const recorded = new Blob(['x'], { type: 'audio/webm;codecs=opus' });
    assert.equal(attachmentBytes(recorded).type, 'audio/webm');
    assert.equal(attachmentTypeFromName('call.m4a'), 'audio/mp4');
    const sound = (size: number) => [{ name: 'a', type: 'audio/webm;codecs=opus', size }];
    assert.equal(attachmentsProblem(sound(15 * 1024 * 1024)), null);
    assert.equal(attachmentsProblem(sound(15 * 1024 * 1024 + 1)), 'attachment-too-large');
    // a chat's file picker does not offer sound
    assert.equal(ACCEPTED_ATTACHMENT_TYPES.some((t) => t.startsWith('audio/')), false);
  });

  it('a message without files sends no attachments variable', async () => {
    const h = harness((c) =>
      op(c.query) === 'sendAgentMessage'
        ? { sendAgentMessage: { conversationId: 'c1', runId: 'r1', seq: 2 } }
        : { agentConversationEvents: eventsAfter(c.variables.afterSeq) },
    );
    const client = new AgentClient({ getToken: () => session, fetch: h.fetch as never, WebSocket: false, pollIntervalMs: 5 });
    await lastValueFrom(client.agent('A').conversation().send('hi'));
    const sent = h.calls.find((c) => op(c.query) === 'sendAgentMessage');
    assert.equal('attachments' in (sent?.variables ?? {}), false);
  });

  it('a refused PUT fails the send before any message is stored', async () => {
    const h = harness((c) =>
      op(c.query) === 'createAgentAttachmentUpload'
        ? { createAgentAttachmentUpload: slot('image/png') }
        : { sendAgentMessage: { conversationId: 'c1', runId: 'r1', seq: 2 } },
    );
    h.failPuts(403);
    const client = new AgentClient({ getToken: () => session, fetch: h.fetch as never, WebSocket: false });
    await assert.rejects(
      firstValueFrom(
        client.agent('A').conversation().send('x', {
          attachments: [{ name: 'p.png', mimeType: 'image/png', data: Buffer.from('p') }],
        }),
      ),
      /Uploading p.png failed \(403\)/,
    );
    assert.equal(h.calls.some((c) => op(c.query) === 'sendAgentMessage'), false);
  });

  it('a file without a type is refused locally', async () => {
    const h = harness(() => ({}));
    const client = new AgentClient({ getToken: () => session, fetch: h.fetch as never, WebSocket: false });
    await assert.rejects(
      firstValueFrom(client.uploadAttachment('A', { name: 'x', data: Buffer.from('x') })),
      /give its mimeType/,
    );
    assert.equal(h.calls.length, 0);
  });

  it('server attachment refusals keep their codes', () => {
    assert.equal(
      errorFromGraphQL([{ message: 'attachments-unsupported: z-ai/glm-4.6 does not read images' }]).code,
      'attachments-unsupported',
    );
    assert.equal(errorFromGraphQL([{ message: 'attachments-off: this agent does not take files' }]).code, 'attachments-off');
    assert.equal(errorFromGraphQL([{ message: 'attachment-too-large: r.png is 6 MB' }]).code, 'attachment-too-large');
  });
});

describe('attachment type + pre-checks', () => {
  it('infers the type browsers leave empty from the name', () => {
    assert.equal(attachmentTypeFromName('notes.MD'), 'text/markdown');
    assert.equal(attachmentTypeFromName('a.yml'), 'application/yaml');
    assert.equal(attachmentTypeFromName('photo.JPG'), 'image/jpeg');
    assert.equal(attachmentTypeFromName('setup.exe'), undefined);
  });

  it('refuses what the API would refuse, before uploading', () => {
    const MB = 1024 * 1024;
    assert.equal(attachmentsProblem([{ name: 'r.png', size: MB, type: 'image/png' }]), null);
    assert.equal(attachmentsProblem([{ name: 'n.md', size: 10 }]), null);
    assert.equal(attachmentsProblem([{ name: 'a.exe', size: 10 }]), 'attachment-invalid');
    assert.equal(
      attachmentsProblem([{ name: 'big.jpg', size: 6 * MB, type: 'image/jpeg' }]),
      'attachment-too-large',
    );
    assert.equal(
      attachmentsProblem(Array.from({ length: 6 }, (_, i) => ({ name: `${i}.txt`, size: 1 }))),
      'attachment-limit',
    );
    assert.equal(
      attachmentsProblem([
        { name: 'a.pdf', size: 9 * MB },
        { name: 'b.pdf', size: 9 * MB },
      ]),
      'attachment-limit',
    );
  });
});
