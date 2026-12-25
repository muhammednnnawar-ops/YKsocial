// Runs the real server against a disposable MySQL database and fake platforms. See security.test.mjs for the settings.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import mysql from 'mysql2/promise';

const { TEST_DB_HOST = '127.0.0.1', TEST_DB_PORT, TEST_DB_NAME, TEST_DB_USER, TEST_DB_PASSWORD } = process.env;
if (!TEST_DB_PORT || !TEST_DB_NAME) throw new Error('Set TEST_DB_PORT, TEST_DB_NAME, TEST_DB_USER and TEST_DB_PASSWORD');

const run = crypto.randomBytes(4).toString('hex');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'novel-social-pub-'));
const LOG = path.join(tmp, 'requests.log');
const IMAGE = 'https://cdn.example.com/a.jpg';
const PAST = new Date(Date.now() - 60_000).toISOString();
let db, child, base, stderr = '';

function launch(port, extra = {}) {
  const server = spawn(process.execPath, ['--import', './tests/mock-publishing.mjs', 'server.js'], {
    env: {
      ...process.env,
      ENV_FILE: path.join(tmp, 'none.env'),
      PORT: String(port), APP_BASE_URL: `http://localhost:${port}`,
      DB_HOST: TEST_DB_HOST, DB_PORT: TEST_DB_PORT, DB_NAME: TEST_DB_NAME, DB_USER: TEST_DB_USER, DB_PASSWORD: TEST_DB_PASSWORD,
      JWT_SECRET: 'test-jwt-secret', TOKEN_ENCRYPTION_KEY: 'test-encryption-key', ADMIN_EMAILS: '',
      ENABLE_BACKGROUND_SCHEDULER: 'false', GEMINI_API_KEY: '', MOCK_LOG: LOG, MEDIA_POLL_MS: '20',
      META_APP_ID: 'm', META_APP_SECRET: 'm', X_CLIENT_ID: 'xid', X_CLIENT_SECRET: 'xs', LINKEDIN_CLIENT_ID: 'l', LINKEDIN_CLIENT_SECRET: 'l',
      TIKTOK_CLIENT_KEY: 'tk', TIKTOK_CLIENT_SECRET: 't', SNAPCHAT_CLIENT_ID: 's', SNAPCHAT_CLIENT_SECRET: 's',
      ...extra,
    },
  });
  server.stderr.on('data', (d) => (stderr += d));
  return server;
}

async function ready(url) {
  for (let i = 0; i < 60; i++) {
    const health = await fetch(`${url}/api/health`).then((r) => r.json()).catch(() => null);
    if (health?.database === 'mysql') return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server did not start: ${stderr}`);
}

before(async () => {
  fs.writeFileSync(LOG, '');
  child = launch(8201);
  base = 'http://localhost:8201';
  await ready(base);
  db = await mysql.createConnection({ host: TEST_DB_HOST, port: TEST_DB_PORT, database: TEST_DB_NAME, user: TEST_DB_USER, password: TEST_DB_PASSWORD, allowPublicKeyRetrieval: true });
  await signUp(); // the first account of an empty database is an admin, whose scheduler runs cover everyone
});
after(async () => {
  child?.kill();
  await db?.end();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const requests = (filter) => fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter(filter);
const sent = (word) => requests((r) => r.method !== 'GET' && JSON.stringify(r.body).includes(word));

async function call(method, url, { token, body } = {}) {
  const res = await fetch(base + url, {
    method, redirect: 'manual',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, location: res.headers.get('location'), json: text.startsWith('{') ? JSON.parse(text) : null };
}

async function signUp() {
  const { json } = await call('POST', '/api/auth/register', { body: { email: `u${crypto.randomBytes(5).toString('hex')}@example.test`, password: 'test-password-1' } });
  const { token } = json;
  const user = { token, uid: json.user.uid };
  user.workspace = async () => (await call('GET', '/api/workspace', { token })).json;
  user.accounts = async (platform) => (await user.workspace()).accounts.filter((a) => a.platform === platform);
  user.link = async (platform) => {
    const start = (await call('GET', `/api/oauth/${platform}/start`, { token })).json;
    const auth = new URL(start.authorizationUrl).searchParams;
    const back = await call('GET', `/api/oauth/${platform}/callback?code=c&state=${encodeURIComponent(auth.get('state'))}`);
    const ticket = new URL(back.location, base).searchParams.get('ticket');
    return { auth, ...(await call('POST', '/api/oauth/complete', { token, body: { ticket } })) };
  };
  user.webhook = async (platform, url = 'https://hook.example.com/ok') =>
    (await call('POST', '/api/accounts', { token, body: { platform, displayName: `${platform} hook`, handle: '@h', autoPublish: true, webhookUrl: url } })).status;
  user.post = async (body) =>
    (await call('POST', '/api/posts', { token, body: { title: 't', content: 'c', status: 'draft', ...body } })).json.id;
  user.publish = (id) => call('POST', `/api/posts/${id}/publish`, { token });
  user.cron = () => call('POST', '/api/cron/publish-due', { token });
  user.read = async (id) => (await user.workspace()).posts.find((p) => p.id === id);
  return user;
}

test('a post without a working channel is never reported as published (12)', async () => {
  const u = await signUp();
  const id = await u.post({ platforms: ['facebook', 'x'] });
  const res = await u.publish(id);
  assert.deepEqual([res.json.ok, res.json.status], [false, 'failed']);
  assert.deepEqual(res.json.results.map((r) => r.code), ['no_channel', 'no_channel']);
  const saved = await u.read(id);
  assert.equal(saved.status, 'failed');
  assert.equal(saved.publishResults.length, 2);
});

test('posts go to the chosen page only, and an unclear choice is refused (13)', async () => {
  const u = await signUp();
  assert.equal((await u.link('facebook')).status, 200);
  await u.link('facebook'); // a second login with another page keeps the first ones
  const all = await u.accounts('facebook');
  assert.equal(all.length, 3);
  const word = `choice-${run}`;

  const unclear = await u.publish(await u.post({ content: word, platforms: ['facebook'] }));
  assert.equal(unclear.json.results[0].code, 'choose_channel');
  assert.equal(sent(word).length, 0);
  const target = all.find((a) => a.id.endsWith('_p2'));
  const res = await u.publish(await u.post({ content: word, platforms: ['facebook'], channelIds: { facebook: [target.id] } }));
  assert.equal(res.json.status, 'published');
  const [request, ...extra] = sent(word);
  assert.equal(extra.length, 0);
  assert.equal(request.path, '/v21.0/p2/feed');
  assert.equal(request.body.access_token, 'page-token-2');
});

test('publishing results: partial, retry, comments, video, Instagram, limits', async (t) => {
  const u = await signUp();
  await seedMeta(u);
  const fb = (n) => `fb_${u.uid}_p${n}`;
  const ig = `ig_${u.uid}_i1`;

  await t.test('only the failed channel is tried again (12, 15)', async () => {
    const word = `retry-${run}`;
    const id = await u.post({ content: `${word} FB_FAIL`, platforms: ['facebook'], channelIds: { facebook: [fb(1), fb(2)] } });
    const first = await u.publish(id);
    assert.equal(first.json.status, 'partial');
    assert.equal(first.json.results.find((r) => !r.ok).detail, 'Rejected by test');
    await call('PATCH', `/api/posts/${id}`, { token: u.token, body: { content: `${word} fixed` } });
    assert.equal((await u.publish(id)).json.status, 'published');
    assert.deepEqual(sent(word).map((r) => r.path), ['/v21.0/p1/feed', '/v21.0/p2/feed', '/v21.0/p2/feed']);
    assert.equal((await u.publish(id)).status, 409);
    assert.equal((await call('PATCH', `/api/posts/${id}`, { token: u.token, body: { status: 'scheduled' } })).status, 409);
  });

  await t.test('simultaneous requests publish once (15)', async () => {
    const word = `twice-${run}`;
    const id = await u.post({ content: `${word} SLOW`, status: 'scheduled', scheduledAt: PAST, platforms: ['facebook'], channelIds: { facebook: [fb(1)] } });
    const all = await Promise.all([u.publish(id), u.publish(id), u.cron(), u.cron()]);
    assert.ok(all.every((r) => [200, 409].includes(r.status)));
    assert.equal(sent(word).length, 1);
    assert.equal((await u.read(id)).status, 'published');
  });

  await t.test('first comment is posted, and its failure does not hide the post (17)', async () => {
    const word = `comment-${run}`;
    const make = (firstComment) => u.post({ content: 'body', firstComment, platforms: ['facebook'], channelIds: { facebook: [fb(1)] } });
    assert.equal((await u.publish(await make(word))).json.results[0].warning, undefined);
    assert.equal(sent(word)[0].path, '/v21.0/p1_feed/comments');
    const failed = await u.publish(await make(`${word} COMMENT_FAIL`));
    assert.deepEqual([failed.json.status, failed.json.results[0].warning], ['published', 'first_comment_failed']);
  });

  await t.test('videos and images use their own endpoints (18)', async () => {
    const word = `media-${run}`;
    const base = { content: word, platforms: ['facebook'], channelIds: { facebook: [fb(1)] } };
    await u.publish(await u.post({ ...base, mediaType: 'video', mediaUrl: 'https://cdn.example.com/v.mp4' }));
    await u.publish(await u.post({ ...base, mediaType: 'image', mediaUrl: IMAGE }));
    const [video, image] = sent(word);
    assert.deepEqual([video.path, video.body.file_url], ['/v21.0/p1/videos', 'https://cdn.example.com/v.mp4']);
    assert.deepEqual([image.path, image.body.url], ['/v21.0/p1/photos', IMAGE]);
    const local = await u.publish(await u.post({ ...base, mediaType: 'image', mediaUrl: 'http://localhost/a.jpg' }));
    assert.equal(local.json.results[0].code, 'media_not_public');
  });

  await t.test('Instagram waits for processing, then publishes to the right account', async () => {
    const word = `insta-${run}`;
    const post = { content: word, platforms: ['instagram'], channelIds: { instagram: [ig] } };
    const res = await u.publish(await u.post({ ...post, mediaType: 'video', mediaUrl: 'https://cdn.example.com/v.mp4' }));
    assert.equal(res.json.status, 'published');
    assert.deepEqual([sent(word)[0].path, sent(word)[0].body.media_type], ['/v21.0/i1/media', 'REELS']);
    assert.ok(requests((r) => r.path === '/v21.0/i1_media').length >= 2);
    assert.equal(requests((r) => r.path === '/v21.0/i1/media_publish').length, 1);
    assert.equal((await u.publish(await u.post(post))).json.results[0].code, 'media_required');
  });

  await t.test('hashtags count towards the limit (19)', async () => {
    const word = `limit-${run}`;
    await u.webhook('x');
    const make = (length) => u.post({ content: word.padEnd(length, 'a'), hashtags: ['#tagtag'], platforms: ['x'] });
    assert.equal((await u.publish(await make(275))).json.results[0].code, 'too_long');
    assert.equal(sent(word).length, 0);
    assert.equal((await u.publish(await make(271))).json.status, 'published');
    assert.equal(sent(word)[0].body.caption.length, 280);
  });

  await t.test('a lost reply asks the user to check first, an expired token flags the channel (23)', async () => {
    const make = (content, n) => u.post({ content, platforms: ['facebook'], channelIds: { facebook: [fb(n)] } });
    assert.equal((await u.publish(await make('LOST_REPLY', 1))).json.results[0].code, 'no_confirmation');
    assert.equal((await u.publish(await make('TOKEN_DEAD', 2))).json.results[0].code, 'reconnect_needed');
    assert.equal((await u.accounts('facebook')).find((a) => a.id === fb(2)).status, 'reconnect_needed');
    const resume = await call('PATCH', `/api/accounts/${fb(2)}`, { token: u.token, body: { status: 'connected' } });
    assert.equal(resume.status, 409);
  });
});

// Two pages and one Instagram account, linked through the real OAuth routes of a fresh server
async function seedMeta(user) {
  const port = 8202;
  const server = launch(port);
  const main = base;
  try {
    await ready(`http://localhost:${port}`);
    base = `http://localhost:${port}`;
    assert.equal((await user.link('facebook')).status, 200);
  } finally {
    base = main;
    server.kill();
  }
}

test('paused channels and switched off auto-publish are respected (14)', async () => {
  const u = await signUp();
  await u.webhook('linkedin');
  const [channel] = await u.accounts('linkedin');
  const set = (body) => call('PATCH', `/api/accounts/${channel.id}`, { token: u.token, body });
  const word = `auto-${run}`;

  await set({ autoPublish: false });
  const id = await u.post({ content: word, status: 'scheduled', scheduledAt: PAST, platforms: ['linkedin'] });
  await u.cron();
  assert.equal((await u.read(id)).publishResults[0].code, 'auto_publish_off');
  assert.equal((await u.publish(id)).json.status, 'published'); // publishing by hand is still allowed

  await set({ status: 'paused' });
  assert.equal((await u.publish(await u.post({ content: word, platforms: ['linkedin'] }))).json.results[0].code, 'channel_paused');
  assert.equal(sent(word).length, 1);
});

test('posts waiting for approval cannot be published (16)', async () => {
  const u = await signUp();
  await u.webhook('x');
  const id = await u.post({ content: `approval-${run}`, status: 'pending_approval', scheduledAt: PAST, platforms: ['x'] });
  const res = await u.publish(id);
  assert.deepEqual([res.status, res.json.code], [409, 'post/needs-approval']);
  await u.cron();
  assert.equal(sent(`approval-${run}`).length, 0);
  await call('PATCH', `/api/posts/${id}`, { token: u.token, body: { status: 'scheduled' } });
  await u.cron();
  assert.equal((await u.read(id)).status, 'published');
  const other = await signUp();
  assert.equal((await other.publish(id)).status, 404);
});

test('webhook-only platforms say so, and a refused webhook is a failure (20)', async () => {
  const u = await signUp();
  const status = (await call('GET', '/api/integrations/status', { token: u.token })).json.platforms;
  assert.deepEqual(
    status.filter((p) => p.directPublish).map((p) => p.platform).sort(),
    ['facebook', 'instagram', 'linkedin', 'tiktok', 'x', 'youtube']
  );
  await u.link('snapchat');
  const publish = async () => (await u.publish(await u.post({ platforms: ['snapchat'] }))).json.results[0];
  assert.equal((await publish()).code, 'webhook_required');
  const [channel] = await u.accounts('snapchat');
  const hook = (webhookUrl) => call('PATCH', `/api/accounts/${channel.id}`, { token: u.token, body: { webhookUrl } });
  assert.equal((await hook('https://127.0.0.1/')).status, 400);
  await hook('https://hook.example.com/down');
  assert.equal((await publish()).code, 'webhook_failed');
  await hook('https://hook.example.com/ok');
  assert.equal((await publish()).ok, true);
});

test('direct API publishing delivers natively to X, LinkedIn, and TikTok', async () => {
  const u = await signUp();
  await u.link('x');
  await u.link('linkedin');
  await u.link('tiktok');

  // X + LinkedIn text publish directly via API
  const textPost = await u.post({
    title: 'Launch Day',
    content: 'Hello native APIs!',
    platforms: ['x', 'linkedin'],
    firstComment: 'Follow-up thread reply',
  });
  const textRes = await u.publish(textPost);
  assert.equal(textRes.json.status, 'published');
  const xRes = textRes.json.results.find((r) => r.platform === 'x');
  const liRes = textRes.json.results.find((r) => r.platform === 'linkedin');
  assert.equal(xRes.ok, true);
  assert.equal(xRes.mode, 'x-api-live');
  assert.equal(xRes.externalPostId, 'tweet_1');
  assert.equal(liRes.ok, true);
  assert.equal(liRes.mode, 'linkedin-api-live');
  assert.equal(liRes.externalPostId, 'urn:li:share:1');

  // TikTok requires a video URL, then publishes natively via Content Posting API v2
  const ttNoVideo = await u.post({ content: 'No video yet', platforms: ['tiktok'] });
  assert.equal((await u.publish(ttNoVideo)).json.results[0].code, 'video_required');

  const ttWithVideo = await u.post({
    content: 'TikTok launch clip',
    platforms: ['tiktok'],
    mediaType: 'video',
    mediaUrl: 'https://cdn.example.com/reel.mp4',
  });
  const ttRes = (await u.publish(ttWithVideo)).json.results[0];
  assert.equal(ttRes.ok, true);
  assert.equal(ttRes.mode, 'tiktok-api-live');
  assert.equal(ttRes.externalPostId, 'tt_pub_1');
});

test('X uses PKCE and every linked account becomes a channel (21, 22)', async () => {
  const u = await signUp();
  const x = await u.link('x');
  assert.equal(x.status, 200);
  const exchange = requests((r) => r.host === 'api.twitter.com' && r.body.grant_type === 'authorization_code').at(-1);
  assert.equal(crypto.createHash('sha256').update(exchange.body.code_verifier).digest('base64url'), x.auth.get('code_challenge'));
  assert.equal(x.auth.get('code_challenge_method'), 'S256');
  assert.equal(exchange.auth, `Basic ${Buffer.from('xid:xs').toString('base64')}`);
  for (const platform of ['linkedin', 'tiktok', 'snapchat']) assert.equal((await u.link(platform)).status, 200, platform);
  const names = (await u.workspace()).accounts.map((a) => a.displayName).sort();
  assert.deepEqual(names, ['Linked Name', 'Snap Name', 'Tik Name', 'X Name']);
});

test('expired tokens are renewed, or the channel asks to be connected again (23)', async () => {
  const good = await signUp();
  await good.link('x');
  const bad = await signUp();
  await bad.link('linkedin');
  await bad.link('tiktok'); // the fake TikTok refuses to renew
  const old = new Date(Date.now() - 3 * 86400_000).toISOString();
  await db.query('UPDATE oauth_tokens SET updated_at = IF(owner_id IN (?), ?, ?)', [[good.uid, bad.uid], old, new Date().toISOString()]);
  // A token stored with a key this server does not have
  await db.query("UPDATE oauth_tokens SET encrypted_payload = 'broken' WHERE owner_id = ? AND platform = 'linkedin'", [bad.uid]);

  // Two servers at once: a single-use refresh token must be sent only once
  const renewers = [8203, 8204].map((port) => launch(port, { ENABLE_BACKGROUND_SCHEDULER: 'true', TOKEN_RENEWAL_DELAY_MS: '1500' }));
  try {
    for (let i = 0; i < 60; i++) {
      const channels = (await bad.workspace()).accounts;
      const [[row]] = await db.query('SELECT updated_at FROM oauth_tokens WHERE owner_id = ?', [good.uid]);
      if (channels.every((c) => c.status === 'reconnect_needed') && row.updated_at !== old) break;
      await new Promise((r) => setTimeout(r, 250));
    }
  } finally {
    await new Promise((r) => setTimeout(r, 1000)); // time for a wrong second request to show up
    renewers.forEach((s) => s.kill());
  }
  assert.deepEqual((await bad.workspace()).accounts.map((c) => c.status), ['reconnect_needed', 'reconnect_needed']);
  assert.equal((await good.accounts('x'))[0].status, 'connected');
  assert.equal(requests((r) => r.body.grant_type === 'refresh_token' && r.host === 'api.twitter.com').length, 1);
});

test('a post interrupted by a restart is reported, not published again (15)', async () => {
  const u = await signUp();
  await u.webhook('x');
  const word = `restart-${run}`;
  const id = await u.post({ content: word, status: 'scheduled', scheduledAt: PAST, platforms: ['x'] });
  await db.query("UPDATE posts SET status = 'publishing', updated_at = ? WHERE id = ?", [new Date(Date.now() - 20 * 60_000).toISOString(), id]);
  await u.cron();
  assert.equal((await u.read(id)).status, 'failed');
  assert.equal(sent(word).length, 0);
});
