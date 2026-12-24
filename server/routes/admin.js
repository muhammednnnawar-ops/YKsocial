import { ALLOWED_GEMINI_MODELS, RESET_ADMIN_MS, getAppBaseUrl, serializeUser } from '../config.js';
import { pool, requireAdmin, requireAuth } from '../db.js';
import { createResetLink } from '../mail.js';

export function registerAdminRoutes(app) {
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
}
