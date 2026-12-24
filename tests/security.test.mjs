// Runs the real server against a disposable MySQL database (it writes test data: never use a real one).
// TEST_DB_PORT=3308 TEST_DB_NAME=probe TEST_DB_USER=probe TEST_DB_PASSWORD=probe npm test
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

const { TEST_DB_HOST = '127.0.0.1', TEST_DB_PORT, TEST_DB_NAME, TEST_DB_USER, TEST_DB_PASSWORD } = process.env;
if (!TEST_DB_PORT || !TEST_DB_NAME) throw new Error('Set TEST_DB_PORT, TEST_DB_NAME, TEST_DB_USER and TEST_DB_PASSWORD');

const run = crypto.randomBytes(4).toString('hex');
const mail = (name) => `${name}-${run}@example.test`;
const PASSWORD = 'test-password-1';
const servers = [];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'novel-social-test-'));

function launch(port, extra = {}) {
  const child = spawn(process.execPath, ['--import', './tests/mock-providers.mjs', 'server.js'], {
    env: {
      ...process.env,
      ENV_FILE: path.join(tmp, 'none.env'), // never touch the developer's own .env
      PORT: String(port), APP_BASE_URL: `http://localhost:${port}`,
      DB_HOST: TEST_DB_HOST, DB_PORT: TEST_DB_PORT, DB_NAME: TEST_DB_NAME, DB_USER: TEST_DB_USER, DB_PASSWORD: TEST_DB_PASSWORD,
      JWT_SECRET: 'test-jwt-secret', TOKEN_ENCRYPTION_KEY: 'test-encryption-key', ADMIN_EMAILS: mail('owner'),
      ENABLE_BACKGROUND_SCHEDULER: 'false', GEMINI_API_KEY: '',
      GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 'g', META_APP_ID: 'm', META_APP_SECRET: 'meta-secret',
      ...extra,
    },
  });
  const server = { child, base: `http://localhost:${port}`, stderr: '' };
  child.stderr.on('data', (d) => (server.stderr += d));
  servers.push(server);
  return server;
}

async function ready(server) {
  for (let i = 0; i < 60; i++) {
    const health = await fetch(`${server.base}/api/health`).then((r) => r.json()).catch(() => null);
    if (health?.database === 'mysql') return server;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server did not start: ${server.stderr}`);
}

async function call(server, method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(server.base + path, {
    method, redirect: 'manual',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  const location = res.headers.get('location');
  return { status: res.status, json, location, query: location ? new URL(location, server.base).searchParams : null };
}

const signUp = async (server, name) =>
  (await call(server, 'POST', '/api/auth/register', { body: { email: mail(name), password: PASSWORD } })).json;

let main, owner, unverified, first, alice, bob;

before(async () => {
  main = await ready(launch(8191, { MOCK_GOOGLE_EMAIL: mail('google') }));
  owner = launch(8192, { MOCK_GOOGLE_EMAIL: mail('owner') });
  unverified = launch(8193, { MOCK_GOOGLE_EMAIL: mail('unverified'), MOCK_GOOGLE_VERIFIED: 'false' });
  await Promise.all([ready(owner), ready(unverified)]);
  first = await signUp(main, 'first');
  alice = await signUp(main, 'alice');
  bob = await signUp(main, 'bob');
});
after(() => {
  servers.forEach((s) => s.child.kill());
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function googleLogin(server) {
  const start = (await call(server, 'GET', '/api/auth/oauth/google/start')).json;
  const state = new URL(start.authorizationUrl).searchParams.get('state');
  const back = await call(server, 'GET', `/api/auth/oauth/google/callback?code=c&state=${encodeURIComponent(state)}`);
  return { ...back, verifier: start.verifier };
}

test('missing secrets are created once and reused', async () => {
  const ENV_FILE = path.join(tmp, 'generated.env');
  const blank = { ENV_FILE, JWT_SECRET: '', TOKEN_ENCRYPTION_KEY: '' };
  const one = await ready(launch(8194, blank));
  const saved = fs.readFileSync(ENV_FILE, 'utf8');
  assert.match(saved, /JWT_SECRET=[0-9a-f]{64}\nTOKEN_ENCRYPTION_KEY=[0-9a-f]{64}/);

  const user = await signUp(one, 'secrets');
  const two = await ready(launch(8195, blank));
  assert.equal(fs.readFileSync(ENV_FILE, 'utf8'), saved);
  assert.equal((await call(two, 'GET', '/api/auth/me', { token: user.token })).status, 200);

  // A session forged with the old built-in key must not work
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc({ uid: user.user.uid, exp: 9999999999 })}`;
  const forged = `${body}.${crypto.createHmac('sha256', 'novel-social-jwt-secret').update(body).digest('base64url')}`;
  assert.equal((await call(two, 'GET', '/api/auth/me', { token: forged })).status, 401);
});

test('forged Apple sign-in is gone', async () => {
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const res = await call(main, 'POST', '/api/auth/oauth/apple/callback', { body: { id_token: `${enc({})}.${enc({ email: mail('first') })}.x` } });
  assert.equal(res.status, 404);
  assert.equal(res.location, null);
});

test('malformed tokens are rejected without crashing', async () => {
  const status = await new Promise((resolve, reject) => {
    http.get(`${main.base}/api/auth/me`, { headers: { Authorization: `Bearer a.b.${'\u00e9'.repeat(43)}` } }, (r) => { r.resume(); resolve(r.statusCode); }).on('error', reject);
  });
  assert.equal(status, 401);
  assert.equal((await call(main, 'POST', '/api/auth/login', { body: '{bad json' })).status, 400);
  assert.equal((await call(main, 'GET', '/api/health')).status, 200);
});

test('oversized or unknown values never crash the server', async () => {
  const token = alice.token;
  const long = 'y'.repeat(400);
  await call(main, 'POST', '/api/inbox', { token, body: { message: 'hi', type: long, sentiment: long } });
  await call(main, 'POST', '/api/media', { token, body: { url: 'https://example.com/a.png', type: long } });
  await call(main, 'POST', '/api/team', { token, body: { name: 'x', email: 'x@example.test', role: long } });
  const post = await call(main, 'POST', '/api/posts', { token, body: { title: 't', content: 'c', platforms: ['x'], mediaType: long, scheduledAt: long } });
  assert.equal(post.status, 201);
  assert.equal((await call(main, 'GET', '/api/health')).status, 200);
});

test('incoming webhooks need the workspace token', async () => {
  const platforms = (await call(main, 'GET', '/api/integrations/status', { token: alice.token })).json.platforms;
  const endpoint = new URL(platforms.find((p) => p.platform === 'facebook').webhookEndpoint);
  const body = { senderName: 'Sender', message: `hello-${run}`, type: 'z'.repeat(80), ownerId: bob.user.uid };

  assert.equal((await call(main, 'POST', '/api/webhooks/facebook', { body })).status, 401);
  assert.equal((await call(main, 'POST', `/api/webhooks/instagram${endpoint.search}`, { body })).status, 401);
  assert.equal((await call(main, 'POST', endpoint.pathname + endpoint.search, { body })).status, 200);

  const inbox = async (u) => (await call(main, 'GET', '/api/workspace', { token: u.token })).json.inbox.filter((i) => i.message === body.message);
  assert.equal((await inbox(alice)).length, 1);
  assert.equal((await inbox(bob)).length, 0);

  const raw = JSON.stringify({ object: 'page', entry: [] });
  const sign = (secret) => `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}`;
  assert.equal((await call(main, 'POST', '/api/webhooks/facebook', { body: raw, headers: { 'X-Hub-Signature-256': sign('meta-secret') } })).status, 200);
  assert.equal((await call(main, 'POST', '/api/webhooks/facebook', { body: raw, headers: { 'X-Hub-Signature-256': sign('wrong') } })).status, 401);
});

test('admin role needs a verified email', async () => {
  assert.equal(alice.user.role, 'user');
  const res = await call(main, 'POST', '/api/auth/register', { body: { email: mail('owner'), password: PASSWORD } });
  assert.equal(res.status, 403);
  const placeholder = await call(main, 'POST', '/api/auth/register', { body: { email: `fb_${Date.now()}@novelallin.com`, password: PASSWORD } });
  assert.equal(placeholder.status, 403);

  const login = await googleLogin(owner);
  const session = await call(owner, 'POST', '/api/auth/oauth/exchange', { body: { code: login.query.get('auth_code'), verifier: login.verifier } });
  assert.equal(session.json.user.role, 'admin');
});

test('Google sign-in: code is bound to the browser and single use', async () => {
  const login = await googleLogin(main);
  assert.equal(login.query.get('auth_token'), null);
  const code = login.query.get('auth_code');
  const exchange = (verifier) => call(main, 'POST', '/api/auth/oauth/exchange', { body: { code, verifier } });
  assert.equal((await exchange('someone-else')).status, 400);
  const ok = await exchange(login.verifier);
  assert.equal(ok.status, 200);
  assert.equal((await call(main, 'GET', '/api/auth/me', { token: ok.json.token })).json.user.email, mail('google'));
  assert.equal((await exchange(login.verifier)).status, 400);
});

test('Google sign-in rejects unverified emails and missing state', async () => {
  assert.equal((await googleLogin(unverified)).query.get('auth_error'), 'google');
  assert.equal((await call(main, 'GET', '/api/auth/oauth/google/callback?code=c')).query.get('auth_error'), 'google');
});

test('Facebook sign-in still works', async () => {
  const start = (await call(main, 'GET', '/api/auth/oauth/facebook/start?client=android')).json;
  const state = new URL(start.authorizationUrl).searchParams.get('state');
  const back = await call(main, 'GET', `/api/auth/oauth/facebook/callback?code=c&state=${state}`);
  assert.match(back.location, /^novelsocial:\/\/auth\?/);
  const res = await call(main, 'POST', '/api/auth/oauth/exchange', { body: { code: back.query.get('auth_code'), verifier: start.verifier } });
  assert.equal(res.json.user.email, 'fb_777@novelallin.com');
});

test('channel OAuth can only be finished by the user who started it', async () => {
  const start = (await call(main, 'GET', '/api/oauth/facebook/start', { token: alice.token })).json;
  const state = new URL(start.authorizationUrl).searchParams.get('state');
  const back = await call(main, 'GET', `/api/oauth/facebook/callback?code=c&state=${state}`);
  assert.equal(back.query.get('oauth'), 'pending');
  const complete = (token) => call(main, 'POST', '/api/oauth/complete', { token, body: { ticket: back.query.get('ticket') } });

  assert.equal((await complete()).status, 401);
  assert.equal((await complete(bob.token)).status, 403);
  const done = await complete(alice.token);
  assert.deepEqual([done.status, done.json.imported], [200, 1]);
  assert.equal((await complete(alice.token)).status, 400);

  const accounts = (await call(main, 'GET', '/api/workspace', { token: alice.token })).json.accounts;
  assert.ok(accounts.some((a) => a.displayName === 'Test Page' && a.oauthConnected));
  const mismatch = await call(main, 'GET', `/api/oauth/instagram/callback?code=c&state=${state}`);
  assert.equal(mismatch.query.get('oauth'), 'error');
});

test('outgoing webhooks cannot target private addresses', async () => {
  const add = (webhookUrl) => call(main, 'POST', '/api/accounts', { token: bob.token, body: { platform: 'x', displayName: 'x', handle: '@x', webhookUrl } });
  for (const url of ['https://127.0.0.1/', 'https://localhost/', 'https://10.0.0.5/', 'https://169.254.169.254/latest', 'https://[::1]/', 'https://[::ffff:127.0.0.1]/', 'https://2130706433/', 'http://example.com/']) {
    assert.equal((await add(url)).status, 400, url);
  }
  for (const url of ['https://hook.example.com/abc', 'https://93.184.215.14/', 'https://[2606:4700::1111]/']) {
    assert.equal((await add(url)).status, 201, url);
  }
});

test('repeated wrong passwords are blocked, other visitors are not', async () => {
  const attempt = (password, ip) => call(main, 'POST', '/api/auth/login', { body: { email: mail('bob'), password }, headers: { 'X-Forwarded-For': ip } });
  const statuses = [];
  for (let i = 0; i < 12; i++) statuses.push((await attempt(`bad-${i}`, '203.0.113.7')).status);
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401));
  assert.deepEqual(statuses.slice(10), [429, 429]);
  assert.equal((await attempt(PASSWORD, '203.0.113.8')).status, 200);
});
