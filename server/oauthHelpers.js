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

// Adds or refreshes a channel. Preserves the user's paused state and business assignment.
export async function saveOAuthAccount({ id, uid, businessId, platform, handle, name, followers }) {
  const now = new Date().toISOString();
  await pool.query(
    `INSERT INTO social_accounts (id, owner_id, business_id, platform, handle, display_name, status, followers_count, engagement_rate, monthly_reach, auto_publish, oauth_connected, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'connected', ?, 0, 0, 1, 1, ?, ?)
     ON DUPLICATE KEY UPDATE business_id=IF(COALESCE(business_id, '') = '', VALUES(business_id), business_id), handle=VALUES(handle), display_name=VALUES(display_name), followers_count=VALUES(followers_count),
       status=IF(status = 'paused', 'paused', 'connected'), oauth_connected=1, updated_at=VALUES(updated_at)`,
    [id, uid, businessId || '', platform, String(handle).slice(0, 80), String(name).slice(0, 100), Number(followers) || 0, now, now]
  );
}

// Proactively renews a Meta long-lived user token (~60d) and fetches fresh permanent Page tokens.
export async function refreshMetaTokenPayload(payload) {
  const clientId = process.env.META_APP_ID;
  const clientSecret = process.env.META_APP_SECRET;
  if (!clientId || !clientSecret || !payload?.access_token) return null;

  const llUrl = `https://graph.facebook.com/v21.0/oauth/access_token?${new URLSearchParams({
    grant_type: 'fb_exchange_token',
    client_id: clientId,
    client_secret: clientSecret,
    fb_exchange_token: payload.access_token,
  }).toString()}`;
  const llResp = await fetch(llUrl, { signal: AbortSignal.timeout(20_000) });
  const llData = await llResp.json().catch(() => ({}));
  if (!llResp.ok || llData.error) {
    return { revoked: llData?.error?.code === 190, error: llData?.error?.message || `HTTP ${llResp.status}` };
  }

  const userAccessToken = llData.access_token || payload.access_token;
  const pageFields = 'id,name,access_token,fan_count,instagram_business_account{id,username,name,followers_count},connected_instagram_account{id,username,name,followers_count}';
  const pagesMap = new Map();
  let nextPagesUrl = `https://graph.facebook.com/v21.0/me/accounts?${new URLSearchParams({
    fields: pageFields,
    limit: '100',
    access_token: userAccessToken,
  }).toString()}`;

  for (let i = 0; i < 5 && nextPagesUrl; i++) {
    const pResp = await fetch(nextPagesUrl, { signal: AbortSignal.timeout(20_000) });
    const pJson = await pResp.json().catch(() => ({}));
    if (Array.isArray(pJson.data)) {
      for (const p of pJson.data) if (p?.id) pagesMap.set(String(p.id), p);
    }
    nextPagesUrl = pJson?.paging?.next || '';
  }

  try {
    const bizUrl = `https://graph.facebook.com/v21.0/me/businesses?${new URLSearchParams({
      fields: `id,name,owned_pages.limit(100){${pageFields}},client_pages.limit(100){${pageFields}}`,
      limit: '50',
      access_token: userAccessToken,
    }).toString()}`;
    const bResp = await fetch(bizUrl, { signal: AbortSignal.timeout(20_000) });
    const bJson = await bResp.json().catch(() => ({}));
    if (Array.isArray(bJson.data)) {
      for (const biz of bJson.data) {
        for (const p of [...(biz.owned_pages?.data || []), ...(biz.client_pages?.data || [])]) {
          if (p?.id && !pagesMap.has(String(p.id))) pagesMap.set(String(p.id), p);
        }
      }
    }
  } catch {
    // Non-fatal if business_management wasn't granted
  }

  const freshPages = Array.from(pagesMap.values());
  const oldPages = Array.isArray(payload.pages) ? payload.pages : [];
  const mergedPages = freshPages.length
    ? [...freshPages, ...oldPages.filter((old) => !freshPages.some((p) => String(p.id) === String(old.id)))]
    : oldPages;

  return {
    ok: true,
    payload: {
      ...payload,
      access_token: userAccessToken,
      expires_in: llData.expires_in || payload.expires_in || 5184000,
      pages: mergedPages,
    },
  };
}
