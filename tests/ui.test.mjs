// The real screens in a real browser: signing up, writing and publishing posts, the inbox, team invitations and phones.
// Tests the built app, so run it with "npm run test:ui". Needs Chrome or Edge, or "npx playwright install chromium".
// Uses a disposable MySQL database, a fake mail server and fake platforms. See security.test.mjs for the settings.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import { chromium } from 'playwright';
import { mailTo, startFakeMail } from './fake-mail.mjs';

const { TEST_DB_HOST = '127.0.0.1', TEST_DB_PORT, TEST_DB_NAME, TEST_DB_USER, TEST_DB_PASSWORD } = process.env;
if (!TEST_DB_PORT || !TEST_DB_NAME) throw new Error('Set TEST_DB_PORT, TEST_DB_NAME, TEST_DB_USER and TEST_DB_PASSWORD');
if (!fs.existsSync('dist/index.html')) throw new Error('Build the app first: npm run build');

const MAILS = 'http://localhost:8231'; // new accounts must confirm their email here
const BARE = 'http://localhost:8232';
const PASSWORD = 'test-password-1';
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 375, height: 760 };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'novel-social-ui-'));
const newEmail = () => `u${crypto.randomBytes(5).toString('hex')}@example.test`;
const children = [];
let browser, smtp, contexts = [], crashes = [];

async function startServer(base, extra = {}) {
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
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d));
  for (let i = 0; ; i++) {
    const health = await fetch(`${base}/api/health`).then((r) => r.json()).catch(() => null);
    if (health?.database === 'mysql') return;
    if (i > 60) throw new Error(`Server did not start: ${stderr}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function openBrowser() {
  const errors = [];
  for (const channel of [undefined, 'chrome', 'msedge']) {
    try {
      return await chromium.launch({ channel });
    } catch (err) {
      errors.push(err.message.split('\n')[0]);
    }
  }
  throw new Error(`No browser found: ${errors.join(' | ')}`);
}

before(async () => {
  fs.writeFileSync(path.join(tmp, 'requests.log'), '');
  smtp = await startFakeMail();
  await startServer(BARE);
  await startServer(MAILS, { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.address().port), SMTP_FROM: 'app@example.test' });
  browser = await openBrowser();
  await account(); // the first account of an empty database becomes admin
});
after(async () => {
  await browser?.close();
  children.forEach((c) => c.kill());
  smtp?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});
afterEach(async () => {
  await Promise.all(contexts.map((c) => c.close()));
  const found = crashes;
  contexts = [];
  crashes = [];
  assert.deepEqual(found, [], 'errors inside the page');
});

/** A separate visitor: own storage, own sign-in. */
async function visitor({ viewport = DESKTOP, token = '' } = {}) {
  const context = await browser.newContext({ viewport, locale: 'ar-EG' });
  contexts.push(context);
  context.setDefaultTimeout(10_000);
  if (token) await context.addInitScript((t) => localStorage.setItem('novel_social_auth_token', t), token);
  const page = await context.newPage();
  page.on('pageerror', (err) => crashes.push(err.message));
  return page;
}
async function api(method, url, { token, body } = {}) {
  const res = await fetch(BARE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body && JSON.stringify(body),
  });
  const json = await res.json();
  assert.ok(res.ok, `${method} ${url}: ${JSON.stringify(json)}`);
  return json;
}
/** A ready account with one business. */
async function account() {
  const email = newEmail();
  const { token } = await api('POST', '/api/auth/register', { body: { email, password: PASSWORD, displayName: 'Nour' } });
  const { id: businessId } = await api('POST', '/api/businesses', { token, body: { name: 'Lumi Cafe', industry: 'cafe' } });
  return { email, token, businessId };
}
const workspace = (token) => api('GET', '/api/workspace', { token });
const toast = (page, text) => page.locator('.toast', { hasText: text }).first().waitFor();
const fillSignUp = async (page, email, password = PASSWORD) => {
  await page.fill('#auth-name-input', 'Nour');
  await page.fill('#auth-email-input', email);
  await page.fill('#auth-password-input', password);
  await page.fill('#auth-confirm-password-input', password);
  await page.click('#auth-submit-btn');
};

test('language and theme choice are remembered', async () => {
  const { token } = await account();
  const page = await visitor({ token });
  await page.goto(BARE);
  const initialTheme = await page.evaluate(() => document.documentElement.dataset.theme);
  assert.equal(initialTheme, 'dark');
  await page.click('#lang-toggle-btn');
  await page.click('#theme-toggle-btn');
  await page.reload();
  await page.locator('#nav-composer', { hasText: /[a-z]/i }).waitFor();
  const root = await page.evaluate(() => ({ dir: document.documentElement.dir, theme: document.documentElement.dataset.theme }));
  assert.deepEqual(root, { dir: 'ltr', theme: 'light' });
});

test('the home page menu works on a phone, and a visitor can leave the preview', async () => {
  const page = await visitor({ viewport: { width: 360, height: 740 } });
  await page.goto(BARE);
  await page.click('#landing-menu-btn');
  for (const href of ['#features', '#mobile-app', 'https://novelallin.com']) {
    const box = await page.locator(`.landing-menu nav a[href="${href}"]`).boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 360, `${href} is on the screen`);
  }
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  const before = await theme();
  await page.locator('.landing-menu-group button').nth(1).click();
  assert.notEqual(await theme(), before, 'the theme changes from the menu');
  await page.click('#landing-menu-signin');
  await page.locator('#auth-email-input').waitFor();
  assert.equal(await page.locator('.landing-menu').count(), 0, 'the menu closes');
  await page.reload();
  await page.click('#landing-menu-btn');
  await page.keyboard.press('Escape');
  await page.locator('.landing-menu').waitFor({ state: 'detached' });

  const home = page.locator('.landing-hero');
  const exits = [
    () => page.click('#preview-exit-btn'),
    () => page.goBack(),
    async () => {
      await page.locator('.mobile-brand .icon-btn').click();
      await page.locator('.logo-link:visible').click();
    },
  ];
  for (const leave of exits) {
    await page.click('#landing-preview-btn');
    await page.locator('#preview-exit-btn').waitFor();
    await leave();
    await home.waitFor();
  }
});

test('signing up: short password, confirmation email, then the app opens', async () => {
  const email = newEmail();
  const page = await visitor();
  await page.goto(MAILS);
  await page.click('#hero-signup-btn');
  await fillSignUp(page, email, 'short12');
  // The browser itself points at the field and nothing is sent
  await page.locator('#auth-password-input:invalid').waitFor();
  assert.equal(await mailTo(email, 0, 5), '');
  await page.fill('#auth-password-input', PASSWORD);
  await page.fill('#auth-confirm-password-input', PASSWORD);
  await page.click('#auth-submit-btn');
  await page.getByText('رابط التأكيد').waitFor();

  const link = /http\S+#verify=\S+/.exec(await mailTo(email))[0];
  await page.goto(link);
  await page.fill('#auth-password-input', PASSWORD);
  await page.click('#auth-submit-btn');
  await page.locator('#nav-overview').waitFor();
  assert.ok(!page.url().includes('verify'), 'the link does not stay in the address bar');
});

test('signing out and in, with a clear message for a wrong password', async () => {
  const { email, token } = await account();
  const page = await visitor();
  await page.goto(BARE);
  await page.evaluate((t) => localStorage.setItem('novel_social_auth_token', t), token);
  await page.reload();
  await page.click('#signout-btn');
  await page.click('#hero-signin-btn');
  await page.fill('#auth-email-input', email);
  await page.fill('#auth-password-input', 'wrong-password');
  await page.click('#auth-submit-btn');
  await page.getByRole('alert').filter({ hasText: 'غير صحيحة' }).waitFor();
  await page.fill('#auth-password-input', PASSWORD);
  await page.click('#auth-submit-btn');
  await page.locator('#nav-overview').waitFor();
});

test('adding a business shows it at once', async () => {
  const { token } = await account();
  const page = await visitor({ token });
  await page.goto(BARE);
  await page.click('#nav-businesses');
  await page.click('#businesses-add-btn');
  await page.fill('#business-name-input', 'Second Shop');
  await page.fill('#business-industry-input', 'retail');
  await page.click('.modal-card button[type=submit]');
  await page.locator('article', { hasText: 'Second Shop' }).waitFor();
  assert.ok((await workspace(token)).businesses.some((b) => b.name === 'Second Shop'));
});

test('a post is kept while writing, needs text, and publishes to the channel', async () => {
  const { token, businessId } = await account();
  await api('POST', '/api/accounts', { token, body: { businessId, platform: 'x', displayName: 'X', handle: '@x', autoPublish: true, webhookUrl: 'https://hook.example.com/ok' } });
  const page = await visitor({ token });
  await page.goto(BARE);
  await page.click('#nav-composer');
  // Only X stays selected
  for (const chip of await page.locator('[id^=composer-platform-].selected').all().then((all) => Promise.all(all.map((c) => c.getAttribute('id'))))) {
    if (chip !== 'composer-platform-x') await page.click(`#${chip}`);
  }
  if (!(await page.locator('#composer-platform-x.selected').count())) await page.click('#composer-platform-x');
  await page.click('#composer-publish-now-btn');
  await page.getByRole('alert').waitFor();

  await page.fill('#composer-title-input', 'Launch');
  await page.fill('#composer-caption-textarea', 'Hello from the browser');
  await page.click('#nav-inbox');
  await page.click('#nav-composer');
  assert.equal(await page.inputValue('#composer-caption-textarea'), 'Hello from the browser');

  const saved = page.waitForResponse((r) => /\/api\/posts/.test(r.url()) && r.request().method() !== 'GET');
  await page.click('#composer-publish-now-btn');
  await saved;
  let post;
  for (let i = 0; i < 50 && post?.status !== 'published'; i++) {
    await new Promise((r) => setTimeout(r, 100));
    post = (await workspace(token)).posts.find((p) => p.title === 'Launch');
  }
  assert.equal(post?.status, 'published');
  assert.match(fs.readFileSync(path.join(tmp, 'requests.log'), 'utf8'), /Hello from the browser/);
});

test('a reply that cannot be sent is shown as saved only', async () => {
  const { token, businessId } = await account();
  await api('POST', '/api/inbox', { token, body: { businessId, platform: 'x', senderName: 'Sara', message: 'Do you deliver?' } });
  const page = await visitor({ token });
  await page.goto(BARE);
  await page.click('#nav-inbox');
  await page.locator('.inbox-list').getByText('Sara').click();
  await page.locator('.inbox-detail').getByText('Do you deliver?').waitFor();
  await page.fill('#inbox-reply-input', 'Yes, every day');
  await page.click('#inbox-send-reply-btn');
  await page.locator('.inbox-detail').getByText('Yes, every day').waitFor();
  const [item] = (await workspace(token)).inbox;
  assert.deepEqual([item.replyText, item.status], ['Yes, every day', 'unread']);
});

test('an invited editor joins and does not see what only the owner may use', async () => {
  const owner = await account();
  const ownerPage = await visitor({ token: owner.token });
  await ownerPage.goto(BARE);
  await ownerPage.click('#nav-team');
  await ownerPage.click('#team-invite-btn');
  const email = newEmail();
  const form = ownerPage.locator('form.modal-card');
  await form.locator('input').first().fill('Editor');
  await form.locator('input[type=email]').fill(email);
  await form.locator('select').selectOption('editor');
  await form.locator('button[type=submit]').click();
  const link = await ownerPage.inputValue('#team-invite-link');

  const page = await visitor();
  await page.goto(link);
  await page.locator('#auth-name-input').waitFor();
  await fillSignUp(page, email);
  await toast(page, 'انضميت للفريق');
  await page.locator('#business-switcher-select', { hasText: 'Lumi Cafe' }).waitFor();
  await page.locator('#nav-composer').waitFor();
  assert.equal(await page.locator('#nav-team').count(), 0);
});

test('every section opens on a phone without sideways scrolling, in both languages', async () => {
  const { token } = await account();
  const page = await visitor({ viewport: PHONE, token });
  await page.goto(BARE);
  for (const lang of ['ar', 'en']) {
    await page.evaluate((l) => localStorage.setItem('novel_social_lang', l), lang);
    await page.reload();
    for (const section of ['overview', 'businesses', 'composer', 'calendar', 'inbox', 'analytics', 'media', 'channels', 'team']) {
      await page.locator('.mobile-brand .icon-btn').click();
      await page.locator(`#nav-${section}:visible`).click();
      await page.locator('.main-area .page-title').first().waitFor();
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(extra <= 1, `${section} (${lang}) is ${extra}px too wide`);
    }
  }
});
