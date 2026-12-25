import {
  DIRECT_PUBLISH_PLATFORMS,
  GRAPH,
  OAUTH_PROVIDERS,
  PLATFORM_LIMITS,
  inBatches,
  newId,
  safeJsonParse,
  sleep,
} from './config.js';
import { firstBusinessId, isDbReady, isUnderMaintenance, pool } from './db.js';
import { refreshMetaTokenPayload, requestPlatformToken } from './oauthHelpers.js';
import { decryptStoredToken, encryptJson, parseWebhookUrl, postWebhook } from './security.js';

// Every channel gets its own result, so a post is only "published" when all of them confirmed it.
const PUBLISHABLE_STATUSES = ['draft', 'scheduled', 'failed', 'partial'];
const STALE_PUBLISH_MS = 15 * 60_000;
const MEDIA_POLL_MS = Number(process.env.MEDIA_POLL_MS || 5000);
const MEDIA_POLL_LIMIT = 60;
const METRIC_KEYS = ['impressions', 'likes', 'comments', 'shares', 'clicks'];
const METRICS_WINDOW_MS = 30 * 24 * 3600_000;

export class PublishError extends Error {
  constructor(code, detail = '') {
    super(detail || code);
    this.code = code;
    this.detail = String(detail).slice(0, 300);
  }
}

// lostReply: the error to report if the request may have gone through without us seeing the answer
export async function callGraph(pathName, params, { method = 'POST', lostReply = 'platform_unreachable' } = {}) {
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

export const getGraph = (pathName, params) => callGraph(pathName, params, { method: 'GET' });

// Finds the page / Instagram credentials that belong to exactly this channel
export async function findMetaCredentials(account) {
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

function requirePublicUrl(url) {
  if (!parseWebhookUrl(url)) throw new PublishError('media_not_public');
}

function getPostMediaUrls(post) {
  const arr = safeJsonParse(post.media_urls_json, []);
  const clean = Array.isArray(arr) ? arr.map((u) => String(u || '').trim()).filter(Boolean) : [];
  if (clean.length) return clean;
  return post.media_url ? [String(post.media_url).trim()] : [];
}

async function pollInstagramContainer(containerId, token) {
  for (let i = 0; ; i++) {
    const { status_code: status } = await callGraph(containerId, { access_token: token, fields: 'status_code' }, { method: 'GET' });
    if (status === 'FINISHED') break;
    if (status === 'ERROR' || status === 'EXPIRED') throw new PublishError('media_rejected');
    if (i >= MEDIA_POLL_LIMIT) throw new PublishError('media_timeout');
    await sleep(MEDIA_POLL_MS);
  }
}

async function publishToFacebook(account, post, caption) {
  const { id, token } = await findMetaCredentials(account);
  const final = { lostReply: 'no_confirmation' };
  const mediaUrls = getPostMediaUrls(post);
  const format = post.post_format || 'post';
  let postId;

  if (!mediaUrls.length) {
    postId = (await callGraph(`${id}/feed`, { access_token: token, message: caption }, final)).id;
  } else if ((format === 'carousel' || post.media_type === 'carousel') && mediaUrls.length > 1) {
    // Facebook multi-photo carousel: upload unpublished photos then attach to a single feed post
    const attachedMedia = [];
    for (const url of mediaUrls.slice(0, 10)) {
      requirePublicUrl(url);
      const uploaded = await callGraph(`${id}/photos`, { access_token: token, url, published: 'false' });
      if (!uploaded?.id) throw new PublishError('platform_error', 'Facebook rejected a carousel image');
      attachedMedia.push({ media_fbid: String(uploaded.id) });
    }
    const params = { access_token: token, message: caption };
    attachedMedia.forEach((item, idx) => {
      params[`attached_media[${idx}]`] = JSON.stringify(item);
    });
    postId = (await callGraph(`${id}/feed`, params, final)).id;
  } else {
    const primaryUrl = mediaUrls[0];
    requirePublicUrl(primaryUrl);
    const json =
      post.media_type === 'video' || format === 'reel'
        ? await callGraph(`${id}/videos`, { access_token: token, file_url: primaryUrl, description: caption }, final)
        : await callGraph(`${id}/photos`, { access_token: token, url: primaryUrl, caption }, final);
    postId = json.post_id || json.id;
  }
  if (!postId) throw new PublishError('no_confirmation');
  return { externalPostId: String(postId), token };
}

async function publishToInstagram(account, post, caption) {
  const mediaUrls = getPostMediaUrls(post);
  if (!mediaUrls.length) throw new PublishError('media_required');
  const { id, token } = await findMetaCredentials(account);
  const format = post.post_format || 'post';
  let containerId;

  if ((format === 'carousel' || post.media_type === 'carousel') && mediaUrls.length > 1) {
    // Instagram Carousel: create child containers, then a CAROUSEL parent container
    const childIds = [];
    for (const url of mediaUrls.slice(0, 10)) {
      requirePublicUrl(url);
      const isVideo = /\.(mp4|mov|webm)(\?|$)/i.test(url);
      const childParams = isVideo
        ? { access_token: token, media_type: 'VIDEO', video_url: url, is_carousel_item: 'true' }
        : { access_token: token, image_url: url, is_carousel_item: 'true' };
      const child = await callGraph(`${id}/media`, childParams);
      if (!child?.id) throw new PublishError('platform_error', 'Instagram rejected a carousel item');
      await pollInstagramContainer(child.id, token);
      childIds.push(String(child.id));
    }
    const parent = await callGraph(`${id}/media`, {
      access_token: token,
      media_type: 'CAROUSEL',
      children: childIds.join(','),
      caption,
    });
    if (!parent?.id) throw new PublishError('platform_error', 'Instagram did not accept the carousel');
    await pollInstagramContainer(parent.id, token);
    containerId = parent.id;
  } else {
    const primaryUrl = mediaUrls[0];
    requirePublicUrl(primaryUrl);
    const isVideo = post.media_type === 'video' || format === 'reel';
    let mediaParams;
    if (format === 'story') {
      mediaParams = isVideo
        ? { media_type: 'STORIES', video_url: primaryUrl }
        : { media_type: 'STORIES', image_url: primaryUrl };
    } else if (isVideo) {
      mediaParams = { media_type: 'REELS', video_url: primaryUrl, caption };
    } else {
      mediaParams = { image_url: primaryUrl, caption };
    }
    const container = await callGraph(`${id}/media`, { access_token: token, ...mediaParams });
    if (!container.id) throw new PublishError('platform_error', 'Instagram did not accept the media');
    await pollInstagramContainer(container.id, token);
    containerId = container.id;
  }

  const published = await callGraph(`${id}/media_publish`, { access_token: token, creation_id: containerId }, { lostReply: 'no_confirmation' });
  if (!published.id) throw new PublishError('no_confirmation');
  return { externalPostId: String(published.id), token };
}

export async function trySilentMetaRefresh(ownerId) {
  const [rows] = await pool.query(
    "SELECT * FROM oauth_tokens WHERE owner_id = ? AND platform IN ('facebook', 'instagram') ORDER BY updated_at DESC",
    [ownerId]
  );
  let refreshed = false;
  for (const row of rows) {
    try {
      const payload = decryptStoredToken(row.encrypted_payload);
      const res = await refreshMetaTokenPayload(payload);
      if (res?.ok && res.payload) {
        const now = new Date().toISOString();
        await pool.query('UPDATE oauth_tokens SET encrypted_payload = ?, updated_at = ? WHERE id = ?', [
          encryptJson(res.payload),
          now,
          row.id,
        ]);
        refreshed = true;
      }
    } catch {
      // Ignore individual row failures
    }
  }
  return refreshed;
}

async function findPlatformOAuth(account) {
  const [rows] = await pool.query(
    'SELECT id, encrypted_payload FROM oauth_tokens WHERE owner_id = ? AND platform = ? ORDER BY updated_at DESC LIMIT 3',
    [account.owner_id, account.platform]
  );
  for (const row of rows) {
    try {
      const payload = decryptStoredToken(row.encrypted_payload);
      if (payload?.access_token) return { rowId: row.id, payload, token: payload.access_token };
    } catch {
      continue;
    }
  }
  throw new PublishError('reconnect_needed');
}

async function trySilentPlatformRefresh(platform, { rowId, payload }) {
  if (!payload?.refresh_token) return null;
  const cfg = OAUTH_PROVIDERS[platform];
  if (!cfg || !process.env[cfg.envClientId] || !process.env[cfg.envClientSecret]) return null;
  try {
    const resp = await requestPlatformToken(platform, { grant_type: 'refresh_token', refresh_token: payload.refresh_token });
    const fresh = await resp.json().catch(() => ({}));
    if (!resp.ok || !fresh.access_token) return null;
    const merged = {
      ...payload,
      ...fresh,
      refresh_token: fresh.refresh_token || payload.refresh_token,
    };
    await pool.query('UPDATE oauth_tokens SET encrypted_payload = ?, updated_at = ? WHERE id = ?', [
      encryptJson(merged),
      new Date().toISOString(),
      rowId,
    ]);
    return { rowId, payload: merged, token: merged.access_token };
  } catch {
    return null;
  }
}

async function callPlatformJson(url, { method = 'POST', token, headers = {}, body, lostReply = 'no_confirmation' }) {
  let resp;
  try {
    resp = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new PublishError(lostReply);
  }
  const json = await resp.json().catch(() => ({}));
  if (resp.status === 401) throw new PublishError('reconnect_needed', json?.detail || json?.message || 'Unauthorized');
  if (!resp.ok || json?.error?.code === 'access_token_invalid') {
    const detail = json?.detail || json?.error?.message || json?.message || json?.title || `HTTP ${resp.status}`;
    throw new PublishError('platform_error', detail);
  }
  return { resp, json };
}

async function publishToX(_account, post, caption, firstComment, token) {
  const { json } = await callPlatformJson('https://api.twitter.com/2/tweets', {
    token,
    body: { text: caption },
  });
  const tweetId = json?.data?.id || json?.id;
  if (!tweetId) throw new PublishError('no_confirmation');
  const result = { mode: 'x-api-live', externalPostId: String(tweetId) };
  const replyText = String(firstComment ?? post.first_comment ?? '').trim();
  if (replyText) {
    try {
      await callPlatformJson('https://api.twitter.com/2/tweets', {
        token,
        body: { text: replyText.slice(0, 280), reply: { in_reply_to_tweet_id: String(tweetId) } },
      });
    } catch (err) {
      result.warning = 'first_comment_failed';
      result.detail = err.detail || '';
    }
  }
  return result;
}

async function publishToLinkedIn(account, post, caption, token) {
  const externalId = account.id.split('_').pop();
  const authorUrn = externalId.startsWith('urn:') ? externalId : `urn:li:person:${externalId}`;
  const mediaUrls = getPostMediaUrls(post);
  const primaryUrl = mediaUrls[0] || '';
  const shareContent = {
    shareCommentary: { text: caption },
    shareMediaCategory: primaryUrl && parseWebhookUrl(primaryUrl) ? 'ARTICLE' : 'NONE',
    ...(primaryUrl && parseWebhookUrl(primaryUrl)
      ? {
          media: [
            {
              status: 'READY',
              originalUrl: primaryUrl,
              title: { text: String(post.title || '').slice(0, 160) || 'Link' },
            },
          ],
        }
      : {}),
  };
  const { resp, json } = await callPlatformJson('https://api.linkedin.com/v2/ugcPosts', {
    token,
    headers: { 'X-Restli-Protocol-Version': '2.0.0' },
    body: {
      author: authorUrn,
      lifecycleState: 'PUBLISHED',
      specificContent: { 'com.linkedin.ugc.ShareContent': shareContent },
      visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' },
    },
  });
  const postId = json?.id || resp.headers.get('x-restli-id') || '';
  if (!postId) throw new PublishError('no_confirmation');
  return { mode: 'linkedin-api-live', externalPostId: String(postId) };
}

async function publishToTikTok(_account, post, caption, token) {
  const mediaUrls = getPostMediaUrls(post);
  const videoUrl = mediaUrls[0] || '';
  if (!videoUrl || (post.media_type !== 'video' && post.post_format !== 'reel')) {
    throw new PublishError('video_required', 'TikTok direct publishing requires a public video URL');
  }
  requirePublicUrl(videoUrl);
  const { json } = await callPlatformJson('https://open.tiktokapis.com/v2/post/publish/video/init/', {
    token,
    body: {
      post_info: {
        title: caption.slice(0, 2200),
        privacy_level: 'PUBLIC_TO_EVERYONE',
        disable_duet: false,
        disable_comment: false,
        disable_stitch: false,
      },
      source_info: {
        source: 'PULL_FROM_URL',
        video_url: videoUrl,
      },
    },
  });
  if (json?.error?.code && json.error.code !== 'ok') {
    throw new PublishError('platform_error', json.error.message || json.error.code);
  }
  const publishId = json?.data?.publish_id;
  if (!publishId) throw new PublishError('no_confirmation');
  return { mode: 'tiktok-api-live', externalPostId: String(publishId) };
}

async function publishToYouTube(_account, post, caption, hashtags, token) {
  const mediaUrls = getPostMediaUrls(post);
  const videoUrl = mediaUrls[0] || '';
  if (!videoUrl || (post.media_type !== 'video' && post.post_format !== 'reel')) {
    throw new PublishError('video_required', 'YouTube direct publishing requires a public video URL');
  }
  requirePublicUrl(videoUrl);
  // Initiate resumable upload session with snippet & privacy metadata
  const initResp = await fetch(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': 'video/mp4',
      },
      body: JSON.stringify({
        snippet: {
          title: String(post.title || caption || 'Video').slice(0, 100),
          description: caption.slice(0, 5000),
          tags: (Array.isArray(hashtags) ? hashtags : []).map((h) => String(h).replace(/^#/, '')).filter(Boolean).slice(0, 20),
          categoryId: '22',
        },
        status: { privacyStatus: 'public' },
      }),
      signal: AbortSignal.timeout(30_000),
    }
  ).catch(() => {
    throw new PublishError('platform_unreachable');
  });
  if (initResp.status === 401) throw new PublishError('reconnect_needed', 'YouTube authorization expired');
  if (!initResp.ok) {
    const errJson = await initResp.json().catch(() => ({}));
    throw new PublishError('platform_error', errJson?.error?.message || `HTTP ${initResp.status}`);
  }
  const uploadUrl = initResp.headers.get('location');
  if (!uploadUrl) {
    const directJson = await initResp.json().catch(() => ({}));
    if (directJson?.id) return { mode: 'youtube-api-live', externalPostId: String(directJson.id) };
    throw new PublishError('platform_error', 'YouTube did not return an upload URL');
  }

  // Fetch public video bytes and stream to YouTube upload URL
  const videoResp = await fetch(videoUrl, { signal: AbortSignal.timeout(60_000) }).catch(() => {
    throw new PublishError('media_rejected', 'Could not download source video URL');
  });
  if (!videoResp.ok) throw new PublishError('media_rejected', `Source video HTTP ${videoResp.status}`);
  const videoBuffer = Buffer.from(await videoResp.arrayBuffer());
  const uploadResp = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': videoResp.headers.get('content-type') || 'video/mp4',
      'Content-Length': String(videoBuffer.length),
    },
    body: videoBuffer,
    signal: AbortSignal.timeout(120_000),
  }).catch(() => {
    throw new PublishError('no_confirmation');
  });
  const uploaded = await uploadResp.json().catch(() => ({}));
  if (!uploadResp.ok || !uploaded?.id) {
    throw new PublishError('platform_error', uploaded?.error?.message || `YouTube upload HTTP ${uploadResp.status}`);
  }
  return { mode: 'youtube-api-live', externalPostId: String(uploaded.id) };
}

async function deliverToChannel(account, post, { caption, firstComment, hashtags, automatic }) {
  if (account.status === 'paused') throw new PublishError('channel_paused');
  if (account.status === 'reconnect_needed') throw new PublishError('reconnect_needed');
  if (automatic && !account.auto_publish) throw new PublishError('auto_publish_off');
  if (caption.length > (PLATFORM_LIMITS[account.platform] || 5000)) {
    throw new PublishError('too_long', `${caption.length}/${PLATFORM_LIMITS[account.platform]}`);
  }

  if (account.oauth_connected && DIRECT_PUBLISH_PLATFORMS.includes(account.platform)) {
    // Meta Graph API (Facebook & Instagram)
    if (account.platform === 'facebook' || account.platform === 'instagram') {
      const publish = account.platform === 'facebook' ? publishToFacebook : publishToInstagram;
      let published;
      try {
        published = await publish(account, post, caption);
      } catch (err) {
        if (err instanceof PublishError && err.code === 'reconnect_needed' && (await trySilentMetaRefresh(account.owner_id))) {
          published = await publish(account, post, caption);
        } else {
          throw err;
        }
      }
      const { externalPostId, token } = published;
      const result = { mode: 'meta-graph-live', externalPostId };
      const commentToPost = firstComment ?? post.first_comment;
      if (commentToPost && post.post_format !== 'story') {
        // The post is already live, so a failed comment is a warning and never a reason to publish again
        try {
          await callGraph(`${externalPostId}/comments`, { access_token: token, message: commentToPost });
        } catch (err) {
          result.warning = 'first_comment_failed';
          result.detail = err.detail || '';
        }
      }
      return result;
    }

    // Native OAuth 2.0 Direct Publishers (X, LinkedIn, TikTok, YouTube)
    const oauth = await findPlatformOAuth(account);
    const runNative = (token) => {
      if (account.platform === 'x') return publishToX(account, post, caption, firstComment, token);
      if (account.platform === 'linkedin') return publishToLinkedIn(account, post, caption, token);
      if (account.platform === 'tiktok') return publishToTikTok(account, post, caption, token);
      if (account.platform === 'youtube') return publishToYouTube(account, post, caption, hashtags, token);
      throw new PublishError('webhook_required');
    };
    try {
      return await runNative(oauth.token);
    } catch (err) {
      if (err instanceof PublishError && err.code === 'reconnect_needed') {
        const refreshed = await trySilentPlatformRefresh(account.platform, oauth);
        if (refreshed?.token) return await runNative(refreshed.token);
      }
      throw err;
    }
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
export async function claimPost(postId, { ownerId = null, dueBefore = null } = {}) {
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
export async function publishClaimedPost(post, { automatic }) {
  let results = safeJsonParse(post.publish_results_json, null) || [];
  let failure = null;
  try {
    const done = results.filter((r) => r.ok);
    const hashtags = safeJsonParse(post.hashtags_json, []);
    const overrides = safeJsonParse(post.platform_overrides_json, {}) || {};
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
        const override = overrides?.[platform];
        const effectiveContent = (override?.content && String(override.content).trim()) || post.content || '';
        const caption = [effectiveContent, hashtags.join(' ')].filter(Boolean).join('\n\n');
        const firstComment = override?.firstComment !== undefined ? String(override.firstComment).trim() : post.first_comment;
        Object.assign(entry, await deliverToChannel(account, post, { caption, firstComment, hashtags, automatic }), { ok: true, code: undefined });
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

// Posts of a deleted or crisis-paused business must stay quiet
const HAS_BUSINESS = "(COALESCE(business_id, '') = '' OR EXISTS (SELECT 1 FROM businesses b WHERE b.id = posts.business_id AND COALESCE(b.publishing_paused, 0) = 0))";

export async function runDueScheduledPosts(ownerUid = null) {
  // During maintenance due posts wait, and go out when it ends
  if (!isDbReady() || (await isUnderMaintenance())) return [];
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
export async function syncMetrics(ownerId = null, limit = 300) {
  const summary = { updated: 0, failed: 0, viewsMissing: false };
  if (!isDbReady()) return summary;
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

// Proactively renews tokens BEFORE they expire so users never have to reconnect manually:
// - Meta (Facebook/Instagram): Page tokens derived from a long-lived user token are permanent,
//   and we proactively rotate the 60-day user token + re-sync Page tokens every 30 days.
// - Other platforms (X, YouTube, TikTok, LinkedIn, Snapchat): refreshed proactively once 70% of
//   their lifetime has elapsed (preserving refresh_token across rotations).
const META_RENEW_INTERVAL_MS = 30 * 24 * 3600_000;

export async function renewExpiredTokens() {
  if (!isDbReady()) return;
  const [rows] = await pool.query('SELECT * FROM oauth_tokens');
  for (const row of rows) {
    try {
      const savedAt = Date.parse(row.updated_at);
      if (!Number.isFinite(savedAt)) continue;
      let payload;
      try {
        payload = decryptStoredToken(row.encrypted_payload);
      } catch {
        if (row.platform !== 'facebook' && row.platform !== 'instagram') {
          await flagReconnect(row, null);
        }
        continue;
      }

      const isMeta = row.platform === 'facebook' || row.platform === 'instagram';
      if (isMeta) {
        if (Date.now() < savedAt + META_RENEW_INTERVAL_MS) continue;
        if (!process.env.META_APP_ID || !process.env.META_APP_SECRET || !payload.access_token) continue;
        const now = new Date().toISOString();
        const [claim] = await pool.query('UPDATE oauth_tokens SET updated_at = ? WHERE id = ? AND updated_at = ?', [now, row.id, row.updated_at]);
        if (!claim.affectedRows) continue;
        const res = await refreshMetaTokenPayload(payload);
        if (res?.ok && res.payload) {
          await pool.query('UPDATE oauth_tokens SET encrypted_payload = ? WHERE id = ? AND updated_at = ?', [encryptJson(res.payload), row.id, now]);
        } else if (res?.revoked) {
          await flagReconnect(row, payload);
        }
        continue;
      }

      const lifetimeMs = Number(payload.expires_in) * 1000;
      const renewAfterMs = lifetimeMs
        ? Math.min(Math.max(Math.floor(lifetimeMs * 0.7), 10 * 60_000), 20 * 3600_000)
        : 0;
      if (!renewAfterMs || Date.now() < savedAt + renewAfterMs) continue;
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
        const merged = {
          ...payload,
          ...fresh,
          refresh_token: fresh.refresh_token || payload.refresh_token,
        };
        await pool.query('UPDATE oauth_tokens SET encrypted_payload = ? WHERE id = ? AND updated_at = ?', [encryptJson(merged), row.id, now]);
      } else if (resp.status < 500 && resp.status !== 429) {
        await flagReconnect(row, payload);
      }
    } catch (err) {
      console.error('Token renewal failed:', row.platform, err instanceof Error ? err.message : err);
    }
  }
}
