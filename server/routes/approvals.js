import crypto from 'node:crypto';
import { getAppBaseUrl, newId, safeJsonParse } from '../config.js';
import { businessFor, can, pool, requireAuth, scope } from '../db.js';
import { hashToken } from '../security.js';

const reviewHits = new Map();
const REVIEW_WINDOW_MS = 10 * 60_000;
const REVIEW_MAX_HITS = 60;
const reviewLimiter = (req, res, next) => {
  const now = Date.now();
  const key = req.ip || 'unknown';
  const list = (reviewHits.get(key) || []).filter((ts) => now - ts < REVIEW_WINDOW_MS);
  if (list.length >= REVIEW_MAX_HITS) {
    return res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
  }
  list.push(now);
  reviewHits.set(key, list);
  if (reviewHits.size > 500) {
    for (const [k, v] of reviewHits) if (!v.length || now - v[v.length - 1] >= REVIEW_WINDOW_MS) reviewHits.delete(k);
  }
  next();
};
const DEFAULT_LINK_TTL_DAYS = 14;
export const CLIENT_APPROVED = 'موافقة العميل';

async function findActiveLinkByToken(rawToken) {
  const token = String(rawToken || '').trim();
  if (token.length < 16 || token.length > 128) return null;
  const hash = hashToken(token);
  const [rows] = await pool.query(
    'SELECT * FROM approval_links WHERE token_hash = ? AND revoked_at IS NULL LIMIT 1',
    [hash]
  );
  const link = rows[0];
  if (!link) return null;
  if (link.expires_at && link.expires_at < new Date().toISOString()) return null;
  return link;
}

export function registerApprovalRoutes(app) {
  // List active client approval links for this workspace
  app.get('/api/approvals/links', requireAuth, can('publish'), async (req, res) => {
    const mine = scope(req.ws);
    const [rows] = await pool.query(
      `SELECT id, business_id, title, expires_at, created_at, revoked_at
       FROM approval_links WHERE ${mine} AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 50`
    );
    res.json({
      links: rows.map((r) => ({
        id: r.id,
        businessId: r.business_id || undefined,
        title: r.title,
        expiresAt: r.expires_at,
        createdAt: r.created_at,
      })),
    });
  });

  // Create a secure external client review link (raw token returned ONCE; only SHA-256 hash stored)
  app.post('/api/approvals/links', requireAuth, can('publish'), async (req, res) => {
    try {
      const { businessId = '', title = '', expiresInDays = DEFAULT_LINK_TTL_DAYS } = req.body || {};
      const resolvedBizId = businessFor(req.ws, businessId);
      if (resolvedBizId) {
        const [owned] = await pool.query('SELECT id FROM businesses WHERE id = ? AND owner_id = ? LIMIT 1', [
          resolvedBizId,
          req.ws.ownerId,
        ]);
        if (!owned.length) return res.status(404).json({ error: 'Business not found' });
      }
      const rawToken = crypto.randomBytes(32).toString('base64url');
      const id = newId('apv_');
      const now = new Date();
      const days = Math.min(60, Math.max(1, Number(expiresInDays) || DEFAULT_LINK_TTL_DAYS));
      const expiresAt = new Date(now.getTime() + days * 24 * 3600_000).toISOString();

      await pool.query(
        `INSERT INTO approval_links (id, owner_id, business_id, token_hash, title, expires_at, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          req.ws.ownerId,
          resolvedBizId,
          hashToken(rawToken),
          String(title || '').trim().slice(0, 160),
          expiresAt,
          req.user.uid,
          now.toISOString(),
        ]
      );

      const url = `${getAppBaseUrl(req)}/?review=${encodeURIComponent(rawToken)}`;
      res.status(201).json({
        id,
        businessId: resolvedBizId || undefined,
        title: String(title || '').trim().slice(0, 160),
        expiresAt,
        createdAt: now.toISOString(),
        url,
      });
    } catch (err) {
      console.error('Create approval link error:', err);
      res.status(500).json({ error: 'Failed to create approval link' });
    }
  });

  // Revoke an existing external client review link
  app.delete('/api/approvals/links/:id', requireAuth, can('publish'), async (req, res) => {
    const mine = scope(req.ws);
    await pool.query(`UPDATE approval_links SET revoked_at = ? WHERE id = ? AND ${mine}`, [
      new Date().toISOString(),
      req.params.id,
    ]);
    res.json({ ok: true });
  });

  // Public Client Review Portal GET (no login required, strictly scoped & sanitized)
  app.get('/api/public/review/:token', reviewLimiter, async (req, res) => {
    const link = await findActiveLinkByToken(req.params.token);
    if (!link) return res.status(404).json({ error: 'Review link is invalid or expired', code: 'review/invalid' });

    const [bizRows] = link.business_id
      ? await pool.query(
          'SELECT id, name, industry, brand_color, website FROM businesses WHERE id = ? AND owner_id = ? LIMIT 1',
          [link.business_id, link.owner_id]
        )
      : await pool.query(
          'SELECT id, name, industry, brand_color, website FROM businesses WHERE owner_id = ? ORDER BY created_at ASC LIMIT 1',
          [link.owner_id]
        );
    const biz = bizRows[0] || { id: '', name: 'Novel Social', industry: '', brand_color: '#F06440', website: '' };

    const [postRows] = link.business_id
      ? await pool.query(
          `SELECT id, title, content, platforms_json, status, scheduled_at, media_url, media_urls_json, media_type, post_format, hashtags_json, campaign, first_comment, approval_note, platform_overrides_json, created_at
           FROM posts WHERE owner_id = ? AND business_id = ? AND status IN ('pending_approval', 'scheduled')
           ORDER BY COALESCE(scheduled_at, created_at) ASC LIMIT 60`,
          [link.owner_id, link.business_id]
        )
      : await pool.query(
          `SELECT id, title, content, platforms_json, status, scheduled_at, media_url, media_urls_json, media_type, post_format, hashtags_json, campaign, first_comment, approval_note, platform_overrides_json, created_at
           FROM posts WHERE owner_id = ? AND status IN ('pending_approval', 'scheduled')
           ORDER BY COALESCE(scheduled_at, created_at) ASC LIMIT 60`,
          [link.owner_id]
        );

    res.json({
      title: link.title || biz.name,
      expiresAt: link.expires_at,
      business: {
        name: biz.name,
        industry: biz.industry,
        brandColor: biz.brand_color,
        website: biz.website || undefined,
      },
      posts: postRows.map((r) => ({
        id: r.id,
        title: r.title,
        content: r.content,
        platforms: safeJsonParse(r.platforms_json, []),
        status: r.status,
        scheduledAt: r.scheduled_at || undefined,
        mediaUrl: r.media_url || undefined,
        mediaUrls: safeJsonParse(r.media_urls_json, []),
        mediaType: r.media_type,
        postFormat: r.post_format || 'post',
        hashtags: safeJsonParse(r.hashtags_json, []),
        campaign: r.campaign || undefined,
        firstComment: r.first_comment || undefined,
        approvalNote: r.approval_note || undefined,
        clientApproved: String(r.approval_note || '').startsWith(CLIENT_APPROVED),
        platformOverrides: safeJsonParse(r.platform_overrides_json, {}),
        createdAt: r.created_at,
      })),
    });
  });

  // Public Client Decision Endpoint (Approve or Request Changes)
  app.post('/api/public/review/:token/posts/:postId', reviewLimiter, async (req, res) => {
    const link = await findActiveLinkByToken(req.params.token);
    if (!link) return res.status(404).json({ error: 'Review link is invalid or expired', code: 'review/invalid' });

    const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'request_changes' ? 'request_changes' : '';
    if (!decision) return res.status(400).json({ error: 'Decision must be approve or request_changes' });
    const clientName = String(req.body?.clientName || 'Client').trim().slice(0, 80) || 'Client';
    const note = String(req.body?.note || '').trim().slice(0, 400);

    const [rows] = link.business_id
      ? await pool.query(
          "SELECT * FROM posts WHERE id = ? AND owner_id = ? AND business_id = ? AND status IN ('pending_approval', 'scheduled') LIMIT 1",
          [req.params.postId, link.owner_id, link.business_id]
        )
      : await pool.query(
          "SELECT * FROM posts WHERE id = ? AND owner_id = ? AND status IN ('pending_approval', 'scheduled') LIMIT 1",
          [req.params.postId, link.owner_id]
        );
    const post = rows[0];
    if (!post) return res.status(404).json({ error: 'Post not found or already published' });

    const now = new Date().toISOString();
    // Without a date ahead the approval is recorded and the team picks the date. Scheduling it here would publish it at once, or never.
    const dated = Boolean(post.scheduled_at) && (post.status === 'scheduled' || post.scheduled_at > now);
    const nextStatus = decision !== 'approve' ? 'draft' : dated ? 'scheduled' : 'pending_approval';
    const stampedNote =
      decision === 'approve'
        ? `${CLIENT_APPROVED} (${clientName})${note ? `: ${note}` : ''}`
        : `طلب تعديل (${clientName})${note ? `: ${note}` : ''}`;

    const [updated] = await pool.query(
      'UPDATE posts SET status = ?, approval_note = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND status = ?',
      [nextStatus, stampedNote.slice(0, 500), now, post.id, link.owner_id, post.status]
    );
    // It was published or changed a moment ago
    if (!updated.affectedRows) return res.status(409).json({ error: 'This post has just changed. Refresh the page', code: 'post/locked' });
    await pool.query(
      `INSERT INTO activity_logs (id, owner_id, business_id, action, summary, platforms_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        newId('log_'),
        link.owner_id,
        post.business_id || '',
        decision === 'approve' ? 'client_approved' : 'client_requested_changes',
        `${clientName} ${decision === 'approve' ? 'approved' : 'requested changes on'} "${String(post.title).slice(0, 60)}"`,
        post.platforms_json,
        now,
      ]
    );

    res.json({ ok: true, status: nextStatus, approvalNote: stampedNote, clientApproved: decision === 'approve' });
  });
}
