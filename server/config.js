import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ENV_FILE = process.env.ENV_FILE || path.join(ROOT_DIR, '.env');

// Load local .env file on HostArmada / VPS without overriding existing env vars
export function loadDotEnv() {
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

export const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');
export const DIST_DIR = path.join(ROOT_DIR, 'dist');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

export const VALID_PLATFORMS = ['facebook', 'instagram', 'tiktok', 'x', 'linkedin', 'youtube', 'snapchat'];
// Platforms with native API publishing (Snapchat uses webhook delivery)
export const DIRECT_PUBLISH_PLATFORMS = ['facebook', 'instagram', 'x', 'linkedin', 'tiktok', 'youtube'];
export const MEDIA_TYPES = ['none', 'image', 'video', 'carousel'];
export const INBOX_TYPES = ['comment', 'dm', 'mention', 'review'];
export const INBOX_SENTIMENTS = ['positive', 'neutral', 'urgent'];
export const INBOX_STATUSES = ['unread', 'replied', 'archived'];
export const TEAM_ROLES = ['admin', 'editor', 'approver', 'analyst'];
export const ALLOWED_MIME = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
export const ALLOWED_GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'];

export const PLATFORM_LIMITS = {
  facebook: 63206,
  instagram: 2200,
  tiktok: 2200,
  x: 280,
  linkedin: 3000,
  youtube: 5000,
  snapchat: 250,
};

export const OAUTH_PROVIDERS = {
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

// What each team role may do in the owner's workspace. Everyone who joined may read.
// Businesses, the team and OAuth linking always stay with the owner.
export const ROLE_PERMISSIONS = {
  owner: ['content', 'publish', 'channels', 'owner'],
  admin: ['content', 'publish', 'channels'],
  approver: ['content', 'publish'],
  editor: ['content'],
  analyst: [],
};

export const SESSION_SECONDS = 60 * 60 * 24 * 30;
export const AUTH_WINDOW_MS = 15 * 60_000;
export const OAUTH_STATE_TTL_MS = 10 * 60_000;
export const OAUTH_TICKET_TTL_MS = 2 * 60_000;
export const MIN_PASSWORD = 8;
export const VERIFY_EMAIL_MS = 24 * 60 * 60_000;
export const RESET_EMAIL_MS = 60 * 60_000;
export const RESET_ADMIN_MS = 24 * 60 * 60_000;
export const INVITE_TTL_MS = 7 * 24 * 3600_000;
export const GRAPH = 'https://graph.facebook.com/v21.0';
// Shown when the encryption key was replaced
export const UNREADABLE_MESSAGE = '[تعذر فك تشفير الرسالة / This message could not be decrypted]';

export function newId(prefix = '') {
  return `${prefix}${crypto.randomBytes(10).toString('hex')}`;
}

export function safeJsonParse(str, fallback) {
  try {
    return str ? JSON.parse(str) : fallback;
  } catch {
    return fallback;
  }
}

export function oneOf(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

export function toIsoDateOrNull(value) {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// Chosen channels per platform: { facebook: ['fb_...'], ... }
export function cleanChannelIds(value) {
  const clean = {};
  for (const platform of VALID_PLATFORMS) {
    const ids = value?.[platform];
    if (Array.isArray(ids) && ids.length) clean[platform] = [...new Set(ids.map((id) => String(id).slice(0, 128)))].slice(0, 50);
  }
  return clean;
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function safeEqual(a, b) {
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b ?? ''));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

// Empty when the proxy does not report the client, so visitors never share one bucket.
export function getClientIp(req) {
  const ip = req.ip || '';
  return ip === '::1' || /^(::ffff:)?127\./.test(ip) ? '' : ip;
}

export function getAppBaseUrl(req) {
  if (process.env.APP_BASE_URL) return process.env.APP_BASE_URL.replace(/\/$/, '');
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'social.novelallin.com';
  return `${proto}://${host}`;
}

export function getAdminEmails() {
  return (process.env.ADMIN_EMAILS || 'muhammednnnawar@gmail.com,nawwar@novelallin.com')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function serializeUser(row) {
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

export async function inBatches(items, work, size = 5) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(work));
}
