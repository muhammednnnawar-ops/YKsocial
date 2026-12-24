import crypto from 'node:crypto';
import dns from 'node:dns';
import fs from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import mysql from 'mysql2/promise';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load local .env file on HostArmada / VPS without overriding existing env vars
const ENV_FILE = process.env.ENV_FILE || path.join(__dirname, '.env');
function loadDotEnv() {
  if (!fs.existsSync(ENV_FILE)) return;
  const lines = fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (val && !process.env[key]) {
      process.env[key] = val;
    }
  }
}
loadDotEnv();

// Without a secret, anyone could forge sessions. If none is configured, create one and keep it in .env.
if (!process.env.JWT_SECRET && !process.env.TOKEN_ENCRYPTION_KEY) {
  const secret = () => crypto.randomBytes(32).toString('hex');
  fs.appendFileSync(ENV_FILE, `\nJWT_SECRET=${secret()}\nTOKEN_ENCRYPTION_KEY=${secret()}\n`, { mode: 0o600 });
  // Read it back: if several workers start together, they all use the first entry written.
  loadDotEnv();
  if (!process.env.JWT_SECRET || !process.env.TOKEN_ENCRYPTION_KEY) throw new Error('Could not create server secrets.');
  console.warn(`No server secrets were configured, so new ones were saved to ${ENV_FILE}. Everyone must sign in again.`);
}

const UPLOADS_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// MySQL Connection Pool (HostArmada cPanel MySQL)
const DB_HOST = process.env.DB_HOST || '127.0.0.1';
const pool = mysql.createPool({
  host: DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  database: process.env.DB_NAME || 'novelall_social',
  user: process.env.DB_USER || 'novelall_soc',
  password: process.env.DB_PASSWORD || '',
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4',
  // MySQL 8.4 hides the password behind the server's public key, or needs an encrypted connection.
  // The key can only be swapped by someone on the network between the two, so accept it on this computer only.
  allowPublicKeyRetrieval: ['localhost', '127.0.0.1', '::1'].includes(DB_HOST),
  ...(process.env.DB_SSL === 'on' ? { ssl: {} } : {}),
});

let dbReady = false;
let dbError = '';

async function initDatabase() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(64) PRIMARY KEY,
        email VARCHAR(190) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        display_name VARCHAR(120) NOT NULL,
        role VARCHAR(20) NOT NULL DEFAULT 'user',
        status VARCHAR(20) NOT NULL DEFAULT 'active',
        plan VARCHAR(20) NOT NULL DEFAULT 'free',
        created_at VARCHAR(40) NOT NULL,
        last_seen_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS businesses (
        id VARCHAR(64) PRIMARY KEY,
        owner_id VARCHAR(64) NOT NULL,
        name VARCHAR(120) NOT NULL,
        industry VARCHAR(80) NOT NULL,
        brand_color VARCHAR(16) NOT NULL DEFAULT '#D94E2A',
        timezone VARCHAR(64) NOT NULL DEFAULT 'Africa/Cairo',
        website VARCHAR(255) DEFAULT '',
        description TEXT,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_biz_owner (owner_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS social_accounts (
        id VARCHAR(128) PRIMARY KEY,
        owner_id VARCHAR(64) NOT NULL,
        business_id VARCHAR(64) DEFAULT '',
        platform VARCHAR(32) NOT NULL,
        handle VARCHAR(100) NOT NULL,
        display_name VARCHAR(120) NOT NULL,
        status VARCHAR(32) NOT NULL DEFAULT 'connected',
        followers_count INT NOT NULL DEFAULT 0,
        engagement_rate DOUBLE NOT NULL DEFAULT 0,
        monthly_reach INT NOT NULL DEFAULT 0,
        auto_publish TINYINT(1) NOT NULL DEFAULT 1,
        webhook_url VARCHAR(320) DEFAULT '',
        oauth_connected TINYINT(1) NOT NULL DEFAULT 0,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_acc_owner (owner_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS posts (
        id VARCHAR(64) PRIMARY KEY,
        owner_id VARCHAR(64) NOT NULL,
        business_id VARCHAR(64) DEFAULT '',
        title VARCHAR(180) NOT NULL,
        content TEXT NOT NULL,
        platforms_json TEXT NOT NULL,
        status VARCHAR(32) NOT NULL DEFAULT 'draft',
        scheduled_at VARCHAR(40) DEFAULT NULL,
        published_at VARCHAR(40) DEFAULT NULL,
        media_url VARCHAR(500) DEFAULT '',
        media_type VARCHAR(24) NOT NULL DEFAULT 'none',
        hashtags_json TEXT NOT NULL,
        campaign VARCHAR(120) DEFAULT '',
        first_comment TEXT,
        approval_note TEXT,
        metrics_json TEXT NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_post_owner (owner_id),
        INDEX idx_post_status (status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS inbox_items (
        id VARCHAR(64) PRIMARY KEY,
        owner_id VARCHAR(64) NOT NULL,
        business_id VARCHAR(64) DEFAULT '',
        platform VARCHAR(32) NOT NULL,
        type VARCHAR(24) NOT NULL DEFAULT 'comment',
        sender_name VARCHAR(120) NOT NULL,
        sender_handle VARCHAR(100) NOT NULL,
        message TEXT NOT NULL,
        sentiment VARCHAR(24) NOT NULL DEFAULT 'neutral',
        status VARCHAR(24) NOT NULL DEFAULT 'unread',
        reply_text TEXT,
        replied_at VARCHAR(40) DEFAULT NULL,
        created_at VARCHAR(40) NOT NULL,
        INDEX idx_inbox_owner (owner_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS media_assets (
        id VARCHAR(64) PRIMARY KEY,
        owner_id VARCHAR(64) NOT NULL,
        business_id VARCHAR(64) DEFAULT '',
        title VARCHAR(140) NOT NULL,
        url VARCHAR(500) NOT NULL,
        type VARCHAR(24) NOT NULL DEFAULT 'image',
        folder VARCHAR(80) NOT NULL DEFAULT 'General',
        aspect_ratio VARCHAR(24) NOT NULL DEFAULT '16:9',
        tags_json TEXT NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        INDEX idx_media_owner (owner_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS team_members (
        id VARCHAR(64) PRIMARY KEY,
        owner_id VARCHAR(64) NOT NULL,
        business_id VARCHAR(64) DEFAULT '',
        name VARCHAR(120) NOT NULL,
        email VARCHAR(190) NOT NULL,
        role VARCHAR(24) NOT NULL DEFAULT 'editor',
        status VARCHAR(24) NOT NULL DEFAULT 'invited',
        assigned_platforms_json TEXT NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        INDEX idx_team_owner (owner_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS activity_logs (
        id VARCHAR(64) PRIMARY KEY,
        owner_id VARCHAR(64) NOT NULL,
        business_id VARCHAR(64) DEFAULT '',
        action VARCHAR(64) NOT NULL,
        summary VARCHAR(300) NOT NULL,
        platforms_json TEXT NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        INDEX idx_log_owner (owner_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS oauth_tokens (
        id VARCHAR(160) PRIMARY KEY,
        owner_id VARCHAR(64) NOT NULL,
        business_id VARCHAR(64) NOT NULL,
        platform VARCHAR(32) NOT NULL,
        encrypted_payload MEDIUMTEXT NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_oauth_owner (owner_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS app_settings (
        id VARCHAR(32) PRIMARY KEY,
        app_name VARCHAR(80) NOT NULL DEFAULT 'Novel Social',
        announcement VARCHAR(400) NOT NULL DEFAULT '',
        registration_open TINYINT(1) NOT NULL DEFAULT 1,
        maintenance_mode TINYINT(1) NOT NULL DEFAULT 0,
        gemini_model VARCHAR(64) NOT NULL DEFAULT 'gemini-2.5-flash',
        updated_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    try {
      await pool.query(
        "ALTER TABLE app_settings ADD COLUMN gemini_model VARCHAR(64) NOT NULL DEFAULT 'gemini-2.5-flash'"
      );
    } catch {
      // Column already exists
    }

    for (const column of [
      'posts ADD COLUMN channel_ids_json TEXT',
      'posts ADD COLUMN publish_results_json TEXT',
      'inbox_items ADD COLUMN external_id VARCHAR(190)',
      'inbox_items ADD COLUMN reply_url VARCHAR(500)',
      'inbox_items ADD COLUMN reply_status VARCHAR(24)',
      'team_members ADD COLUMN user_id VARCHAR(64)',
      'team_members ADD COLUMN invite_hash VARCHAR(64)',
      'team_members ADD COLUMN invite_expires_at VARCHAR(40)',
      'users ADD COLUMN reset_hash VARCHAR(64)',
      'users ADD COLUMN reset_expires_at VARCHAR(40)',
      'users ADD COLUMN sessions_valid_from BIGINT NOT NULL DEFAULT 0',
      // 0 = registered but not confirmed yet, and never signed in. Accounts from before this column count as confirmed
      'users ADD COLUMN email_verified TINYINT NOT NULL DEFAULT 1',
      'users ADD COLUMN verify_hash VARCHAR(64)',
      'users ADD COLUMN verify_expires_at VARCHAR(40)',
    ]) {
      try {
        await pool.query(`ALTER TABLE ${column}`);
      } catch (err) {
        if (err?.code !== 'ER_DUP_FIELDNAME') throw err;
      }
    }

    const now = new Date().toISOString();
    await pool.query(
      `INSERT IGNORE INTO app_settings (id, app_name, announcement, registration_open, maintenance_mode, gemini_model, updated_at)
       VALUES ('global', 'Novel Social', '', 1, 0, 'gemini-2.5-flash', ?)`,
      [now]
    );

    dbReady = true;
    dbError = '';
    console.log('Novel Social MySQL database initialized.');
    convertStoredMessages().catch((err) => console.error('Message encryption error:', err?.message || err));
  } catch (err) {
    dbReady = false;
    dbError = err instanceof Error ? err.message : String(err);
    console.error('MySQL init error:', dbError);
  }
}

initDatabase();

// Express App & CORS
const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  // No other site may show the app inside a frame and trick people into clicking (clickjacking)
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
// One reverse proxy (nginx / LiteSpeed) sits in front of the app and appends the client IP.
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? 1));

// Express 4 ignores rejected promises, which would crash the process. Forward them to the error handler.
for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
  const register = app[method].bind(app);
  app[method] = (route, ...handlers) =>
    register(
      route,
      ...handlers.map((handler) => (req, res, next) => {
        try {
          Promise.resolve(handler(req, res, next)).catch(next);
        } catch (err) {
          next(err);
        }
      })
    );
}

app.use(
  express.json({
    limit: '12mb',
    verify: (req, _res, buf) => {
      // The raw body is needed to check Meta webhook signatures
      if (req.url.startsWith('/api/webhooks/')) req.rawBody = Buffer.from(buf);
    },
  })
);
app.use(express.urlencoded({ extended: false }));

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (
    origin &&
    (origin.startsWith('http://localhost') ||
      origin.startsWith('https://localhost') ||
      origin.startsWith('capacitor://') ||
      origin === 'https://social.novelallin.com' ||
      ALLOWED_ORIGINS.includes(origin))
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Cron-Secret,X-Workspace-Id');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Helpers
const VALID_PLATFORMS = ['facebook', 'instagram', 'tiktok', 'x', 'linkedin', 'youtube', 'snapchat'];
// The other platforms publish through the channel's webhook
const DIRECT_PUBLISH_PLATFORMS = ['facebook', 'instagram'];
const MEDIA_TYPES = ['none', 'image', 'video', 'carousel'];
const INBOX_TYPES = ['comment', 'dm', 'mention', 'review'];
const INBOX_SENTIMENTS = ['positive', 'neutral', 'urgent'];
const INBOX_STATUSES = ['unread', 'replied', 'archived'];
const TEAM_ROLES = ['admin', 'editor', 'approver', 'analyst'];
const PLATFORM_LIMITS = {
  facebook: 63206,
  instagram: 2200,
  tiktok: 2200,
  x: 280,
  linkedin: 3000,
  youtube: 5000,
  snapchat: 250,
};

const OAUTH_PROVIDERS = {
  facebook: {
    envClientId: 'META_APP_ID',
    envClientSecret: 'META_APP_SECRET',
    authUrl: 'https://www.facebook.com/v21.0/dialog/oauth',
    tokenUrl: 'https://graph.facebook.com/v21.0/oauth/access_token',
    scope: process.env.META_FB_SCOPES || 'pages_show_list,pages_read_engagement,pages_manage_posts,business_management',
  },
  instagram: {
    envClientId: 'META_APP_ID',
    envClientSecret: 'META_APP_SECRET',
    authUrl: 'https://www.facebook.com/v21.0/dialog/oauth',
    tokenUrl: 'https://graph.facebook.com/v21.0/oauth/access_token',
    scope: process.env.META_IG_SCOPES || 'pages_show_list,pages_read_engagement,instagram_basic,instagram_content_publish,business_management',
  },
  tiktok: {
    envClientId: 'TIKTOK_CLIENT_KEY',
    envClientSecret: 'TIKTOK_CLIENT_SECRET',
    authUrl: 'https://www.tiktok.com/v2/auth/authorize/',
    tokenUrl: 'https://open.tiktokapis.com/v2/oauth/token/',
    scope: 'user.info.basic,video.publish,video.upload',
  },
  x: {
    envClientId: 'X_CLIENT_ID',
    envClientSecret: 'X_CLIENT_SECRET',
    authUrl: 'https://twitter.com/i/oauth2/authorize',
    tokenUrl: 'https://api.twitter.com/2/oauth2/token',
    scope: 'tweet.read tweet.write users.read offline.access',
  },
  linkedin: {
    envClientId: 'LINKEDIN_CLIENT_ID',
    envClientSecret: 'LINKEDIN_CLIENT_SECRET',
    authUrl: 'https://www.linkedin.com/oauth/v2/authorization',
    tokenUrl: 'https://www.linkedin.com/oauth/v2/accessToken',
    scope: 'openid profile email w_member_social',
  },
  youtube: {
    envClientId: 'YOUTUBE_CLIENT_ID',
    envClientSecret: 'YOUTUBE_CLIENT_SECRET',
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
  },
  snapchat: {
    envClientId: 'SNAPCHAT_CLIENT_ID',
    envClientSecret: 'SNAPCHAT_CLIENT_SECRET',
    authUrl: 'https://accounts.snapchat.com/login/oauth2/authorize',
    tokenUrl: 'https://accounts.snapchat.com/login/oauth2/access_token',
    scope: 'snapchat-marketing-api snapchat-profile-api',
  },
};

function newId(prefix = '') {
  return `${prefix}${crypto.randomBytes(10).toString('hex')}`;
}

function safeJsonParse(str, fallback) {
  try {
    return str ? JSON.parse(str) : fallback;
  } catch {
    return fallback;
  }
}

function oneOf(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

function toIsoDateOrNull(value) {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// Chosen channels per platform: { facebook: ['fb_...'], ... }
function cleanChannelIds(value) {
  const clean = {};
  for (const platform of VALID_PLATFORMS) {
    const ids = value?.[platform];
    if (Array.isArray(ids) && ids.length) clean[platform] = [...new Set(ids.map((id) => String(id).slice(0, 128)))].slice(0, 50);
  }
  return clean;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function safeEqual(a, b) {
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b ?? ''));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

// In-memory rate limiting (per process)
const rateBuckets = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of rateBuckets) if (bucket.resetAt <= now) rateBuckets.delete(key);
}, 60_000).unref();

function isRateLimited(key, limit, windowMs) {
  const now = Date.now();
  let bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    rateBuckets.set(key, bucket);
  }
  bucket.count += 1;
  return bucket.count > limit;
}

// Empty when the proxy does not report the client, so visitors never share one bucket.
function getClientIp(req) {
  const ip = req.ip || '';
  return ip === '::1' || /^(::ffff:)?127\./.test(ip) ? '' : ip;
}

const AUTH_WINDOW_MS = 15 * 60_000;
function tooManyAttempts(res) {
  return res.status(429).json({ error: 'Too many attempts. Please try again later.', code: 'auth/too-many-requests' });
}

// Outgoing user-supplied webhooks must never reach the server's own network
// (separate lists: BlockList treats every IPv4 address as part of ::ffff:0:0/96)
const blockedIpv4 = new net.BlockList();
const blockedIpv6 = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blockedIpv4.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [
  ['::', 96], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['2001::', 32], ['2002::', 16],
  ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
]) blockedIpv6.addSubnet(address, prefix, 'ipv6');

function isBlockedAddress(address) {
  const family = net.isIP(address);
  if (family === 4) return blockedIpv4.check(address, 'ipv4');
  return family !== 6 || blockedIpv6.check(address, 'ipv6');
}

function parseWebhookUrl(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return null;
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && isBlockedAddress(host)) return null;
    if (/(^|\.)localhost\.?$/i.test(host)) return null;
    return url;
  } catch {
    return null;
  }
}

// Checks the address actually used for the connection, so DNS tricks cannot bypass it
function publicOnlyLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    if (!addresses.length || addresses.some((a) => isBlockedAddress(a.address))) {
      return callback(new Error('Webhook host resolves to a blocked address'));
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

function postWebhook(rawUrl, payload, timeoutMs = 7000) {
  return new Promise((resolve, reject) => {
    const url = parseWebhookUrl(rawUrl);
    if (!url) return reject(new Error('Webhook URL is not allowed'));
    const body = JSON.stringify(payload);
    const request = https.request(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
        lookup: publicOnlyLookup,
        signal: AbortSignal.timeout(timeoutMs),
      },
      (response) => {
        response.resume();
        resolve(response.statusCode >= 200 && response.statusCode < 300);
      }
    );
    request.on('error', reject);
    request.end(body);
  });
}

function deriveKey(seed) {
  return crypto.createHash('sha256').update(seed).digest();
}

function getEncryptionKey() {
  return deriveKey(process.env.TOKEN_ENCRYPTION_KEY || process.env.JWT_SECRET);
}

function encryptJson(obj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64url');
}

function decryptJson(b64, key = getEncryptionKey()) {
  const normalized = String(b64 || '').replace(/-/g, '+').replace(/_/g, '/');
  const rawBuf = Buffer.from(normalized, 'base64');
  const iv = rawBuf.subarray(0, 12);
  const tag = rawBuf.subarray(12, 28);
  const enc = rawBuf.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8'));
}

// ---------- Customer messages and replies are encrypted in the database ----------
const SEALED = 'enc:v1:';
// INBOX_ENCRYPTION=off turns the stored messages back into plain text at the next start.
// Do that before going back to a version older than 2.6.0, which cannot read them.
const encryptsMessages = () => process.env.INBOX_ENCRYPTION !== 'off';
const sealText = (text) => (encryptsMessages() ? SEALED + encryptJson(String(text)) : String(text));

// null when no key opens it
function openText(stored) {
  const text = String(stored ?? '');
  if (!text.startsWith(SEALED)) return text;
  try {
    return decryptStoredToken(text.slice(SEALED.length));
  } catch {
    return null;
  }
}

// Brings messages stored under the other setting in line. Safe to stop, repeat, or run in several workers.
async function convertStoredMessages() {
  const needsWork = (value) => Boolean(value) && value.startsWith(SEALED) !== encryptsMessages();
  let lastId = '';
  let converted = 0;
  for (;;) {
    const [rows] = await pool.query('SELECT id, message, reply_text FROM inbox_items WHERE id > ? ORDER BY id LIMIT 500', [lastId]);
    if (!rows.length) break;
    lastId = rows[rows.length - 1].id;
    for (const row of rows) {
      for (const column of ['message', 'reply_text']) {
        const stored = row[column];
        if (!needsWork(stored)) continue;
        const text = openText(stored);
        if (text === null) {
          console.error('Message could not be decrypted:', row.id);
          continue;
        }
        const [result] = await pool.query(`UPDATE inbox_items SET ${column} = ? WHERE id = ? AND ${column} = ?`, [sealText(text), row.id, stored]);
        converted += result.affectedRows;
      }
    }
  }
  if (converted) console.log(`${encryptsMessages() ? 'Encrypted' : 'Decrypted'} ${converted} stored messages.`);
}

// Channel tokens saved before the server had its own encryption key must stay readable.
// Only for rows from our database: never use the old keys for anything a visitor sends.
function decryptStoredToken(payload) {
  const olderSeeds = [process.env.JWT_SECRET, 'novel-social-dev-key'].filter(Boolean);
  for (const key of [getEncryptionKey(), ...olderSeeds.map(deriveKey)]) {
    try {
      return decryptJson(payload, key);
    } catch {
      // try the next key
    }
  }
  throw new Error('Stored value cannot be decrypted with the current keys');
}

// Short-lived encrypted tickets used across OAuth redirects
const OAUTH_STATE_TTL_MS = 10 * 60_000;
const OAUTH_TICKET_TTL_MS = 2 * 60_000;
const usedTickets = new Map();

function sealTicket(kind, data) {
  return encryptJson({ ...data, kind, ts: Date.now(), jti: crypto.randomBytes(12).toString('hex') });
}

function openTicket(raw, kind, ttlMs) {
  try {
    const ticket = decryptJson(raw);
    const age = Date.now() - ticket?.ts;
    return ticket?.kind === kind && age >= 0 && age <= ttlMs ? ticket : null;
  } catch {
    return null;
  }
}

function consumeTicket(ticket) {
  const now = Date.now();
  for (const [jti, expiresAt] of usedTickets) if (expiresAt <= now) usedTickets.delete(jti);
  if (usedTickets.has(ticket.jti)) return false;
  usedTickets.set(ticket.jti, now + OAUTH_STATE_TTL_MS);
  return true;
}

// Per-user webhook credentials: the token identifies the workspace, so callers cannot pick another one
function webhookSignature(uid, platform) {
  return crypto.createHmac('sha256', getEncryptionKey()).update(`webhook:${platform}:${uid}`).digest('base64url');
}

function createWebhookToken(uid, platform) {
  return `${uid}.${webhookSignature(uid, platform)}`;
}

function verifyWebhookToken(token, platform) {
  const [uid, signature] = String(token || '').split('.');
  return uid && signature && safeEqual(signature, webhookSignature(uid, platform)) ? uid : null;
}

// Password hashing (Node built-in scrypt)
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

// Lightweight HMAC-SHA256 JWT
function getJwtSecret() {
  return process.env.JWT_SECRET || process.env.TOKEN_ENCRYPTION_KEY;
}

const SESSION_SECONDS = 60 * 60 * 24 * 30;
function signJwt(payload, expiresInSec = SESSION_SECONDS) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + expiresInSec;
  const body = Buffer.from(JSON.stringify({ ...payload, issuedAt: Date.now(), exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', getJwtSecret()).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

function verifyJwt(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac('sha256', getJwtSecret()).update(`${header}.${body}`).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  const payload = safeJsonParse(Buffer.from(body, 'base64url').toString('utf8'), null);
  if (!payload?.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload;
}

// Changing the password ends every session that started before it. Older tokens carry no issuedAt.
const isSessionRevoked = (decoded, row) =>
  (decoded.issuedAt || (decoded.exp - SESSION_SECONDS) * 1000) < Number(row.sessions_valid_from || 0);

function getAppBaseUrl(req) {
  if (process.env.APP_BASE_URL) return process.env.APP_BASE_URL.replace(/\/$/, '');
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'social.novelallin.com';
  return `${proto}://${host}`;
}

function getAdminEmails() {
  return (process.env.ADMIN_EMAILS || 'muhammednnnawar@gmail.com,nawwar@novelallin.com')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function serializeUser(row) {
  return {
    uid: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    plan: row.plan,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
    emailPending: row.email_verified === 0 || undefined,
  };
}

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const token = authHeader.slice(7).trim();
  const decoded = verifyJwt(token);
  if (!decoded?.uid) {
    return res.status(401).json({ error: 'Invalid or expired session token' });
  }
  try {
    const [rows] = await pool.query(
      "SELECT u.*, (SELECT maintenance_mode FROM app_settings WHERE id = 'global') AS maintenance FROM users u WHERE u.id = ? LIMIT 1",
      [decoded.uid]
    );
    if (!rows.length) return res.status(401).json({ error: 'Account not found' });
    const user = rows[0];
    if (isSessionRevoked(decoded, user)) return res.status(401).json({ error: 'Invalid or expired session token' });
    if (user.status === 'suspended') {
      return res.status(403).json({ error: 'Account is suspended' });
    }
    if (user.maintenance && user.role !== 'admin') return underMaintenance(res);
    req.user = serializeUser(user);
    req.ws = await resolveWorkspace(req.user, String(req.headers['x-workspace-id'] || ''));
    if (!req.ws) {
      return res.status(403).json({ error: 'You no longer have access to this workspace', code: 'workspace/denied' });
    }
    next();
  } catch (err) {
    console.error('Auth lookup error:', err);
    return res.status(500).json({ error: 'Database unavailable' });
  }
}

function underMaintenance(res) {
  return res.status(503).json({ error: 'The app is under maintenance. Please try again later.', code: 'maintenance' });
}

async function isUnderMaintenance() {
  const [rows] = await pool.query("SELECT maintenance_mode FROM app_settings WHERE id = 'global' LIMIT 1");
  return Boolean(rows[0]?.maintenance_mode);
}

// What each team role may do in the owner's workspace. Everyone who joined may read.
// Businesses, the team and OAuth linking always stay with the owner.
const ROLE_PERMISSIONS = {
  owner: ['content', 'publish', 'channels', 'owner'],
  admin: ['content', 'publish', 'channels'],
  approver: ['content', 'publish'],
  editor: ['content'],
  analyst: [],
};

async function firstBusinessId(ownerId) {
  const [rows] = await pool.query('SELECT id FROM businesses WHERE owner_id = ? ORDER BY created_at ASC LIMIT 1', [ownerId]);
  return rows[0]?.id || '';
}

// No header means the user's own workspace. Otherwise the header holds the id of an accepted team membership.
// Checked on every request, so removing a member takes effect immediately.
async function resolveWorkspace(user, membershipId) {
  if (!membershipId) return { id: '', ownerId: user.uid, role: 'owner', businessIds: null, platforms: null };
  const [rows] = await pool.query(
    `SELECT t.* FROM team_members t JOIN users o ON o.id = t.owner_id AND o.status = 'active'
     WHERE t.id = ? AND t.user_id = ? AND t.status = 'active' LIMIT 1`,
    [membershipId, user.uid]
  );
  const m = rows[0];
  if (!m) return null;
  let businessIds = null;
  if (m.business_id) {
    businessIds = [m.business_id];
    // Items saved without a business are shown under the first one
    if ((await firstBusinessId(m.owner_id)) === m.business_id) businessIds.push('');
  }
  return { id: m.id, ownerId: m.owner_id, role: TEAM_ROLES.includes(m.role) ? m.role : 'analyst', businessIds, platforms: safeJsonParse(m.assigned_platforms_json, []) };
}

const can = (permission) => (req, res, next) =>
  ROLE_PERMISSIONS[req.ws.role].includes(permission)
    ? next()
    : res.status(403).json({ error: 'Your team role does not allow this', code: 'workspace/forbidden' });

const mayUsePlatforms = (ws, platforms) => !ws.platforms || platforms.every((p) => ws.platforms.includes(p));
const platformDenied = (res) => res.status(403).json({ error: 'This platform is not assigned to you', code: 'workspace/platform' });

// SQL condition for the rows this workspace member may touch
const scope = (ws, column = 'business_id') =>
  `owner_id = ${mysql.escape(ws.ownerId)}${ws.businessIds ? ` AND ${column} IN (${ws.businessIds.map((id) => mysql.escape(id)).join(', ')})` : ''}`;
const businessFor = (ws, businessId) => (ws.businessIds ? ws.businessIds[0] : String(businessId || '').slice(0, 64));

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

// Health Check
app.get('/api/health', async (_req, res) => {
  if (!dbReady) await initDatabase();
  res.json({
    ok: true,
    service: 'novel-social',
    database: dbReady ? 'mysql' : 'error',
    dbError: dbReady ? undefined : dbError,
    geminiEnabled: Boolean(process.env.GEMINI_API_KEY),
    emailEnabled: canSendEmail(),
    schedulerActive: process.env.ENABLE_BACKGROUND_SCHEDULER !== 'false',
    timestamp: new Date().toISOString(),
  });
});

// App Version & In-App Android Auto-Updater metadata
app.get('/api/app/version', (_req, res) => {
  const fallback = {
    version: '2.1.0',
    versionCode: 2,
    apkUrl: 'https://github.com/muhammednnnawar-ops/novel-social/releases/download/latest-apk/NovelSocial.apk',
    releaseNotesAr: 'تحديث جديد لتحسين الأداء والربط مع المنصات.',
    releaseNotesEn: 'New update with improved performance and channel connectors.',
    forceUpdate: false,
  };
  try {
    const versionFile = path.join(__dirname, 'app-version.json');
    if (fs.existsSync(versionFile)) {
      const parsed = JSON.parse(fs.readFileSync(versionFile, 'utf8'));
      return res.json({ ...fallback, ...parsed });
    }
  } catch (err) {
    console.error('Failed to read app-version.json:', err);
  }
  res.json(fallback);
});

// ================= AUTH ROUTES =================
const MIN_PASSWORD = 8;
const weakPassword = (res) => res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD} characters`, code: 'auth/weak-password' });

// Sends a new confirmation link and ends the request. No session exists before the link is used.
const VERIFY_EMAIL_MS = 24 * 60 * 60_000;
async function askToConfirmEmail(req, res, userId, email) {
  if (!isRateLimited(`verify:${email}`, 3, AUTH_WINDOW_MS)) {
    try {
      const token = crypto.randomBytes(32).toString('base64url');
      await pool.query('UPDATE users SET verify_hash = ?, verify_expires_at = ? WHERE id = ? AND email_verified = 0', [
        hashResetToken(token), new Date(Date.now() + VERIFY_EMAIL_MS).toISOString(), userId,
      ]);
      const link = `${getAppBaseUrl(req)}/#verify=${token}`;
      await sendEmail(
        email,
        'أكّد بريدك في Novel Social | Confirm your email',
        `افتح الرابط ده واكتب كلمة المرور اللي اخترتها عشان تأكد حسابك. الرابط شغال لمدة 24 ساعة:\n${link}\n\nلو مش إنت اللي سجلت، تجاهل الرسالة.\n\nOpen this link and enter the password you chose to confirm your account. It works for 24 hours:\n${link}\n\nIf you did not sign up, ignore this email.\n`
      );
    } catch (err) {
      console.error('Confirmation email failed:', err?.message || err);
      return res.status(503).json({ error: 'The confirmation email could not be sent. Check the address or try again later.', code: 'auth/email-failed' });
    }
  }
  res.status(403).json({ error: 'Open the link we sent to your email to confirm your account.', code: 'auth/verify-email' });
}

app.post('/api/auth/register', async (req, res) => {
  try {
    if (!dbReady) await initDatabase();
    const { displayName = '', email = '', password = '' } = req.body || {};
    const cleanEmail = String(email).trim().toLowerCase();
    const cleanName = String(displayName).trim().slice(0, 120);
    const cleanPass = String(password);

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Invalid email address', code: 'auth/invalid-email' });
    }
    if (cleanPass.length < MIN_PASSWORD) return weakPassword(res);
    const ip = getClientIp(req);
    if (ip && isRateLimited(`register:${ip}`, 20, AUTH_WINDOW_MS)) return tooManyAttempts(res);

    const [settingsRows] = await pool.query('SELECT * FROM app_settings WHERE id = ? LIMIT 1', ['global']);
    const regOpen = !settingsRows.length || Boolean(settingsRows[0].registration_open);
    const [[countRow]] = await pool.query('SELECT COUNT(*) AS cnt FROM users');
    // Only the very first account becomes admin here: this form does not prove who owns the email.
    const isAdminUser = Number(countRow?.cnt || 0) === 0;

    if (!isAdminUser && settingsRows[0]?.maintenance_mode) return underMaintenance(res);
    if (!regOpen && !isAdminUser) {
      return res.status(403).json({ error: 'Registration is currently closed by administrator.' });
    }

    const [existing] = await pool.query('SELECT id, status, email_verified FROM users WHERE email = ? LIMIT 1', [cleanEmail]);
    const pending = existing[0]?.email_verified === 0 && existing[0].status === 'active' ? existing[0] : null;
    if (existing.length && !pending) {
      return res.status(409).json({ error: 'Email already registered', code: 'auth/email-already-in-use' });
    }
    // Admin emails must sign in with Google, and fb_<id> addresses are placeholders for Facebook accounts
    if (!isAdminUser && (getAdminEmails().includes(cleanEmail) || /^fb_\d+@novelallin\.com$/.test(cleanEmail))) {
      return res.status(403).json({ error: 'This email must be used with Google or Facebook sign-in.', code: 'auth/email-reserved' });
    }

    const now = new Date().toISOString();
    const role = isAdminUser ? 'admin' : 'user';
    const passHash = hashPassword(cleanPass);
    // Nobody ever used the unconfirmed account, so whoever signs up now may be the real owner of the address
    if (pending) {
      await pool.query('UPDATE users SET password_hash = ?, display_name = ? WHERE id = ? AND email_verified = 0', [
        passHash, cleanName || cleanEmail.split('@')[0], pending.id,
      ]);
      return await askToConfirmEmail(req, res, pending.id, cleanEmail);
    }
    const uid = newId('usr_');
    // Without email there is no way to confirm, so sign-up works as before
    const mustConfirm = !isAdminUser && canSendEmail();

    await pool.query(
      `INSERT INTO users (id, email, password_hash, display_name, role, status, plan, created_at, last_seen_at, email_verified)
       VALUES (?, ?, ?, ?, ?, 'active', 'free', ?, ?, ?)`,
      [uid, cleanEmail, passHash, cleanName || cleanEmail.split('@')[0], role, now, now, mustConfirm ? 0 : 1]
    );
    if (mustConfirm) return await askToConfirmEmail(req, res, uid, cleanEmail);

    const user = {
      uid,
      email: cleanEmail,
      displayName: cleanName || cleanEmail.split('@')[0],
      role,
      status: 'active',
      plan: 'free',
      createdAt: now,
      lastSeenAt: now,
    };
    const token = signJwt({ uid, email: cleanEmail, role });
    res.status(201).json({ token, user });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Registration failed' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    if (!dbReady) await initDatabase();
    const { email = '', password = '' } = req.body || {};
    const cleanEmail = String(email).trim().toLowerCase();
    const cleanPass = String(password);

    const ip = getClientIp(req);
    const attemptKey = `login:${cleanEmail.slice(0, 190)}:${ip}`;
    const limited = [
      isRateLimited(attemptKey, 10, AUTH_WINDOW_MS),
      isRateLimited(`login:${cleanEmail.slice(0, 190)}`, 100, AUTH_WINDOW_MS),
      ip ? isRateLimited(`login-ip:${ip}`, 100, AUTH_WINDOW_MS) : false,
    ].some(Boolean);
    if (limited) return tooManyAttempts(res);

    const [rows] = await pool.query('SELECT * FROM users WHERE email = ? LIMIT 1', [cleanEmail]);
    if (!rows.length || !verifyPassword(cleanPass, rows[0].password_hash)) {
      return res.status(401).json({ error: 'Incorrect email or password', code: 'auth/invalid-credential' });
    }
    const row = rows[0];
    if (row.status === 'suspended') {
      return res.status(403).json({ error: 'Account is suspended' });
    }

    rateBuckets.delete(attemptKey);
    if (row.role !== 'admin' && (await isUnderMaintenance())) return underMaintenance(res);
    if (!row.email_verified) return await askToConfirmEmail(req, res, row.id, cleanEmail);
    const now = new Date().toISOString();
    await pool.query('UPDATE users SET last_seen_at = ? WHERE id = ?', [now, row.id]);
    row.last_seen_at = now;

    const user = serializeUser(row);
    const token = signJwt({ uid: user.uid, email: user.email, role: user.role });
    res.json({ token, user });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed' });
  }
});

// Needs the link and the password together. Otherwise a stranger could sign up with someone's address
// and get a working account the moment its owner opens the link.
app.post('/api/auth/verify', async (req, res) => {
  try {
    if (!dbReady) await initDatabase();
    const { token = '', password = '' } = req.body || {};
    const hash = hashResetToken(token);
    const ip = getClientIp(req);
    const limited = [
      isRateLimited(`verify-try:${hash}`, 10, AUTH_WINDOW_MS),
      ip ? isRateLimited(`verify-ip:${ip}`, 50, AUTH_WINDOW_MS) : false,
    ].some(Boolean);
    if (limited) return tooManyAttempts(res);
    const now = new Date().toISOString();
    const [rows] = await pool.query(
      "SELECT * FROM users WHERE verify_hash = ? AND verify_expires_at > ? AND email_verified = 0 AND status = 'active' LIMIT 1",
      [hash, now]
    );
    if (!rows.length) {
      return res.status(400).json({ error: 'This confirmation link is invalid or has expired', code: 'auth/verify-invalid' });
    }
    if (!verifyPassword(String(password), rows[0].password_hash)) {
      return res.status(401).json({ error: 'Incorrect password', code: 'auth/invalid-credential' });
    }
    const [result] = await pool.query(
      'UPDATE users SET email_verified = 1, verify_hash = NULL, verify_expires_at = NULL, last_seen_at = ? WHERE id = ? AND verify_hash = ? AND password_hash = ?',
      [now, rows[0].id, hash, rows[0].password_hash]
    );
    if (!result.affectedRows) {
      return res.status(400).json({ error: 'This confirmation link is invalid or has expired', code: 'auth/verify-invalid' });
    }
    if (await isUnderMaintenance()) return underMaintenance(res);
    const user = serializeUser({ ...rows[0], last_seen_at: now, email_verified: 1 });
    res.json({ token: signJwt({ uid: user.uid, email: user.email, role: user.role }), user });
  } catch (err) {
    console.error('Email confirmation error:', err);
    res.status(500).json({ error: 'Could not confirm the email' });
  }
});

// ---------- Forgotten password ----------
const RESET_EMAIL_MS = 60 * 60_000;
const RESET_ADMIN_MS = 24 * 60 * 60_000;
const hashResetToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

// The link in an email must come from the settings, never from the request headers
const canSendEmail = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM && process.env.APP_BASE_URL);

async function sendEmail(to, subject, text) {
  // Loaded on first use, so the app still starts if the package is missing
  const { default: nodemailer } = await import('nodemailer');
  const port = Number(process.env.SMTP_PORT) || 587;
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD || '' } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  await transport.sendMail({
    from: { name: 'Novel Social', address: process.env.SMTP_FROM },
    to: { name: '', address: to },
    subject,
    text,
  });
}

// A new link replaces the previous one. The token sits after #, so it never reaches server logs.
async function createResetLink(userId, lifetimeMs, baseUrl) {
  const token = crypto.randomBytes(32).toString('base64url');
  await pool.query('UPDATE users SET reset_hash = ?, reset_expires_at = ? WHERE id = ?', [
    hashResetToken(token),
    new Date(Date.now() + lifetimeMs).toISOString(),
    userId,
  ]);
  return `${baseUrl}/#reset=${token}`;
}

app.post('/api/auth/forgot', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 190);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Invalid email address', code: 'auth/invalid-email' });
  }
  if (!canSendEmail()) {
    return res.status(503).json({ error: 'Email is not set up. Ask the app administrator for a reset link.', code: 'auth/reset-unavailable' });
  }
  const ip = getClientIp(req);
  const limited = [
    isRateLimited(`forgot:${email}`, 3, AUTH_WINDOW_MS),
    ip ? isRateLimited(`forgot-ip:${ip}`, 20, AUTH_WINDOW_MS) : false,
  ].some(Boolean);
  if (limited) return tooManyAttempts(res);
  // The same answer for every address, so nobody can find out who has an account
  res.json({ ok: true });

  try {
    const [rows] = await pool.query("SELECT id, email FROM users WHERE email = ? AND status = 'active' LIMIT 1", [email]);
    // fb_<id> addresses are placeholders for Facebook accounts, not real mailboxes
    if (!rows.length || /^fb_\d+@novelallin\.com$/.test(email)) return;
    const link = await createResetLink(rows[0].id, RESET_EMAIL_MS, getAppBaseUrl(req));
    await sendEmail(
      rows[0].email,
      'تغيير كلمة المرور | Reset your password',
      `افتح الرابط ده لاختيار كلمة مرور جديدة. الرابط شغال لمدة ساعة ولمرة واحدة:\n${link}\n\nلو مش إنت اللي طلبت، تجاهل الرسالة وكلمة المرور هتفضل زي ما هي.\n\nOpen this link to choose a new password. It works once, for one hour:\n${link}\n\nIf you did not ask for this, ignore this email and your password stays the same.\n`
    );
  } catch (err) {
    console.error('Reset email failed:', err?.message || err);
  }
});

app.post('/api/auth/reset', async (req, res) => {
  try {
    if (!dbReady) await initDatabase();
    const { token = '', password = '' } = req.body || {};
    const ip = getClientIp(req);
    if (ip && isRateLimited(`reset:${ip}`, 20, AUTH_WINDOW_MS)) return tooManyAttempts(res);
    if (String(password).length < MIN_PASSWORD) return weakPassword(res);
    const now = new Date();
    const [result] = await pool.query(
      `UPDATE users SET password_hash = ?, sessions_valid_from = ?, reset_hash = NULL, reset_expires_at = NULL,
         email_verified = 1, verify_hash = NULL, verify_expires_at = NULL
       WHERE reset_hash = ? AND reset_expires_at > ? AND status = 'active'`,
      [hashPassword(String(password)), now.getTime(), hashResetToken(token), now.toISOString()]
    );
    if (!result.affectedRows) {
      return res.status(400).json({ error: 'This reset link is invalid or has expired', code: 'auth/reset-invalid' });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('Password reset error:', err);
    res.status(500).json({ error: 'Could not change the password' });
  }
});

app.get('/api/auth/me', requireAuth, async (req, res) => {
  const [settingsRows] = await pool.query('SELECT * FROM app_settings WHERE id = ? LIMIT 1', ['global']);
  const s = settingsRows[0];
  res.json({
    user: req.user,
    appSettings: s
      ? {
          appName: s.app_name,
          announcement: s.announcement,
          registrationOpen: Boolean(s.registration_open),
          maintenanceMode: Boolean(s.maintenance_mode),
          updatedAt: s.updated_at,
        }
      : { appName: 'Novel Social', announcement: '', registrationOpen: true, maintenanceMode: false },
  });
});

// Public Auth Providers Discovery (Google, Facebook)
app.get('/api/auth/providers', (_req, res) => {
  res.json({
    email: true,
    google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    facebook: Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET),
  });
});

// emailVerified: the provider confirmed that this person owns the address
async function findOrCreateOAuthUser({ email, displayName, emailVerified = false }) {
  if (!dbReady) await initDatabase();
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) throw new Error('Email not provided by OAuth provider');
  const now = new Date().toISOString();

  const [rows] = await pool.query('SELECT * FROM users WHERE email = ? LIMIT 1', [cleanEmail]);
  if (rows.length) {
    const row = rows[0];
    if (row.status === 'suspended') throw new Error('Account is suspended');
    if (!row.email_verified) {
      // Someone typed this address into the sign-up form and never confirmed it. Their password must not keep working
      await pool.query('UPDATE users SET email_verified = 1, verify_hash = NULL, verify_expires_at = NULL, password_hash = ? WHERE id = ?', [
        hashPassword(crypto.randomBytes(24).toString('hex')), row.id,
      ]);
      row.email_verified = 1;
    }
    await pool.query('UPDATE users SET last_seen_at = ? WHERE id = ?', [now, row.id]);
    row.last_seen_at = now;
    return serializeUser(row);
  }

  const [settingsRows] = await pool.query('SELECT * FROM app_settings WHERE id = ? LIMIT 1', ['global']);
  const regOpen = !settingsRows.length || Boolean(settingsRows[0].registration_open);
  const [[countRow]] = await pool.query('SELECT COUNT(*) AS cnt FROM users');
  const isAdminUser = Number(countRow?.cnt || 0) === 0 || (emailVerified && getAdminEmails().includes(cleanEmail));
  if (!regOpen && !isAdminUser) throw new Error('Registration is closed');

  const uid = newId('usr_');
  const role = isAdminUser ? 'admin' : 'user';
  const cleanName = String(displayName || '').trim().slice(0, 120) || cleanEmail.split('@')[0];
  const randomPassHash = hashPassword(crypto.randomBytes(24).toString('hex'));

  await pool.query(
    `INSERT INTO users (id, email, password_hash, display_name, role, status, plan, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, 'active', 'free', ?, ?)`,
    [uid, cleanEmail, randomPassHash, cleanName, role, now, now]
  );

  return { uid, email: cleanEmail, displayName: cleanName, role, status: 'active', plan: 'free', createdAt: now, lastSeenAt: now };
}

// Social sign-in: the browser that started the flow keeps a verifier. The callback only returns a
// short-lived code, which is useless without that verifier, and never the session token itself.
function startSocialLogin(req, provider) {
  const client = req.query.client === 'android' ? 'android' : 'web';
  const verifier = crypto.randomBytes(24).toString('base64url');
  return { verifier, state: sealTicket('login-state', { provider, client, verifier }) };
}

function readSocialLoginState(req, provider) {
  const state = openTicket(req.query.state, 'login-state', OAUTH_STATE_TTL_MS);
  const valid = state?.provider === provider ? state : null;
  const base = valid?.client === 'android' ? 'novelsocial://auth' : '/';
  return {
    state: valid,
    failUrl: `${base}?auth_error=${provider}`,
    successUrl: (user) =>
      `${base}?${new URLSearchParams({
        auth_code: sealTicket('login-code', { uid: user.uid, verifier: valid.verifier }),
        auth_provider: provider,
      })}`,
  };
}

app.post('/api/auth/oauth/exchange', async (req, res) => {
  const ticket = openTicket(req.body?.code, 'login-code', OAUTH_TICKET_TTL_MS);
  if (!ticket || !safeEqual(ticket.verifier, req.body?.verifier) || !consumeTicket(ticket)) {
    return res.status(400).json({ error: 'Sign-in link is invalid or expired. Please try again.', code: 'auth/invalid-code' });
  }
  const [rows] = await pool.query('SELECT * FROM users WHERE id = ? LIMIT 1', [ticket.uid]);
  if (!rows.length) return res.status(401).json({ error: 'Account not found' });
  const user = serializeUser(rows[0]);
  if (user.status === 'suspended') return res.status(403).json({ error: 'Account is suspended' });
  if (user.role !== 'admin' && (await isUnderMaintenance())) return underMaintenance(res);
  res.json({ token: signJwt({ uid: user.uid, email: user.email, role: user.role }), user });
});

// 1) Google OAuth 2.0 Sign-In
app.get('/api/auth/oauth/google/start', (req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId || !process.env.GOOGLE_CLIENT_SECRET) {
    return res.status(501).json({ error: 'Google Login is not configured yet (add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env).' });
  }
  const { state, verifier } = startSocialLogin(req, 'google');
  const redirectUri = `${getAppBaseUrl(req)}/api/auth/oauth/google/callback`;
  const url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    prompt: 'select_account',
    state,
  }).toString()}`;
  res.json({ authorizationUrl: url, verifier });
});

app.get('/api/auth/oauth/google/callback', async (req, res) => {
  const { state, failUrl, successUrl } = readSocialLoginState(req, 'google');
  try {
    const code = String(req.query.code || '');
    if (!state || !code) return res.redirect(failUrl);
    const redirectUri = `${getAppBaseUrl(req)}/api/auth/oauth/google/callback`;
    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID || '',
        client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    });
    const tokenData = await tokenResp.json().catch(() => ({}));
    if (!tokenResp.ok || !tokenData.access_token) return res.redirect(failUrl);
    const profileResp = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const profile = await profileResp.json().catch(() => ({}));
    if (!profile.email || profile.verified_email !== true) return res.redirect(failUrl);
    const user = await findOrCreateOAuthUser({ email: profile.email, displayName: profile.name, emailVerified: true });
    res.redirect(successUrl(user));
  } catch (err) {
    console.error('Google OAuth login error:', err);
    res.redirect(failUrl);
  }
});

// 2) Facebook OAuth 2.0 Sign-In (uses META_APP_ID & META_APP_SECRET)
app.get('/api/auth/oauth/facebook/start', (req, res) => {
  const clientId = process.env.META_APP_ID;
  if (!clientId || !process.env.META_APP_SECRET) {
    return res.status(501).json({ error: 'Facebook Login is not configured yet (add META_APP_ID and META_APP_SECRET in .env).' });
  }
  const { state, verifier } = startSocialLogin(req, 'facebook');
  const redirectUri = `${getAppBaseUrl(req)}/api/auth/oauth/facebook/callback`;
  const url = `https://www.facebook.com/v21.0/dialog/oauth?${new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'public_profile,pages_show_list',
    state,
  }).toString()}`;
  res.json({ authorizationUrl: url, verifier });
});

app.get('/api/auth/oauth/facebook/callback', async (req, res) => {
  const { state, failUrl, successUrl } = readSocialLoginState(req, 'facebook');
  try {
    const code = String(req.query.code || '');
    if (!state || !code) return res.redirect(failUrl);
    const redirectUri = `${getAppBaseUrl(req)}/api/auth/oauth/facebook/callback`;
    const tokenUrl = `https://graph.facebook.com/v21.0/oauth/access_token?${new URLSearchParams({
      client_id: process.env.META_APP_ID || '',
      client_secret: process.env.META_APP_SECRET || '',
      redirect_uri: redirectUri,
      code,
    }).toString()}`;
    const tokenResp = await fetch(tokenUrl);
    const tokenData = await tokenResp.json().catch(() => ({}));
    if (!tokenResp.ok || !tokenData.access_token) return res.redirect(failUrl);
    const meResp = await fetch(
      `https://graph.facebook.com/v21.0/me?fields=id,name,email&access_token=${encodeURIComponent(tokenData.access_token)}`
    );
    const me = await meResp.json().catch(() => ({}));
    const email = me.email || (me.id ? `fb_${me.id}@novelallin.com` : '');
    const user = await findOrCreateOAuthUser({ email, displayName: me.name || 'Facebook User' });
    res.redirect(successUrl(user));
  } catch (err) {
    console.error('Facebook OAuth login error:', err);
    res.redirect(failUrl);
  }
});

// ================= WORKSPACE SNAPSHOT =================
app.get('/api/workspace', requireAuth, async (req, res) => {
  try {
    const { ws } = req;
    const mine = scope(ws);
    const [bizRows] = await pool.query(`SELECT * FROM businesses WHERE ${scope(ws, 'id')} ORDER BY created_at ASC`);
    const [memberships] = await pool.query(
      `SELECT t.id, t.role, o.display_name AS owner_name, b.name AS business_name
       FROM team_members t JOIN users o ON o.id = t.owner_id AND o.status = 'active' LEFT JOIN businesses b ON b.id = t.business_id
       WHERE t.user_id = ? AND t.status = 'active' ORDER BY t.created_at ASC`,
      [req.user.uid]
    );
    const [accRows] = await pool.query(`SELECT * FROM social_accounts WHERE ${mine} ORDER BY created_at ASC`);
    const [postRows] = await pool.query(`SELECT * FROM posts WHERE ${mine} ORDER BY created_at DESC`);
    const [inboxRows] = await pool.query(`SELECT * FROM inbox_items WHERE ${mine} ORDER BY created_at DESC`);
    const [mediaRows] = await pool.query(`SELECT * FROM media_assets WHERE ${mine} ORDER BY created_at DESC`);
    const [teamRows] = ws.role === 'owner' ? await pool.query(`SELECT * FROM team_members WHERE ${mine} ORDER BY created_at DESC`) : [[]];
    const [logRows] = await pool.query(`SELECT * FROM activity_logs WHERE ${mine} ORDER BY created_at DESC LIMIT 40`);
    // Webhook addresses work like passwords: only people who manage channels see them in full
    const seesWebhooks = ROLE_PERMISSIONS[ws.role].includes('channels');
    const shownWebhook = (url) => (!url ? undefined : seesWebhooks ? url : `${parseWebhookUrl(url)?.origin || ''}/...`);
    const [settingsRows] = await pool.query('SELECT * FROM app_settings WHERE id = ? LIMIT 1', ['global']);

    res.json({
      workspace: { id: ws.id, role: ws.role, permissions: ROLE_PERMISSIONS[ws.role], platforms: ws.platforms },
      memberships: memberships.map((m) => ({ id: m.id, role: m.role, ownerName: m.owner_name, businessName: m.business_name || undefined })),
      businesses: bizRows.map((r) => ({
        id: r.id,
        ownerId: r.owner_id,
        name: r.name,
        industry: r.industry,
        brandColor: r.brand_color,
        timezone: r.timezone,
        website: r.website || undefined,
        description: r.description || undefined,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
      accounts: accRows.map((r) => ({
        id: r.id,
        ownerId: r.owner_id,
        businessId: r.business_id || undefined,
        platform: r.platform,
        handle: r.handle,
        displayName: r.display_name,
        status: r.status,
        followersCount: r.followers_count,
        engagementRate: r.engagement_rate,
        monthlyReach: r.monthly_reach,
        autoPublish: Boolean(r.auto_publish),
        webhookUrl: shownWebhook(r.webhook_url),
        oauthConnected: Boolean(r.oauth_connected),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
      posts: postRows.map((r) => ({
        id: r.id,
        ownerId: r.owner_id,
        businessId: r.business_id || undefined,
        title: r.title,
        content: r.content,
        platforms: safeJsonParse(r.platforms_json, []),
        status: r.status,
        scheduledAt: r.scheduled_at || undefined,
        publishedAt: r.published_at || undefined,
        mediaUrl: r.media_url || undefined,
        mediaType: r.media_type,
        hashtags: safeJsonParse(r.hashtags_json, []),
        campaign: r.campaign || undefined,
        firstComment: r.first_comment || undefined,
        approvalNote: r.approval_note || undefined,
        channelIds: safeJsonParse(r.channel_ids_json, {}),
        publishResults: safeJsonParse(r.publish_results_json, []),
        metrics: safeJsonParse(r.metrics_json, { impressions: 0, likes: 0, comments: 0, shares: 0, clicks: 0 }),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
      inbox: inboxRows.map((r) => ({
        id: r.id,
        ownerId: r.owner_id,
        businessId: r.business_id || undefined,
        platform: r.platform,
        type: r.type,
        senderName: r.sender_name,
        senderHandle: r.sender_handle,
        message: openText(r.message) ?? UNREADABLE_MESSAGE,
        sentiment: r.sentiment,
        status: r.status,
        replyText: r.reply_text ? openText(r.reply_text) ?? UNREADABLE_MESSAGE : undefined,
        repliedAt: r.replied_at || undefined,
        replyStatus: r.reply_status || undefined,
        canReply: Boolean(r.reply_url),
        createdAt: r.created_at,
      })),
      media: mediaRows.map((r) => ({
        id: r.id,
        ownerId: r.owner_id,
        businessId: r.business_id || undefined,
        title: r.title,
        url: r.url,
        type: r.type,
        folder: r.folder,
        aspectRatio: r.aspect_ratio,
        tags: safeJsonParse(r.tags_json, []),
        createdAt: r.created_at,
      })),
      team: teamRows.map((r) => ({
        id: r.id,
        ownerId: r.owner_id,
        businessId: r.business_id || undefined,
        name: r.name,
        email: r.email,
        role: r.role,
        status: r.status,
        inviteExpiresAt: r.status === 'invited' ? r.invite_expires_at || undefined : undefined,
        assignedPlatforms: safeJsonParse(r.assigned_platforms_json, []),
        createdAt: r.created_at,
      })),
      logs: logRows.map((r) => ({
        id: r.id,
        ownerId: r.owner_id,
        businessId: r.business_id || undefined,
        action: r.action,
        summary: r.summary,
        platforms: safeJsonParse(r.platforms_json, []),
        createdAt: r.created_at,
      })),
      appSettings: settingsRows[0]
        ? {
            appName: settingsRows[0].app_name,
            announcement: settingsRows[0].announcement,
            registrationOpen: Boolean(settingsRows[0].registration_open),
            maintenanceMode: Boolean(settingsRows[0].maintenance_mode),
          }
        : { appName: 'Novel Social', announcement: '', registrationOpen: true, maintenanceMode: false },
    });
  } catch (err) {
    console.error('Workspace fetch error:', err);
    res.status(500).json({ error: 'Failed to load workspace' });
  }
});

// ================= BUSINESSES CRUD =================
app.post('/api/businesses', requireAuth, can('owner'), async (req, res) => {
  try {
    const { name = '', industry = '', brandColor = '#D94E2A', timezone = 'Africa/Cairo', website = '', description = '' } = req.body || {};
    if (!String(name).trim() || !String(industry).trim()) {
      return res.status(400).json({ error: 'Name and industry are required' });
    }
    let cleanWebsite = String(website || '').trim().slice(0, 250);
    if (cleanWebsite && !/^https?:\/\//i.test(cleanWebsite)) cleanWebsite = `https://${cleanWebsite}`;
    const id = newId('biz_');
    const now = new Date().toISOString();
    await pool.query(
      `INSERT INTO businesses (id, owner_id, name, industry, brand_color, timezone, website, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, req.user.uid, String(name).trim().slice(0, 100), String(industry).trim().slice(0, 60), String(brandColor).slice(0, 16), String(timezone).slice(0, 60), cleanWebsite, String(description || '').trim().slice(0, 400), now, now]
    );
    res.status(201).json({ id });
  } catch (err) {
    console.error('Create business error:', err);
    res.status(500).json({ error: 'Failed to create business' });
  }
});

app.delete('/api/businesses/:id', requireAuth, can('owner'), async (req, res) => {
  const { uid } = req.user;
  const { id } = req.params;
  const conn = await pool.getConnection();
  let files = [];
  try {
    await conn.beginTransaction();
    const [removed] = await conn.query('DELETE FROM businesses WHERE id = ? AND owner_id = ?', [id, uid]);
    if (!removed.affectedRows) {
      await conn.rollback();
      return res.status(404).json({ error: 'Business not found' });
    }
    const [media] = await conn.query(
      'SELECT url FROM media_assets WHERE business_id = ? AND owner_id = ? UNION SELECT media_url FROM posts WHERE business_id = ? AND owner_id = ?',
      [id, uid, id, uid]
    );
    files = media.map((m) => m.url);
    for (const table of ['posts', 'social_accounts', 'inbox_items', 'media_assets', 'team_members', 'activity_logs']) {
      await conn.query(`DELETE FROM ${table} WHERE business_id = ? AND owner_id = ?`, [id, uid]);
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  await cleanUpAfterDelete(uid, files);
  res.json({ ok: true });
});

// The rows are already gone: a problem here is logged and must not turn a finished delete into an error
async function cleanUpAfterDelete(ownerId, urls = []) {
  try {
    await pruneTokens(ownerId);
    for (const url of urls) await removeUnusedUpload(url);
  } catch (err) {
    console.error('Cleanup after delete failed:', err);
  }
}

// Forgets platform tokens that no remaining channel uses
async function pruneTokens(ownerId) {
  const [accounts] = await pool.query('SELECT id, platform FROM social_accounts WHERE owner_id = ? AND oauth_connected = 1', [ownerId]);
  const [tokens] = await pool.query('SELECT * FROM oauth_tokens WHERE owner_id = ?', [ownerId]);
  const isMeta = (platform) => platform === 'facebook' || platform === 'instagram';
  const metaIds = new Set(accounts.filter((a) => isMeta(a.platform)).map((a) => a.id.split('_').pop()));
  for (const row of tokens) {
    let payload = null;
    try {
      payload = decryptStoredToken(row.encrypted_payload);
    } catch {
      // Unreadable: decided below by platform alone
    }
    let used;
    if (isMeta(row.platform)) {
      const pages = (payload?.pages || []).filter((page) =>
        [page.id, page.instagram_business_account?.id, page.connected_instagram_account?.id].some((id) => id && metaIds.has(String(id)))
      );
      const igIds = (payload?.igIds || []).filter((id) => metaIds.has(String(id)));
      used = payload ? pages.length > 0 || igIds.length > 0 : metaIds.size > 0;
      if (used && payload && pages.length < (payload.pages || []).length) {
        await pool.query('UPDATE oauth_tokens SET encrypted_payload = ? WHERE id = ? AND updated_at = ?', [encryptJson({ ...payload, pages, igIds }), row.id, row.updated_at]);
      }
    } else {
      const ids = payload?.accountIds;
      used = accounts.some((a) => a.platform === row.platform && (!ids?.length || ids.includes(a.id)));
    }
    if (!used) await pool.query('DELETE FROM oauth_tokens WHERE id = ? AND updated_at = ?', [row.id, row.updated_at]);
  }
}

// Deletes an uploaded file once neither the media library nor any post needs it
async function removeUnusedUpload(url) {
  const name = /\/uploads\/(\d+-[0-9a-f]{12}\.(?:jpg|png|webp|gif))$/.exec(String(url || ''))?.[1];
  if (!name) return;
  const like = `%/uploads/${name}`;
  const [[{ n }]] = await pool.query(
    'SELECT (SELECT COUNT(*) FROM media_assets WHERE url LIKE ?) + (SELECT COUNT(*) FROM posts WHERE media_url LIKE ?) AS n',
    [like, like]
  );
  if (Number(n) === 0) await fs.promises.rm(path.join(UPLOADS_DIR, name), { force: true });
}

// ================= SOCIAL ACCOUNTS CRUD =================
app.post('/api/accounts', requireAuth, can('channels'), async (req, res) => {
  try {
    const { platform = 'instagram', displayName = '', handle = '', followersCount = 0, autoPublish = true, webhookUrl = '', businessId = '' } = req.body || {};
    if (!VALID_PLATFORMS.includes(platform)) return res.status(400).json({ error: 'Invalid platform' });
    if (!mayUsePlatforms(req.ws, [platform])) return platformDenied(res);
    const id = newId('acc_');
    const now = new Date().toISOString();
    let cleanHook = String(webhookUrl || '').trim().slice(0, 300);
    if (cleanHook && !/^https?:\/\//i.test(cleanHook)) cleanHook = `https://${cleanHook}`;
    if (cleanHook && !parseWebhookUrl(cleanHook)) {
      return res.status(400).json({ error: 'Webhook URL must be a public HTTPS address' });
    }
    await pool.query(
      `INSERT INTO social_accounts (id, owner_id, business_id, platform, handle, display_name, status, followers_count, engagement_rate, monthly_reach, auto_publish, webhook_url, oauth_connected, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'connected', ?, 0, 0, ?, ?, 0, ?, ?)`,
      [id, req.ws.ownerId, businessFor(req.ws, businessId), platform, String(handle).trim().slice(0, 80), String(displayName).trim().slice(0, 100), Math.max(0, Number(followersCount) || 0), autoPublish ? 1 : 0, cleanHook, now, now]
    );
    res.status(201).json({ id });
  } catch (err) {
    console.error('Add account error:', err);
    res.status(500).json({ error: 'Failed to add channel' });
  }
});

app.patch('/api/accounts/:id', requireAuth, can('channels'), async (req, res) => {
  const { status, autoPublish, webhookUrl } = req.body || {};
  const now = new Date().toISOString();
  const mine = scope(req.ws);
  const [rows] = await pool.query(`SELECT platform FROM social_accounts WHERE id = ? AND ${mine}`, [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Channel not found' });
  if (!mayUsePlatforms(req.ws, [rows[0].platform])) return platformDenied(res);
  if (webhookUrl !== undefined) {
    const cleanHook = String(webhookUrl).trim().slice(0, 300);
    if (cleanHook && !parseWebhookUrl(cleanHook)) {
      return res.status(400).json({ error: 'Webhook URL must be a public HTTPS address' });
    }
    await pool.query(`UPDATE social_accounts SET webhook_url = ?, updated_at = ? WHERE id = ? AND ${mine}`, [cleanHook, now, req.params.id]);
  }
  if (['connected', 'paused'].includes(status)) {
    // An expired OAuth channel only becomes active again by connecting it again
    const [result] = await pool.query(
      `UPDATE social_accounts SET status = ?, updated_at = ? WHERE id = ? AND ${mine}
       AND NOT (? = 'connected' AND status = 'reconnect_needed' AND oauth_connected = 1)`,
      [status, now, req.params.id, status]
    );
    if (!result.affectedRows) return res.status(409).json({ error: 'This channel must be connected again' });
  }
  if (typeof autoPublish === 'boolean') {
    await pool.query(`UPDATE social_accounts SET auto_publish = ?, updated_at = ? WHERE id = ? AND ${mine}`, [autoPublish ? 1 : 0, now, req.params.id]);
  }
  res.json({ ok: true });
});

app.delete('/api/accounts/:id', requireAuth, can('channels'), async (req, res) => {
  const mine = scope(req.ws);
  const [rows] = await pool.query(`SELECT platform FROM social_accounts WHERE id = ? AND ${mine}`, [req.params.id]);
  if (rows.length && !mayUsePlatforms(req.ws, [rows[0].platform])) return platformDenied(res);
  await pool.query(`DELETE FROM social_accounts WHERE id = ? AND ${mine}`, [req.params.id]);
  await cleanUpAfterDelete(req.ws.ownerId);
  res.json({ ok: true });
});

// ================= POSTS CRUD =================
// Editors prepare posts; scheduling and publishing need someone with the "publish" permission
const EDITOR_STATUSES = ['draft', 'pending_approval'];
const mayPublish = (ws) => ROLE_PERMISSIONS[ws.role].includes('publish');
const needsApprover = (res) =>
  res.status(403).json({ error: 'Your role can prepare posts and send them for approval only', code: 'workspace/needs-approver' });

app.post('/api/posts', requireAuth, can('content'), async (req, res) => {
  try {
    const { title = '', content = '', platforms = [], status = 'draft', scheduledAt = null, mediaUrl = '', mediaType = 'none', hashtags = [], campaign = '', firstComment = '', businessId = '', channelIds } = req.body || {};
    const validPl = (Array.isArray(platforms) ? platforms : []).filter((p) => VALID_PLATFORMS.includes(p));
    if (!validPl.length) return res.status(400).json({ error: 'Select at least one platform' });
    if (!mayUsePlatforms(req.ws, validPl)) return platformDenied(res);
    const id = newId('post_');
    const now = new Date().toISOString();
    const safeStatus = ['draft', 'pending_approval', 'scheduled'].includes(status) ? status : 'draft';
    if (safeStatus === 'scheduled' && !mayPublish(req.ws)) return needsApprover(res);
    await pool.query(
      `INSERT INTO posts (id, owner_id, business_id, title, content, platforms_json, status, scheduled_at, media_url, media_type, hashtags_json, campaign, first_comment, channel_ids_json, metrics_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, req.ws.ownerId, businessFor(req.ws, businessId), String(title).trim().slice(0, 160), String(content).trim().slice(0, 5000), JSON.stringify(validPl), safeStatus, toIsoDateOrNull(scheduledAt), String(mediaUrl || '').slice(0, 500), oneOf(mediaType, MEDIA_TYPES, 'none'), JSON.stringify(Array.isArray(hashtags) ? hashtags.slice(0, 30) : []), String(campaign || '').slice(0, 100), String(firstComment || '').slice(0, 1000), JSON.stringify(cleanChannelIds(channelIds)), JSON.stringify({ impressions: 0, likes: 0, comments: 0, shares: 0, clicks: 0 }), now, now]
    );
    res.status(201).json({ id });
  } catch (err) {
    console.error('Create post error:', err);
    res.status(500).json({ error: 'Failed to create post' });
  }
});

app.patch('/api/posts/:id', requireAuth, can('content'), async (req, res) => {
  try {
    const { title, content, platforms, status, scheduledAt, mediaUrl, mediaType, hashtags, campaign, firstComment, approvalNote, channelIds } = req.body || {};
    const mine = scope(req.ws);
    const [rows] = await pool.query(`SELECT * FROM posts WHERE id = ? AND ${mine} LIMIT 1`, [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Post not found' });
    const p = rows[0];
    const validPl = Array.isArray(platforms) ? platforms.filter((x) => VALID_PLATFORMS.includes(x)) : safeJsonParse(p.platforms_json, []);
    if (!mayUsePlatforms(req.ws, [...validPl, ...safeJsonParse(p.platforms_json, [])])) return platformDenied(res);
    let nextStatus = ['draft', 'pending_approval', 'scheduled'].includes(status) ? status : p.status;
    if (!mayPublish(req.ws)) {
      if (p.status === 'scheduled' || nextStatus === 'scheduled') return needsApprover(res);
      if (!EDITOR_STATUSES.includes(nextStatus)) nextStatus = 'draft';
    }
    const now = new Date().toISOString();
    const [updated] = await pool.query(
      `UPDATE posts SET title=?, content=?, platforms_json=?, status=?, scheduled_at=?, media_url=?, media_type=?, hashtags_json=?, campaign=?, first_comment=?, approval_note=?, channel_ids_json=?, updated_at=?
       WHERE id=? AND ${mine} AND status=? AND status NOT IN ('publishing', 'published')`,
      [
        title !== undefined ? String(title).slice(0, 160) : p.title,
        content !== undefined ? String(content).slice(0, 5000) : p.content,
        JSON.stringify(validPl),
        nextStatus,
        scheduledAt !== undefined ? toIsoDateOrNull(scheduledAt) : p.scheduled_at,
        mediaUrl !== undefined ? String(mediaUrl).slice(0, 500) : p.media_url,
        oneOf(mediaType, MEDIA_TYPES, p.media_type),
        Array.isArray(hashtags) ? JSON.stringify(hashtags.slice(0, 30)) : p.hashtags_json,
        campaign !== undefined ? String(campaign).slice(0, 100) : p.campaign,
        firstComment !== undefined ? String(firstComment).slice(0, 1000) : p.first_comment,
        approvalNote !== undefined ? String(approvalNote).slice(0, 500) : p.approval_note,
        channelIds !== undefined ? JSON.stringify(cleanChannelIds(channelIds)) : p.channel_ids_json,
        now,
        req.params.id,
        p.status,
      ]
    );
    if (!updated.affectedRows) {
      return res.status(409).json({ error: 'This post is already published or being published', code: 'post/locked' });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('Update post error:', err);
    res.status(500).json({ error: 'Failed to update post' });
  }
});

app.delete('/api/posts/:id', requireAuth, can('content'), async (req, res) => {
  const mine = scope(req.ws);
  const [rows] = await pool.query(`SELECT status, platforms_json, media_url FROM posts WHERE id = ? AND ${mine}`, [req.params.id]);
  if (rows.length) {
    if (!mayUsePlatforms(req.ws, safeJsonParse(rows[0].platforms_json, []))) return platformDenied(res);
    if (!mayPublish(req.ws) && !EDITOR_STATUSES.includes(rows[0].status)) return needsApprover(res);
    await pool.query(`DELETE FROM posts WHERE id = ? AND ${mine}`, [req.params.id]);
    await cleanUpAfterDelete(req.ws.ownerId, [rows[0].media_url]);
  }
  res.json({ ok: true });
});

// ================= INBOX CRUD =================
// Shown when the encryption key was replaced
const UNREADABLE_MESSAGE = '[تعذر فك تشفير الرسالة / This message could not be decrypted]';

app.post('/api/inbox', requireAuth, can('content'), async (req, res) => {
  const { platform = 'instagram', type = 'comment', senderName = 'Customer', senderHandle = '@user', message = '', sentiment = 'neutral', businessId = '' } = req.body || {};
  const id = newId('inb_');
  const now = new Date().toISOString();
  await pool.query(
    `INSERT INTO inbox_items (id, owner_id, business_id, platform, type, sender_name, sender_handle, message, sentiment, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'unread', ?)`,
    [id, req.ws.ownerId, businessFor(req.ws, businessId), VALID_PLATFORMS.includes(platform) ? platform : 'instagram', oneOf(type, INBOX_TYPES, 'comment'), String(senderName).slice(0, 100), String(senderHandle).slice(0, 80), sealText(String(message).slice(0, 2000)), oneOf(sentiment, INBOX_SENTIMENTS, 'neutral'), now]
  );
  res.status(201).json({ id });
});

// A reply is only "sent" when the automation that delivered the message gave us a replyUrl and accepted it.
// Otherwise the text is kept as a note and the app says so.
app.patch('/api/inbox/:id', requireAuth, can('content'), async (req, res) => {
  const { replyText } = req.body || {};
  const status = oneOf(req.body?.status, INBOX_STATUSES, '');
  const mine = scope(req.ws);
  const [rows] = await pool.query(`SELECT * FROM inbox_items WHERE id = ? AND ${mine} LIMIT 1`, [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Message not found' });
  const item = rows[0];
  if (!mayUsePlatforms(req.ws, [item.platform])) return platformDenied(res);

  if (replyText === undefined) {
    if (status) await pool.query('UPDATE inbox_items SET status = ? WHERE id = ?', [status, item.id]);
    return res.json({ ok: true });
  }
  const reply = String(replyText).trim().slice(0, 2000);
  if (!reply) return res.status(400).json({ error: 'Reply text is required' });
  let replyStatus = 'saved';
  if (item.reply_url) {
    try {
      const accepted = await postWebhook(item.reply_url, {
        event: 'novel_social.inbox.reply',
        itemId: item.id,
        messageId: item.external_id || '',
        platform: item.platform,
        type: item.type,
        senderName: item.sender_name,
        senderHandle: item.sender_handle,
        message: openText(item.message) ?? '',
        reply,
      });
      replyStatus = accepted ? 'sent' : 'failed';
    } catch (err) {
      console.error('Inbox reply failed:', item.id, err instanceof Error ? err.message : err);
      replyStatus = 'failed';
    }
  }
  await pool.query('UPDATE inbox_items SET reply_text = ?, replied_at = ?, reply_status = ?, status = ? WHERE id = ?', [
    sealText(reply), new Date().toISOString(), replyStatus, replyStatus === 'sent' ? 'replied' : item.status, item.id,
  ]);
  res.json({ ok: true, replyStatus });
});

// ================= MEDIA CRUD & UPLOAD =================
app.post('/api/media', requireAuth, can('content'), async (req, res) => {
  const { title = 'Asset', url = '', type = 'image', folder = 'General', aspectRatio = '16:9', tags = [], businessId = '' } = req.body || {};
  const id = newId('med_');
  const now = new Date().toISOString();
  await pool.query(
    `INSERT INTO media_assets (id, owner_id, business_id, title, url, type, folder, aspect_ratio, tags_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, req.ws.ownerId, businessFor(req.ws, businessId), String(title).slice(0, 120), String(url).slice(0, 500), oneOf(type, ['image', 'video'], 'image'), String(folder).slice(0, 60), String(aspectRatio).slice(0, 20), JSON.stringify(Array.isArray(tags) ? tags.slice(0, 15) : []), now]
  );
  res.status(201).json({ id });
});

const ALLOWED_MIME = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
app.post('/api/media/upload', requireAuth, can('content'), async (req, res) => {
  try {
    const { dataUrl, title = 'Uploaded Asset', folder = 'Uploads', aspectRatio = '16:9', tags = [], businessId = '' } = req.body || {};
    const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!match) return res.status(400).json({ error: 'Unsupported image format' });
    const ext = ALLOWED_MIME[match[1]];
    const buf = Buffer.from(match[2], 'base64');
    if (buf.length > 6 * 1024 * 1024) return res.status(413).json({ error: 'Image exceeds 6MB limit' });
    const fileName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(UPLOADS_DIR, fileName), buf);
    const publicUrl = `${getAppBaseUrl(req)}/uploads/${fileName}`;
    const id = newId('med_');
    const now = new Date().toISOString();
    await pool.query(
      `INSERT INTO media_assets (id, owner_id, business_id, title, url, type, folder, aspect_ratio, tags_json, created_at)
       VALUES (?, ?, ?, ?, ?, 'image', ?, ?, ?, ?)`,
      [id, req.ws.ownerId, businessFor(req.ws, businessId), String(title).slice(0, 120), publicUrl, String(folder).slice(0, 60), String(aspectRatio).slice(0, 20), JSON.stringify(Array.isArray(tags) ? tags.slice(0, 15) : []), now]
    );
    res.status(201).json({ id, url: publicUrl });
  } catch (err) {
    console.error('Upload error:', err);
    res.status(500).json({ error: 'Upload failed' });
  }
});

app.delete('/api/media/:id', requireAuth, can('content'), async (req, res) => {
  const mine = scope(req.ws);
  const [rows] = await pool.query(`SELECT url FROM media_assets WHERE id = ? AND ${mine}`, [req.params.id]);
  if (rows.length) {
    await pool.query(`DELETE FROM media_assets WHERE id = ? AND ${mine}`, [req.params.id]);
    await cleanUpAfterDelete(req.ws.ownerId, [rows[0].url]);
  }
  res.json({ ok: true });
});

// ================= TEAM CRUD =================
// The app cannot send email, so the owner shares the invitation link. Only its hash is stored.
const INVITE_TTL_MS = 7 * 24 * 3600_000;
function createInvite(req) {
  const token = crypto.randomBytes(32).toString('base64url');
  return {
    hash: hashInvite(token),
    expiresAt: new Date(Date.now() + INVITE_TTL_MS).toISOString(),
    url: `${getAppBaseUrl(req)}/?invite=${token}`,
  };
}
const hashInvite = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

app.post('/api/team', requireAuth, can('owner'), async (req, res) => {
  const { name = '', email = '', role = 'editor', assignedPlatforms = [], businessId = '' } = req.body || {};
  const cleanEmail = String(email).trim().toLowerCase().slice(0, 160);
  if (!String(name).trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return res.status(400).json({ error: 'A name and a valid email are required' });
  }
  if (businessId) {
    const [owned] = await pool.query('SELECT id FROM businesses WHERE id = ? AND owner_id = ?', [businessId, req.user.uid]);
    if (!owned.length) return res.status(400).json({ error: 'Business not found' });
  }
  const id = newId('tm_');
  const invite = createInvite(req);
  await pool.query(
    `INSERT INTO team_members (id, owner_id, business_id, name, email, role, status, assigned_platforms_json, invite_hash, invite_expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'invited', ?, ?, ?, ?)`,
    [id, req.user.uid, String(businessId || ''), String(name).trim().slice(0, 100), cleanEmail, oneOf(role, TEAM_ROLES, 'editor'), JSON.stringify((Array.isArray(assignedPlatforms) ? assignedPlatforms : []).filter((p) => VALID_PLATFORMS.includes(p))), invite.hash, invite.expiresAt, new Date().toISOString()]
  );
  res.status(201).json({ id, inviteUrl: invite.url });
});

// A new link replaces the previous one
app.post('/api/team/:id/invite', requireAuth, can('owner'), async (req, res) => {
  const invite = createInvite(req);
  const [result] = await pool.query(
    "UPDATE team_members SET invite_hash = ?, invite_expires_at = ? WHERE id = ? AND owner_id = ? AND status = 'invited'",
    [invite.hash, invite.expiresAt, req.params.id, req.user.uid]
  );
  if (!result.affectedRows) return res.status(404).json({ error: 'No pending invitation for this member' });
  res.json({ inviteUrl: invite.url });
});

app.post('/api/team/accept', requireAuth, async (req, res) => {
  const hash = hashInvite(req.body?.token || '');
  const [rows] = await pool.query("SELECT * FROM team_members WHERE invite_hash = ? AND status = 'invited' LIMIT 1", [hash]);
  const invite = rows[0];
  if (!invite || invite.invite_expires_at < new Date().toISOString()) {
    return res.status(400).json({ error: 'This invitation is invalid or expired. Ask for a new link.', code: 'invite/invalid' });
  }
  if (invite.email.toLowerCase() !== req.user.email.toLowerCase()) {
    return res.status(403).json({ error: 'This invitation is for another email address. Sign in with the invited email.', code: 'invite/other-email' });
  }
  if (invite.owner_id === req.user.uid) {
    return res.status(400).json({ error: 'You already own this workspace', code: 'invite/own' });
  }
  const [result] = await pool.query(
    "UPDATE team_members SET status = 'active', user_id = ?, invite_hash = NULL, invite_expires_at = NULL WHERE id = ? AND invite_hash = ? AND status = 'invited'",
    [req.user.uid, invite.id, hash]
  );
  if (!result.affectedRows) return res.status(400).json({ error: 'This invitation was already used', code: 'invite/invalid' });
  res.json({ workspaceId: invite.id, role: invite.role });
});

app.delete('/api/team/:id', requireAuth, can('owner'), async (req, res) => {
  await pool.query('DELETE FROM team_members WHERE id = ? AND owner_id = ?', [req.params.id, req.user.uid]);
  res.json({ ok: true });
});

// ================= SEED STARTER WORKSPACE =================
app.post('/api/seed', requireAuth, can('owner'), async (req, res) => {
  try {
    const uid = req.user.uid;
    const [[existing]] = await pool.query('SELECT COUNT(*) AS cnt FROM businesses WHERE owner_id = ?', [uid]);
    if (Number(existing?.cnt || 0) > 0 && !req.body?.force) {
      return res.json({ ok: true, skipped: true });
    }
    const now = new Date().toISOString();
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const biz1 = newId('biz_');
    const biz2 = newId('biz_');

    await pool.query(
      `INSERT INTO businesses (id, owner_id, name, industry, brand_color, timezone, website, description, created_at, updated_at) VALUES
       (?, ?, 'Novel Studio', 'التسويق الرقمي والحلول المتكاملة', '#D94E2A', 'Africa/Cairo', 'https://novelallin.com', 'البراند الرئيسي لإدارة الحملات والمحتوى.', ?, ?),
       (?, ?, 'Smart Nutrition Plus', 'التغذية والرعاية الصحية', '#0F766E', 'Africa/Cairo', 'https://smartnutritionplus.com', 'براند متخصص في التغذية الصحية.', ?, ?)`,
      [biz1, uid, now, now, biz2, uid, now, now]
    );

    const channels = [
      [newId('acc_'), uid, biz1, 'facebook', '@novelallin', 'Novel Official Page'],
      [newId('acc_'), uid, biz1, 'instagram', '@novel.allin', 'Novel Instagram'],
      [newId('acc_'), uid, biz1, 'tiktok', '@novelallin', 'Novel TikTok'],
      [newId('acc_'), uid, biz1, 'x', '@novelallin', 'Novel X'],
      [newId('acc_'), uid, biz1, 'linkedin', 'novel-allin', 'Novel LinkedIn'],
      [newId('acc_'), uid, biz1, 'youtube', '@novelallin', 'Novel YouTube'],
      [newId('acc_'), uid, biz2, 'instagram', '@smartnutritionplus', 'Smart Nutrition IG'],
      [newId('acc_'), uid, biz2, 'facebook', '@smartnutritionplus', 'Smart Nutrition FB'],
    ];
    for (const [id, o, b, pl, h, dn] of channels) {
      await pool.query(
        `INSERT INTO social_accounts (id, owner_id, business_id, platform, handle, display_name, status, followers_count, engagement_rate, monthly_reach, auto_publish, oauth_connected, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'connected', 0, 0, 0, 1, 0, ?, ?)`,
        [id, o, b, pl, h, dn, now, now]
      );
    }

    await pool.query(
      `INSERT INTO posts (id, owner_id, business_id, title, content, platforms_json, status, scheduled_at, media_type, hashtags_json, campaign, metrics_json, created_at, updated_at)
       VALUES (?, ?, ?, 'إطلاق حملة Novel Social الجديدة', 'فكرة واحدة، سبع منصات تتنفّس معها، وحضور رقمي له اتجاه واضح.', ?, 'scheduled', ?, 'none', ?, 'Launch', ?, ?, ?)`,
      [newId('post_'), uid, biz1, JSON.stringify(['facebook', 'instagram', 'tiktok']), tomorrow, JSON.stringify(['#NovelSocial', '#Novel']), JSON.stringify({ impressions: 0, likes: 0, comments: 0, shares: 0, clicks: 0 }), now, now]
    );

    await pool.query(
      `INSERT INTO inbox_items (id, owner_id, business_id, platform, type, sender_name, sender_handle, message, sentiment, status, created_at)
       VALUES (?, ?, ?, 'instagram', 'comment', 'سارة أحمد', '@sara.a', ?, 'positive', 'unread', ?)`,
      [newId('inb_'), uid, biz1, sealText('ممكن تفاصيل باقات إدارة السوشيال ميديا؟'), now]
    );

    res.json({ ok: true });
  } catch (err) {
    console.error('Seed error:', err);
    res.status(500).json({ error: 'Seed failed' });
  }
});

// ================= OAUTH 2.0 & META GRAPH API v21 =================
app.get('/api/integrations/status', requireAuth, (req, res) => {
  const platforms = VALID_PLATFORMS.map((pid) => {
    const cfg = OAUTH_PROVIDERS[pid];
    return {
      platform: pid,
      oauthConfigured: Boolean(process.env[cfg.envClientId] && process.env[cfg.envClientSecret]),
      directPublish: DIRECT_PUBLISH_PLATFORMS.includes(pid),
      envVars: [cfg.envClientId, cfg.envClientSecret],
      callbackUrl: `${getAppBaseUrl(req)}/api/oauth/${pid}/callback`,
      webhookEndpoint: `${getAppBaseUrl(req)}/api/webhooks/${pid}${req.ws.role === 'owner' ? `?token=${createWebhookToken(req.user.uid, pid)}` : ''}`,
    };
  });
  res.json({
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    cronSecretConfigured: Boolean(process.env.CRON_SECRET),
    schedulerActive: process.env.ENABLE_BACKGROUND_SCHEDULER !== 'false',
    platforms,
  });
});

function requestPlatformToken(platform, params) {
  const cfg = OAUTH_PROVIDERS[platform];
  const clientId = process.env[cfg.envClientId];
  const clientSecret = process.env[cfg.envClientSecret];
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const body = new URLSearchParams(params);
  body.set(platform === 'tiktok' ? 'client_key' : 'client_id', clientId);
  if (platform === 'x') headers.Authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
  else body.set('client_secret', clientSecret);
  return fetch(cfg.tokenUrl, { method: 'POST', headers, body: body.toString(), signal: AbortSignal.timeout(20_000) });
}

// Reads the account behind a fresh token. Returns null when the platform does not identify it.
async function fetchPlatformProfile(platform, accessToken) {
  const url = {
    x: 'https://api.twitter.com/2/users/me?user.fields=public_metrics',
    linkedin: 'https://api.linkedin.com/v2/userinfo',
    tiktok: 'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name',
    snapchat: 'https://adsapi.snapchat.com/v1/me',
  }[platform];
  if (!url) return null;
  const resp = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(20_000) });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    console.error(`Profile request failed (${platform}):`, resp.status);
    return null;
  }
  const u = { x: json.data, linkedin: json, tiktok: json.data?.user, snapchat: json.me }[platform] || {};
  const id = u.id || u.sub || u.open_id;
  if (!id) return null;
  const name = u.name || u.display_name || u.username || platform;
  return { id: String(id), name, handle: u.username ? `@${u.username}` : name, followers: Number(u.public_metrics?.followers_count) || 0 };
}

// Adds or refreshes a channel. A channel the user paused stays paused.
async function saveOAuthAccount({ id, uid, businessId, platform, handle, name, followers }) {
  const now = new Date().toISOString();
  await pool.query(
    `INSERT INTO social_accounts (id, owner_id, business_id, platform, handle, display_name, status, followers_count, engagement_rate, monthly_reach, auto_publish, oauth_connected, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'connected', ?, 0, 0, 1, 1, ?, ?)
     ON DUPLICATE KEY UPDATE business_id=VALUES(business_id), handle=VALUES(handle), display_name=VALUES(display_name), followers_count=VALUES(followers_count),
       status=IF(status = 'paused', 'paused', 'connected'), oauth_connected=1, updated_at=VALUES(updated_at)`,
    [id, uid, businessId || '', platform, String(handle).slice(0, 80), String(name).slice(0, 100), Number(followers) || 0, now, now]
  );
}

app.get('/api/oauth/:platform/start', requireAuth, can('owner'), (req, res) => {
  const platform = String(req.params.platform || '').toLowerCase();
  const businessId = String(req.query.businessId || '').trim();
  const client = req.query.client === 'android' ? 'android' : 'web';
  const cfg = OAUTH_PROVIDERS[platform];
  if (!cfg) return res.status(400).json({ error: 'Unsupported platform' });
  const clientId = process.env[cfg.envClientId];
  if (!clientId) {
    return res.status(501).json({
      error: `Configure ${cfg.envClientId} and ${cfg.envClientSecret} in .env.`,
      envVars: [cfg.envClientId, cfg.envClientSecret],
    });
  }
  // X requires PKCE. The verifier travels inside the encrypted state.
  const pkce = platform === 'x' ? crypto.randomBytes(32).toString('base64url') : undefined;
  const state = sealTicket('channel-state', { uid: req.user.uid, businessId, platform, client, pkce });
  const redirectUri = `${getAppBaseUrl(req)}/api/oauth/${platform}/callback`;
  const params = new URLSearchParams({ response_type: 'code', redirect_uri: redirectUri, state });
  if ((platform === 'facebook' || platform === 'instagram') && process.env.META_LOGIN_CONFIG_ID) {
    params.set('config_id', process.env.META_LOGIN_CONFIG_ID);
  } else {
    params.set('scope', cfg.scope);
  }
  if (platform === 'tiktok') params.set('client_key', clientId);
  else params.set('client_id', clientId);
  if (pkce) {
    params.set('code_challenge', crypto.createHash('sha256').update(pkce).digest('base64url'));
    params.set('code_challenge_method', 'S256');
  }
  if (platform === 'youtube') {
    params.set('access_type', 'offline');
    params.set('prompt', 'consent');
  }
  if (platform === 'facebook' || platform === 'instagram') {
    params.set('auth_type', 'rerequest');
  }
  res.json({ authorizationUrl: `${cfg.authUrl}?${params.toString()}`, callbackUrl: redirectUri });
});

// The provider returns here without our session, so nothing is saved yet. The code is handed back to the
// app, which must finish the connection as the same signed-in user who started it.
app.get('/api/oauth/:platform/callback', (req, res) => {
  const platform = String(req.params.platform || '').toLowerCase();
  const code = String(req.query.code || '');
  const opened = openTicket(req.query.state, 'channel-state', OAUTH_STATE_TTL_MS);
  const state = opened?.platform === platform ? opened : null;
  const goBack = (params) =>
    res.redirect(`${state?.client === 'android' ? 'novelsocial://oauth' : '/'}?${new URLSearchParams({ ...params, platform })}`);

  if (req.query.error) {
    const reason = String(req.query.error_description || req.query.error_message || req.query.error).slice(0, 180);
    return goBack({ oauth: 'error', reason });
  }
  if (!OAUTH_PROVIDERS[platform] || !code || !state) {
    return goBack({ oauth: 'error', reason: 'missing_code_or_state' });
  }
  goBack({
    oauth: 'pending',
    ticket: sealTicket('channel-ticket', { uid: state.uid, businessId: state.businessId, platform, code, pkce: state.pkce }),
  });
});

app.post('/api/oauth/complete', requireAuth, async (req, res) => {
  const state = openTicket(req.body?.ticket, 'channel-ticket', OAUTH_TICKET_TTL_MS);
  if (!state) return res.status(400).json({ error: 'Connection link is invalid or expired. Please try again.' });
  if (state.uid !== req.user.uid) {
    return res.status(403).json({ error: 'This connection was started by a different account.' });
  }
  if (!consumeTicket(state)) return res.status(400).json({ error: 'This connection link was already used.' });

  const { platform, code } = state;
  const cfg = OAUTH_PROVIDERS[platform];
  try {
    const clientId = process.env[cfg.envClientId];
    const clientSecret = process.env[cfg.envClientSecret];
    if (!clientId || !clientSecret) return res.status(501).json({ error: 'missing_server_keys' });

    const redirectUri = `${getAppBaseUrl(req)}/api/oauth/${platform}/callback`;
    let tokenResp;
    if (platform === 'facebook' || platform === 'instagram') {
      // Meta Graph API expects GET with query parameters (no grant_type)
      const metaTokenUrl = `${cfg.tokenUrl}?${new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        code,
      }).toString()}`;
      tokenResp = await fetch(metaTokenUrl);
    } else {
      tokenResp = await requestPlatformToken(platform, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        ...(state.pkce ? { code_verifier: state.pkce } : {}),
      });
    }

    const tokenData = await tokenResp.json().catch(() => ({}));
    if (!tokenResp.ok || tokenData.error) {
      const reason = String(tokenData?.error?.message || tokenData?.error_description || tokenData?.error || 'token_exchange_failed').slice(0, 180);
      console.error(`OAuth token exchange failed (${platform}):`, reason);
      return res.status(502).json({ error: reason });
    }

    const now = new Date().toISOString();
    const storedPayload = { ...tokenData };
    const accountIds = [];
    let importedCount = 0;

    if ((platform === 'facebook' || platform === 'instagram') && tokenData.access_token) {
      try {
        const llUrl = `https://graph.facebook.com/v21.0/oauth/access_token?${new URLSearchParams({
          grant_type: 'fb_exchange_token',
          client_id: clientId,
          client_secret: clientSecret,
          fb_exchange_token: tokenData.access_token,
        }).toString()}`;
        const llResp = await fetch(llUrl);
        const llData = await llResp.json().catch(() => ({}));
        const userAccessToken = llData.access_token || tokenData.access_token;
        storedPayload.access_token = userAccessToken;
        if (llData.expires_in) storedPayload.expires_in = llData.expires_in;

        const pageFields = 'id,name,access_token,fan_count,instagram_business_account{id,username,name,followers_count},connected_instagram_account{id,username,name,followers_count}';
        const pagesMap = new Map();
        const igMap = new Map();

        // 1. Direct pages via /me/accounts (paginated)
        let nextPagesUrl = `https://graph.facebook.com/v21.0/me/accounts?${new URLSearchParams({
          fields: pageFields,
          limit: '100',
          access_token: userAccessToken,
        }).toString()}`;

        for (let pageLoop = 0; pageLoop < 5 && nextPagesUrl; pageLoop++) {
          const pagesResp = await fetch(nextPagesUrl);
          const pagesJson = await pagesResp.json().catch(() => ({}));
          if (Array.isArray(pagesJson.data)) {
            for (const p of pagesJson.data) {
              if (p?.id && !pagesMap.has(p.id)) pagesMap.set(p.id, p);
            }
          }
          nextPagesUrl = pagesJson?.paging?.next || '';
        }

        // 2. Business Portfolio pages & IG accounts via /me/businesses (requires business_management)
        try {
          const bizUrl = `https://graph.facebook.com/v21.0/me/businesses?${new URLSearchParams({
            fields: `id,name,owned_pages.limit(100){${pageFields}},client_pages.limit(100){${pageFields}},owned_instagram_accounts.limit(100){id,username,name,followers_count}`,
            limit: '50',
            access_token: userAccessToken,
          }).toString()}`;
          const bizResp = await fetch(bizUrl);
          const bizJson = await bizResp.json().catch(() => ({}));
          if (Array.isArray(bizJson.data)) {
            for (const biz of bizJson.data) {
              for (const p of [...(biz.owned_pages?.data || []), ...(biz.client_pages?.data || [])]) {
                if (p?.id && !pagesMap.has(p.id)) pagesMap.set(p.id, p);
              }
              for (const igAcc of biz.owned_instagram_accounts?.data || []) {
                if (igAcc?.id && !igMap.has(igAcc.id)) igMap.set(igAcc.id, { ig: igAcc, pageName: biz.name || '' });
              }
            }
          }
        } catch (bizErr) {
          console.error('Meta businesses fetch warning:', bizErr);
        }

        const pages = Array.from(pagesMap.values());
        storedPayload.pages = pages;

        for (const page of pages) {
          if (page.id && page.name) {
            const fbId = `fb_${state.uid}_${page.id}`;
            const handle = `@${String(page.name).toLowerCase().replace(/[^a-z0-9]+/g, '') || page.id}`;
            await saveOAuthAccount({ id: fbId, uid: state.uid, businessId: state.businessId, platform: 'facebook', handle, name: page.name, followers: page.fan_count });
            if (platform === 'facebook') importedCount += 1;
          }
          const ig = page.instagram_business_account || page.connected_instagram_account;
          if (ig?.id) {
            igMap.set(ig.id, { ig, pageName: page.name || '' });
          }
        }

        storedPayload.igIds = Array.from(igMap.keys());
        for (const { ig, pageName } of igMap.values()) {
          const igId = `ig_${state.uid}_${ig.id}`;
          await saveOAuthAccount({
            id: igId, uid: state.uid, businessId: state.businessId, platform: 'instagram',
            handle: ig.username ? `@${ig.username}` : `@ig_${ig.id}`,
            name: ig.name || ig.username || pageName || 'Instagram Business',
            followers: ig.followers_count,
          });
          importedCount += 1;
        }
      } catch (metaErr) {
        console.error('Meta import warning:', metaErr);
      }
    } else if (platform === 'youtube' && tokenData.access_token) {
      try {
        const ytResp = await fetch(
          'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true',
          { headers: { Authorization: `Bearer ${tokenData.access_token}` } }
        );
        const ytJson = await ytResp.json().catch(() => ({}));
        const channels = Array.isArray(ytJson.items) ? ytJson.items : [];
        for (const ch of channels) {
          if (!ch.id) continue;
          const ytId = `yt_${state.uid}_${ch.id}`;
          const title = ch.snippet?.title || 'YouTube Channel';
          const customUrl = ch.snippet?.customUrl || `@yt_${ch.id.slice(0, 8)}`;
          const subs = Number(ch.statistics?.subscriberCount) || 0;
          await saveOAuthAccount({ id: ytId, uid: state.uid, businessId: state.businessId, platform: 'youtube', handle: customUrl, name: title, followers: subs });
          accountIds.push(ytId);
          importedCount += 1;
        }
      } catch (ytErr) {
        console.error('YouTube import warning:', ytErr);
      }
    } else if (tokenData.access_token) {
      const profile = await fetchPlatformProfile(platform, tokenData.access_token);
      if (!profile) return res.status(502).json({ error: 'The platform accepted the login but did not return the account. Please try again.' });
      const accountId = `${platform}_${state.uid}_${profile.id}`.slice(0, 128);
      await saveOAuthAccount({ ...profile, id: accountId, uid: state.uid, businessId: state.businessId, platform });
      accountIds.push(accountId);
      importedCount = 1;
    }
    storedPayload.accountIds = accountIds;

    // One row per account for single-account platforms, so linking a second account keeps the first
    const isMeta = platform === 'facebook' || platform === 'instagram';
    const tokenDocId = !isMeta && accountIds.length ? `token_${accountIds[0]}`.slice(0, 160) : `${state.uid}_${state.businessId || 'default'}_${platform}`;
    if (isMeta) {
      // Linking a second Facebook login must not drop the pages of the first one
      const [previous] = await pool.query('SELECT encrypted_payload FROM oauth_tokens WHERE id = ? LIMIT 1', [tokenDocId]);
      try {
        const kept = previous.length ? decryptStoredToken(previous[0].encrypted_payload).pages || [] : [];
        const pages = storedPayload.pages || [];
        storedPayload.pages = [...pages, ...kept.filter((old) => !pages.some((p) => p.id === old.id))];
      } catch {
        // An unreadable old token has nothing to keep
      }
    }
    await pool.query(
      `INSERT INTO oauth_tokens (id, owner_id, business_id, platform, encrypted_payload, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE encrypted_payload=VALUES(encrypted_payload), updated_at=VALUES(updated_at)`,
      [tokenDocId, state.uid, state.businessId || 'default', platform, encryptJson(storedPayload), now]
    );

    await pool.query(
      `INSERT INTO activity_logs (id, owner_id, business_id, action, summary, platforms_json, created_at)
       VALUES (?, ?, ?, 'oauth_connected', ?, ?, ?)`,
      [newId('log_'), state.uid, state.businessId || '', `Connected OAuth 2.0 for ${platform} (${importedCount} accounts)`, JSON.stringify([platform]), now]
    );

    res.json({ ok: true, platform, imported: importedCount });
  } catch (err) {
    console.error('OAuth completion error:', err);
    res.status(500).json({ error: 'Could not finish connecting the channel' });
  }
});

// ================= WEBHOOKS =================
app.get('/api/webhooks/:platform', (req, res) => {
  if (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] && req.query['hub.verify_token'] === process.env.WEBHOOK_VERIFY_TOKEN) {
    return res.status(200).send(String(req.query['hub.challenge'] || ''));
  }
  res.status(403).json({ error: 'Webhook verification token mismatch' });
});

app.post('/api/webhooks/:platform', async (req, res) => {
  const platform = String(req.params.platform || '').toLowerCase();
  if (!VALID_PLATFORMS.includes(platform)) return res.status(400).json({ error: 'Unsupported platform' });
  const ownerId = verifyWebhookToken(req.query.token || req.headers['x-webhook-token'], platform);
  if (!ownerId) {
    // Meta signs its own events. Acknowledge them so the subscription stays active; they are not imported yet.
    const metaSecret = process.env.META_APP_SECRET;
    const signature = req.headers['x-hub-signature-256'];
    if (metaSecret && signature && req.rawBody) {
      const expected = `sha256=${crypto.createHmac('sha256', metaSecret).update(req.rawBody).digest('hex')}`;
      if (safeEqual(signature, expected)) return res.json({ ok: true, imported: false });
    }
    return res.status(401).json({ error: 'Invalid webhook token. Copy the webhook URL again from Channels.' });
  }
  const { businessId, senderName, senderHandle, message, type, messageId, replyUrl } = req.body || {};
  if (replyUrl && (String(replyUrl).length > 500 || !parseWebhookUrl(replyUrl))) {
    return res.status(400).json({ error: 'replyUrl must be a public HTTPS address' });
  }
  if (senderName && message) {
    await pool.query(
      `INSERT INTO inbox_items (id, owner_id, business_id, platform, type, sender_name, sender_handle, message, sentiment, status, created_at, external_id, reply_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'unread', ?, ?, ?)`,
      [newId('inb_'), ownerId, String(businessId || '').slice(0, 64), platform, oneOf(type, INBOX_TYPES, 'comment'), String(senderName).slice(0, 100), String(senderHandle || '@user').slice(0, 80), sealText(String(message).slice(0, 2000)), /urgent|سعر|مشكلة|شكوى|price|help/i.test(String(message)) ? 'urgent' : 'neutral', new Date().toISOString(), String(messageId || '').slice(0, 190) || null, replyUrl ? String(replyUrl) : null]
    );
  }
  res.json({ ok: true });
});

// ================= PUBLISH & SCHEDULER =================
// Every channel gets its own result, so a post is only "published" when all of them confirmed it.
const PUBLISHABLE_STATUSES = ['draft', 'scheduled', 'failed', 'partial'];
const STALE_PUBLISH_MS = 15 * 60_000;
const MEDIA_POLL_MS = Number(process.env.MEDIA_POLL_MS || 5000);
const MEDIA_POLL_LIMIT = 60;
const GRAPH = 'https://graph.facebook.com/v21.0';

class PublishError extends Error {
  constructor(code, detail = '') {
    super(detail || code);
    this.code = code;
    this.detail = String(detail).slice(0, 300);
  }
}

// lostReply: the error to report if the request may have gone through without us seeing the answer
async function callGraph(pathName, params, { method = 'POST', lostReply = 'platform_unreachable' } = {}) {
  const query = new URLSearchParams(params);
  let resp;
  try {
    resp = await fetch(method === 'GET' ? `${GRAPH}/${pathName}?${query}` : `${GRAPH}/${pathName}`, {
      method,
      ...(method === 'GET' ? {} : { body: query }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new PublishError(lostReply);
  }
  const json = await resp.json().catch(() => null);
  if (json?.error?.code === 190) throw new PublishError('reconnect_needed', json.error.message);
  if (json?.error || !resp.ok) throw new PublishError('platform_error', json?.error?.message || `HTTP ${resp.status}`);
  if (!json) throw new PublishError(lostReply);
  return json;
}

// Finds the page / Instagram credentials that belong to exactly this channel
async function findMetaCredentials(account) {
  const externalId = account.id.split('_').pop();
  const [rows] = await pool.query(
    "SELECT encrypted_payload FROM oauth_tokens WHERE owner_id = ? AND platform IN ('facebook', 'instagram') ORDER BY updated_at DESC",
    [account.owner_id]
  );
  for (const row of rows) {
    let payload;
    try {
      payload = decryptStoredToken(row.encrypted_payload);
    } catch {
      continue;
    }
    const pages = Array.isArray(payload.pages) ? payload.pages : [];
    if (account.platform === 'facebook') {
      const page = pages.find((p) => String(p.id) === externalId);
      if (page?.access_token) return { id: externalId, token: page.access_token };
    } else {
      const page = pages.find((p) => [p.instagram_business_account?.id, p.connected_instagram_account?.id].map(String).includes(externalId));
      if (page?.access_token) return { id: externalId, token: page.access_token };
      if (payload.igIds?.map(String).includes(externalId) && payload.access_token) return { id: externalId, token: payload.access_token };
    }
  }
  throw new PublishError('reconnect_needed');
}

function requirePublicMedia(post) {
  if (!parseWebhookUrl(post.media_url)) throw new PublishError('media_not_public');
}

async function publishToFacebook(account, post, caption) {
  const { id, token } = await findMetaCredentials(account);
  const final = { lostReply: 'no_confirmation' };
  let postId;
  if (!post.media_url) {
    postId = (await callGraph(`${id}/feed`, { access_token: token, message: caption }, final)).id;
  } else {
    requirePublicMedia(post);
    const json = post.media_type === 'video'
      ? await callGraph(`${id}/videos`, { access_token: token, file_url: post.media_url, description: caption }, final)
      : await callGraph(`${id}/photos`, { access_token: token, url: post.media_url, caption }, final);
    postId = json.post_id || json.id;
  }
  if (!postId) throw new PublishError('no_confirmation');
  return { externalPostId: String(postId), token };
}

async function publishToInstagram(account, post, caption) {
  if (!post.media_url) throw new PublishError('media_required');
  requirePublicMedia(post);
  const { id, token } = await findMetaCredentials(account);
  const media = post.media_type === 'video' ? { media_type: 'REELS', video_url: post.media_url } : { image_url: post.media_url };
  const container = await callGraph(`${id}/media`, { access_token: token, caption, ...media });
  if (!container.id) throw new PublishError('platform_error', 'Instagram did not accept the media');

  // Instagram downloads and processes the file before it can be published
  for (let i = 0; ; i++) {
    const { status_code: status } = await callGraph(container.id, { access_token: token, fields: 'status_code' }, { method: 'GET' });
    if (status === 'FINISHED') break;
    if (status === 'ERROR' || status === 'EXPIRED') throw new PublishError('media_rejected');
    if (i >= MEDIA_POLL_LIMIT) throw new PublishError('media_timeout');
    await sleep(MEDIA_POLL_MS);
  }
  const published = await callGraph(`${id}/media_publish`, { access_token: token, creation_id: container.id }, { lostReply: 'no_confirmation' });
  if (!published.id) throw new PublishError('no_confirmation');
  return { externalPostId: String(published.id), token };
}

async function deliverToChannel(account, post, { caption, hashtags, automatic }) {
  if (account.status === 'paused') throw new PublishError('channel_paused');
  if (account.status === 'reconnect_needed') throw new PublishError('reconnect_needed');
  if (automatic && !account.auto_publish) throw new PublishError('auto_publish_off');
  if (caption.length > (PLATFORM_LIMITS[account.platform] || 5000)) {
    throw new PublishError('too_long', `${caption.length}/${PLATFORM_LIMITS[account.platform]}`);
  }

  if (account.oauth_connected && DIRECT_PUBLISH_PLATFORMS.includes(account.platform)) {
    const publish = account.platform === 'facebook' ? publishToFacebook : publishToInstagram;
    const { externalPostId, token } = await publish(account, post, caption);
    const result = { mode: 'meta-graph-live', externalPostId };
    if (post.first_comment) {
      // The post is already live, so a failed comment is a warning and never a reason to publish again
      try {
        await callGraph(`${externalPostId}/comments`, { access_token: token, message: post.first_comment });
      } catch (err) {
        result.warning = 'first_comment_failed';
        result.detail = err.detail || '';
      }
    }
    return result;
  }

  if (!account.webhook_url) {
    throw new PublishError(DIRECT_PUBLISH_PLATFORMS.includes(account.platform) ? 'not_linked' : 'webhook_required');
  }
  let accepted;
  try {
    accepted = await postWebhook(account.webhook_url, {
      event: 'novel_social.post.publish',
      postId: post.id,
      businessId: post.business_id || '',
      accountId: account.id,
      platform: account.platform,
      handle: account.handle,
      title: post.title,
      content: post.content,
      hashtags,
      caption,
      mediaUrl: post.media_url || '',
      mediaType: post.media_type,
      firstComment: post.first_comment || '',
      publishedAt: new Date().toISOString(),
    });
  } catch (err) {
    const timedOut = err?.name === 'AbortError' || err?.name === 'TimeoutError';
    throw new PublishError(timedOut ? 'no_confirmation' : 'webhook_failed', timedOut ? '' : err?.message);
  }
  if (!accepted) throw new PublishError('webhook_failed');
  return { mode: 'webhook-live' };
}

// Decides which channels a post goes to. Never guesses between several channels.
async function resolveTargets(post) {
  const [rows] = await pool.query('SELECT * FROM social_accounts WHERE owner_id = ? ORDER BY created_at ASC', [post.owner_id]);
  // Same rule as the app: anything without a business belongs to the first one
  const first = await firstBusinessId(post.owner_id);
  const sameBusiness = (a) => !first || (a.business_id || first) === (post.business_id || first);
  const chosen = safeJsonParse(post.channel_ids_json, null) || {};
  const targets = [];
  for (const platform of safeJsonParse(post.platforms_json, [])) {
    const accounts = rows.filter((a) => a.platform === platform && sameBusiness(a));
    if (chosen[platform]?.length) {
      for (const id of chosen[platform]) {
        const account = accounts.find((a) => a.id === id);
        targets.push(account ? { platform, account } : { platform, key: id, code: 'channel_missing' });
      }
      continue;
    }
    const usable = accounts.filter(
      (a) => a.status === 'connected' && (a.webhook_url || (a.oauth_connected && DIRECT_PUBLISH_PLATFORMS.includes(platform)))
    );
    if (usable.length > 1) targets.push({ platform, code: 'choose_channel' });
    else if (usable.length === 1 || accounts.length === 1) targets.push({ platform, account: usable[0] || accounts[0] });
    else targets.push({ platform, code: accounts.length ? 'no_active_channel' : 'no_channel' });
  }
  return targets;
}

const saveResults = (postId, results) =>
  pool.query('UPDATE posts SET publish_results_json = ?, updated_at = ? WHERE id = ?', [JSON.stringify(results), new Date().toISOString(), postId]);

// Moves the post to "publishing" in one atomic step, so two requests can never publish it twice
async function claimPost(postId, { ownerId = null, dueBefore = null } = {}) {
  const now = new Date().toISOString();
  const [claim] = dueBefore
    ? await pool.query("UPDATE posts SET status = 'publishing', updated_at = ? WHERE id = ? AND status = 'scheduled' AND scheduled_at <= ?", [now, postId, dueBefore])
    : await pool.query("UPDATE posts SET status = 'publishing', updated_at = ? WHERE id = ? AND owner_id = ? AND status IN (?)", [now, postId, ownerId, PUBLISHABLE_STATUSES]);
  const [rows] = await pool.query('SELECT * FROM posts WHERE id = ? LIMIT 1', [postId]);
  if (claim.affectedRows) return rows[0];
  if (dueBefore) return null;
  const post = rows[0]?.owner_id === ownerId ? rows[0] : null;
  const [status, code, message] = !post
    ? [404, 'post/not-found', 'Post not found']
    : post.status === 'pending_approval'
      ? [409, 'post/needs-approval', 'This post must be approved before publishing']
      : post.status === 'publishing'
        ? [409, 'post/publishing', 'This post is already being published']
        : [409, 'post/published', 'This post is already published'];
  throw Object.assign(new Error(message), { status, code });
}

// Publishes a claimed post and always leaves it in a final status
async function publishClaimedPost(post, { automatic }) {
  let results = safeJsonParse(post.publish_results_json, null) || [];
  let failure = null;
  try {
    const done = results.filter((r) => r.ok);
    const hashtags = safeJsonParse(post.hashtags_json, []);
    const caption = [post.content || '', hashtags.join(' ')].filter(Boolean).join('\n\n');
    results = [...done];
    for (const { platform, account, key, code } of await resolveTargets(post)) {
      const channel = account?.id || key || platform;
      if (done.some((r) => r.channel === channel)) continue;
      const entry = { channel, platform, name: account?.display_name || '', ok: false, code: code || 'interrupted', at: new Date().toISOString() };
      results.push(entry);
      if (!account) continue;
      // Saved before sending: if the server stops now, the user is told to check this channel first
      await saveResults(post.id, results);
      try {
        Object.assign(entry, await deliverToChannel(account, post, { caption, hashtags, automatic }), { ok: true, code: undefined });
      } catch (err) {
        if (!(err instanceof PublishError)) console.error('Publish error:', post.id, channel, err);
        Object.assign(entry, { code: err.code && err instanceof PublishError ? err.code : 'internal_error', detail: err instanceof PublishError ? err.detail : '' });
        if (entry.code === 'reconnect_needed') {
          await pool.query("UPDATE social_accounts SET status = 'reconnect_needed', updated_at = ? WHERE id = ? AND status = 'connected'", [new Date().toISOString(), account.id]);
        }
      }
      entry.at = new Date().toISOString();
      await saveResults(post.id, results);
    }
  } catch (err) {
    failure = err;
    console.error('Publishing stopped:', post.id, err);
  }

  const delivered = results.filter((r) => r.ok);
  const status = !failure && results.length && delivered.length === results.length ? 'published' : delivered.length ? 'partial' : 'failed';
  const now = new Date().toISOString();
  await pool.query('UPDATE posts SET status = ?, published_at = ?, publish_results_json = ?, updated_at = ? WHERE id = ?', [
    status, delivered.length ? post.published_at || now : null, JSON.stringify(results), now, post.id,
  ]);
  const names = (list) => [...new Set(list.map((r) => r.platform))].join(', ');
  const title = String(post.title).slice(0, 75);
  const summary = {
    published: `Published "${title}" to ${names(delivered)}`,
    partial: `Published "${title}" to ${names(delivered)}, failed on ${names(results.filter((r) => !r.ok))}`,
    failed: `Could not publish "${title}"`,
  }[status];
  await pool.query(
    `INSERT INTO activity_logs (id, owner_id, business_id, action, summary, platforms_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [newId('log_'), post.owner_id, post.business_id || '', status === 'failed' ? 'post_failed' : automatic ? 'post_auto_published' : 'post_published', summary, post.platforms_json, now]
  );
  return { ok: status === 'published', status, postId: post.id, results };
}

app.post('/api/posts/:id/publish', requireAuth, can('publish'), async (req, res) => {
  const [visible] = await pool.query(`SELECT platforms_json FROM posts WHERE id = ? AND ${scope(req.ws)}`, [req.params.id]);
  if (!visible.length) return res.status(404).json({ error: 'Post not found', code: 'post/not-found' });
  if (!mayUsePlatforms(req.ws, safeJsonParse(visible[0].platforms_json, []))) return platformDenied(res);
  let post;
  try {
    post = await claimPost(req.params.id, { ownerId: req.ws.ownerId });
  } catch (err) {
    if (!err.status) throw err;
    return res.status(err.status).json({ error: err.message, code: err.code });
  }
  const job = publishClaimedPost(post, { automatic: false });
  job.catch((err) => console.error('Publish job failed:', post.id, err));
  // Videos can take minutes: answer early and let the app follow the post status
  const result = await Promise.race([job, sleep(25_000)]);
  res.status(result ? 200 : 202).json(result || { ok: false, status: 'publishing', postId: post.id, results: [] });
});

// Posts of a business that no longer exists must stay quiet (older versions left them behind)
const HAS_BUSINESS = "(COALESCE(business_id, '') = '' OR EXISTS (SELECT 1 FROM businesses b WHERE b.id = posts.business_id))";

async function runDueScheduledPosts(ownerUid = null) {
  // During maintenance due posts wait, and go out when it ends
  if (!dbReady || (await isUnderMaintenance())) return [];
  // Posts left behind by a restart: report them instead of silently publishing again
  await pool.query("UPDATE posts SET status = IF(publish_results_json LIKE '%\"ok\":true%', 'partial', 'failed') WHERE status = 'publishing' AND updated_at < ?", [new Date(Date.now() - STALE_PUBLISH_MS).toISOString()]);

  const nowIso = new Date().toISOString();
  const [rows] = ownerUid
    ? await pool.query("SELECT id FROM posts WHERE status = 'scheduled' AND owner_id = ? AND scheduled_at IS NOT NULL AND scheduled_at <= ? AND " + HAS_BUSINESS + ' LIMIT 50', [ownerUid, nowIso])
    : await pool.query("SELECT id FROM posts WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= ? AND " + HAS_BUSINESS + ' LIMIT 50', [nowIso]);
  const publishedIds = [];
  for (const r of rows) {
    try {
      const post = await claimPost(r.id, { dueBefore: nowIso });
      if (!post) continue;
      const { status } = await publishClaimedPost(post, { automatic: true });
      if (status !== 'failed') publishedIds.push(r.id);
    } catch (e) {
      console.error('Auto-publish failed:', r.id, e);
    }
  }
  return publishedIds;
}

// ================= ANALYTICS =================
const METRIC_KEYS = ['impressions', 'likes', 'comments', 'shares', 'clicks'];
const METRICS_WINDOW_MS = 30 * 24 * 3600_000;

const getGraph = (pathName, params) => callGraph(pathName, params, { method: 'GET' });

// Insights need an extra permission. Without it the counts still work, so a refusal means "unknown", not zero.
async function readInsights(id, metric, token) {
  try {
    const { data = [] } = await getGraph(`${id}/insights`, { metric, access_token: token });
    return Object.fromEntries(data.map((m) => [m.name, Number(m.values?.[0]?.value ?? m.total_value?.value) || 0]));
  } catch {
    return null;
  }
}

async function fetchPostMetrics(platform, id, token) {
  if (platform === 'instagram') {
    const [counts, insights] = await Promise.all([
      getGraph(id, { fields: 'like_count,comments_count', access_token: token }),
      readInsights(id, 'views,shares', token),
    ]);
    return { impressions: insights?.views ?? null, likes: counts.like_count || 0, comments: counts.comments_count || 0, shares: insights?.shares || 0, clicks: 0 };
  }
  // Only page posts ("page_post") have shares and post insights; a bare video id does not
  const isPagePost = id.includes('_');
  const [counts, views, clicks] = await Promise.all([
    getGraph(id, { fields: `${isPagePost ? 'reactions' : 'likes'}.limit(0).summary(total_count),comments.limit(0).summary(total_count)${isPagePost ? ',shares' : ''}`, access_token: token }),
    isPagePost ? readInsights(id, 'post_media_view', token) : null,
    isPagePost ? readInsights(id, 'post_clicks', token) : null,
  ]);
  return {
    impressions: views?.post_media_view ?? null,
    likes: (counts.reactions || counts.likes)?.summary?.total_count || 0,
    comments: counts.comments?.summary?.total_count || 0,
    shares: counts.shares?.count || 0,
    clicks: clicks?.post_clicks || 0,
  };
}

// Reads the numbers of recent Facebook and Instagram posts that were published from here
async function syncMetrics(ownerId = null, limit = 300) {
  const summary = { updated: 0, failed: 0, viewsMissing: false };
  if (!dbReady) return summary;
  const since = new Date(Date.now() - METRICS_WINDOW_MS).toISOString();
  const [posts] = await pool.query(
    `SELECT id, owner_id, publish_results_json, metrics_json FROM posts
     WHERE published_at >= ? AND publish_results_json LIKE '%meta-graph-live%' ${ownerId ? 'AND owner_id = ?' : ''}
     ORDER BY published_at DESC LIMIT ?`,
    ownerId ? [since, ownerId, limit] : [since, limit]
  );
  const [accounts] = await pool.query(
    `SELECT * FROM social_accounts WHERE platform IN ('facebook', 'instagram') AND oauth_connected = 1 AND status <> 'reconnect_needed' ${ownerId ? 'AND owner_id = ?' : ''}`,
    ownerId ? [ownerId] : []
  );
  const channels = new Map();
  const totals = new Map();
  await inBatches(accounts, async (account) => {
    try {
      const { id, token } = await findMetaCredentials(account);
      channels.set(account.id, { account, token });
      const { followers_count: followers } = await getGraph(id, { fields: 'followers_count', access_token: token });
      if (Number.isFinite(followers)) await pool.query('UPDATE social_accounts SET followers_count = ? WHERE id = ?', [followers, account.id]);
    } catch (err) {
      console.error('Channel numbers failed:', account.id, err.code || err.message);
    }
  });

  await inBatches(posts, async (post) => {
    const stored = safeJsonParse(post.metrics_json, {});
    const perChannel = { ...stored.channels };
    let changed = false;
    for (const result of safeJsonParse(post.publish_results_json, [])) {
      const channel = channels.get(result.channel);
      if (!result.ok || result.mode !== 'meta-graph-live' || channel?.account.owner_id !== post.owner_id) continue;
      try {
        const fresh = await fetchPostMetrics(result.platform, String(result.externalPostId), channel.token);
        if (fresh.impressions === null) {
          summary.viewsMissing = true;
          fresh.impressions = perChannel[result.channel]?.impressions || 0;
        }
        perChannel[result.channel] = fresh;
        changed = true;
      } catch (err) {
        summary.failed += 1;
        console.error('Post numbers failed:', post.id, err.code || err.message);
      }
    }
    for (const [id, m] of Object.entries(perChannel)) {
      const t = totals.get(id) || { views: 0, interactions: 0 };
      totals.set(id, { views: t.views + m.impressions, interactions: t.interactions + m.likes + m.comments + m.shares });
    }
    if (!changed) return;
    const sum = Object.fromEntries(METRIC_KEYS.map((k) => [k, Object.values(perChannel).reduce((n, m) => n + (m[k] || 0), 0)]));
    await pool.query('UPDATE posts SET metrics_json = ? WHERE id = ?', [JSON.stringify({ ...sum, channels: perChannel, syncedAt: new Date().toISOString() }), post.id]);
    summary.updated += 1;
  });

  for (const [id, { views, interactions }] of totals) {
    await pool.query('UPDATE social_accounts SET monthly_reach = ?, engagement_rate = ? WHERE id = ?', [views, views ? (interactions / views) * 100 : 0, id]);
  }
  return summary;
}

async function inBatches(items, work, size = 5) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(work));
}

app.post('/api/analytics/sync', requireAuth, async (req, res) => {
  if (isRateLimited(`metrics:${req.ws.ownerId}`, 5, 10 * 60_000)) {
    return res.status(429).json({ error: 'The numbers were just refreshed. Try again in a few minutes.', code: 'analytics/too-soon' });
  }
  res.json(await syncMetrics(req.ws.ownerId));
});

// ================= TOKEN RENEWAL =================
async function flagReconnect(row, payload) {
  const ids = payload?.accountIds?.length ? payload.accountIds : null;
  const [result] = await pool.query(
    `UPDATE social_accounts SET status = 'reconnect_needed', updated_at = ?
     WHERE owner_id = ? AND platform = ? AND oauth_connected = 1 AND status = 'connected' AND ${ids ? 'id IN (?)' : 'business_id = ?'}`,
    [new Date().toISOString(), row.owner_id, row.platform, ids || (row.business_id === 'default' ? '' : row.business_id)]
  );
  if (!result.affectedRows) return;
  await pool.query(
    `INSERT INTO activity_logs (id, owner_id, business_id, action, summary, platforms_json, created_at)
     VALUES (?, ?, ?, 'channel_expired', ?, ?, ?)`,
    [newId('log_'), row.owner_id, row.business_id === 'default' ? '' : row.business_id, `Connection to ${row.platform} expired. Connect it again.`, JSON.stringify([row.platform]), new Date().toISOString()]
  );
}

// Renews expired tokens at most once a day, which keeps refresh tokens alive and reveals broken links.
// Meta page tokens do not expire by date: a rejected one is flagged when publishing.
async function renewExpiredTokens() {
  if (!dbReady) return;
  const [rows] = await pool.query("SELECT * FROM oauth_tokens WHERE platform NOT IN ('facebook', 'instagram')");
  for (const row of rows) {
    try {
      const savedAt = Date.parse(row.updated_at);
      let payload;
      try {
        payload = decryptStoredToken(row.encrypted_payload);
      } catch {
        await flagReconnect(row, null);
        continue;
      }
      const lifetimeMs = Number(payload.expires_in) * 1000;
      if (!lifetimeMs || Date.now() < savedAt + Math.max(lifetimeMs, 20 * 3600_000)) continue;
      const cfg = OAUTH_PROVIDERS[row.platform];
      if (!payload.refresh_token) {
        await flagReconnect(row, payload);
        continue;
      }
      if (!process.env[cfg.envClientId] || !process.env[cfg.envClientSecret]) continue;

      // Some refresh tokens work only once, so a single process may use it
      const now = new Date().toISOString();
      const [claim] = await pool.query('UPDATE oauth_tokens SET updated_at = ? WHERE id = ? AND updated_at = ?', [now, row.id, row.updated_at]);
      if (!claim.affectedRows) continue;
      const resp = await requestPlatformToken(row.platform, { grant_type: 'refresh_token', refresh_token: payload.refresh_token });
      const fresh = await resp.json().catch(() => ({}));
      if (resp.ok && fresh.access_token) {
        await pool.query('UPDATE oauth_tokens SET encrypted_payload = ? WHERE id = ? AND updated_at = ?', [encryptJson({ ...payload, ...fresh }), row.id, now]);
      } else if (resp.status < 500 && resp.status !== 429) {
        await flagReconnect(row, payload);
      }
    } catch (err) {
      console.error('Token renewal failed:', row.platform, err instanceof Error ? err.message : err);
    }
  }
}

app.post('/api/cron/publish-due', async (req, res) => {
  const cronSecret = process.env.CRON_SECRET;
  const providedSecret = req.headers['x-cron-secret'];
  if (cronSecret && providedSecret === cronSecret) {
    const publishedIds = await runDueScheduledPosts(null);
    return res.json({ ok: true, publishedCount: publishedIds.length, publishedIds });
  }
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const decoded = verifyJwt(authHeader.slice(7).trim());
    const [rows] = decoded?.uid ? await pool.query("SELECT * FROM users WHERE id = ? AND status = 'active'", [decoded.uid]) : [[]];
    if (rows.length && !isSessionRevoked(decoded, rows[0])) {
      const publishedIds = await runDueScheduledPosts(rows[0].role === 'admin' ? null : rows[0].id);
      return res.json({ ok: true, publishedCount: publishedIds.length, publishedIds });
    }
  }
  res.status(401).json({ error: 'Unauthorized' });
});

// ================= GEMINI AI =================
const ALLOWED_GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'];

async function getActiveGeminiModel() {
  try {
    if (dbReady) {
      const [rows] = await pool.query('SELECT gemini_model FROM app_settings WHERE id = ? LIMIT 1', ['global']);
      const saved = rows[0]?.gemini_model;
      if (saved && ALLOWED_GEMINI_MODELS.includes(saved)) return saved;
    }
  } catch {
    // Fallback to env/default
  }
  return process.env.GEMINI_MODEL || 'gemini-2.5-flash';
}

// Returns null when Gemini did not give a usable answer
async function generateWithGemini(promptText) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  try {
    const model = await getActiveGeminiModel();
    const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: promptText }] }],
        generationConfig: { temperature: 0.7, responseMimeType: 'application/json' },
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!resp.ok) {
      console.error('Gemini request failed:', resp.status);
      return null;
    }
    const data = await resp.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    return raw ? safeJsonParse(raw, null) : null;
  } catch (err) {
    console.error('Gemini request failed:', err?.name || 'error');
    return null;
  }
}

// Why the answer is ready-made text instead of AI
const templateReason = () => (process.env.GEMINI_API_KEY ? 'failed' : 'not-configured');

const POST_LANGUAGES = {
  ar: 'Arabic',
  en: 'English',
  bilingual: 'both Arabic and English (content and firstComment: the full Arabic text first, then a blank line, then the full English text)',
};

app.post('/api/ai/generate', requireAuth, async (req, res) => {
  const { topic = '', language = 'ar', tone = 'professional', platforms = ['instagram'], businessName = 'Novel Social' } = req.body || {};
  if (!String(topic).trim()) return res.status(400).json({ error: 'Topic is required' });
  if (process.env.GEMINI_API_KEY) {
    const ai = await generateWithGemini(
      `You are a senior social media strategist for "${businessName}". Write a ${tone} post in ${POST_LANGUAGES[language] || POST_LANGUAGES.en} about: "${topic}". Platforms: ${platforms.join(', ')}. Return JSON: {"title": string, "content": string, "firstComment": string, "hashtags": string[]}.`
    );
    if (ai?.content) {
      return res.json({
        title: String(ai.title || topic).slice(0, 120),
        content: String(ai.content).slice(0, 4800),
        firstComment: String(ai.firstComment || '').slice(0, 900),
        hashtags: Array.isArray(ai.hashtags) ? ai.hashtags.slice(0, 10).map(String) : ['#NovelSocial'],
        provider: 'gemini',
      });
    }
  }
  const isAr = language !== 'en';
  const inLanguage = (ar, en, separator) => (language === 'bilingual' ? `${ar}${separator}${en}` : isAr ? ar : en);
  res.json({
    title: isAr ? `حملة: ${String(topic).slice(0, 80)}` : `Campaign: ${String(topic).slice(0, 80)}`,
    content: `${topic}\n\n${inLanguage(
      `اكتشف التفاصيل الكاملة مع ${businessName} وشاركنا رأيك في التعليقات!`,
      `Explore the full story with ${businessName} and share your thoughts below!`,
      '\n\n'
    )}`,
    firstComment: inLanguage('راسلنا في الخاص للتفاصيل الكاملة.', 'DM us for full details.', '\n'),
    hashtags: ['#NovelSocial', '#DigitalMarketing', '#Growth'],
    provider: 'template',
    reason: templateReason(),
  });
});

app.post('/api/ai/reply-suggest', requireAuth, async (req, res) => {
  const { message = '', platform = 'instagram', language = 'ar', businessName = 'Novel Social' } = req.body || {};
  if (!String(message).trim()) return res.status(400).json({ error: 'Message required' });
  if (process.env.GEMINI_API_KEY) {
    const ai = await generateWithGemini(
      `Customer care for "${businessName}" on ${platform}. Message: "${message}". Return JSON: {"sentiment": "positive"|"neutral"|"urgent", "suggestions": [3 concise replies in ${language === 'ar' ? 'Arabic' : 'English'}]}`
    );
    if (Array.isArray(ai?.suggestions) && ai.suggestions.length) {
      return res.json({ sentiment: ai.sentiment || 'neutral', suggestions: ai.suggestions.slice(0, 3), provider: 'gemini' });
    }
  }
  const isAr = language === 'ar';
  res.json({
    sentiment: 'neutral',
    suggestions: isAr
      ? ['أهلاً بك! يسعدنا مساعدتك، تواصل معنا في الخاص لنرسل لك كل التفاصيل فوراً.', 'شكراً لتواصلك مع فريقنا! سنرد عليك بكافة التفاصيل خلال لحظات.', 'نقدّر اهتمامك! يمكنك إرسال رقم التواصل وسيتواصل معك المختص مباشرة.']
      : ['Hi there! We would love to help — please DM us for all the details.', 'Thanks for reaching out! Our team will share the full info right away.', 'Appreciate your interest! Let us know how we can assist you further.'],
    provider: 'template',
    reason: templateReason(),
  });
});

// ================= SUPER ADMIN ROUTES =================
app.get('/api/admin/overview', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const [users] = await pool.query('SELECT * FROM users ORDER BY last_seen_at DESC');
    const [[bizCnt]] = await pool.query('SELECT COUNT(*) AS cnt FROM businesses');
    const [[accCnt]] = await pool.query('SELECT COUNT(*) AS cnt FROM social_accounts');
    const [[postCnt]] = await pool.query('SELECT COUNT(*) AS cnt FROM posts');
    const [settingsRows] = await pool.query('SELECT * FROM app_settings WHERE id = ? LIMIT 1', ['global']);
    const s = settingsRows[0];
    res.json({
      users: users.map(serializeUser),
      stats: {
        users: users.length,
        businesses: Number(bizCnt?.cnt || 0),
        accounts: Number(accCnt?.cnt || 0),
        posts: Number(postCnt?.cnt || 0),
      },
      settings: s
        ? {
            appName: s.app_name,
            announcement: s.announcement,
            registrationOpen: Boolean(s.registration_open),
            maintenanceMode: Boolean(s.maintenance_mode),
            geminiModel: s.gemini_model || 'gemini-2.5-flash',
            updatedAt: s.updated_at,
          }
        : { appName: 'Novel Social', announcement: '', registrationOpen: true, maintenanceMode: false, geminiModel: 'gemini-2.5-flash' },
    });
  } catch (err) {
    console.error('Admin overview error:', err);
    res.status(500).json({ error: 'Failed to load admin overview' });
  }
});

app.patch('/api/admin/users/:id', requireAuth, requireAdmin, async (req, res) => {
  const { plan, status, role } = req.body || {};
  if (plan && ['free', 'pro', 'agency'].includes(plan)) {
    await pool.query('UPDATE users SET plan = ? WHERE id = ?', [plan, req.params.id]);
  }
  if (status && ['active', 'suspended'].includes(status) && req.params.id !== req.user.uid) {
    await pool.query('UPDATE users SET status = ? WHERE id = ?', [status, req.params.id]);
  }
  if (role && ['admin', 'user'].includes(role) && req.params.id !== req.user.uid) {
    await pool.query('UPDATE users SET role = ? WHERE id = ?', [role, req.params.id]);
  }
  res.json({ ok: true });
});

// For users who cannot receive the email: the admin passes the link on
app.post('/api/admin/users/:id/reset-link', requireAuth, requireAdmin, async (req, res) => {
  const [rows] = await pool.query("SELECT id, role FROM users WHERE id = ? AND status = 'active' LIMIT 1", [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Account not found' });
  if (rows[0].role === 'admin') {
    return res.status(403).json({ error: 'Reset links are not available for admin accounts', code: 'admin/no-reset' });
  }
  res.json({ resetUrl: await createResetLink(rows[0].id, RESET_ADMIN_MS, getAppBaseUrl(req)) });
});

app.put('/api/admin/settings', requireAuth, requireAdmin, async (req, res) => {
  const { appName = 'Novel Social', announcement = '', registrationOpen = true, maintenanceMode = false, geminiModel = 'gemini-2.5-flash' } = req.body || {};
  const safeModel = ALLOWED_GEMINI_MODELS.includes(geminiModel) ? geminiModel : 'gemini-2.5-flash';
  const now = new Date().toISOString();
  await pool.query(
    `INSERT INTO app_settings (id, app_name, announcement, registration_open, maintenance_mode, gemini_model, updated_at)
     VALUES ('global', ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE app_name=VALUES(app_name), announcement=VALUES(announcement), registration_open=VALUES(registration_open), maintenance_mode=VALUES(maintenance_mode), gemini_model=VALUES(gemini_model), updated_at=VALUES(updated_at)`,
    [String(appName).trim().slice(0, 80) || 'Novel Social', String(announcement).trim().slice(0, 400), registrationOpen ? 1 : 0, maintenanceMode ? 1 : 0, safeModel, now]
  );
  res.json({ ok: true });
});

// ================= STATIC FILES & SPA =================
app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '7d' }));
const distDir = path.join(__dirname, 'dist');
app.use(express.static(distDir));
app.get('*', (_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

// Last resort: answer with an error instead of crashing or leaking details
app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error('Unhandled request error:', err);
  res.status(status).json({ error: status === 500 ? 'Internal server error' : 'Invalid request' });
});

if (process.env.ENABLE_BACKGROUND_SCHEDULER !== 'false') {
  setInterval(() => {
    runDueScheduledPosts(null).catch((err) => console.error('Scheduler error:', err));
  }, 60_000);
  const renew = () => renewExpiredTokens().catch((err) => console.error('Token renewal error:', err));
  setTimeout(renew, Number(process.env.TOKEN_RENEWAL_DELAY_MS || 60_000));
  setInterval(renew, 6 * 3600_000);
  const sync = () => syncMetrics().catch((err) => console.error('Metrics sync error:', err));
  setTimeout(sync, 5 * 60_000);
  setInterval(sync, 6 * 3600_000);
}

const PORT = Number(process.env.PORT || 8080);
const isPassenger = Boolean(process.env.PASSENGER_APP_ENV || process.env.LSNODE_SOCKET);
if (isPassenger) {
  app.listen(PORT, () => console.log(`Novel Social running under Passenger on port ${PORT}`));
} else {
  app.listen(PORT, '0.0.0.0', () => console.log(`Novel Social server running at http://localhost:${PORT}`));
}
