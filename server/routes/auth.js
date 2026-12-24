import crypto from 'node:crypto';
import {
  AUTH_WINDOW_MS,
  MIN_PASSWORD,
  OAUTH_STATE_TTL_MS,
  OAUTH_TICKET_TTL_MS,
  RESET_EMAIL_MS,
  getAdminEmails,
  getAppBaseUrl,
  getClientIp,
  newId,
  safeEqual,
  serializeUser,
} from '../config.js';
import {
  initDatabase,
  isDbReady,
  isUnderMaintenance,
  pool,
  requireAuth,
  underMaintenance,
} from '../db.js';
import { askToConfirmEmail, canSendEmail, createResetLink, sendEmail } from '../mail.js';
import {
  consumeTicket,
  hashPassword,
  hashToken,
  isRateLimited,
  openTicket,
  rateBuckets,
  sealTicket,
  signJwt,
  tooManyAttempts,
  verifyPassword,
} from '../security.js';

const weakPassword = (res) =>
  res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD} characters`, code: 'auth/weak-password' });

// emailVerified: the provider confirmed that this person owns the address
async function findOrCreateOAuthUser({ email, displayName, emailVerified = false }) {
  if (!isDbReady()) await initDatabase();
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) throw new Error('Email not provided by OAuth provider');
  const now = new Date().toISOString();

  const [rows] = await pool.query('SELECT * FROM users WHERE email = ? LIMIT 1', [cleanEmail]);
  if (rows.length) {
    const row = rows[0];
    if (row.status === 'suspended') throw new Error('Account is suspended');
    if (!row.email_verified) {
      // Someone typed this address into the sign-up form and never confirmed it. Their password must not keep working
      await pool.query('UPDATE users SET email_verified = 1, verify_hash = NULL, verify_expires_at = NULL, password_hash = ? WHERE id = ?', [
        hashPassword(crypto.randomBytes(24).toString('hex')), row.id,
      ]);
      row.email_verified = 1;
    }
    await pool.query('UPDATE users SET last_seen_at = ? WHERE id = ?', [now, row.id]);
    row.last_seen_at = now;
    return serializeUser(row);
  }

  const [settingsRows] = await pool.query('SELECT * FROM app_settings WHERE id = ? LIMIT 1', ['global']);
  const regOpen = !settingsRows.length || Boolean(settingsRows[0].registration_open);
  const [[countRow]] = await pool.query('SELECT COUNT(*) AS cnt FROM users');
  const isAdminUser = Number(countRow?.cnt || 0) === 0 || (emailVerified && getAdminEmails().includes(cleanEmail));
  if (!regOpen && !isAdminUser) throw new Error('Registration is closed');

  const uid = newId('usr_');
  const role = isAdminUser ? 'admin' : 'user';
  const cleanName = String(displayName || '').trim().slice(0, 120) || cleanEmail.split('@')[0];
  const randomPassHash = hashPassword(crypto.randomBytes(24).toString('hex'));

  await pool.query(
    `INSERT INTO users (id, email, password_hash, display_name, role, status, plan, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, 'active', 'free', ?, ?)`,
    [uid, cleanEmail, randomPassHash, cleanName, role, now, now]
  );

  return { uid, email: cleanEmail, displayName: cleanName, role, status: 'active', plan: 'free', createdAt: now, lastSeenAt: now };
}

// Social sign-in: the browser that started the flow keeps a verifier. The callback only returns a
// short-lived code, which is useless without that verifier, and never the session token itself.
function startSocialLogin(req, provider) {
  const client = req.query.client === 'android' ? 'android' : 'web';
  const verifier = crypto.randomBytes(24).toString('base64url');
  return { verifier, state: sealTicket('login-state', { provider, client, verifier }) };
}

function readSocialLoginState(req, provider) {
  const state = openTicket(req.query.state, 'login-state', OAUTH_STATE_TTL_MS);
  const valid = state?.provider === provider ? state : null;
  const base = valid?.client === 'android' ? 'novelsocial://auth' : '/';
  return {
    state: valid,
    failUrl: `${base}?auth_error=${provider}`,
    successUrl: (user) =>
      `${base}?${new URLSearchParams({
        auth_code: sealTicket('login-code', { uid: user.uid, verifier: valid.verifier }),
        auth_provider: provider,
      })}`,
  };
}

export function registerAuthRoutes(app) {
  app.post('/api/auth/register', async (req, res) => {
    try {
      if (!isDbReady()) await initDatabase();
      const { displayName = '', email = '', password = '' } = req.body || {};
      const cleanEmail = String(email).trim().toLowerCase();
      const cleanName = String(displayName).trim().slice(0, 120);
      const cleanPass = String(password);

      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Invalid email address', code: 'auth/invalid-email' });
      }
      if (cleanPass.length < MIN_PASSWORD) return weakPassword(res);
      const ip = getClientIp(req);
      if (ip && isRateLimited(`register:${ip}`, 20, AUTH_WINDOW_MS)) return tooManyAttempts(res);

      const [settingsRows] = await pool.query('SELECT * FROM app_settings WHERE id = ? LIMIT 1', ['global']);
      const regOpen = !settingsRows.length || Boolean(settingsRows[0].registration_open);
      const [[countRow]] = await pool.query('SELECT COUNT(*) AS cnt FROM users');
      // Only the very first account becomes admin here: this form does not prove who owns the email.
      const isAdminUser = Number(countRow?.cnt || 0) === 0;

      if (!isAdminUser && settingsRows[0]?.maintenance_mode) return underMaintenance(res);
      if (!regOpen && !isAdminUser) {
        return res.status(403).json({ error: 'Registration is currently closed by administrator.' });
      }

      const [existing] = await pool.query('SELECT id, status, email_verified FROM users WHERE email = ? LIMIT 1', [cleanEmail]);
      const pending = existing[0]?.email_verified === 0 && existing[0].status === 'active' ? existing[0] : null;
      if (existing.length && !pending) {
        return res.status(409).json({ error: 'Email already registered', code: 'auth/email-already-in-use' });
      }
      // Admin emails must sign in with Google, and fb_<id> addresses are placeholders for Facebook accounts
      if (!isAdminUser && (getAdminEmails().includes(cleanEmail) || /^fb_\d+@novelallin\.com$/.test(cleanEmail))) {
        return res.status(403).json({ error: 'This email must be used with Google or Facebook sign-in.', code: 'auth/email-reserved' });
      }

      const now = new Date().toISOString();
      const role = isAdminUser ? 'admin' : 'user';
      const passHash = hashPassword(cleanPass);
      // Nobody ever used the unconfirmed account, so whoever signs up now may be the real owner of the address
      if (pending) {
        await pool.query('UPDATE users SET password_hash = ?, display_name = ? WHERE id = ? AND email_verified = 0', [
          passHash, cleanName || cleanEmail.split('@')[0], pending.id,
        ]);
        return await askToConfirmEmail(req, res, pending.id, cleanEmail);
      }
      const uid = newId('usr_');
      // Without email there is no way to confirm, so sign-up works as before
      const mustConfirm = !isAdminUser && canSendEmail();

      await pool.query(
        `INSERT INTO users (id, email, password_hash, display_name, role, status, plan, created_at, last_seen_at, email_verified)
         VALUES (?, ?, ?, ?, ?, 'active', 'free', ?, ?, ?)`,
        [uid, cleanEmail, passHash, cleanName || cleanEmail.split('@')[0], role, now, now, mustConfirm ? 0 : 1]
      );
      if (mustConfirm) return await askToConfirmEmail(req, res, uid, cleanEmail);

      const user = {
        uid,
        email: cleanEmail,
        displayName: cleanName || cleanEmail.split('@')[0],
        role,
        status: 'active',
        plan: 'free',
        createdAt: now,
        lastSeenAt: now,
      };
      const token = signJwt({ uid, email: cleanEmail, role });
      res.status(201).json({ token, user });
    } catch (err) {
      console.error('Register error:', err);
      res.status(500).json({ error: 'Registration failed' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      if (!isDbReady()) await initDatabase();
      const { email = '', password = '' } = req.body || {};
      const cleanEmail = String(email).trim().toLowerCase();
      const cleanPass = String(password);

      const ip = getClientIp(req);
      const attemptKey = `login:${cleanEmail.slice(0, 190)}:${ip}`;
      const limited = [
        isRateLimited(attemptKey, 10, AUTH_WINDOW_MS),
        isRateLimited(`login:${cleanEmail.slice(0, 190)}`, 100, AUTH_WINDOW_MS),
        ip ? isRateLimited(`login-ip:${ip}`, 100, AUTH_WINDOW_MS) : false,
      ].some(Boolean);
      if (limited) return tooManyAttempts(res);

      const [rows] = await pool.query('SELECT * FROM users WHERE email = ? LIMIT 1', [cleanEmail]);
      if (!rows.length || !verifyPassword(cleanPass, rows[0].password_hash)) {
        return res.status(401).json({ error: 'Incorrect email or password', code: 'auth/invalid-credential' });
      }
      const row = rows[0];
      if (row.status === 'suspended') {
        return res.status(403).json({ error: 'Account is suspended' });
      }

      rateBuckets.delete(attemptKey);
      if (row.role !== 'admin' && (await isUnderMaintenance())) return underMaintenance(res);
      if (!row.email_verified) return await askToConfirmEmail(req, res, row.id, cleanEmail);
      const now = new Date().toISOString();
      await pool.query('UPDATE users SET last_seen_at = ? WHERE id = ?', [now, row.id]);
      row.last_seen_at = now;

      const user = serializeUser(row);
      const token = signJwt({ uid: user.uid, email: user.email, role: user.role });
      res.json({ token, user });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Login failed' });
    }
  });

  // Needs the link and the password together. Otherwise a stranger could sign up with someone's address
  // and get a working account the moment its owner opens the link.
  app.post('/api/auth/verify', async (req, res) => {
    try {
      if (!isDbReady()) await initDatabase();
      const { token = '', password = '' } = req.body || {};
      const hash = hashToken(token);
      const ip = getClientIp(req);
      const limited = [
        isRateLimited(`verify-try:${hash}`, 10, AUTH_WINDOW_MS),
        ip ? isRateLimited(`verify-ip:${ip}`, 50, AUTH_WINDOW_MS) : false,
      ].some(Boolean);
      if (limited) return tooManyAttempts(res);
      const now = new Date().toISOString();
      const [rows] = await pool.query(
        "SELECT * FROM users WHERE verify_hash = ? AND verify_expires_at > ? AND email_verified = 0 AND status = 'active' LIMIT 1",
        [hash, now]
      );
      if (!rows.length) {
        return res.status(400).json({ error: 'This confirmation link is invalid or has expired', code: 'auth/verify-invalid' });
      }
      if (!verifyPassword(String(password), rows[0].password_hash)) {
        return res.status(401).json({ error: 'Incorrect password', code: 'auth/invalid-credential' });
      }
      const [result] = await pool.query(
        'UPDATE users SET email_verified = 1, verify_hash = NULL, verify_expires_at = NULL, last_seen_at = ? WHERE id = ? AND verify_hash = ? AND password_hash = ?',
        [now, rows[0].id, hash, rows[0].password_hash]
      );
      if (!result.affectedRows) {
        return res.status(400).json({ error: 'This confirmation link is invalid or has expired', code: 'auth/verify-invalid' });
      }
      if (await isUnderMaintenance()) return underMaintenance(res);
      const user = serializeUser({ ...rows[0], last_seen_at: now, email_verified: 1 });
      res.json({ token: signJwt({ uid: user.uid, email: user.email, role: user.role }), user });
    } catch (err) {
      console.error('Email confirmation error:', err);
      res.status(500).json({ error: 'Could not confirm the email' });
    }
  });

  app.post('/api/auth/forgot', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 190);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Invalid email address', code: 'auth/invalid-email' });
    }
    if (!canSendEmail()) {
      return res.status(503).json({ error: 'Email is not set up. Ask the app administrator for a reset link.', code: 'auth/reset-unavailable' });
    }
    const ip = getClientIp(req);
    const limited = [
      isRateLimited(`forgot:${email}`, 3, AUTH_WINDOW_MS),
      ip ? isRateLimited(`forgot-ip:${ip}`, 20, AUTH_WINDOW_MS) : false,
    ].some(Boolean);
    if (limited) return tooManyAttempts(res);
    // The same answer for every address, so nobody can find out who has an account
    res.json({ ok: true });

    try {
      const [rows] = await pool.query("SELECT id, email FROM users WHERE email = ? AND status = 'active' LIMIT 1", [email]);
      // fb_<id> addresses are placeholders for Facebook accounts, not real mailboxes
      if (!rows.length || /^fb_\d+@novelallin\.com$/.test(email)) return;
      const link = await createResetLink(rows[0].id, RESET_EMAIL_MS, getAppBaseUrl(req));
      await sendEmail(
        rows[0].email,
        'تغيير كلمة المرور | Reset your password',
        `افتح الرابط ده لاختيار كلمة مرور جديدة. الرابط شغال لمدة ساعة ولمرة واحدة:\n${link}\n\nلو مش إنت اللي طلبت، تجاهل الرسالة وكلمة المرور هتفضل زي ما هي.\n\nOpen this link to choose a new password. It works once, for one hour:\n${link}\n\nIf you did not ask for this, ignore this email and your password stays the same.\n`
      );
    } catch (err) {
      console.error('Reset email failed:', err?.message || err);
    }
  });

  app.post('/api/auth/reset', async (req, res) => {
    try {
      if (!isDbReady()) await initDatabase();
      const { token = '', password = '' } = req.body || {};
      const ip = getClientIp(req);
      if (ip && isRateLimited(`reset:${ip}`, 20, AUTH_WINDOW_MS)) return tooManyAttempts(res);
      if (String(password).length < MIN_PASSWORD) return weakPassword(res);
      const now = new Date();
      const [result] = await pool.query(
        `UPDATE users SET password_hash = ?, sessions_valid_from = ?, reset_hash = NULL, reset_expires_at = NULL,
           email_verified = 1, verify_hash = NULL, verify_expires_at = NULL
         WHERE reset_hash = ? AND reset_expires_at > ? AND status = 'active'`,
        [hashPassword(String(password)), now.getTime(), hashToken(token), now.toISOString()]
      );
      if (!result.affectedRows) {
        return res.status(400).json({ error: 'This reset link is invalid or has expired', code: 'auth/reset-invalid' });
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('Password reset error:', err);
      res.status(500).json({ error: 'Could not change the password' });
    }
  });

  app.get('/api/auth/me', requireAuth, async (req, res) => {
    const [settingsRows] = await pool.query('SELECT * FROM app_settings WHERE id = ? LIMIT 1', ['global']);
    const s = settingsRows[0];
    res.json({
      user: req.user,
      appSettings: s
        ? {
            appName: s.app_name,
            announcement: s.announcement,
            registrationOpen: Boolean(s.registration_open),
            maintenanceMode: Boolean(s.maintenance_mode),
            updatedAt: s.updated_at,
          }
        : { appName: 'Novel Social', announcement: '', registrationOpen: true, maintenanceMode: false },
    });
  });

  // Public Auth Providers Discovery (Google, Facebook)
  app.get('/api/auth/providers', (_req, res) => {
    res.json({
      email: true,
      google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
      facebook: Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET),
    });
  });

  app.post('/api/auth/oauth/exchange', async (req, res) => {
    const ticket = openTicket(req.body?.code, 'login-code', OAUTH_TICKET_TTL_MS);
    if (!ticket || !safeEqual(ticket.verifier, req.body?.verifier) || !consumeTicket(ticket)) {
      return res.status(400).json({ error: 'Sign-in link is invalid or expired. Please try again.', code: 'auth/invalid-code' });
    }
    const [rows] = await pool.query('SELECT * FROM users WHERE id = ? LIMIT 1', [ticket.uid]);
    if (!rows.length) return res.status(401).json({ error: 'Account not found' });
    const user = serializeUser(rows[0]);
    if (user.status === 'suspended') return res.status(403).json({ error: 'Account is suspended' });
    if (user.role !== 'admin' && (await isUnderMaintenance())) return underMaintenance(res);
    res.json({ token: signJwt({ uid: user.uid, email: user.email, role: user.role }), user });
  });

  // 1) Google OAuth 2.0 Sign-In
  app.get('/api/auth/oauth/google/start', (req, res) => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId || !process.env.GOOGLE_CLIENT_SECRET) {
      return res.status(501).json({ error: 'Google Login is not configured yet (add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env).' });
    }
    const { state, verifier } = startSocialLogin(req, 'google');
    const redirectUri = `${getAppBaseUrl(req)}/api/auth/oauth/google/callback`;
    const url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      prompt: 'select_account',
      state,
    }).toString()}`;
    res.json({ authorizationUrl: url, verifier });
  });

  app.get('/api/auth/oauth/google/callback', async (req, res) => {
    const { state, failUrl, successUrl } = readSocialLoginState(req, 'google');
    try {
      const code = String(req.query.code || '');
      if (!state || !code) return res.redirect(failUrl);
      const redirectUri = `${getAppBaseUrl(req)}/api/auth/oauth/google/callback`;
      const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: process.env.GOOGLE_CLIENT_ID || '',
          client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }).toString(),
      });
      const tokenData = await tokenResp.json().catch(() => ({}));
      if (!tokenResp.ok || !tokenData.access_token) return res.redirect(failUrl);
      const profileResp = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const profile = await profileResp.json().catch(() => ({}));
      if (!profile.email || profile.verified_email !== true) return res.redirect(failUrl);
      const user = await findOrCreateOAuthUser({ email: profile.email, displayName: profile.name, emailVerified: true });
      res.redirect(successUrl(user));
    } catch (err) {
      console.error('Google OAuth login error:', err);
      res.redirect(failUrl);
    }
  });

  // 2) Facebook OAuth 2.0 Sign-In (uses META_APP_ID & META_APP_SECRET)
  app.get('/api/auth/oauth/facebook/start', (req, res) => {
    const clientId = process.env.META_APP_ID;
    if (!clientId || !process.env.META_APP_SECRET) {
      return res.status(501).json({ error: 'Facebook Login is not configured yet (add META_APP_ID and META_APP_SECRET in .env).' });
    }
    const { state, verifier } = startSocialLogin(req, 'facebook');
    const redirectUri = `${getAppBaseUrl(req)}/api/auth/oauth/facebook/callback`;
    const url = `https://www.facebook.com/v21.0/dialog/oauth?${new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'public_profile,pages_show_list',
      state,
    }).toString()}`;
    res.json({ authorizationUrl: url, verifier });
  });

  app.get('/api/auth/oauth/facebook/callback', async (req, res) => {
    const { state, failUrl, successUrl } = readSocialLoginState(req, 'facebook');
    try {
      const code = String(req.query.code || '');
      if (!state || !code) return res.redirect(failUrl);
      const redirectUri = `${getAppBaseUrl(req)}/api/auth/oauth/facebook/callback`;
      const tokenUrl = `https://graph.facebook.com/v21.0/oauth/access_token?${new URLSearchParams({
        client_id: process.env.META_APP_ID || '',
        client_secret: process.env.META_APP_SECRET || '',
        redirect_uri: redirectUri,
        code,
      }).toString()}`;
      const tokenResp = await fetch(tokenUrl);
      const tokenData = await tokenResp.json().catch(() => ({}));
      if (!tokenResp.ok || !tokenData.access_token) return res.redirect(failUrl);
      const meResp = await fetch(
        `https://graph.facebook.com/v21.0/me?fields=id,name,email&access_token=${encodeURIComponent(tokenData.access_token)}`
      );
      const me = await meResp.json().catch(() => ({}));
      const email = me.email || (me.id ? `fb_${me.id}@novelallin.com` : '');
      const user = await findOrCreateOAuthUser({ email, displayName: me.name || 'Facebook User' });
      res.redirect(successUrl(user));
    } catch (err) {
      console.error('Facebook OAuth login error:', err);
      res.redirect(failUrl);
    }
  });
}
