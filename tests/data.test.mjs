// Deleting, files, inbox replies, team permissions, maintenance and analytics.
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

const PORT = 8211;
const base = `http://localhost:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'novel-social-data-'));
const LOG = path.join(tmp, 'requests.log');
const UPLOADS = path.join(process.cwd(), 'uploads');
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PAST = new Date(Date.now() - 60_000).toISOString();
let db, child, admin, stderr = '';

before(async () => {
  fs.writeFileSync(LOG, '');
  child = spawn(process.execPath, ['--import', './tests/mock-publishing.mjs', 'server.js'], {
    env: {
      ...process.env,
      ENV_FILE: path.join(tmp, 'none.env'),
      PORT: String(PORT), APP_BASE_URL: base,
      DB_HOST: TEST_DB_HOST, DB_PORT: TEST_DB_PORT, DB_NAME: TEST_DB_NAME, DB_USER: TEST_DB_USER, DB_PASSWORD: TEST_DB_PASSWORD,
      JWT_SECRET: 'test-jwt-secret', TOKEN_ENCRYPTION_KEY: 'test-encryption-key', ADMIN_EMAILS: '',
      ENABLE_BACKGROUND_SCHEDULER: 'false', GEMINI_API_KEY: '', MOCK_LOG: LOG, MEDIA_POLL_MS: '20',
      META_APP_ID: 'm', META_APP_SECRET: 'm', X_CLIENT_ID: 'xid', X_CLIENT_SECRET: 'xs',
    },
  });
  child.stderr.on('data', (d) => (stderr += d));
  for (let i = 0; ; i++) {
    const health = await fetch(`${base}/api/health`).then((r) => r.json()).catch(() => null);
    if (health?.database === 'mysql') break;
    if (i > 60) throw new Error(`Server did not start: ${stderr}`);
    await new Promise((r) => setTimeout(r, 250));
  }
  db = await mysql.createConnection({ host: TEST_DB_HOST, port: TEST_DB_PORT, database: TEST_DB_NAME, user: TEST_DB_USER, password: TEST_DB_PASSWORD, allowPublicKeyRetrieval: true });
  admin = await signUp();
  await db.query("UPDATE users SET role = 'admin' WHERE id = ?", [admin.uid]);
  // The session remembers the role it was created with
  const { json } = await call('POST', '/api/auth/login', { body: { email: admin.email, password: 'test-password-1' } });
  admin = as(json.token, '', { uid: admin.uid, email: admin.email });
});
after(async () => {
  child?.kill();
  await db?.end();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const webhooks = (event) => fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.method === 'WEBHOOK' && r.body.event === event);

async function call(method, url, { token, ws, body } = {}) {
  const res = await fetch(base + url, {
    method, redirect: 'manual',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(ws ? { 'X-Workspace-Id': ws } : {}) },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, location: res.headers.get('location'), json: text.startsWith('{') ? JSON.parse(text) : null };
}

async function signUp(email = `u${crypto.randomBytes(5).toString('hex')}@example.test`) {
  const { json } = await call('POST', '/api/auth/register', { body: { email, password: 'test-password-1' } });
  return as(json.token, '', { uid: json.user.uid, email });
}

/** The same person, looking at one workspace. */
function as(token, ws, extra = {}) {
  const u = { token, ...extra };
  for (const m of ['get', 'post', 'patch', 'delete']) u[m] = (url, body) => call(m.toUpperCase(), url, { token, ws, body });
  u.in = (id) => as(token, id, extra);
  u.workspace = async () => (await u.get('/api/workspace')).json;
  u.business = async (name) => (await u.post('/api/businesses', { name, industry: 'Shop' })).json.id;
  u.draft = async (body) => (await u.post('/api/posts', { title: 't', content: 'c', platforms: ['x'], status: 'draft', ...body })).json?.id;
  u.link = async (platform, businessId = '') => {
    const start = (await u.get(`/api/oauth/${platform}/start?businessId=${businessId}`)).json;
    const state = new URL(start.authorizationUrl).searchParams.get('state');
    const back = await call('GET', `/api/oauth/${platform}/callback?code=c&state=${encodeURIComponent(state)}`);
    return u.post('/api/oauth/complete', { ticket: new URL(back.location, base).searchParams.get('ticket') });
  };
  return u;
}

const count = async (table, owner) => (await db.query(`SELECT COUNT(*) AS n FROM ${table} WHERE owner_id = ?`, [owner]))[0][0].n;

test('deleting a business deletes everything in it and nothing else (25)', async () => {
  const u = await signUp();
  const keep = await u.business('Keep');
  const gone = await u.business('Gone');
  for (const businessId of [keep, gone]) {
    await u.draft({ businessId, status: 'scheduled', scheduledAt: PAST });
    await u.post('/api/accounts', { businessId, platform: 'x', displayName: 'X', handle: '@x', webhookUrl: 'https://hook.example.com/ok' });
    await u.post('/api/inbox', { businessId, platform: 'x', senderName: 'S', message: 'M' });
    await u.post('/api/media', { businessId, title: 'M', url: 'https://cdn.example.com/a.jpg', type: 'image' });
    await u.post('/api/team', { businessId, name: 'N', email: 'n@example.test' });
  }
  const other = await signUp();
  assert.equal((await other.delete(`/api/businesses/${gone}`)).status, 404);
  assert.equal(await count('posts', u.uid), 2);

  assert.equal((await u.delete(`/api/businesses/${gone}`)).status, 200);
  for (const table of ['businesses', 'posts', 'social_accounts', 'inbox_items', 'media_assets', 'team_members']) {
    assert.equal(await count(table, u.uid), 1, table);
  }
  assert.equal((await u.workspace()).posts[0].businessId, keep);
});

test('posts orphaned by an older delete are never published (25)', async () => {
  const u = await signUp();
  await u.business('Alive');
  const id = await u.draft({ status: 'scheduled', scheduledAt: PAST });
  await db.query("UPDATE posts SET business_id = 'biz_deleted' WHERE id = ?", [id]);
  await u.post('/api/cron/publish-due');
  const [[row]] = await db.query('SELECT status FROM posts WHERE id = ?', [id]);
  assert.equal(row.status, 'scheduled');
});

test('tokens go away with the last channel that needs them (26)', async () => {
  const u = await signUp();
  await u.link('facebook');
  await u.link('x');
  assert.equal(await count('oauth_tokens', u.uid), 2);
  const channels = (await u.workspace()).accounts;
  const facebook = channels.filter((a) => a.platform === 'facebook');
  assert.ok(facebook.length >= 1);

  await u.delete(`/api/accounts/${channels.find((a) => a.platform === 'x').id}`);
  assert.equal(await count('oauth_tokens', u.uid), 1);

  const [last, ...others] = facebook;
  const rest = [...others, ...channels.filter((a) => a.platform === 'instagram')]; // linked by the same login
  for (const a of rest) await u.delete(`/api/accounts/${a.id}`);
  assert.equal(await count('oauth_tokens', u.uid), 1);
  const id = await u.draft({ platforms: ['facebook'], channelIds: { facebook: [last.id] } });
  assert.equal((await u.post(`/api/posts/${id}/publish`)).json.status, 'published', 'the remaining page still publishes');

  await u.delete(`/api/accounts/${last.id}`);
  assert.equal(await count('oauth_tokens', u.uid), 0);
});

test('an uploaded file is deleted with its last user (28)', async () => {
  const u = await signUp();
  const upload = async () => {
    await u.post('/api/media/upload', { dataUrl: PIXEL, title: 'Pic', folder: 'F' });
    const asset = (await u.workspace()).media[0];
    return { ...asset, file: path.join(UPLOADS, path.basename(asset.url)) };
  };
  const unused = await upload();
  assert.ok(fs.existsSync(unused.file));
  await u.delete(`/api/media/${unused.id}`);
  assert.ok(!fs.existsSync(unused.file));

  const used = await upload();
  const post = await u.draft({ mediaUrl: used.url, mediaType: 'image' });
  await u.delete(`/api/media/${used.id}`);
  assert.ok(fs.existsSync(used.file), 'a post still shows it');
  await u.delete(`/api/posts/${post}`);
  assert.ok(!fs.existsSync(used.file));

  const outside = path.join(UPLOADS, 'keep-me.txt');
  fs.writeFileSync(outside, 'x');
  try {
    await u.post('/api/media', { title: 'Trick', url: `${base}/uploads/keep-me.txt`, type: 'image' });
    await u.delete(`/api/media/${(await u.workspace()).media[0].id}`);
    assert.ok(fs.existsSync(outside), 'only files created by an upload are ever removed');
  } finally {
    fs.rmSync(outside);
  }
});

test('replies are sent when possible and never claimed otherwise (29)', async () => {
  const u = await signUp();
  const endpoint = new URL((await u.get('/api/integrations/status')).json.platforms.find((p) => p.platform === 'x').webhookEndpoint);
  const receive = (extra) => call('POST', endpoint.pathname + endpoint.search, { body: { senderName: 'Sara', senderHandle: '@sara', message: 'Hi', ...extra } });
  assert.equal((await receive({ replyUrl: 'http://127.0.0.1/x' })).status, 400);
  assert.equal((await receive({ replyUrl: 'https://hook.example.com/ok', messageId: 'm-1' })).status, 200);
  const read = async (name) => (await u.workspace()).inbox.find((i) => i.senderName === name);
  const sara = await read('Sara');
  assert.equal(sara.canReply, true);
  assert.equal((await u.patch(`/api/inbox/${sara.id}`, { replyText: 'Hello Sara' })).json.replyStatus, 'sent');
  const [hook, ...more] = webhooks('novel_social.inbox.reply');
  assert.equal(more.length, 0);
  assert.deepEqual([hook.body.messageId, hook.body.reply], ['m-1', 'Hello Sara']);
  assert.equal((await read('Sara')).status, 'replied');

  await receive({ senderName: 'Down', replyUrl: 'https://hook.example.com/down' });
  const down = await read('Down');
  assert.equal((await u.patch(`/api/inbox/${down.id}`, { replyText: 'x' })).json.replyStatus, 'failed');
  await receive({ senderName: 'Plain' });
  const plain = await read('Plain');
  assert.equal(plain.canReply, false);
  assert.equal((await u.patch(`/api/inbox/${plain.id}`, { replyText: 'x' })).json.replyStatus, 'saved');
  for (const name of ['Down', 'Plain']) assert.equal((await read(name)).status, 'unread', name);

  const stranger = await signUp();
  assert.equal((await stranger.patch(`/api/inbox/${sara.id}`, { replyText: 'x' })).status, 404);
});

test('team: invitations and permissions (30)', async (t) => {
  const owner = await signUp();
  const first = await owner.business('First');
  const second = await owner.business('Second');
  const invite = async (role, options = {}) => {
    const email = `m${crypto.randomBytes(5).toString('hex')}@example.test`;
    const res = await owner.post('/api/team', { name: role, email, role, businessId: first, assignedPlatforms: ['x', 'facebook'], ...options });
    return { ...res.json, email, token: new URL(res.json.inviteUrl).searchParams.get('invite') };
  };
  const join = async (role, options) => {
    const i = await invite(role, options);
    const person = await signUp(i.email);
    const res = await person.post('/api/team/accept', { token: i.token });
    assert.equal(res.status, 200);
    return Object.assign(person.in(res.json.workspaceId), { memberId: i.id });
  };
  const theirs = await owner.draft({ businessId: first, title: 'first post' });
  await owner.draft({ businessId: second, title: 'second post' });
  await owner.post('/api/accounts', { businessId: first, platform: 'x', displayName: 'X', handle: '@x', autoPublish: true, webhookUrl: 'https://hook.example.com/secret-path' });

  await t.test('a link works once, for the invited email, until it expires', async () => {
    const i = await invite('editor');
    const wrong = await signUp();
    assert.equal((await wrong.post('/api/team/accept', { token: i.token })).json.code, 'invite/other-email');
    const right = await signUp(i.email);
    const renewed = new URL((await owner.post(`/api/team/${i.id}/invite`)).json.inviteUrl).searchParams.get('invite');
    assert.equal((await right.post('/api/team/accept', { token: i.token })).json.code, 'invite/invalid', 'a new link replaces the old one');
    await db.query("UPDATE team_members SET invite_expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", [i.id]);
    assert.equal((await right.post('/api/team/accept', { token: renewed })).status, 400);
    await owner.post(`/api/team/${i.id}/invite`);
    assert.equal((await right.in(i.id).get('/api/workspace')).json.code, 'workspace/denied', 'not before accepting');
    const [[row]] = await db.query('SELECT * FROM team_members WHERE id = ?', [i.id]);
    assert.ok(!JSON.stringify(row).includes(renewed), 'the link itself is not stored');
  });

  await t.test('members see their business only, without the secrets', async () => {
    const analyst = await join('analyst');
    const ws = await analyst.workspace();
    assert.deepEqual(ws.businesses.map((b) => b.name), ['First']);
    assert.deepEqual(ws.posts.map((p) => p.title), ['first post']);
    assert.equal(ws.team.length, 0);
    assert.ok(!JSON.stringify(ws).includes('secret-path'));
    assert.ok(!JSON.stringify((await analyst.get('/api/integrations/status')).json).includes('token='));
    assert.equal((await analyst.in('').workspace()).posts.length, 0, 'their own workspace stays separate');
    for (const [method, url, body] of [
      ['post', '/api/posts', { title: 't', content: 'c', platforms: ['x'] }],
      ['patch', `/api/posts/${theirs}`, { title: 'hacked' }], ['delete', `/api/posts/${theirs}`], ['post', `/api/posts/${theirs}/publish`],
      ['post', '/api/media', { title: 'a', url: 'https://a.example.com/a.jpg' }], ['post', '/api/inbox', { senderName: 'a', message: 'b' }],
      ['post', '/api/accounts', { platform: 'x' }], ['post', '/api/businesses', { name: 'n' }], ['delete', `/api/businesses/${first}`],
      ['post', '/api/team', { name: 'a', email: 'a@b.co' }], ['post', '/api/seed', {}], ['get', '/api/oauth/x/start'],
    ]) assert.equal((await analyst[method](url, body)).status, 403, `${method} ${url}`);
  });

  await t.test('an editor prepares, an approver publishes', async () => {
    const editor = await join('editor');
    const approver = await join('approver');
    const id = await editor.draft({ businessId: second, status: 'pending_approval', scheduledAt: PAST });
    const [[row]] = await db.query('SELECT owner_id, business_id FROM posts WHERE id = ?', [id]);
    assert.deepEqual([row.owner_id, row.business_id], [owner.uid, first], 'always lands in their own business');
    assert.equal((await editor.patch(`/api/posts/${id}`, { status: 'scheduled' })).json.code, 'workspace/needs-approver');
    assert.equal((await editor.post(`/api/posts/${id}/publish`)).status, 403);
    assert.equal((await editor.post('/api/posts', { title: 't', content: 'c', platforms: ['x'], status: 'scheduled', scheduledAt: PAST })).status, 403);
    assert.equal((await editor.post('/api/posts', { title: 't', content: 'c', platforms: ['tiktok'] })).json.code, 'workspace/platform');

    assert.equal((await approver.patch(`/api/posts/${id}`, { status: 'scheduled' })).status, 200);
    assert.equal((await editor.patch(`/api/posts/${id}`, { content: 'changed after approval' })).status, 403);
    assert.equal((await editor.delete(`/api/posts/${id}`)).status, 403);
    assert.equal((await approver.post(`/api/posts/${id}/publish`)).json.status, 'published');
    assert.equal((await approver.post('/api/accounts', { platform: 'x', displayName: 'a', handle: 'b' })).status, 403);

    const secondPost = (await owner.workspace()).posts.find((p) => p.title === 'second post').id;
    assert.equal((await approver.patch(`/api/posts/${secondPost}`, { title: 'x' })).status, 404);
    assert.equal((await approver.post(`/api/posts/${secondPost}/publish`)).status, 404);
  });

  await t.test('a team admin manages channels but not the owner rights', async () => {
    const manager = await join('admin');
    assert.equal((await manager.post('/api/accounts', { platform: 'x', displayName: 'Mine', handle: '@m' })).status, 201);
    assert.ok(JSON.stringify(await manager.workspace()).includes('secret-path'));
    assert.equal((await manager.delete(`/api/businesses/${first}`)).status, 403);
    assert.equal((await manager.get('/api/oauth/x/start')).status, 403);
  });

  await t.test('access ends with the membership or the owner account', async () => {
    const member = await join('editor');
    await db.query("UPDATE users SET status = 'suspended' WHERE id = ?", [owner.uid]);
    assert.equal((await member.get('/api/workspace')).json.code, 'workspace/denied');
    await db.query("UPDATE users SET status = 'active' WHERE id = ?", [owner.uid]);
    assert.equal((await member.get('/api/workspace')).status, 200);
    await owner.delete(`/api/team/${member.memberId}`);
    assert.equal((await member.get('/api/workspace')).json.code, 'workspace/denied');
    const stranger = await signUp();
    assert.equal((await stranger.in(member.memberId).get('/api/workspace')).status, 403);
  });
});

test('analytics come from the platforms (32)', async () => {
  const u = await signUp();
  await u.link('facebook');
  const page = (await u.workspace()).accounts.find((a) => a.platform === 'facebook');
  const id = await u.draft({ platforms: ['facebook'], channelIds: { facebook: [page.id] } });
  const waiting = await u.draft({ platforms: ['facebook'] });
  await u.post(`/api/posts/${id}/publish`);
  const res = await u.post('/api/analytics/sync');
  assert.deepEqual([res.status, res.json.updated, res.json.failed], [200, 1, 0]);

  const ws = await u.workspace();
  const { metrics } = ws.posts.find((p) => p.id === id);
  assert.deepEqual([metrics.likes, metrics.comments, metrics.shares], [5, 2, 1]);
  const permitted = !page.id.endsWith('_p2');
  assert.equal(metrics.impressions, permitted ? 100 : 0);
  assert.equal(res.json.viewsMissing, !permitted);
  assert.ok(metrics.syncedAt);
  assert.equal(ws.posts.find((p) => p.id === waiting).metrics.syncedAt, undefined);
  const channel = ws.accounts.find((a) => a.id === page.id);
  assert.deepEqual([channel.followersCount, channel.monthlyReach], [77, permitted ? 100 : 0]);

  // Without the insights permission the other numbers still arrive
  await db.query("UPDATE posts SET metrics_json = '{}', publish_results_json = REPLACE(publish_results_json, '\"externalPostId\":\"', '\"externalPostId\":\"p2') WHERE id = ?", [id]);
  const second = (await u.post('/api/analytics/sync')).json;
  assert.deepEqual([second.updated, second.viewsMissing], [1, true]);
  for (let i = 0; i < 3; i++) await u.post('/api/analytics/sync');
  assert.equal((await u.post('/api/analytics/sync')).status, 429);
});

test('maintenance mode stops everyone except admins (31)', async () => {
  const u = await signUp();
  const due = await u.draft({ status: 'scheduled', scheduledAt: PAST });
  const setMode = (maintenanceMode) => call('PUT', '/api/admin/settings', { token: admin.token, body: { maintenanceMode, registrationOpen: true } });
  assert.equal((await setMode(true)).status, 200);
  try {
    const blocked = [
      await u.get('/api/workspace'), await u.get('/api/auth/me'), await u.post('/api/posts', { title: 't' }),
      await call('POST', '/api/auth/login', { body: { email: u.email, password: 'test-password-1' } }),
      await call('POST', '/api/auth/register', { body: { email: 'late@example.test', password: 'test-password-1' } }),
    ];
    assert.deepEqual(blocked.map((r) => [r.status, r.json.code]), blocked.map(() => [503, 'maintenance']));
    assert.equal((await admin.get('/api/workspace')).status, 200);
    assert.equal((await call('POST', '/api/auth/login', { body: { email: admin.email, password: 'test-password-1' } })).status, 200);
    await admin.post('/api/cron/publish-due');
    const [[row]] = await db.query('SELECT status FROM posts WHERE id = ?', [due]);
    assert.equal(row.status, 'scheduled');
  } finally {
    await setMode(false);
  }
  assert.equal((await u.get('/api/workspace')).status, 200);
  await admin.post('/api/cron/publish-due');
  const [[row]] = await db.query('SELECT status FROM posts WHERE id = ?', [due]);
  assert.notEqual(row.status, 'scheduled', 'due posts continue afterwards');
});

test('the server connects with the default sign-in method of MySQL 8.4', async (t) => {
  const user = `t${crypto.randomBytes(5).toString('hex')}`;
  try {
    await db.query(`CREATE USER '${user}'@'%' IDENTIFIED WITH caching_sha2_password BY 'first-login'`);
  } catch (err) {
    return t.skip(`this database cannot create such a user: ${err.code}`);
  }
  let child;
  try {
    await db.query(`GRANT ALL ON \`${TEST_DB_NAME}\`.* TO '${user}'@'%'`);
    child = spawn(process.execPath, ['server.js'], {
      env: {
        ...process.env, ENV_FILE: 'none.env', PORT: '8209', DB_HOST: TEST_DB_HOST, DB_PORT: TEST_DB_PORT, DB_NAME: TEST_DB_NAME,
        DB_USER: user, DB_PASSWORD: 'first-login', JWT_SECRET: 'a', TOKEN_ENCRYPTION_KEY: 'b', ENABLE_BACKGROUND_SCHEDULER: 'false',
      },
    });
    let health;
    for (let i = 0; i < 40 && health?.database !== 'mysql'; i++) {
      await new Promise((r) => setTimeout(r, 250));
      health = await fetch('http://localhost:8209/api/health').then((r) => r.json()).catch(() => null);
    }
    assert.equal(health?.database, 'mysql');
  } finally {
    child?.kill();
    await db.query(`DROP USER '${user}'@'%'`);
  }
});

test('editing a business saves brand voice and default hashtags', async () => {
  const u = await signUp();
  const bizId = await u.business('Novel Roastery');
  const updated = await u.patch(`/api/businesses/${bizId}`, {
    name: 'Novel Specialty Coffee',
    industry: 'Cafe & Roastery',
    brandColor: '#0F766E',
    brandVoice: 'ودود وعملي باللهجة المصرية',
    defaultHashtags: ['NovelCoffee', '#قهوة_مختصة'],
  });
  assert.equal(updated.status, 200);
  const ws = await u.workspace();
  const biz = ws.businesses.find((b) => b.id === bizId);
  assert.equal(biz.name, 'Novel Specialty Coffee');
  assert.equal(biz.brandVoice, 'ودود وعملي باللهجة المصرية');
  assert.deepEqual(biz.defaultHashtags, ['#NovelCoffee', '#قهوة_مختصة']);
});

test('channel organizer moves channels, creates businesses, and OAuth reconnect preserves assignment', async () => {
  const u = await signUp();
  const bizA = await u.business('Brand A');
  const bizB = await u.business('Brand B');
  await u.link('facebook', bizA);
  let ws = await u.workspace();
  assert.ok(ws.accounts.length >= 1, 'OAuth imported at least one Meta channel');
  const fbAcc = ws.accounts.find((a) => a.platform === 'facebook');
  assert.equal(fbAcc.businessId, bizA);

  // Move single channel via PATCH /api/accounts/:id
  const moved = await u.patch(`/api/accounts/${fbAcc.id}`, { businessId: bizB });
  assert.equal(moved.status, 200);
  ws = await u.workspace();
  assert.equal(ws.accounts.find((a) => a.id === fbAcc.id).businessId, bizB);

  // Reconnecting Facebook OAuth under bizA must NOT overwrite the user's manual assignment to bizB
  await u.link('facebook', bizA);
  ws = await u.workspace();
  assert.equal(ws.accounts.find((a) => a.id === fbAcc.id).businessId, bizB, 'OAuth reconnect preserved assigned business');

  // Bulk-assign into a newly created business
  const bulkRes = await u.post('/api/accounts/bulk-assign', {
    accountIds: ws.accounts.map((a) => a.id),
    newBusiness: { name: 'Agency Client X', industry: 'Retail', brandColor: '#2563EB' },
  });
  assert.equal(bulkRes.status, 200);
  assert.equal(bulkRes.json.updatedCount, ws.accounts.length);
  ws = await u.workspace();
  for (const acc of ws.accounts) {
    assert.equal(acc.businessId, bulkRes.json.businessId);
  }
});

test('auto-organize creates one business per Facebook page and pairs linked Instagram accounts', async () => {
  const u = await signUp();
  await u.link('facebook');
  const beforeWs = await u.workspace();
  const fbPages = beforeWs.accounts.filter((a) => a.platform === 'facebook');
  const igAccounts = beforeWs.accounts.filter((a) => a.platform === 'instagram');
  assert.ok(fbPages.length >= 1);

  const res = await u.post('/api/businesses/auto-organize', {});
  assert.equal(res.status, 200);
  assert.ok(res.json.createdCount >= fbPages.length);
  assert.ok(res.json.assignedCount >= fbPages.length);

  const afterWs = await u.workspace();
  const afterFb = afterWs.accounts.filter((a) => a.platform === 'facebook');
  const afterIg = afterWs.accounts.filter((a) => a.platform === 'instagram');
  for (const fb of afterFb) {
    assert.ok(fb.businessId, 'FB page assigned to a business');
    const biz = afterWs.businesses.find((b) => b.id === fb.businessId);
    assert.ok(biz, 'Business exists for FB page');
  }
  if (igAccounts.length > 0 && afterFb.length === 1) {
    // When IG is linked to the FB page, auto-organize places it in the same business
    assert.equal(afterIg[0].businessId, afterFb[0].businessId);
  }
});

test('external client approval link reviews, approves, requests edits, and revokes safely', async () => {
  const u = await signUp();
  const bizId = await u.business('Novel Agency Client');
  const postId = await u.draft({
    businessId: bizId,
    title: 'Ramadan Campaign',
    content: 'Main copy',
    status: 'pending_approval',
    scheduledAt: new Date(Date.now() + 86400_000).toISOString(),
  });

  const created = await u.post('/api/approvals/links', {
    businessId: bizId,
    title: 'Q2 Content Plan',
    expiresInDays: 7,
  });
  assert.equal(created.status, 201);
  assert.ok(created.json.url.includes('?review='));
  const rawToken = new URL(created.json.url).searchParams.get('review');
  const [[row]] = await db.query('SELECT * FROM approval_links WHERE id = ?', [created.json.id]);
  assert.ok(!JSON.stringify(row).includes(rawToken), 'raw review token is never stored');

  // Public client GET requires no auth header
  const pub = await call('GET', `/api/public/review/${rawToken}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.json.business.name, 'Novel Agency Client');
  assert.equal(pub.json.posts.length, 1);

  // Client requests edits
  const reqEdit = await call('POST', `/api/public/review/${rawToken}/posts/${postId}`, {
    body: { decision: 'request_changes', clientName: 'Ahmed', note: 'Change price to 499' },
  });
  assert.equal(reqEdit.status, 200);
  assert.equal(reqEdit.json.status, 'draft');
  assert.ok(reqEdit.json.approvalNote.includes('Ahmed'));

  // Back with the team, the draft is out of the client's sight and reach
  assert.equal((await call('GET', `/api/public/review/${rawToken}`)).json.posts.length, 0);
  const early = await call('POST', `/api/public/review/${rawToken}/posts/${postId}`, { body: { decision: 'approve' } });
  assert.equal(early.status, 404, 'a draft cannot be approved');
  const note = async () => (await db.query('SELECT approval_note FROM posts WHERE id = ?', [postId]))[0][0].approval_note;
  assert.ok((await note()).includes('499'), 'the team can read what to change');
  assert.equal((await u.patch(`/api/posts/${postId}`, { content: 'Price 499', status: 'pending_approval' })).status, 200);
  assert.equal(await note(), '', 'a new round starts clean');

  // Client approves
  const approved = await call('POST', `/api/public/review/${rawToken}/posts/${postId}`, {
    body: { decision: 'approve', clientName: 'Ahmed', note: 'Looks great!' },
  });
  assert.equal(approved.status, 200);
  assert.equal(approved.json.status, 'scheduled');

  // Revoking immediately invalidates the link
  assert.equal((await u.delete(`/api/approvals/links/${created.json.id}`)).status, 200);
  assert.equal((await call('GET', `/api/public/review/${rawToken}`)).status, 404);
});

test('a client approval never publishes at once and never schedules without a date', async () => {
  const u = await signUp();
  const businessId = await u.business('Dates Client');
  const link = await u.post('/api/approvals/links', { businessId });
  const token = new URL(link.json.url).searchParams.get('review');
  const approve = (id) => call('POST', `/api/public/review/${token}/posts/${id}`, { body: { decision: 'approve', clientName: 'Mona' } });
  const row = async (id) => (await db.query('SELECT status, approval_note FROM posts WHERE id = ?', [id]))[0][0];

  const undated = await u.draft({ businessId, status: 'pending_approval' });
  const overdue = await u.draft({ businessId, status: 'pending_approval', scheduledAt: PAST });
  for (const id of [undated, overdue]) {
    const res = await approve(id);
    assert.equal(res.status, 200);
    assert.equal(res.json.status, 'pending_approval');
    assert.equal((await row(id)).status, 'pending_approval');
    assert.ok((await row(id)).approval_note.includes('Mona'), 'the approval is kept');
  }
  const seen = await call('GET', `/api/public/review/${token}`);
  assert.deepEqual(seen.json.posts.map((p) => p.clientApproved), [true, true]);

  // The team side has the same rule, and picking a date finishes the job
  const refused = await u.patch(`/api/posts/${undated}`, { status: 'scheduled' });
  assert.equal(refused.json.code, 'post/needs-date');
  assert.equal((await u.post('/api/posts', { title: 't', content: 'c', platforms: ['x'], businessId, status: 'scheduled' })).status, 400);
  const scheduledAt = new Date(Date.now() + 86400_000).toISOString();
  assert.equal((await u.patch(`/api/posts/${undated}`, { status: 'scheduled', scheduledAt })).status, 200);
  assert.ok((await row(undated)).approval_note.includes('Mona'), 'a new date keeps the approval');

  // Changing the text after the approval drops it
  await u.patch(`/api/posts/${overdue}`, { content: 'something else' });
  assert.equal((await row(overdue)).approval_note, '');
});

test('crisis pause holds scheduled posts for a business until resumed', async () => {
  const u = await signUp();
  const bizId = await u.business('Crisis Test Brand');
  await u.post('/api/accounts', {
    businessId: bizId,
    platform: 'x',
    displayName: 'X',
    handle: '@x',
    autoPublish: true,
    webhookUrl: 'https://hook.example.com/ok',
  });
  const postId = await u.draft({ businessId: bizId, status: 'scheduled', scheduledAt: PAST });

  // Enable Crisis Pause
  const paused = await u.patch(`/api/businesses/${bizId}`, { publishingPaused: true });
  assert.equal(paused.status, 200);
  assert.equal(paused.json.publishingPaused, true);
  await u.post('/api/cron/publish-due');
  const [[stillScheduled]] = await db.query('SELECT status FROM posts WHERE id = ?', [postId]);
  assert.equal(stillScheduled.status, 'scheduled', 'paused business posts are held');

  // Resume schedule
  assert.equal((await u.patch(`/api/businesses/${bizId}`, { publishingPaused: false })).status, 200);
  await u.post('/api/cron/publish-due');
  const [[afterResume]] = await db.query('SELECT status FROM posts WHERE id = ?', [postId]);
  assert.equal(afterResume.status, 'published', 'resumed business posts publish normally');
});

test('carousel mediaUrls, per-platform overrides, inbox metadata, and AI report summary work end-to-end', async () => {
  const u = await signUp();
  const bizId = await u.business('Pro Studio Brand');
  const postId = await u.draft({
    businessId: bizId,
    title: 'Multi-Slide Launch',
    content: 'Default caption',
    platforms: ['facebook', 'instagram', 'x'],
    postFormat: 'carousel',
    mediaType: 'carousel',
    mediaUrls: ['https://cdn.example.com/1.jpg', 'https://cdn.example.com/2.jpg'],
    platformOverrides: { x: { content: 'Short tweet version!' } },
  });
  assert.ok(postId);

  const inboxCreated = await u.post('/api/inbox', {
    businessId: bizId,
    platform: 'instagram',
    senderName: 'Mona',
    message: 'بكام السعر؟',
  });
  assert.equal(inboxCreated.status, 201);
  assert.equal(
    (await u.patch(`/api/inbox/${inboxCreated.json.id}`, { assignedTo: 'Sara', category: 'lead' })).status,
    200
  );

  const ws = await u.workspace();
  const savedPost = ws.posts.find((p) => p.id === postId);
  assert.equal(savedPost.postFormat, 'carousel');
  assert.deepEqual(savedPost.mediaUrls, ['https://cdn.example.com/1.jpg', 'https://cdn.example.com/2.jpg']);
  assert.equal(savedPost.platformOverrides.x.content, 'Short tweet version!');

  const savedInbox = ws.inbox.find((i) => i.id === inboxCreated.json.id);
  assert.equal(savedInbox.assignedTo, 'Sara');
  assert.equal(savedInbox.category, 'lead');

  const reportSummary = await u.post('/api/ai/report-summary', {
    businessName: 'Pro Studio Brand',
    language: 'ar',
    rangeLabel: 'آخر 30 يوم',
    metrics: { impressions: 12000, engagements: 840, engagementRate: 7, publishedCount: 14, followers: 5200 },
  });
  assert.equal(reportSummary.status, 200);
  assert.ok(reportSummary.json.summary.includes('Pro Studio Brand'));
  assert.ok(reportSummary.json.recommendations.length >= 3);
});

test('smart content queue avoids collisions, optimal times respond, and AI rewrites captions per platform', async () => {
  const u = await signUp();
  const bizId = await u.business('Queue Studio Brand');

  // Default slots load cleanly even before custom configuration
  const initial = await u.get(`/api/queue/slots?businessId=${encodeURIComponent(bizId)}`);
  assert.equal(initial.status, 200);
  assert.ok(Array.isArray(initial.json.slots) && initial.json.slots.length >= 1);
  assert.ok(Array.isArray(initial.json.nextSlots) && initial.json.nextSlots.length >= 1);

  // Configure custom daily slots
  const saved = await call('PUT', '/api/queue/slots', {
    token: u.token,
    body: {
      businessId: bizId,
      slots: [
        { dayOfWeek: 0, timeHhmm: '20:00', enabled: true },
        { dayOfWeek: 2, timeHhmm: '20:00', enabled: true },
        { dayOfWeek: 4, timeHhmm: '20:00', enabled: true },
      ],
    },
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.slots.length, 3);

  // Request next open slot and schedule a post into it
  const slot1 = await u.post('/api/queue/next-slot', { businessId: bizId });
  assert.equal(slot1.status, 200);
  assert.ok(slot1.json.nextSlotIso, 'first open slot returned');

  await u.draft({
    businessId: bizId,
    title: 'Queued Post #1',
    content: 'Occupying first queue slot',
    status: 'scheduled',
    scheduledAt: slot1.json.nextSlotIso,
  });

  // Request next open slot again, must skip the occupied time!
  const slot2 = await u.post('/api/queue/next-slot', { businessId: bizId });
  assert.equal(slot2.status, 200);
  assert.ok(slot2.json.nextSlotIso);
  assert.notEqual(slot2.json.nextSlotIso, slot1.json.nextSlotIso, 'queue skips already occupied scheduled time');

  // Optimal Send Times returns valid slots (baseline when <3 published posts with metrics)
  const best = await u.get(`/api/queue/best-times?businessId=${encodeURIComponent(bizId)}`);
  assert.equal(best.status, 200);
  assert.equal(best.json.source, 'industry_baseline');
  assert.ok(best.json.slots.length >= 3);

  // AI Per-Platform Rewrite tailors caption cleanly (X respects 280 chars)
  const longText = 'إطلاق جديد من Novel Social لإدارة محتوى السوشيال ميديا باحترافية كاملة '.repeat(6);
  const rewrittenX = await u.post('/api/ai/rewrite-platform', {
    content: longText,
    platform: 'x',
    language: 'ar',
    businessName: 'Queue Studio Brand',
  });
  assert.equal(rewrittenX.status, 200);
  assert.ok(rewrittenX.json.content.length > 0 && rewrittenX.json.content.length <= 280);
});



