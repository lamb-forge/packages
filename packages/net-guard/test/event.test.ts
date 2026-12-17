import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createThrottle, ssrfEventOf, throttleKeyOf, userIdFromHeader } from '../src';

describe('ssrf-blocked event', () => {
  it('names who and where, never the path or query', () => {
    const at = new Date('2026-12-17T10:00:00Z');
    const e = ssrfEventOf({
      service: 'sandbox',
      tool: 'httpGet',
      url: new URL('http://[::ffff:a9fe:a9fe]/latest/user-data?x=secret'),
      projectId: '6B204B5123EC1E7488E8AB0A',
      userId: userIdFromHeader(JSON.stringify({ user_id: 'u1', type: 'USER' })),
      clientIp: '203.0.113.9',
      country: 'BG',
      via: 'mcp',
      at,
    });
    assert.deepEqual(e, {
      kind: 'ssrf-blocked',
      service: 'sandbox',
      where: 'httpGet ::ffff:a9fe:a9fe',
      outcome: 'refused',
      userId: 'u1',
      projectId: '6b204b5123ec1e7488e8ab0a',
      clientIp: '203.0.113.9',
      country: 'BG',
      via: 'mcp',
      at,
    });
    assert.doesNotMatch(JSON.stringify(e), /user-data|secret/);
  });

  it('a bad project id or user header is dropped, not thrown', () => {
    const e = ssrfEventOf({
      service: 'sandbox',
      tool: 'httpRequest',
      url: 'http://10.0.0.1/',
      projectId: 'x',
      userId: userIdFromHeader('{not json'),
    });
    assert.equal(e.projectId, null);
    assert.equal(e.userId, null);
    assert.equal(e.where, 'httpRequest 10.0.0.1');
  });

  it('a string URL, a bare host and a broken URL', () => {
    assert.equal(ssrfEventOf({ service: 's', tool: 't', url: 'http://Metadata.Google.Internal/computeMetadata/v1/' }).where, 't metadata.google.internal');
    assert.equal(ssrfEventOf({ service: 's', tool: 't', host: '[::1]' }).where, 't ::1');
    assert.equal(ssrfEventOf({ service: 's', tool: 't', url: 'nope' }).where, 't ?');
  });

  it('a custom project id pattern', () => {
    const e = ssrfEventOf({ service: 's', tool: 't', host: 'h', projectId: 'proj_42', projectIdPattern: /^proj_\d+$/ });
    assert.equal(e.projectId, 'proj_42');
  });

  it('long fields are cut', () => {
    const e = ssrfEventOf({ service: 's', tool: 't', host: 'a'.repeat(300), userAgent: 'u'.repeat(500) });
    assert.ok(e.where.length <= 120);
    assert.equal(e.userAgent?.length, 200);
  });
});

describe('throttle', () => {
  it('one event per caller + host a minute', () => {
    const t = createThrottle();
    assert.equal(t.shouldRecord('k', 1_000), true);
    assert.equal(t.shouldRecord('k', 30_000), false);
    assert.equal(t.shouldRecord('k', 62_000), true);
    assert.equal(t.shouldRecord('other', 62_000), true);
  });

  it('memory stays bounded', () => {
    const t = createThrottle(60_000, 3);
    ['a', 'b', 'c'].forEach((k) => t.shouldRecord(k, 1));
    t.shouldRecord('d', 2); // starts over
    assert.equal(t.shouldRecord('a', 3), true);
  });

  it('throttleKeyOf: user, else client IP, + where', () => {
    assert.equal(throttleKeyOf({ userId: 'u1', clientIp: '1.2.3.4', where: 'httpGet h' }), 'u1|httpGet h');
    assert.equal(throttleKeyOf({ userId: null, clientIp: '1.2.3.4', where: 'httpGet h' }), '1.2.3.4|httpGet h');
    assert.equal(throttleKeyOf({ userId: null, where: 'w' }), '?|w');
  });
});
