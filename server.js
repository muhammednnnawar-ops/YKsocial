import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { ALLOWED_ORIGINS, DIST_DIR, ROOT_DIR, UPLOADS_DIR } from './server/config.js';
import { getDbError, initDatabase, isDbReady } from './server/db.js';
import { canSendEmail } from './server/mail.js';
import { renewExpiredTokens, runDueScheduledPosts, syncMetrics } from './server/publishing.js';
import { registerAdminRoutes } from './server/routes/admin.js';
import { registerAiRoutes } from './server/routes/ai.js';
import { registerApprovalRoutes } from './server/routes/approvals.js';
import { registerAuthRoutes } from './server/routes/auth.js';
import { registerOAuthRoutes } from './server/routes/oauth.js';
import { registerPublishingRoutes } from './server/routes/publishing.js';
import { registerQueueRoutes } from './server/routes/queue.js';
import { registerWorkspaceRoutes } from './server/routes/workspace.js';

initDatabase();

// Express App & Security Headers
const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  // No other site may show the app inside a frame and trick people into clicking (clickjacking)
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
// One reverse proxy (nginx / LiteSpeed) sits in front of the app and appends the client IP.
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? 1));

// Express 4 ignores rejected promises, which would crash the process. Forward them to the error handler.
for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
  const register = app[method].bind(app);
  app[method] = (route, ...handlers) =>
    register(
      route,
      ...handlers.map((handler) => (req, res, next) => {
        try {
          Promise.resolve(handler(req, res, next)).catch(next);
        } catch (err) {
          next(err);
        }
      })
    );
}

app.use(
  express.json({
    limit: '12mb',
    verify: (req, _res, buf) => {
      // The raw body is needed to check Meta webhook signatures
      if (req.url.startsWith('/api/webhooks/')) req.rawBody = Buffer.from(buf);
    },
  })
);
app.use(express.urlencoded({ extended: false }));

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (
    origin &&
    (origin.startsWith('http://localhost') ||
      origin.startsWith('https://localhost') ||
      origin.startsWith('capacitor://') ||
      origin === 'https://social.novelallin.com' ||
      ALLOWED_ORIGINS.includes(origin))
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Cron-Secret,X-Workspace-Id');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Health Check
app.get('/api/health', async (_req, res) => {
  if (!isDbReady()) await initDatabase();
  res.json({
    ok: true,
    service: 'novel-social',
    database: isDbReady() ? 'mysql' : 'error',
    dbError: isDbReady() ? undefined : getDbError(),
    geminiEnabled: Boolean(process.env.GEMINI_API_KEY),
    emailEnabled: canSendEmail(),
    schedulerActive: process.env.ENABLE_BACKGROUND_SCHEDULER !== 'false',
    timestamp: new Date().toISOString(),
  });
});

// App Version & In-App Android Auto-Updater metadata
app.get('/api/app/version', (_req, res) => {
  const fallback = {
    version: '2.1.0',
    versionCode: 2,
    apkUrl: 'https://github.com/muhammednnnawar-ops/novel-social/releases/download/latest-apk/NovelSocial.apk',
    releaseNotesAr: 'تحديث جديد لتحسين الأداء والربط مع المنصات.',
    releaseNotesEn: 'New update with improved performance and channel connectors.',
    forceUpdate: false,
  };
  try {
    const versionFile = path.join(ROOT_DIR, 'app-version.json');
    if (fs.existsSync(versionFile)) {
      const parsed = JSON.parse(fs.readFileSync(versionFile, 'utf8'));
      return res.json({ ...fallback, ...parsed });
    }
  } catch (err) {
    console.error('Failed to read app-version.json:', err);
  }
  res.json(fallback);
});

// Feature Route Modules
registerAuthRoutes(app);
registerWorkspaceRoutes(app);
registerOAuthRoutes(app);
registerPublishingRoutes(app);
registerApprovalRoutes(app);
registerQueueRoutes(app);
registerAiRoutes(app);
registerAdminRoutes(app);

// Static Files & SPA
app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '7d' }));
app.use(express.static(DIST_DIR));
app.get('*', (_req, res) => {
  res.sendFile(path.join(DIST_DIR, 'index.html'));
});

// Last resort: answer with an error instead of crashing or leaking details
app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error('Unhandled request error:', err);
  res.status(status).json({ error: status === 500 ? 'Internal server error' : 'Invalid request' });
});

if (process.env.ENABLE_BACKGROUND_SCHEDULER !== 'false') {
  setInterval(() => {
    runDueScheduledPosts(null).catch((err) => console.error('Scheduler error:', err));
  }, 60_000);
  const renew = () => renewExpiredTokens().catch((err) => console.error('Token renewal error:', err));
  setTimeout(renew, Number(process.env.TOKEN_RENEWAL_DELAY_MS || 60_000));
  setInterval(renew, 30 * 60_000);
  const sync = () => syncMetrics().catch((err) => console.error('Metrics sync error:', err));
  setTimeout(sync, 5 * 60_000);
  setInterval(sync, 6 * 3600_000);
}

const PORT = Number(process.env.PORT || 8080);
const isPassenger = Boolean(process.env.PASSENGER_APP_ENV || process.env.LSNODE_SOCKET);
if (isPassenger) {
  app.listen(PORT, () => console.log(`Novel Social running under Passenger on port ${PORT}`));
} else {
  app.listen(PORT, '0.0.0.0', () => console.log(`Novel Social server running at http://localhost:${PORT}`));
}
