// Forgotten passwords, bilingual text and honest AI answers.
// Runs the real server against a disposable MySQL database, a fake mail server and a fake Gemini. See security.test.mjs for the settings.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import mysql from 'mysql2/promise';

const { TEST_DB_HOST = '127.0.0.1', TEST_DB_PORT, TEST_DB_NAME, TEST_DB_USER, TEST_DB_PASSWORD } = process.env;
if (!TEST_DB_PORT || !TEST_DB_NAME) throw new Error('Set TEST_DB_PORT, TEST_DB_NAME, TEST_DB_USER and TEST_DB_PASSWORD');

// One server with email and Gemini, one without either
const FULL = 'http://localhost:8212';
const BARE = 'http://localhost:8213';
const PASSWORD = 'test-password-1';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'novel-social-ux-'));
const children = [];
const mails = [];
let db, smtp, stderr = '';

async function startServer(base, extra) {
  const child = spawn(process.execPath, ['--import', './tests/mock-publishing.mjs', 'server.js'], {
    env: {
      ...process.env,
      ENV_FILE: path.join(tmp, 'none.env'),
      PORT: new URL(base).port, APP_BASE_URL: base,
      DB_HOST: TEST_DB_HOST, DB_PORT: TEST_DB_PORT, DB_NAME: TEST_DB_NAME, DB_USER: TEST_DB_USER, DB_PASSWORD: TEST_DB_PASSWORD,
      JWT_SECRET: 'test-jwt-secret', TOKEN_ENCRYPTION_KEY: 'test-encryption-key', ADMIN_EMAILS: '',
      ENABLE_BACKGROUND_SCHEDULER: 'false', GEMINI_API_KEY: '', SMTP_HOST: '', MOCK_LOG: path.join(tmp, 'requests.log'),
      ...extra,
    },
  });
  children.push(child);
  child.stderr.on('data', (d) => (stderr += d));
  for (let i = 0; ; i++) {
    const health = await fetch(`${base}/api/health`).then((r) => r.json()).catch(() => null);
    if (health?.database === 'mysql') return;
    if (i > 60) throw new Error(`Server did not start: ${stderr}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

/** Just enough SMTP to receive a message. */
function fakeMailServer() {
  return net.createServer((socket) => {
    let to = '', data = null, buffer = '';
    socket.write('220 fake\r\n');
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      buffer += chunk;
      for (let end; (end = buffer.indexOf('\r\n')) >= 0; ) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data !== null) {
          if (line !== '.') data += `${line}\n`;
          else {
            mails.push({ to, raw: data });
            data = null;
            socket.write('250 stored\r\n');
          }
        } else if (/^RCPT TO/i.test(line)) {
          to = /<(.*)>/.exec(line)[1];
          socket.write('250 ok\r\n');
        } else if (/^DATA/i.test(line)) {
          data = '';
          socket.write('354 go\r\n');
        } else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
}

before(async () => {
  fs.writeFileSync(path.join(tmp, 'requests.log'), '');
  smtp = fakeMailServer();
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
  await startServer(FULL, { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.address().port), SMTP_FROM: 'app@example.test', GEMINI_API_KEY: 'k' });
  await startServer(BARE, {});
  db = await mysql.createConnection({ host: TEST_DB_HOST, port: TEST_DB_PORT, database: TEST_DB_NAME, user: TEST_DB_USER, password: TEST_DB_PASSWORD });
  await signUp(); // the first account of an empty database becomes admin
});
after(async () => {
  children.forEach((c) => c.kill());
  smtp?.close();
  await db?.end();
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function call(method, url, { base = FULL, token, body, headers = {} } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text.startsWith('{') ? JSON.parse(text) : null };
}
async function signUp() {
  const email = `u${crypto.randomBytes(5).toString('hex')}@example.test`;
  const { json } = await call('POST', '/api/auth/register', { body: { email, password: PASSWORD } });
  return { email, uid: json.user.uid, token: json.token };
}
const login = (email, password) => call('POST', '/api/auth/login', { body: { email, password } });
const reset = (token, password) => call('POST', '/api/auth/reset', { body: { token, password } });
const forgot = (email, headers) => call('POST', '/api/auth/forgot', { body: { email }, headers });

async function mailTo(email) {
  for (let i = 0; i < 40; i++) {
    const found = mails.filter((m) => m.to === email).at(-1);
    if (found) {
      const encoded = found.raw.slice(found.raw.indexOf('\n\n'));
      const text = /base64/i.test(found.raw)
        ? Buffer.from(encoded, 'base64').toString('utf8')
        : encoded.replace(/=\n/g, '').replace(/=3D/g, '=');
      return text;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return '';
}
const linkIn = (text) => /(http\S+)\/#reset=([\w-]+)/.exec(text) || [];

test('a forgotten password is changed through the emailed link, once', async () => {
  const u = await signUp();
  assert.equal((await forgot(u.email.toUpperCase(), { 'X-Forwarded-Host': 'evil.example' })).status, 200);
  const [, origin, token] = linkIn(await mailTo(u.email));
  assert.equal(origin, FULL, 'the link ignores the request headers');
  const [[row]] = await db.query('SELECT reset_hash FROM users WHERE id = ?', [u.uid]);
  assert.ok(row.reset_hash && row.reset_hash !== token, 'only a hash is stored');

  assert.equal((await reset(token, '123')).json.code, 'auth/weak-password');
  assert.equal((await login(u.email, PASSWORD)).status, 200, 'asking for a link changes nothing by itself');
  assert.equal((await reset(token, 'new-password-2')).status, 200);
  assert.equal((await login(u.email, PASSWORD)).status, 401);
  const fresh = await login(u.email, 'new-password-2');
  assert.equal(fresh.status, 200);
  assert.equal((await call('GET', '/api/auth/me', { token: u.token })).status, 401, 'older sessions end');
  assert.equal((await call('POST', '/api/cron/publish-due', { token: u.token })).status, 401);
  assert.equal((await call('GET', '/api/auth/me', { token: fresh.json.token })).status, 200);
  assert.equal((await reset(token, 'new-password-3')).json.code, 'auth/reset-invalid');
});

test('sessions from before the update keep working until the password changes', async () => {
  const u = await signUp();
  const encode = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ uid: u.uid, exp: Math.floor(Date.now() / 1000) + 29 * 86400 })}`;
  const old = `${unsigned}.${crypto.createHmac('sha256', 'test-jwt-secret').update(unsigned).digest('base64url')}`;
  assert.equal((await call('GET', '/api/auth/me', { token: old })).status, 200);
  await db.query('UPDATE users SET sessions_valid_from = ? WHERE id = ?', [Date.now(), u.uid]);
  assert.equal((await call('GET', '/api/auth/me', { token: old })).status, 401);
});

test('expired links, suspended accounts and guesses do not work', async () => {
  const u = await signUp();
  await forgot(u.email);
  const [, , token] = linkIn(await mailTo(u.email));
  await db.query('UPDATE users SET reset_expires_at = ? WHERE id = ?', [new Date(Date.now() - 1000).toISOString(), u.uid]);
  assert.equal((await reset(token, 'new-password-2')).json.code, 'auth/reset-invalid');
  await db.query("UPDATE users SET reset_expires_at = ?, status = 'suspended' WHERE id = ?", [new Date(Date.now() + 60_000).toISOString(), u.uid]);
  assert.equal((await reset(token, 'new-password-2')).json.code, 'auth/reset-invalid');
  assert.equal((await reset('', 'new-password-2')).json.code, 'auth/reset-invalid');
});

test('asking for a link does not reveal accounts and is limited', async () => {
  const known = await signUp();
  const a = await forgot(known.email);
  const b = await forgot('nobody@example.test');
  assert.deepEqual([a.status, a.json], [b.status, b.json]);
  await forgot(known.email);
  await forgot(known.email);
  assert.equal((await forgot(known.email)).status, 429);
  assert.equal(mails.filter((m) => m.to === 'nobody@example.test').length, 0);
});

test('without email the user is told, and an admin can create the link', async () => {
  const u = await signUp();
  const admin = await signUp();
  const off = await call('POST', '/api/auth/forgot', { base: BARE, body: { email: u.email } });
  assert.deepEqual([off.status, off.json.code], [503, 'auth/reset-unavailable']);
  assert.equal((await call('GET', '/api/health', { base: BARE })).json.emailEnabled, false);

  const url = `/api/admin/users/${u.uid}/reset-link`;
  assert.equal((await call('POST', url, { token: admin.token })).status, 403, 'ordinary users cannot');
  await db.query("UPDATE users SET role = 'admin' WHERE id = ?", [admin.uid]);
  const [, , token] = linkIn((await call('POST', url, { base: BARE, token: admin.token })).json.resetUrl);
  assert.equal((await reset(token, 'new-password-2')).status, 200);
  assert.equal((await login(u.email, 'new-password-2')).status, 200);
  assert.equal((await call('POST', `/api/admin/users/${admin.uid}/reset-link`, { token: admin.token })).json.code, 'admin/no-reset');
});

test('a demoted or suspended admin can no longer run the scheduler for everyone', async () => {
  const boss = await signUp();
  const other = await signUp();
  await db.query("UPDATE users SET role = 'admin' WHERE id = ?", [boss.uid]);
  const { token } = (await login(boss.email, PASSWORD)).json;
  const { id } = (await call('POST', '/api/posts', { token: other.token, body: { title: 't', content: 'c', platforms: ['x'], status: 'scheduled', scheduledAt: new Date(Date.now() - 60_000).toISOString() } })).json;
  const status = async () => (await db.query('SELECT status FROM posts WHERE id = ?', [id]))[0][0].status;

  await db.query("UPDATE users SET role = 'user' WHERE id = ?", [boss.uid]);
  assert.equal((await call('POST', '/api/cron/publish-due', { token })).status, 200);
  assert.equal(await status(), 'scheduled', 'only their own posts');
  await db.query("UPDATE users SET role = 'admin', status = 'suspended' WHERE id = ?", [boss.uid]);
  assert.equal((await call('POST', '/api/cron/publish-due', { token })).status, 401);
  await db.query("UPDATE users SET status = 'active' WHERE id = ?", [boss.uid]);
  assert.equal((await call('POST', '/api/cron/publish-due', { token })).status, 200);
  assert.notEqual(await status(), 'scheduled', 'an active admin still reaches every post');
});

test('ready-made text is bilingual when asked and never passes for AI', async () => {
  const { token } = await signUp();
  const write = (base, body) => call('POST', '/api/ai/generate', { base, token, body: { platforms: ['facebook'], ...body } }).then((r) => r.json);
  const hasArabic = (s) => /[\u0600-\u06FF]/.test(s);
  const hasEnglish = (s) => /[a-z]{4}/i.test(s);
  const both = await write(BARE, { topic: '2026', language: 'bilingual', businessName: 'X' });
  assert.ok(hasArabic(both.content) && hasEnglish(both.content) && hasArabic(both.firstComment) && hasEnglish(both.firstComment));
  const ar = await write(BARE, { topic: '2026', language: 'ar', businessName: 'X' });
  assert.ok(hasArabic(ar.content) && !hasEnglish(ar.content));
  const en = await write(BARE, { topic: '2026', language: 'en', businessName: 'X' });
  assert.ok(!hasArabic(en.content) && hasEnglish(en.content));
  assert.deepEqual([both.provider, both.reason], ['template', 'not-configured']);

  const ai = await write(FULL, { topic: 'launch', language: 'bilingual' });
  assert.deepEqual([ai.provider, ai.reason], ['gemini', undefined]);
  assert.match(ai.content, /both Arabic and English/);
  for (const topic of ['AI_FAIL', 'AI_DOWN']) {
    const failed = await write(FULL, { topic, language: 'en' });
    assert.deepEqual([failed.provider, failed.reason], ['template', 'failed']);
  }
  const replies = await call('POST', '/api/ai/reply-suggest', { base: BARE, token, body: { message: 'hi' } });
  assert.deepEqual([replies.json.provider, replies.json.reason], ['template', 'not-configured']);
});

test('the starter post counts seven platforms', async () => {
  const u = await signUp();
  await call('POST', '/api/seed', { token: u.token, body: {} });
  const [posts] = await db.query('SELECT content FROM posts WHERE owner_id = ?', [u.uid]);
  assert.ok(posts.some((p) => p.content.includes('سبع منصات')) && !posts.some((p) => p.content.includes('ست منصات')));
});
