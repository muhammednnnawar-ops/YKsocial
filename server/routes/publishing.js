import { safeJsonParse, sleep } from '../config.js';
import { can, mayUsePlatforms, platformDenied, pool, requireAuth, scope } from '../db.js';
import { claimPost, publishClaimedPost, runDueScheduledPosts, syncMetrics } from '../publishing.js';
import { isRateLimited, isSessionRevoked, verifyJwt } from '../security.js';

export function registerPublishingRoutes(app) {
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

  app.post('/api/analytics/sync', requireAuth, async (req, res) => {
    if (isRateLimited(`metrics:${req.ws.ownerId}`, 5, 10 * 60_000)) {
      return res.status(429).json({ error: 'The numbers were just refreshed. Try again in a few minutes.', code: 'analytics/too-soon' });
    }
    res.json(await syncMetrics(req.ws.ownerId));
  });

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
}
