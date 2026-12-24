import crypto from 'node:crypto';
import {
  DIRECT_PUBLISH_PLATFORMS,
  INBOX_TYPES,
  OAUTH_PROVIDERS,
  OAUTH_STATE_TTL_MS,
  OAUTH_TICKET_TTL_MS,
  VALID_PLATFORMS,
  getAppBaseUrl,
  newId,
  oneOf,
  safeEqual,
} from '../config.js';
import { can, pool, requireAuth } from '../db.js';
import { fetchPlatformProfile, requestPlatformToken, saveOAuthAccount } from '../oauthHelpers.js';
import {
  consumeTicket,
  createWebhookToken,
  decryptStoredToken,
  encryptJson,
  openTicket,
  parseWebhookUrl,
  sealText,
  sealTicket,
  verifyWebhookToken,
} from '../security.js';

export function registerOAuthRoutes(app) {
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
}
