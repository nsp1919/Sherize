import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('./src/pages/Auth.jsx', import.meta.url), 'utf8');
const handler = source.slice(source.indexOf('  const handleAuth ='), source.indexOf('\n  return ('));
assert.ok(handler.includes('catch (err)'), 'Use the actual authentication handler');

for (const mode of ['login', 'signup']) {
  for (const code of [
    'auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found',
    'auth/invalid-email', 'auth/too-many-requests', 'auth/network-request-failed',
    'auth/user-disabled', 'auth/email-already-in-use', 'auth/weak-password',
    'auth/unexpected', undefined,
  ]) {
    let message;
    let loading;
    const fail = async () => { throw { code, message: 'Firebase: internal error details' }; };
    const handleAuth = runInNewContext(`${handler}\nhandleAuth`, {
      mode, email: 'fixture@example.invalid', password: 'Synthetic-only1!', auth: {},
      passwordError: () => null,
      setError: value => { message = value; },
      setLoading: value => { loading = value; },
      signInWithEmailAndPassword: fail, createUserWithEmailAndPassword: fail,
      navigate: () => assert.fail('A failed login must not navigate'),
    });
    await handleAuth({ preventDefault() {} });
    assert.equal(loading, false);
    assert.ok(message);
    assert.doesNotMatch(message, /Firebase|auth\/|internal error/);
    if (['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found'].includes(code)) {
      assert.equal(message, 'Invalid email or password.');
    }
  }
}
console.log('PASS: login/signup errors use friendly messages, credential failures share one message, raw Firebase details stay hidden, loading resets');