import crypto from 'node:crypto';
import dns from 'node:dns';
import https from 'node:https';
import net from 'node:net';
import {
  OAUTH_STATE_TTL_MS,
  SESSION_SECONDS,
  safeEqual,
  safeJsonParse,
} from './config.js';

// In-memory rate limiting (per process)
export const rateBuckets = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of rateBuckets) if (bucket.resetAt <= now) rateBuckets.delete(key);
}, 60_000).unref();

export function isRateLimited(key, limit, windowMs) {
  const now = Date.now();
  let bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    rateBuckets.set(key, bucket);
  }
  bucket.count += 1;
  return bucket.count > limit;
}

export function tooManyAttempts(res) {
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

export function isBlockedAddress(address) {
  const family = net.isIP(address);
  if (family === 4) return blockedIpv4.check(address, 'ipv4');
  return family !== 6 || blockedIpv6.check(address, 'ipv6');
}

export function parseWebhookUrl(raw) {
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
export function publicOnlyLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    if (!addresses.length || addresses.some((a) => isBlockedAddress(a.address))) {
      return callback(new Error('Webhook host resolves to a blocked address'));
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

export function postWebhook(rawUrl, payload, timeoutMs = 7000) {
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

export function deriveKey(seed) {
  return crypto.createHash('sha256').update(seed).digest();
}

export function getEncryptionKey() {
  return deriveKey(process.env.TOKEN_ENCRYPTION_KEY || process.env.JWT_SECRET);
}

export function encryptJson(obj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64url');
}

export function decryptJson(b64, key = getEncryptionKey()) {
  const normalized = String(b64 || '').replace(/-/g, '+').replace(/_/g, '/');
  const rawBuf = Buffer.from(normalized, 'base64');
  const iv = rawBuf.subarray(0, 12);
  const tag = rawBuf.subarray(12, 28);
  const enc = rawBuf.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8'));
}

// Channel tokens saved before the server had its own encryption key must stay readable.
// Only for rows from our database: never use the old keys for anything a visitor sends.
export function decryptStoredToken(payload) {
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

// ---------- Customer messages and replies are encrypted in the database ----------
export const SEALED = 'enc:v1:';
// INBOX_ENCRYPTION=off turns the stored messages back into plain text at the next start.
// Do that before going back to a version older than 2.6.0, which cannot read them.
export const encryptsMessages = () => process.env.INBOX_ENCRYPTION !== 'off';
export const sealText = (text) => (encryptsMessages() ? SEALED + encryptJson(String(text)) : String(text));

// null when no key opens it
export function openText(stored) {
  const text = String(stored ?? '');
  if (!text.startsWith(SEALED)) return text;
  try {
    return decryptStoredToken(text.slice(SEALED.length));
  } catch {
    return null;
  }
}

// Short-lived encrypted tickets used across OAuth redirects
const usedTickets = new Map();

export function sealTicket(kind, data) {
  return encryptJson({ ...data, kind, ts: Date.now(), jti: crypto.randomBytes(12).toString('hex') });
}

export function openTicket(raw, kind, ttlMs) {
  try {
    const ticket = decryptJson(raw);
    const age = Date.now() - ticket?.ts;
    return ticket?.kind === kind && age >= 0 && age <= ttlMs ? ticket : null;
  } catch {
    return null;
  }
}

export function consumeTicket(ticket) {
  const now = Date.now();
  for (const [jti, expiresAt] of usedTickets) if (expiresAt <= now) usedTickets.delete(jti);
  if (usedTickets.has(ticket.jti)) return false;
  usedTickets.set(ticket.jti, now + OAUTH_STATE_TTL_MS);
  return true;
}

// Per-user webhook credentials: the token identifies the workspace, so callers cannot pick another one
export function webhookSignature(uid, platform) {
  return crypto.createHmac('sha256', getEncryptionKey()).update(`webhook:${platform}:${uid}`).digest('base64url');
}

export function createWebhookToken(uid, platform) {
  return `${uid}.${webhookSignature(uid, platform)}`;
}

export function verifyWebhookToken(token, platform) {
  const [uid, signature] = String(token || '').split('.');
  return uid && signature && safeEqual(signature, webhookSignature(uid, platform)) ? uid : null;
}

// Password hashing (Node built-in scrypt)
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

// Lightweight HMAC-SHA256 JWT
export function getJwtSecret() {
  return process.env.JWT_SECRET || process.env.TOKEN_ENCRYPTION_KEY;
}

export function signJwt(payload, expiresInSec = SESSION_SECONDS) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + expiresInSec;
  const body = Buffer.from(JSON.stringify({ ...payload, issuedAt: Date.now(), exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', getJwtSecret()).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifyJwt(token) {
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
export const isSessionRevoked = (decoded, row) =>
  (decoded.issuedAt || (decoded.exp - SESSION_SECONDS) * 1000) < Number(row.sessions_valid_from || 0);
