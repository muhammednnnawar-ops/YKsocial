import crypto from 'node:crypto';
import { AUTH_WINDOW_MS, VERIFY_EMAIL_MS, getAppBaseUrl } from './config.js';
import { pool } from './db.js';
import { hashToken, isRateLimited } from './security.js';

// The link in an email must come from the settings, never from the request headers
export const canSendEmail = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM && process.env.APP_BASE_URL);

export async function sendEmail(to, subject, text) {
  // Loaded on first use, so the app still starts if the package is missing
  const { default: nodemailer } = await import('nodemailer');
  const port = Number(process.env.SMTP_PORT) || 587;
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD || '' } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  await transport.sendMail({
    from: { name: 'Novel Social', address: process.env.SMTP_FROM },
    to: { name: '', address: to },
    subject,
    text,
  });
}

// A new link replaces the previous one. The token sits after #, so it never reaches server logs.
export async function createResetLink(userId, lifetimeMs, baseUrl) {
  const token = crypto.randomBytes(32).toString('base64url');
  await pool.query('UPDATE users SET reset_hash = ?, reset_expires_at = ? WHERE id = ?', [
    hashToken(token),
    new Date(Date.now() + lifetimeMs).toISOString(),
    userId,
  ]);
  return `${baseUrl}/#reset=${token}`;
}

// Sends a new confirmation link and ends the request. No session exists before the link is used.
export async function askToConfirmEmail(req, res, userId, email) {
  if (!isRateLimited(`verify:${email}`, 3, AUTH_WINDOW_MS)) {
    try {
      const token = crypto.randomBytes(32).toString('base64url');
      await pool.query('UPDATE users SET verify_hash = ?, verify_expires_at = ? WHERE id = ? AND email_verified = 0', [
        hashToken(token), new Date(Date.now() + VERIFY_EMAIL_MS).toISOString(), userId,
      ]);
      const link = `${getAppBaseUrl(req)}/#verify=${token}`;
      await sendEmail(
        email,
        'أكّد بريدك في Novel Social | Confirm your email',
        `افتح الرابط ده واكتب كلمة المرور اللي اخترتها عشان تأكد حسابك. الرابط شغال لمدة 24 ساعة:\n${link}\n\nلو مش إنت اللي سجلت، تجاهل الرسالة.\n\nOpen this link and enter the password you chose to confirm your account. It works for 24 hours:\n${link}\n\nIf you did not sign up, ignore this email.\n`
      );
    } catch (err) {
      console.error('Confirmation email failed:', err?.message || err);
      return res.status(503).json({ error: 'The confirmation email could not be sent. Check the address or try again later.', code: 'auth/email-failed' });
    }
  }
  res.status(403).json({ error: 'Open the link we sent to your email to confirm your account.', code: 'auth/verify-email' });
}
