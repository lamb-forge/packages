import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lastValueFrom } from 'rxjs';

import { Lambforge, LambforgeError } from '../src';
import { AuthUsersApi as FromAuthSubpath } from '../src/auth';
import { AUTH_USER_DOCS } from '../src/documents';
import { fakeFetch, op, work } from './helpers';

const lfWith = (answer: Parameters<typeof fakeFetch>[0] = () => undefined) => {
  const { fetch, calls } = fakeFetch(answer);
  return { lf: new Lambforge({ apiKey: 'lfk_secret_never_printed', fetch }), calls };
};
const data = (field: string, value: unknown) => ({ data: { [field]: value } });

describe('lf.auth - Lambforge Auth people (scope auth:users)', () => {
  it('is the same class from the main entry and @lambforge/sdk/auth', () => {
    assert.equal(new Lambforge({ apiKey: 'lfk_x', fetch: fakeFetch(() => undefined).fetch }).auth.constructor, FromAuthSubpath);
  });

  it('wire operations', () => {
    assert.deepEqual(Object.values(AUTH_USER_DOCS).map(op), [
      'projectAuth', 'projectAuthUsers', 'createProjectAuthUser',
      'createProjectAuthCustomToken', 'setProjectAuthUserDisabled', 'deleteProjectAuthUser',
    ]);
    for (const q of Object.values(AUTH_USER_DOCS)) assert.match(q, /\(\$projectId: String!/);
  });

  it('createUser sends the key project, never a tenant', async () => {
    const { lf, calls } = lfWith(() => data('createProjectAuthUser', { uid: 'u1' }));
    const user = await lastValueFrom(lf.auth.createUser({ email: 'a@b.co', password: 'longenough', displayName: 'A' }));
    assert.equal(user.uid, 'u1');
    const [call] = work(calls);
    assert.deepEqual(call.variables, { projectId: 'p1', email: 'a@b.co', password: 'longenough', displayName: 'A' });
    assert.doesNotMatch(call.query, /tenant/i);
  });

  it('customToken passes claims; bad uids are refused before any call', async () => {
    const { lf, calls } = lfWith(() => data('createProjectAuthCustomToken', { token: 't', tenantId: 'mathira-awjsb' }));
    assert.deepEqual(await lastValueFrom(lf.auth.customToken('student_1', { role: 'student' })), { token: 't', tenantId: 'mathira-awjsb' });
    assert.deepEqual(work(calls)[0].variables, { projectId: 'p1', uid: 'student_1', claims: { role: 'student' } });
    const before = calls.length;
    await assert.rejects(lastValueFrom(lf.auth.customToken('../x')), (e: LambforgeError) => e.code === 'bad-request');
    await assert.rejects(lastValueFrom(lf.auth.createUser({ email: '', password: '' })), (e: LambforgeError) => e.code === 'bad-request');
    assert.equal(calls.length, before);
  });
});
