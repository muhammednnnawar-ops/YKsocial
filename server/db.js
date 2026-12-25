import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import {
  ROLE_PERMISSIONS,
  TEAM_ROLES,
  UPLOADS_DIR,
  safeJsonParse,
  serializeUser,
} from './config.js';
import {
  SEALED,
  decryptStoredToken,
  encryptJson,
  encryptsMessages,
  isSessionRevoked,
  openText,
  sealText,
  verifyJwt,
} from './security.js';

// MySQL Connection Pool (HostArmada cPanel MySQL)
const DB_HOST = process.env.DB_HOST || '127.0.0.1';
export const pool = mysql.createPool({
  host: DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  database: process.env.DB_NAME || 'novelall_social',
  user: process.env.DB_USER || 'novelall_soc',
  password: process.env.DB_PASSWORD || '',
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4',
  // MySQL 8.4 hides the password behind the server's public key, or needs an encrypted connection.
  // The key can only be swapped by someone on the network between the two, so accept it on this computer only.
  allowPublicKeyRetrieval: ['localhost', '127.0.0.1', '::1'].includes(DB_HOST),
  ...(process.env.DB_SSL === 'on' ? { ssl: {} } : {}),
});

let dbReady = false;
let dbError = '';

export const isDbReady = () => dbReady;
export const getDbError = () => dbError;

// Brings messages stored under the other setting in line. Safe to stop, repeat, or run in several workers.
export async function convertStoredMessages() {
  const needsWork = (value) => Boolean(value) && value.startsWith(SEALED) !== encryptsMessages();
  let lastId = '';
  let converted = 0;
  for (;;) {
    const [rows] = await pool.query('SELECT id, message, reply_text FROM inbox_items WHERE id > ? ORDER BY id LIMIT 500', [lastId]);
    if (!rows.length) break;
    lastId = rows[rows.length - 1].id;
    for (const row of rows) {
      for (const column of ['message', 'reply_text']) {
        const stored = row[column];
        if (!needsWork(stored)) continue;
        const text = openText(stored);
        if (text === null) {
          console.error('Message could not be decrypted:', row.id);
          continue;
        }
        const [result] = await pool.query(`UPDATE inbox_items SET ${column} = ? WHERE id = ? AND ${column} = ?`, [sealText(text), row.id, stored]);
        converted += result.affectedRows;
      }
    }
  }
  if (converted) console.log(`${encryptsMessages() ? 'Encrypted' : 'Decrypted'} ${converted} stored messages.`);
}

export async function initDatabase() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(64) PRIMARY KEY,
        email VARCHAR(190) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        display_name VARCHAR(120) NOT NULL,
        role VARCHAR(20) NOT NULL DEFAULT 'user',
        status VARCHAR(20) NOT NULL DEFAULT 'active',
        plan VARCHAR(20) NOT NULL DEFAULT 'free',
        created_at VARCHAR(40) NOT NULL,
        last_seen_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS businesses (
        id VARCHAR(64) PRIMARY KEY,
        owner_id VARCHAR(64) NOT NULL,
        name VARCHAR(120) NOT NULL,
        industry VARCHAR(80) NOT NULL,
        brand_color VARCHAR(16) NOT NULL DEFAULT '#D94E2A',
        timezone VARCHAR(64) NOT NULL DEFAULT 'Africa/Cairo',
        website VARCHAR(255) DEFAULT '',
        description TEXT,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_biz_owner (owner_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS social_accounts (
        id VARCHAR(128) PRIMARY KEY,
        owner_id VARCHAR(64) NOT NULL,
        business_id VARCHAR(64) DEFAULT '',
        platform VARCHAR(32) NOT NULL,
        handle VARCHAR(100) NOT NULL,
        display_name VARCHAR(120) NOT NULL,
        status VARCHAR(32) NOT NULL DEFAULT 'connected',
        followers_count INT NOT NULL DEFAULT 0,
        engagement_rate DOUBLE NOT NULL DEFAULT 0,
        monthly_reach INT NOT NULL DEFAULT 0,
        auto_publish TINYINT(1) NOT NULL DEFAULT 1,
        webhook_url VARCHAR(320) DEFAULT '',
        oauth_connected TINYINT(1) NOT NULL DEFAULT 0,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_acc_owner (owner_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS posts (
        id VARCHAR(64) PRIMARY KEY,
        owner_id VARCHAR(64) NOT NULL,
        business_id VARCHAR(64) DEFAULT '',
        title VARCHAR(180) NOT NULL,
        content TEXT NOT NULL,
        platforms_json TEXT NOT NULL,
        status VARCHAR(32) NOT NULL DEFAULT 'draft',
        scheduled_at VARCHAR(40) DEFAULT NULL,
        published_at VARCHAR(40) DEFAULT NULL,
        media_url VARCHAR(500) DEFAULT '',
        media_type VARCHAR(24) NOT NULL DEFAULT 'none',
        hashtags_json TEXT NOT NULL,
        campaign VARCHAR(120) DEFAULT '',
        first_comment TEXT,
        approval_note TEXT,
        metrics_json TEXT NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_post_owner (owner_id),
        INDEX idx_post_status (status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS inbox_items (
        id VARCHAR(64) PRIMARY KEY,
        owner_id VARCHAR(64) NOT NULL,
        business_id VARCHAR(64) DEFAULT '',
        platform VARCHAR(32) NOT NULL,
        type VARCHAR(24) NOT NULL DEFAULT 'comment',
        sender_name VARCHAR(120) NOT NULL,
        sender_handle VARCHAR(100) NOT NULL,
        message TEXT NOT NULL,
        sentiment VARCHAR(24) NOT NULL DEFAULT 'neutral',
        status VARCHAR(24) NOT NULL DEFAULT 'unread',
        reply_text TEXT,
        replied_at VARCHAR(40) DEFAULT NULL,
        created_at VARCHAR(40) NOT NULL,
        INDEX idx_inbox_owner (owner_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS media_assets (
        id VARCHAR(64) PRIMARY KEY,
        owner_id VARCHAR(64) NOT NULL,
        business_id VARCHAR(64) DEFAULT '',
        title VARCHAR(140) NOT NULL,
        url VARCHAR(500) NOT NULL,
        type VARCHAR(24) NOT NULL DEFAULT 'image',
        folder VARCHAR(80) NOT NULL DEFAULT 'General',
        aspect_ratio VARCHAR(24) NOT NULL DEFAULT '16:9',
        tags_json TEXT NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        INDEX idx_media_owner (owner_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS team_members (
        id VARCHAR(64) PRIMARY KEY,
        owner_id VARCHAR(64) NOT NULL,
        business_id VARCHAR(64) DEFAULT '',
        name VARCHAR(120) NOT NULL,
        email VARCHAR(190) NOT NULL,
        role VARCHAR(24) NOT NULL DEFAULT 'editor',
        status VARCHAR(24) NOT NULL DEFAULT 'invited',
        assigned_platforms_json TEXT NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        INDEX idx_team_owner (owner_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS activity_logs (
        id VARCHAR(64) PRIMARY KEY,
        owner_id VARCHAR(64) NOT NULL,
        business_id VARCHAR(64) DEFAULT '',
        action VARCHAR(64) NOT NULL,
        summary VARCHAR(300) NOT NULL,
        platforms_json TEXT NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        INDEX idx_log_owner (owner_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS oauth_tokens (
        id VARCHAR(160) PRIMARY KEY,
        owner_id VARCHAR(64) NOT NULL,
        business_id VARCHAR(64) NOT NULL,
        platform VARCHAR(32) NOT NULL,
        encrypted_payload MEDIUMTEXT NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_oauth_owner (owner_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS app_settings (
        id VARCHAR(32) PRIMARY KEY,
        app_name VARCHAR(80) NOT NULL DEFAULT 'Novel Social',
        announcement VARCHAR(400) NOT NULL DEFAULT '',
        registration_open TINYINT(1) NOT NULL DEFAULT 1,
        maintenance_mode TINYINT(1) NOT NULL DEFAULT 0,
        gemini_model VARCHAR(64) NOT NULL DEFAULT 'gemini-2.5-flash',
        updated_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    try {
      await pool.query(
        "ALTER TABLE app_settings ADD COLUMN gemini_model VARCHAR(64) NOT NULL DEFAULT 'gemini-2.5-flash'"
      );
    } catch {
      // Column already exists
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS approval_links (
        id VARCHAR(64) PRIMARY KEY,
        owner_id VARCHAR(64) NOT NULL,
        business_id VARCHAR(64) NOT NULL DEFAULT '',
        token_hash VARCHAR(64) NOT NULL UNIQUE,
        title VARCHAR(160) NOT NULL DEFAULT '',
        expires_at VARCHAR(40) NOT NULL,
        created_by VARCHAR(64) NOT NULL DEFAULT '',
        created_at VARCHAR(40) NOT NULL,
        revoked_at VARCHAR(40) DEFAULT NULL,
        INDEX idx_approval_owner (owner_id),
        INDEX idx_approval_biz (business_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS queue_slots (
        id VARCHAR(64) PRIMARY KEY,
        owner_id VARCHAR(64) NOT NULL,
        business_id VARCHAR(64) NOT NULL DEFAULT '',
        day_of_week TINYINT NOT NULL,
        time_hhmm VARCHAR(8) NOT NULL,
        enabled TINYINT(1) NOT NULL DEFAULT 1,
        created_at VARCHAR(40) NOT NULL,
        INDEX idx_qslot_owner (owner_id),
        INDEX idx_qslot_biz (business_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    for (const column of [
      'posts ADD COLUMN channel_ids_json TEXT',
      'posts ADD COLUMN publish_results_json TEXT',
      'posts ADD COLUMN platform_overrides_json TEXT',
      'posts ADD COLUMN media_urls_json TEXT',
      "posts ADD COLUMN post_format VARCHAR(24) NOT NULL DEFAULT 'post'",
      'inbox_items ADD COLUMN external_id VARCHAR(190)',
      'inbox_items ADD COLUMN reply_url VARCHAR(500)',
      'inbox_items ADD COLUMN reply_status VARCHAR(24)',
      'inbox_items ADD COLUMN channel_id VARCHAR(128)',
      "inbox_items ADD COLUMN source_type VARCHAR(32) NOT NULL DEFAULT 'manual'",
      "inbox_items ADD COLUMN assigned_to VARCHAR(120) DEFAULT ''",
      "inbox_items ADD COLUMN category VARCHAR(32) NOT NULL DEFAULT 'general'",
      'inbox_items ADD COLUMN external_post_id VARCHAR(190)',
      'team_members ADD COLUMN user_id VARCHAR(64)',
      'team_members ADD COLUMN invite_hash VARCHAR(64)',
      'team_members ADD COLUMN invite_expires_at VARCHAR(40)',
      'users ADD COLUMN reset_hash VARCHAR(64)',
      'users ADD COLUMN reset_expires_at VARCHAR(40)',
      'users ADD COLUMN sessions_valid_from BIGINT NOT NULL DEFAULT 0',
      // 0 = registered but not confirmed yet, and never signed in. Accounts from before this column count as confirmed
      'users ADD COLUMN email_verified TINYINT NOT NULL DEFAULT 1',
      'users ADD COLUMN verify_hash VARCHAR(64)',
      'users ADD COLUMN verify_expires_at VARCHAR(40)',
      'businesses ADD COLUMN brand_voice VARCHAR(200)',
      'businesses ADD COLUMN default_hashtags_json TEXT',
      'businesses ADD COLUMN publishing_paused TINYINT(1) NOT NULL DEFAULT 0',
    ]) {
      try {
        await pool.query(`ALTER TABLE ${column}`);
      } catch (err) {
        if (err?.code !== 'ER_DUP_FIELDNAME') throw err;
      }
    }

    const now = new Date().toISOString();
    await pool.query(
      `INSERT IGNORE INTO app_settings (id, app_name, announcement, registration_open, maintenance_mode, gemini_model, updated_at)
       VALUES ('global', 'Novel Social', '', 1, 0, 'gemini-2.5-flash', ?)`,
      [now]
    );

    dbReady = true;
    dbError = '';
    console.log('Novel Social MySQL database initialized.');
    convertStoredMessages().catch((err) => console.error('Message encryption error:', err?.message || err));
  } catch (err) {
    dbReady = false;
    dbError = err instanceof Error ? err.message : String(err);
    console.error('MySQL init error:', dbError);
  }
}

export function underMaintenance(res) {
  return res.status(503).json({ error: 'The app is under maintenance. Please try again later.', code: 'maintenance' });
}

export async function isUnderMaintenance() {
  const [rows] = await pool.query("SELECT maintenance_mode FROM app_settings WHERE id = 'global' LIMIT 1");
  return Boolean(rows[0]?.maintenance_mode);
}

export async function firstBusinessId(ownerId) {
  const [rows] = await pool.query('SELECT id FROM businesses WHERE owner_id = ? ORDER BY created_at ASC LIMIT 1', [ownerId]);
  return rows[0]?.id || '';
}

// No header means the user's own workspace. Otherwise the header holds the id of an accepted team membership.
// Checked on every request, so removing a member takes effect immediately.
export async function resolveWorkspace(user, membershipId) {
  if (!membershipId) return { id: '', ownerId: user.uid, role: 'owner', businessIds: null, platforms: null };
  const [rows] = await pool.query(
    `SELECT t.* FROM team_members t JOIN users o ON o.id = t.owner_id AND o.status = 'active'
     WHERE t.id = ? AND t.user_id = ? AND t.status = 'active' LIMIT 1`,
    [membershipId, user.uid]
  );
  const m = rows[0];
  if (!m) return null;
  let businessIds = null;
  if (m.business_id) {
    businessIds = [m.business_id];
    // Items saved without a business are shown under the first one
    if ((await firstBusinessId(m.owner_id)) === m.business_id) businessIds.push('');
  }
  return { id: m.id, ownerId: m.owner_id, role: TEAM_ROLES.includes(m.role) ? m.role : 'analyst', businessIds, platforms: safeJsonParse(m.assigned_platforms_json, []) };
}

export async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const token = authHeader.slice(7).trim();
  const decoded = verifyJwt(token);
  if (!decoded?.uid) {
    return res.status(401).json({ error: 'Invalid or expired session token' });
  }
  try {
    const [rows] = await pool.query(
      "SELECT u.*, (SELECT maintenance_mode FROM app_settings WHERE id = 'global') AS maintenance FROM users u WHERE u.id = ? LIMIT 1",
      [decoded.uid]
    );
    if (!rows.length) return res.status(401).json({ error: 'Account not found' });
    const user = rows[0];
    if (isSessionRevoked(decoded, user)) return res.status(401).json({ error: 'Invalid or expired session token' });
    if (user.status === 'suspended') {
      return res.status(403).json({ error: 'Account is suspended' });
    }
    if (user.maintenance && user.role !== 'admin') return underMaintenance(res);
    req.user = serializeUser(user);
    req.ws = await resolveWorkspace(req.user, String(req.headers['x-workspace-id'] || ''));
    if (!req.ws) {
      return res.status(403).json({ error: 'You no longer have access to this workspace', code: 'workspace/denied' });
    }
    next();
  } catch (err) {
    console.error('Auth lookup error:', err);
    return res.status(500).json({ error: 'Database unavailable' });
  }
}

export const can = (permission) => (req, res, next) =>
  ROLE_PERMISSIONS[req.ws.role].includes(permission)
    ? next()
    : res.status(403).json({ error: 'Your team role does not allow this', code: 'workspace/forbidden' });

export const mayUsePlatforms = (ws, platforms) => !ws.platforms || platforms.every((p) => ws.platforms.includes(p));
export const platformDenied = (res) => res.status(403).json({ error: 'This platform is not assigned to you', code: 'workspace/platform' });

// SQL condition for the rows this workspace member may touch
export const scope = (ws, column = 'business_id') =>
  `owner_id = ${mysql.escape(ws.ownerId)}${ws.businessIds ? ` AND ${column} IN (${ws.businessIds.map((id) => mysql.escape(id)).join(', ')})` : ''}`;
export const businessFor = (ws, businessId) => (ws.businessIds ? ws.businessIds[0] : String(businessId || '').slice(0, 64));

export function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

// Forgets platform tokens that no remaining channel uses
export async function pruneTokens(ownerId) {
  const [accounts] = await pool.query('SELECT id, platform FROM social_accounts WHERE owner_id = ? AND oauth_connected = 1', [ownerId]);
  const [tokens] = await pool.query('SELECT * FROM oauth_tokens WHERE owner_id = ?', [ownerId]);
  const isMeta = (platform) => platform === 'facebook' || platform === 'instagram';
  const metaIds = new Set(accounts.filter((a) => isMeta(a.platform)).map((a) => a.id.split('_').pop()));
  for (const row of tokens) {
    let payload = null;
    try {
      payload = decryptStoredToken(row.encrypted_payload);
    } catch {
      // Unreadable: decided below by platform alone
    }
    let used;
    if (isMeta(row.platform)) {
      const pages = (payload?.pages || []).filter((page) =>
        [page.id, page.instagram_business_account?.id, page.connected_instagram_account?.id].some((id) => id && metaIds.has(String(id)))
      );
      const igIds = (payload?.igIds || []).filter((id) => metaIds.has(String(id)));
      used = payload ? pages.length > 0 || igIds.length > 0 : metaIds.size > 0;
      if (used && payload && pages.length < (payload.pages || []).length) {
        await pool.query('UPDATE oauth_tokens SET encrypted_payload = ? WHERE id = ? AND updated_at = ?', [encryptJson({ ...payload, pages, igIds }), row.id, row.updated_at]);
      }
    } else {
      const ids = payload?.accountIds;
      used = accounts.some((a) => a.platform === row.platform && (!ids?.length || ids.includes(a.id)));
    }
    if (!used) await pool.query('DELETE FROM oauth_tokens WHERE id = ? AND updated_at = ?', [row.id, row.updated_at]);
  }
}

// Deletes an uploaded file once neither the media library nor any post needs it
export async function removeUnusedUpload(url) {
  const name = /\/uploads\/(\d+-[0-9a-f]{12}\.(?:jpg|png|webp|gif))$/.exec(String(url || ''))?.[1];
  if (!name) return;
  const like = `%/uploads/${name}`;
  const [[{ n }]] = await pool.query(
    'SELECT (SELECT COUNT(*) FROM media_assets WHERE url LIKE ?) + (SELECT COUNT(*) FROM posts WHERE media_url LIKE ?) AS n',
    [like, like]
  );
  if (Number(n) === 0) await fs.promises.rm(path.join(UPLOADS_DIR, name), { force: true });
}

// The rows are already gone: a problem here is logged and must not turn a finished delete into an error
export async function cleanUpAfterDelete(ownerId, urls = []) {
  try {
    await pruneTokens(ownerId);
    for (const url of urls) await removeUnusedUpload(url);
  } catch (err) {
    console.error('Cleanup after delete failed:', err);
  }
}
