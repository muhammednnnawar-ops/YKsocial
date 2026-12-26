import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALLOWED_MIME,
  INBOX_SENTIMENTS,
  INBOX_STATUSES,
  INBOX_TYPES,
  INVITE_TTL_MS,
  MEDIA_TYPES,
  ROLE_PERMISSIONS,
  TEAM_ROLES,
  UNREADABLE_MESSAGE,
  UPLOADS_DIR,
  VALID_PLATFORMS,
  cleanChannelIds,
  getAppBaseUrl,
  newId,
  oneOf,
  safeJsonParse,
  toIsoDateOrNull,
} from '../config.js';
import {
  businessFor,
  can,
  cleanUpAfterDelete,
  mayUsePlatforms,
  platformDenied,
  pool,
  requireAuth,
  scope,
} from '../db.js';
import { replyToMetaInboxItem, syncMetaInbox } from '../metaInbox.js';
import { CLIENT_APPROVED } from './approvals.js';
import { decryptStoredToken, hashToken, openText, parseWebhookUrl, postWebhook, sealText } from '../security.js';

const POST_FORMATS = ['post', 'carousel', 'reel', 'story'];
const INBOX_CATEGORIES = ['general', 'inquiry', 'complaint', 'lead', 'praise'];

function cleanPlatformOverrides(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [pl, val] of Object.entries(raw)) {
    if (!VALID_PLATFORMS.includes(pl) || !val || typeof val !== 'object') continue;
    const entry = {};
    if (typeof val.content === 'string' && val.content.trim()) entry.content = val.content.trim().slice(0, 5000);
    if (typeof val.firstComment === 'string' && val.firstComment.trim()) entry.firstComment = val.firstComment.trim().slice(0, 1000);
    if (Object.keys(entry).length) out[pl] = entry;
  }
  return out;
}

function cleanMediaUrls(raw, fallbackUrl = '') {
  const list = Array.isArray(raw) ? raw.map((u) => String(u || '').trim().slice(0, 500)).filter(Boolean).slice(0, 10) : [];
  if (!list.length && fallbackUrl) return [String(fallbackUrl).trim().slice(0, 500)];
  return list;
}

// Editors prepare posts; scheduling and publishing need someone with the "publish" permission
const EDITOR_STATUSES = ['draft', 'pending_approval'];
const mayPublish = (ws) => ROLE_PERMISSIONS[ws.role].includes('publish');
const needsDate = (res) =>
  res.status(400).json({ error: 'Set a publish date first', code: 'post/needs-date' });
const needsApprover = (res) =>
  res.status(403).json({ error: 'Your role can prepare posts and send them for approval only', code: 'workspace/needs-approver' });

// The app cannot send email for invites, so the owner shares the invitation link. Only its hash is stored.
function createInvite(req) {
  const token = crypto.randomBytes(32).toString('base64url');
  return {
    hash: hashToken(token),
    expiresAt: new Date(Date.now() + INVITE_TTL_MS).toISOString(),
    url: `${getAppBaseUrl(req)}/?invite=${token}`,
  };
}

export function registerWorkspaceRoutes(app) {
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
          brandVoice: r.brand_voice || undefined,
          defaultHashtags: safeJsonParse(r.default_hashtags_json, []),
          publishingPaused: Boolean(r.publishing_paused),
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
          mediaUrls: safeJsonParse(r.media_urls_json, []),
          mediaType: r.media_type,
          postFormat: r.post_format || 'post',
          hashtags: safeJsonParse(r.hashtags_json, []),
          campaign: r.campaign || undefined,
          firstComment: r.first_comment || undefined,
          approvalNote: r.approval_note || undefined,
          channelIds: safeJsonParse(r.channel_ids_json, {}),
          platformOverrides: safeJsonParse(r.platform_overrides_json, {}),
          publishResults: safeJsonParse(r.publish_results_json, []),
          metrics: safeJsonParse(r.metrics_json, { impressions: 0, likes: 0, comments: 0, shares: 0, clicks: 0 }),
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        })),
        inbox: inboxRows.map((r) => ({
          id: r.id,
          ownerId: r.owner_id,
          businessId: r.business_id || undefined,
          channelId: r.channel_id || undefined,
          platform: r.platform,
          type: r.type,
          sourceType: r.source_type || 'manual',
          category: r.category || 'general',
          assignedTo: r.assigned_to || undefined,
          senderName: r.sender_name,
          senderHandle: r.sender_handle,
          message: openText(r.message) ?? UNREADABLE_MESSAGE,
          sentiment: r.sentiment,
          status: r.status,
          replyText: r.reply_text ? openText(r.reply_text) ?? UNREADABLE_MESSAGE : undefined,
          repliedAt: r.replied_at || undefined,
          replyStatus: r.reply_status || undefined,
          canReply: Boolean(r.reply_url || r.source_type === 'meta_comment' || r.source_type === 'meta_dm'),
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

  // ================= BUSINESSES CRUD & AUTO-ORGANIZE =================
  const cleanTagsArray = (raw) =>
    (Array.isArray(raw) ? raw : String(raw || '').split(/[\s,،]+/))
      .map((t) => String(t || '').trim())
      .filter(Boolean)
      .map((t) => (t.startsWith('#') ? t : `#${t}`))
      .slice(0, 15);

  app.post('/api/businesses', requireAuth, can('owner'), async (req, res) => {
    try {
      const {
        name = '',
        industry = '',
        brandColor = '#D94E2A',
        timezone = 'Africa/Cairo',
        website = '',
        description = '',
        brandVoice = '',
        defaultHashtags = [],
      } = req.body || {};
      if (!String(name).trim() || !String(industry).trim()) {
        return res.status(400).json({ error: 'Name and industry are required' });
      }
      let cleanWebsite = String(website || '').trim().slice(0, 250);
      if (cleanWebsite && !/^https?:\/\//i.test(cleanWebsite)) cleanWebsite = `https://${cleanWebsite}`;
      const id = newId('biz_');
      const now = new Date().toISOString();
      await pool.query(
        `INSERT INTO businesses (id, owner_id, name, industry, brand_color, timezone, website, description, brand_voice, default_hashtags_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          req.user.uid,
          String(name).trim().slice(0, 100),
          String(industry).trim().slice(0, 60),
          String(brandColor).slice(0, 16),
          String(timezone).slice(0, 60),
          cleanWebsite,
          String(description || '').trim().slice(0, 400),
          String(brandVoice || '').trim().slice(0, 200),
          JSON.stringify(cleanTagsArray(defaultHashtags)),
          now,
          now,
        ]
      );
      res.status(201).json({ id });
    } catch (err) {
      console.error('Create business error:', err);
      res.status(500).json({ error: 'Failed to create business' });
    }
  });

  app.patch('/api/businesses/:id', requireAuth, can('owner'), async (req, res) => {
    try {
      const [rows] = await pool.query('SELECT * FROM businesses WHERE id = ? AND owner_id = ? LIMIT 1', [req.params.id, req.user.uid]);
      if (!rows.length) return res.status(404).json({ error: 'Business not found' });
      const b = rows[0];
      const { name, industry, brandColor, timezone, website, description, brandVoice, defaultHashtags, publishingPaused } = req.body || {};
      const nextName = name !== undefined ? String(name).trim().slice(0, 100) : b.name;
      const nextIndustry = industry !== undefined ? String(industry).trim().slice(0, 60) : b.industry;
      if (!nextName || !nextIndustry) return res.status(400).json({ error: 'Name and industry are required' });
      let nextWebsite = website !== undefined ? String(website || '').trim().slice(0, 250) : b.website || '';
      if (nextWebsite && !/^https?:\/\//i.test(nextWebsite)) nextWebsite = `https://${nextWebsite}`;
      const nextPaused = typeof publishingPaused === 'boolean' ? (publishingPaused ? 1 : 0) : Number(b.publishing_paused || 0);
      const now = new Date().toISOString();
      await pool.query(
        `UPDATE businesses SET name=?, industry=?, brand_color=?, timezone=?, website=?, description=?, brand_voice=?, default_hashtags_json=?, publishing_paused=?, updated_at=?
         WHERE id = ? AND owner_id = ?`,
        [
          nextName,
          nextIndustry,
          brandColor !== undefined ? String(brandColor).slice(0, 16) : b.brand_color,
          timezone !== undefined ? String(timezone).slice(0, 60) : b.timezone,
          nextWebsite,
          description !== undefined ? String(description || '').trim().slice(0, 400) : b.description || '',
          brandVoice !== undefined ? String(brandVoice || '').trim().slice(0, 200) : b.brand_voice || '',
          defaultHashtags !== undefined ? JSON.stringify(cleanTagsArray(defaultHashtags)) : b.default_hashtags_json || '[]',
          nextPaused,
          now,
          req.params.id,
          req.user.uid,
        ]
      );
      res.json({ ok: true, publishingPaused: Boolean(nextPaused) });
    } catch (err) {
      console.error('Update business error:', err);
      res.status(500).json({ error: 'Failed to update business' });
    }
  });

  // Auto-creates one Business per Facebook Page (pairing its linked Instagram account automatically)
  app.post('/api/businesses/auto-organize', requireAuth, can('owner'), async (req, res) => {
    const uid = req.user.uid;
    const requestedIds = Array.isArray(req.body?.accountIds) ? req.body.accountIds.map(String) : null;
    const [accounts] = await pool.query('SELECT * FROM social_accounts WHERE owner_id = ? ORDER BY created_at ASC', [uid]);
    const [existingBusinesses] = await pool.query('SELECT * FROM businesses WHERE owner_id = ?', [uid]);
    const [tokenRows] = await pool.query("SELECT encrypted_payload FROM oauth_tokens WHERE owner_id = ? AND platform IN ('facebook', 'instagram')", [uid]);

    // Map Meta IG ID -> FB Page ID so paired FB + IG land in the same business
    const igToPageId = new Map();
    for (const row of tokenRows) {
      try {
        const payload = decryptStoredToken(row.encrypted_payload);
        for (const page of payload?.pages || []) {
          const ig = page.instagram_business_account || page.connected_instagram_account;
          if (page?.id && ig?.id) igToPageId.set(String(ig.id), String(page.id));
        }
      } catch {
        // Ignore unreadable token payloads
      }
    }

    const candidates = requestedIds?.length ? accounts.filter((a) => requestedIds.includes(a.id)) : accounts;
    const palette = ['#F06440', '#0F766E', '#2563EB', '#D97706', '#DB2777', '#7C3AED'];
    let colorIdx = existingBusinesses.length;
    const byName = new Map(existingBusinesses.map((b) => [String(b.name).trim().toLowerCase(), b.id]));
    const pageIdToBiz = new Map();
    const now = new Date().toISOString();
    let createdCount = 0;
    let movedCount = 0;

    // Pass 1: Facebook pages first so linked IG accounts can join their exact page's business
    const ordered = [
      ...candidates.filter((a) => a.platform === 'facebook'),
      ...candidates.filter((a) => a.platform !== 'facebook'),
    ];

    for (const acc of ordered) {
      const extId = acc.id.split('_').pop();
      let targetBizId = '';
      if (acc.platform === 'instagram' && igToPageId.has(extId)) {
        const pairedPageId = igToPageId.get(extId);
        targetBizId = pageIdToBiz.get(pairedPageId) || '';
        if (!targetBizId) {
          const fbAcc = accounts.find((a) => a.platform === 'facebook' && a.id.split('_').pop() === pairedPageId);
          if (fbAcc?.business_id) targetBizId = fbAcc.business_id;
        }
      }
      if (!targetBizId) {
        const bizName = String(acc.display_name || acc.handle || 'Brand').trim().slice(0, 100);
        const key = bizName.toLowerCase();
        if (byName.has(key)) {
          targetBizId = byName.get(key);
        } else {
          targetBizId = newId('biz_');
          const brandColor = palette[colorIdx % palette.length];
          colorIdx += 1;
          await pool.query(
            `INSERT INTO businesses (id, owner_id, name, industry, brand_color, timezone, website, description, brand_voice, default_hashtags_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'Africa/Cairo', '', '', '', '[]', ?, ?)`,
            [targetBizId, uid, bizName, 'Social Media Brand', brandColor, now, now]
          );
          byName.set(key, targetBizId);
          createdCount += 1;
        }
      }
      if (acc.platform === 'facebook') pageIdToBiz.set(extId, targetBizId);
      if (acc.business_id !== targetBizId) {
        await pool.query('UPDATE social_accounts SET business_id = ?, updated_at = ? WHERE id = ? AND owner_id = ?', [targetBizId, now, acc.id, uid]);
        movedCount += 1;
      }
    }

    res.json({ ok: true, createdCount, assignedCount: movedCount, movedCount });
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

  // ================= SOCIAL ACCOUNTS CRUD & BULK ASSIGN =================
  app.post('/api/accounts/bulk-assign', requireAuth, can('owner'), async (req, res) => {
    try {
      const uid = req.user.uid;
      const accountIds = Array.isArray(req.body?.accountIds) ? req.body.accountIds.map(String).filter(Boolean) : [];
      if (!accountIds.length) return res.status(400).json({ error: 'Select at least one channel' });

      let targetBizId = String(req.body?.businessId || '').trim();
      let targetBizName = '';
      const now = new Date().toISOString();

      if (req.body?.newBusiness) {
        const nb = req.body.newBusiness;
        const cleanName = String(nb.name || '').trim().slice(0, 100);
        const cleanIndustry = String(nb.industry || 'Social Media Brand').trim().slice(0, 60);
        if (!cleanName) return res.status(400).json({ error: 'Business name is required' });
        targetBizId = newId('biz_');
        targetBizName = cleanName;
        await pool.query(
          `INSERT INTO businesses (id, owner_id, name, industry, brand_color, timezone, website, description, brand_voice, default_hashtags_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?)`,
          [
            targetBizId,
            uid,
            cleanName,
            cleanIndustry,
            String(nb.brandColor || '#F06440').slice(0, 16),
            String(nb.timezone || 'Africa/Cairo').slice(0, 60),
            String(nb.description || '').trim().slice(0, 400),
            String(nb.brandVoice || '').trim().slice(0, 200),
            JSON.stringify(cleanTagsArray(nb.defaultHashtags)),
            now,
            now,
          ]
        );
      } else if (targetBizId) {
        const [owned] = await pool.query('SELECT id, name FROM businesses WHERE id = ? AND owner_id = ? LIMIT 1', [targetBizId, uid]);
        if (!owned.length) return res.status(404).json({ error: 'Target business not found' });
        targetBizName = owned[0].name || '';
      }

      const [result] = await pool.query(
        'UPDATE social_accounts SET business_id = ?, updated_at = ? WHERE owner_id = ? AND id IN (?)',
        [targetBizId, now, uid, accountIds]
      );
      res.json({
        ok: true,
        businessId: targetBizId,
        businessName: targetBizName,
        updatedCount: result.affectedRows,
        movedCount: result.affectedRows,
      });
    } catch (err) {
      console.error('Bulk assign channels error:', err);
      res.status(500).json({ error: 'Failed to assign channels' });
    }
  });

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
    const { status, autoPublish, webhookUrl, businessId } = req.body || {};
    const now = new Date().toISOString();
    const mine = scope(req.ws);
    const [rows] = await pool.query(`SELECT platform FROM social_accounts WHERE id = ? AND ${mine}`, [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Channel not found' });
    if (!mayUsePlatforms(req.ws, [rows[0].platform])) return platformDenied(res);
    if (businessId !== undefined) {
      if (req.ws.role !== 'owner') return res.status(403).json({ error: 'Only the workspace owner can move channels between businesses' });
      const cleanBizId = String(businessId || '').trim().slice(0, 64);
      if (cleanBizId) {
        const [owned] = await pool.query('SELECT id FROM businesses WHERE id = ? AND owner_id = ? LIMIT 1', [cleanBizId, req.user.uid]);
        if (!owned.length) return res.status(404).json({ error: 'Target business not found' });
      }
      await pool.query('UPDATE social_accounts SET business_id = ?, updated_at = ? WHERE id = ? AND owner_id = ?', [cleanBizId, now, req.params.id, req.user.uid]);
    }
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
  app.post('/api/posts', requireAuth, can('content'), async (req, res) => {
    try {
      const {
        title = '',
        content = '',
        platforms = [],
        status = 'draft',
        scheduledAt = null,
        mediaUrl = '',
        mediaUrls = [],
        mediaType = 'none',
        postFormat = 'post',
        hashtags = [],
        campaign = '',
        firstComment = '',
        businessId = '',
        channelIds,
        platformOverrides = {},
      } = req.body || {};
      const validPl = (Array.isArray(platforms) ? platforms : []).filter((p) => VALID_PLATFORMS.includes(p));
      if (!validPl.length) return res.status(400).json({ error: 'Select at least one platform' });
      if (!mayUsePlatforms(req.ws, validPl)) return platformDenied(res);
      const id = newId('post_');
      const now = new Date().toISOString();
      const safeStatus = ['draft', 'pending_approval', 'scheduled'].includes(status) ? status : 'draft';
      if (safeStatus === 'scheduled' && !mayPublish(req.ws)) return needsApprover(res);
      if (safeStatus === 'scheduled' && !toIsoDateOrNull(scheduledAt)) return needsDate(res);
      const cleanUrls = cleanMediaUrls(mediaUrls, mediaUrl);
      const primaryMediaUrl = String(mediaUrl || cleanUrls[0] || '').slice(0, 500);
      const safeFormat = oneOf(postFormat, POST_FORMATS, cleanUrls.length > 1 ? 'carousel' : 'post');
      await pool.query(
        `INSERT INTO posts (id, owner_id, business_id, title, content, platforms_json, status, scheduled_at, media_url, media_urls_json, media_type, post_format, hashtags_json, campaign, first_comment, channel_ids_json, platform_overrides_json, metrics_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          req.ws.ownerId,
          businessFor(req.ws, businessId),
          String(title).trim().slice(0, 160),
          String(content).trim().slice(0, 5000),
          JSON.stringify(validPl),
          safeStatus,
          toIsoDateOrNull(scheduledAt),
          primaryMediaUrl,
          JSON.stringify(cleanUrls),
          oneOf(mediaType, MEDIA_TYPES, cleanUrls.length > 1 ? 'carousel' : 'none'),
          safeFormat,
          JSON.stringify(Array.isArray(hashtags) ? hashtags.slice(0, 30) : []),
          String(campaign || '').slice(0, 100),
          String(firstComment || '').slice(0, 1000),
          JSON.stringify(cleanChannelIds(channelIds)),
          JSON.stringify(cleanPlatformOverrides(platformOverrides)),
          JSON.stringify({ impressions: 0, likes: 0, comments: 0, shares: 0, clicks: 0 }),
          now,
          now,
        ]
      );
      res.status(201).json({ id });
    } catch (err) {
      console.error('Create post error:', err);
      res.status(500).json({ error: 'Failed to create post' });
    }
  });

  app.patch('/api/posts/:id', requireAuth, can('content'), async (req, res) => {
    try {
      const {
        title,
        content,
        platforms,
        status,
        scheduledAt,
        mediaUrl,
        mediaUrls,
        mediaType,
        postFormat,
        hashtags,
        campaign,
        firstComment,
        approvalNote,
        channelIds,
        platformOverrides,
      } = req.body || {};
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
      const nextDate = scheduledAt !== undefined ? toIsoDateOrNull(scheduledAt) : p.scheduled_at;
      if (nextStatus === 'scheduled' && EDITOR_STATUSES.includes(p.status) && !nextDate) return needsDate(res);
      const nextMediaUrlsJson =
        mediaUrls !== undefined
          ? JSON.stringify(cleanMediaUrls(mediaUrls, mediaUrl !== undefined ? mediaUrl : p.media_url))
          : p.media_urls_json || '[]';
      const nextPrimaryMedia =
        mediaUrl !== undefined
          ? String(mediaUrl).slice(0, 500)
          : mediaUrls !== undefined
            ? cleanMediaUrls(mediaUrls)[0] || ''
            : p.media_url;
      // A client's answer is about the text and media they saw, and a resubmitted draft starts a new round
      const noteIsStale =
        (p.status === 'draft' && nextStatus === 'pending_approval') ||
        (String(p.approval_note || '').startsWith(CLIENT_APPROVED) &&
          ((content !== undefined && String(content).slice(0, 5000) !== p.content) ||
            (mediaUrl !== undefined && nextPrimaryMedia !== (p.media_url || '')) ||
            (mediaUrls !== undefined && nextMediaUrlsJson !== (p.media_urls_json || '[]'))));
      const now = new Date().toISOString();
      const [updated] = await pool.query(
        `UPDATE posts SET title=?, content=?, platforms_json=?, status=?, scheduled_at=?, media_url=?, media_urls_json=?, media_type=?, post_format=?, hashtags_json=?, campaign=?, first_comment=?, approval_note=?, channel_ids_json=?, platform_overrides_json=?, updated_at=?
         WHERE id=? AND ${mine} AND status=? AND status NOT IN ('publishing', 'published')`,
        [
          title !== undefined ? String(title).slice(0, 160) : p.title,
          content !== undefined ? String(content).slice(0, 5000) : p.content,
          JSON.stringify(validPl),
          nextStatus,
          nextDate,
          nextPrimaryMedia,
          nextMediaUrlsJson,
          oneOf(mediaType, MEDIA_TYPES, p.media_type),
          postFormat !== undefined ? oneOf(postFormat, POST_FORMATS, p.post_format || 'post') : p.post_format || 'post',
          Array.isArray(hashtags) ? JSON.stringify(hashtags.slice(0, 30)) : p.hashtags_json,
          campaign !== undefined ? String(campaign).slice(0, 100) : p.campaign,
          firstComment !== undefined ? String(firstComment).slice(0, 1000) : p.first_comment,
          approvalNote !== undefined ? String(approvalNote).slice(0, 500) : noteIsStale ? '' : p.approval_note,
          channelIds !== undefined ? JSON.stringify(cleanChannelIds(channelIds)) : p.channel_ids_json,
          platformOverrides !== undefined ? JSON.stringify(cleanPlatformOverrides(platformOverrides)) : p.platform_overrides_json || '{}',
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

  // ================= INBOX CRUD & META LIVE SYNC =================
  app.post('/api/inbox/sync', requireAuth, can('content'), async (req, res) => {
    try {
      const requestedBiz = String(req.body?.businessId || '').trim();
      const targetBiz = requestedBiz ? businessFor(req.ws, requestedBiz) : req.ws.businessIds?.[0] || '';
      const summary = await syncMetaInbox(req.ws.ownerId, { businessId: targetBiz });
      res.json({ ok: true, ...summary });
    } catch (err) {
      console.error('Inbox sync error:', err);
      res.status(500).json({ error: 'Failed to sync Meta inbox' });
    }
  });

  app.post('/api/inbox', requireAuth, can('content'), async (req, res) => {
    const { platform = 'instagram', type = 'comment', senderName = 'Customer', senderHandle = '@user', message = '', sentiment = 'neutral', category = 'general', businessId = '' } = req.body || {};
    const id = newId('inb_');
    const now = new Date().toISOString();
    await pool.query(
      `INSERT INTO inbox_items (id, owner_id, business_id, platform, type, source_type, sender_name, sender_handle, message, sentiment, category, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'manual', ?, ?, ?, ?, ?, 'unread', ?)`,
      [
        id,
        req.ws.ownerId,
        businessFor(req.ws, businessId),
        VALID_PLATFORMS.includes(platform) ? platform : 'instagram',
        oneOf(type, INBOX_TYPES, 'comment'),
        String(senderName).slice(0, 100),
        String(senderHandle).slice(0, 80),
        sealText(String(message).slice(0, 2000)),
        oneOf(sentiment, INBOX_SENTIMENTS, 'neutral'),
        oneOf(category, INBOX_CATEGORIES, 'general'),
        now,
      ]
    );
    res.status(201).json({ id });
  });

  // A reply is "sent" when delivered via Meta Graph API (live comments/DMs) or an accepted webhook replyUrl.
  // Otherwise the text is kept as a note and the app says so.
  app.patch('/api/inbox/:id', requireAuth, can('content'), async (req, res) => {
    const { replyText, assignedTo, category } = req.body || {};
    const status = oneOf(req.body?.status, INBOX_STATUSES, '');
    const mine = scope(req.ws);
    const [rows] = await pool.query(`SELECT * FROM inbox_items WHERE id = ? AND ${mine} LIMIT 1`, [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Message not found' });
    const item = rows[0];
    if (!mayUsePlatforms(req.ws, [item.platform])) return platformDenied(res);

    if (assignedTo !== undefined) {
      await pool.query('UPDATE inbox_items SET assigned_to = ? WHERE id = ?', [String(assignedTo || '').trim().slice(0, 120), item.id]);
    }
    if (category !== undefined) {
      const nextCat = oneOf(category, INBOX_CATEGORIES, '');
      if (nextCat) await pool.query('UPDATE inbox_items SET category = ? WHERE id = ?', [nextCat, item.id]);
    }

    if (replyText === undefined) {
      if (status) await pool.query('UPDATE inbox_items SET status = ? WHERE id = ?', [status, item.id]);
      return res.json({ ok: true });
    }
    const reply = String(replyText).trim().slice(0, 2000);
    if (!reply) return res.status(400).json({ error: 'Reply text is required' });
    let replyStatus = 'saved';
    if (item.source_type === 'meta_comment' || item.source_type === 'meta_dm') {
      const metaRes = await replyToMetaInboxItem(item, reply);
      replyStatus = metaRes.ok ? 'sent' : 'failed';
    } else if (item.reply_url) {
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
    const hash = hashToken(req.body?.token || '');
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
}
