// Confirming the email of new accounts, encrypted customer messages, password length and frame protection.
// Runs the real server against a disposable MySQL database, a fake mail server and a fake Google. See security.test.mjs for the settings.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import mysql from 'mysql2/promise';
import { mails, mailTo, startFakeMail } from './fake-mail.mjs';

const { TEST_DB_HOST = '127.0.0.1', TEST_DB_PORT, TEST_DB_NAME, TEST_DB_USER, TEST_DB_PASSWORD } = process.env;
if (!TEST_DB_PORT || !TEST_DB_NAME) throw new Error('Set TEST_DB_PORT, TEST_DB_NAME, TEST_DB_USER and TEST_DB_PASSWORD');

const PASSWORD = 'test-password-1';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'novel-social-privacy-'));
const newEmail = (prefix = 'u') => `${prefix}${crypto.randomBytes(5).toString('hex')}@example.test`;
const googleEmail = newEmail('google');
const children = [];
let db, smtp, port = 8214, base, bare;

async function startServer(extra = {}) {
  const url = `http://localhost:${port++}`;
  const child = spawn(process.execPath, ['--import', './tests/mock-providers.mjs', 'server.js'], {
    env: {
      ...process.env,
      ENV_FILE: path.join(tmp, 'none.env'),
      PORT: new URL(url).port, APP_BASE_URL: url,
      DB_HOST: TEST_DB_HOST, DB_PORT: TEST_DB_PORT, DB_NAME: TEST_DB_NAME, DB_USER: TEST_DB_USER, DB_PASSWORD: TEST_DB_PASSWORD,
      JWT_SECRET: 'test-jwt-secret', TOKEN_ENCRYPTION_KEY: 'test-encryption-key', ADMIN_EMAILS: '', INBOX_ENCRYPTION: '',
      ENABLE_BACKGROUND_SCHEDULER: 'false', GEMINI_API_KEY: '', SMTP_HOST: '',
      GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 'g', MOCK_GOOGLE_EMAIL: googleEmail,
      ...extra,
    },
  });
  children.push(child);
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d));
  for (let i = 0; ; i++) {
    const health = await fetch(`${url}/api/health`).then((r) => r.json()).catch(() => null);
    if (health?.database === 'mysql') return { url, child };
    if (i > 60) throw new Error(`Server did not start: ${stderr}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function call(method, url, { on = base, token, body } = {}) {
  const res = await fetch(on + url, {
    method, redirect: 'manual',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, json: text.startsWith('{') ? JSON.parse(text) : null };
}
const register = (email, password = PASSWORD, on = base) => call('POST', '/api/auth/register', { on, body: { email, password } });
const login = (email, password = PASSWORD) => call('POST', '/api/auth/login', { body: { email, password } });
const verify = (token, password = PASSWORD) => call('POST', '/api/auth/verify', { body: { token, password } });
const tokenIn = (text) => /#(?:verify|reset)=([\w-]+)/.exec(text)?.[1];
/** Asks again until the answer is right: stored messages are converted just after the start. */
async function eventually(read, check) {
  for (let i = 0; ; i++) {
    const value = await read();
    if (check(value) || i > 40) return value;
    await new Promise((r) => setTimeout(r, 100));
  }
}

before(async () => {
  smtp = await startFakeMail();
  bare = (await startServer()).url;
  base = (await startServer({ SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.address().port), SMTP_FROM: 'app@example.test' })).url;
  db = await mysql.createConnection({ host: TEST_DB_HOST, port: TEST_DB_PORT, database: TEST_DB_NAME, user: TEST_DB_USER, password: TEST_DB_PASSWORD, allowPublicKeyRetrieval: true });
  await register(newEmail(), PASSWORD, bare); // the first account of an empty database becomes admin
});
after(async () => {
  children.forEach((c) => c.kill());
  smtp?.close();
  await db?.end();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('a new account works only after its email is confirmed with the password', async () => {
  const email = newEmail();
  const signUp = await register(email);
  assert.deepEqual([signUp.status, signUp.json.code, signUp.json.token], [403, 'auth/verify-email', undefined]);
  const first = tokenIn(await mailTo(email));

  assert.equal((await login(email)).json.code, 'auth/verify-email', 'signing in sends a new link');
  const second = tokenIn(await mailTo(email, 1));
  assert.equal((await login(email, 'wrong-password')).json.code, 'auth/invalid-credential');
  assert.equal((await verify(first)).json.code, 'auth/verify-invalid', 'the new link replaces the old one');
  assert.equal((await verify(second, 'wrong-password')).status, 401, 'the link alone is not enough');

  const done = await verify(second);
  assert.equal(done.status, 200);
  assert.equal((await call('GET', '/api/auth/me', { token: done.json.token })).status, 200);
  assert.equal((await verify(second)).json.code, 'auth/verify-invalid');
  assert.equal((await login(email)).status, 200);
  assert.equal((await register(email)).json.code, 'auth/email-already-in-use');
});

test('someone else cannot hold an address by signing up with it first', async () => {
  const email = newEmail();
  await register(email, 'stranger-password');
  const strangersLink = tokenIn(await mailTo(email));
  // The owner signs up later
  assert.equal((await register(email, 'owner-password')).json.code, 'auth/verify-email');
  assert.equal((await verify(strangersLink, 'stranger-password')).json.code, 'auth/verify-invalid');
  const link = tokenIn(await mailTo(email, 1));
  assert.equal((await verify(link, 'stranger-password')).status, 401);
  assert.equal((await verify(link, 'owner-password')).status, 200);
  assert.equal((await login(email, 'stranger-password')).status, 401);
});

test('Google sign-in takes over an unconfirmed account and removes its password', async () => {
  await register(googleEmail, 'stranger-password');
  const start = (await call('GET', '/api/auth/oauth/google/start')).json;
  const state = new URL(start.authorizationUrl).searchParams.get('state');
  const back = await call('GET', `/api/auth/oauth/google/callback?code=c&state=${encodeURIComponent(state)}`);
  const code = new URL(back.headers.get('location'), base).searchParams.get('auth_code');
  assert.equal((await call('POST', '/api/auth/oauth/exchange', { body: { code, verifier: start.verifier } })).status, 200);
  assert.equal((await login(googleEmail, 'stranger-password')).json.code, 'auth/invalid-credential');
});

test('a reset link also confirms the email, and expired confirmation links fail', async () => {
  const email = newEmail();
  await register(email);
  const link = tokenIn(await mailTo(email));
  await db.query('UPDATE users SET verify_expires_at = ? WHERE email = ?', [new Date(Date.now() - 1000).toISOString(), email]);
  assert.equal((await verify(link)).json.code, 'auth/verify-invalid');
  await call('POST', '/api/auth/forgot', { body: { email } });
  const reset = tokenIn(await mailTo(email, 1));
  assert.equal((await call('POST', '/api/auth/reset', { body: { token: reset, password: 'new-password-2' } })).status, 200);
  assert.equal((await login(email, 'new-password-2')).status, 200);
});

test('failed emails are reported, repeats are limited, and older accounts keep working', async () => {
  const refused = await register(newEmail('bounce'));
  assert.deepEqual([refused.status, refused.json.code], [503, 'auth/email-failed']);

  const email = newEmail();
  await register(email);
  for (let i = 0; i < 4; i++) assert.equal((await login(email)).json.code, 'auth/verify-email');
  assert.equal(mails.filter((m) => m.to === email).length, 3);

  const older = newEmail();
  assert.equal((await register(older, PASSWORD, bare)).status, 201, 'without email, sign-up works as before');
  assert.equal((await login(older)).status, 200);
});

test('new passwords need 8 characters, and shorter old ones still sign in', async () => {
  assert.equal((await register(newEmail(), '1234567')).json.code, 'auth/weak-password');
  const email = newEmail();
  await register(email, PASSWORD, bare);
  const salt = 'ab'.repeat(16);
  await db.query('UPDATE users SET password_hash = ? WHERE email = ?', [`${salt}:${crypto.scryptSync('123456', salt, 64).toString('hex')}`, email]);
  assert.equal((await login(email, '123456')).status, 200);
});

test('customer messages and replies are encrypted in the database only', async () => {
  const email = newEmail();
  const { json } = await register(email, PASSWORD, bare);
  const token = json.token;
  const { id } = (await call('POST', '/api/inbox', { token, body: { message: 'سؤال سري secret-question', senderName: 'A' } })).json;
  await call('PATCH', `/api/inbox/${id}`, { token, body: { replyText: 'secret-answer' } });
  const integrations = (await call('GET', '/api/integrations/status', { token })).json.platforms;
  const hook = new URL(integrations.find((p) => p.platform === 'tiktok' || p.id === 'tiktok').webhookEndpoint);
  await call('POST', hook.pathname + hook.search, { body: { senderName: 'B', message: 'secret-webhook' } });
  await call('POST', '/api/seed', { token, body: {} });

  const stored = async () => (await db.query('SELECT id, message, reply_text FROM inbox_items WHERE owner_id = ?', [json.user.uid]))[0];
  const rows = await stored();
  assert.equal(rows.length, 3);
  for (const row of rows) assert.match(row.message, /^enc:v1:[\w-]+$/);
  assert.match(rows.find((r) => r.id === id).reply_text, /^enc:v1:/);

  const inbox = async (on = base) => (await call('GET', '/api/workspace', { on, token })).json.inbox;
  const shown = await inbox();
  const mine = shown.find((i) => i.id === id);
  assert.deepEqual([mine.message, mine.replyText], ['سؤال سري secret-question', 'secret-answer']);
  assert.ok(shown.some((i) => i.message === 'secret-webhook'));

  // Messages from before the update are encrypted at the next start; "off" turns everything back
  await db.query("UPDATE inbox_items SET message = 'plain-old', reply_text = NULL WHERE id = ?", [id]);
  assert.equal((await inbox()).find((i) => i.id === id).message, 'plain-old');
  const on = await startServer();
  assert.ok((await eventually(stored, (r) => r.every((x) => x.message.startsWith('enc:')))).every((x) => x.message.startsWith('enc:')));
  assert.equal((await inbox(on.url)).find((i) => i.id === id).message, 'plain-old');
  const off = await startServer({ INBOX_ENCRYPTION: 'off' });
  const plain = await eventually(stored, (r) => r.every((x) => !x.message.startsWith('enc:')));
  assert.deepEqual(plain.map((x) => x.message).sort(), [...(await inbox(off.url)).map((i) => i.message)].sort());
  assert.equal(plain.find((r) => r.id === id).message, 'plain-old');
});

test('a message under a lost key does not break the inbox', async () => {
  const { json } = await register(newEmail(), PASSWORD, bare);
  const { id } = (await call('POST', '/api/inbox', { token: json.token, body: { message: 'x' } })).json;
  await db.query("UPDATE inbox_items SET message = 'enc:v1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' WHERE id = ?", [id]);
  const res = await call('GET', '/api/workspace', { token: json.token });
  assert.equal(res.status, 200);
  assert.match(res.json.inbox[0].message, /could not be decrypted/);
});

test('other sites cannot frame the app', async () => {
  for (const url of ['/', '/api/health']) {
    const { headers } = await call('GET', url);
    assert.equal(headers.get('x-frame-options'), 'DENY');
    assert.match(headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal(headers.get('x-powered-by'), null);
  }
});
