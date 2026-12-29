import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lastValueFrom } from 'rxjs';

import { Lambforge, LambforgeError } from '../src';
import * as authSubpath from '../src/auth';
import { AuthUsersApi, authProblemOf } from '../src/auth-users';
import { AUTH_USER_DOCS } from '../src/documents';
import { fakeFetch, op, work } from './helpers';

const lfWith = (answer: Parameters<typeof fakeFetch>[0] = () => undefined) => {
  const { fetch, calls } = fakeFetch(answer);
  return { lf: new Lambforge({ apiKey: 'lfk_secret_never_printed', fetch }), calls };
};
const data = (field: string, value: unknown) => ({ data: { [field]: value } });

describe('lf.auth - Lambforge Auth people (scope auth:users)', () => {
  it('lives in the main entry; @lambforge/sdk/auth stays free of the client', () => {
    assert.equal(new Lambforge({ apiKey: 'lfk_x', fetch: fakeFetch(() => undefined).fetch }).auth.constructor, AuthUsersApi);
    assert.equal((authSubpath as Record<string, unknown>).AuthUsersApi, undefined);
  });

  it('wire operations', () => {
    assert.deepEqual(Object.values(AUTH_USER_DOCS).map(op), [
      'projectAuth', 'projectAuthUsers', 'createProjectAuthUser',
      'createProjectAuthCustomToken', 'setProjectAuthUserDisabled', 'deleteProjectAuthUser',
      'updateProjectAuthUser', 'projectAuthUserByEmail',
    ]);
    for (const q of Object.values(AUTH_USER_DOCS)) assert.match(q, /\(\$projectId: String!/);
  });

  it('createUser sends the project of the key', async () => {
    const { lf, calls } = lfWith(() => data('createProjectAuthUser', { uid: 'u1' }));
    const user = await lastValueFrom(lf.auth.createUser({ email: 'a@b.co', password: 'longenough', displayName: 'A' }));
    assert.equal(user.uid, 'u1');
    const [call] = work(calls);
    assert.deepEqual(call.variables, { projectId: 'p1', email: 'a@b.co', password: 'longenough', displayName: 'A' });
  });

  it('createUser without a password sends none', async () => {
    const { lf, calls } = lfWith(() => data('createProjectAuthUser', { uid: 'u1' }));
    await lastValueFrom(lf.auth.createUser({ email: 'a@b.co' }));
    assert.deepEqual(work(calls)[0].variables, { projectId: 'p1', email: 'a@b.co' });
  });

  it('signInToken: one sign-in for a person; bad uids are refused before any call', async () => {
    const { lf, calls } = lfWith(() => data('createProjectAuthCustomToken', { token: 't' }));
    assert.equal(await lastValueFrom(lf.auth.signInToken('student_1')), 't');
    assert.deepEqual(work(calls)[0].variables, { projectId: 'p1', uid: 'student_1' });
    const before = calls.length;
    await assert.rejects(lastValueFrom(lf.auth.signInToken('../x')), (e: LambforgeError) => e.code === 'bad-request');
    await assert.rejects(lastValueFrom(lf.auth.createUser({ email: '', password: '' })), (e: LambforgeError) => e.code === 'bad-request');
    assert.equal(calls.length, before);
  });

  it('updateUser / setPassword / getUserByEmail', async () => {
    const { lf, calls } = lfWith((q) =>
      /projectAuthUserByEmail/.test(q.query) ? data('projectAuthUserByEmail', null) : data('updateProjectAuthUser', { uid: 'u1' }),
    );
    await lastValueFrom(lf.auth.setPassword('u1', 'newpassword'));
    await lastValueFrom(lf.auth.updateUser('u1', { displayName: null, emailVerified: true }));
    assert.equal(await lastValueFrom(lf.auth.getUserByEmail('x@y.co')), null);
    const [pw, name, byEmail] = work(calls);
    assert.deepEqual(pw.variables, { projectId: 'p1', uid: 'u1', password: 'newpassword' });
    assert.deepEqual(name.variables, { projectId: 'p1', uid: 'u1', emailVerified: true, displayName: '' });
    assert.deepEqual(byEmail.variables, { projectId: 'p1', email: 'x@y.co' });
    await assert.rejects(lastValueFrom(lf.auth.updateUser('u1', {})), /nothing to change/);
  });

  it('a refusal carries its problem', async () => {
    const { lf } = lfWith(() => ({ errors: [{ message: 'auth-user-exists' }] }));
    const error = await lastValueFrom(lf.auth.createUser({ email: 'a@b.co', password: 'longenough' })).catch((e) => e);
    assert.ok(error instanceof LambforgeError);
    assert.equal((error as { problem?: string }).problem, 'user-exists');
    assert.equal(authProblemOf(error), 'user-exists');
    assert.equal(authProblemOf(new Error('lambforge-auth-off')), 'auth-off');
    assert.equal(authProblemOf(new Error('boom')), null);
  });
});
