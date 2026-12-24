import { OAUTH_PROVIDERS } from './config.js';
import { pool } from './db.js';

export function requestPlatformToken(platform, params) {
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
export async function fetchPlatformProfile(platform, accessToken) {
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
export async function saveOAuthAccount({ id, uid, businessId, platform, handle, name, followers }) {
  const now = new Date().toISOString();
  await pool.query(
    `INSERT INTO social_accounts (id, owner_id, business_id, platform, handle, display_name, status, followers_count, engagement_rate, monthly_reach, auto_publish, oauth_connected, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'connected', ?, 0, 0, 1, 1, ?, ?)
     ON DUPLICATE KEY UPDATE business_id=VALUES(business_id), handle=VALUES(handle), display_name=VALUES(display_name), followers_count=VALUES(followers_count),
       status=IF(status = 'paused', 'paused', 'connected'), oauth_connected=1, updated_at=VALUES(updated_at)`,
    [id, uid, businessId || '', platform, String(handle).slice(0, 80), String(name).slice(0, 100), Number(followers) || 0, now, now]
  );
}
