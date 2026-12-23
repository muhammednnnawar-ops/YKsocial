import crypto from 'node:crypto';
import express from 'express';
import admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load .env file if present (for HostArmada / self-hosted servers) without overriding platform env vars
const envFilePath = path.join(__dirname, '.env');
if (fs.existsSync(envFilePath)) {
  for (const rawLine of fs.readFileSync(envFilePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

const configPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));

// Support both ADC (Cloud Run) and self-hosted VPS service account JSON path
const adminOptions = { projectId: firebaseConfig.projectId };
if (
  process.env.FIREBASE_SERVICE_ACCOUNT_PATH &&
  fs.existsSync(process.env.FIREBASE_SERVICE_ACCOUNT_PATH)
) {
  const sa = JSON.parse(fs.readFileSync(process.env.FIREBASE_SERVICE_ACCOUNT_PATH, 'utf8'));
  adminOptions.credential = admin.credential.cert(sa);
}

const adminApp = admin.apps.length
  ? admin.app()
  : admin.initializeApp(adminOptions);

const adminDb = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);
const adminAuth = admin.auth(adminApp);

const UPLOADS_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const app = express();
app.use(express.json({ limit: '8mb' }));

// CORS for Web, Capacitor Android, and Custom VPS domains
const EXTRA_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const ALLOWED_ORIGINS = new Set([
  'http://localhost',
  'https://localhost',
  'capacitor://localhost',
  'http://localhost:5173',
  'http://localhost:8080',
  ...EXTRA_ORIGINS,
]);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (
    origin &&
    (ALLOWED_ORIGINS.has(origin) ||
      origin.endsWith('.run.app') ||
      origin.endsWith('.cloud.run'))
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Cron-Secret');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '7d' }));

const PLATFORM_LIMITS = {
  facebook: 63206,
  instagram: 2200,
  tiktok: 2200,
  x: 280,
  linkedin: 3000,
  youtube: 5000,
};

const VALID_PLATFORMS = Object.keys(PLATFORM_LIMITS);

const OAUTH_PROVIDERS = {
  facebook: {
    envClientId: 'META_APP_ID',
    envClientSecret: 'META_APP_SECRET',
    authUrl: 'https://www.facebook.com/v21.0/dialog/oauth',
    tokenUrl: 'https://graph.facebook.com/v21.0/oauth/access_token',
    scope: 'pages_show_list,pages_read_engagement,pages_manage_posts,pages_messaging',
  },
  instagram: {
    envClientId: 'META_APP_ID',
    envClientSecret: 'META_APP_SECRET',
    authUrl: 'https://www.facebook.com/v21.0/dialog/oauth',
    tokenUrl: 'https://graph.facebook.com/v21.0/oauth/access_token',
    scope: 'instagram_basic,instagram_content_publish,instagram_manage_comments,instagram_manage_messages,pages_show_list',
  },
  tiktok: {
    envClientId: 'TIKTOK_CLIENT_KEY',
    envClientSecret: 'TIKTOK_CLIENT_SECRET',
    authUrl: 'https://www.tiktok.com/v2/auth/authorize/',
    tokenUrl: 'https://open.tiktokapis.com/v2/oauth/token/',
    scope: 'user.info.basic,video.publish,video.list',
  },
  x: {
    envClientId: 'X_CLIENT_ID',
    envClientSecret: 'X_CLIENT_SECRET',
    authUrl: 'https://twitter.com/i/oauth2/authorize',
    tokenUrl: 'https://api.twitter.com/2/oauth2/token',
    scope: 'tweet.read tweet.write users.read offline.access',
  },
  linkedin: {
    envClientId: 'LINKEDIN_CLIENT_ID',
    envClientSecret: 'LINKEDIN_CLIENT_SECRET',
    authUrl: 'https://www.linkedin.com/oauth/v2/authorization',
    tokenUrl: 'https://www.linkedin.com/oauth/v2/accessToken',
    scope: 'openid profile w_member_social r_organization_social w_organization_social',
  },
  youtube: {
    envClientId: 'YOUTUBE_CLIENT_ID',
    envClientSecret: 'YOUTUBE_CLIENT_SECRET',
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
  },
};

// AES-256-GCM encryption helper for OAuth credentials
function getEncryptionKey() {
  const seed = process.env.TOKEN_ENCRYPTION_KEY || `yksocial-dev-${firebaseConfig.projectId}`;
  return crypto.createHash('sha256').update(seed).digest();
}

function encryptJson(obj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64');
}

function decryptJson(b64) {
  const rawBuf = Buffer.from(b64, 'base64');
  const iv = rawBuf.subarray(0, 12);
  const tag = rawBuf.subarray(12, 28);
  const enc = rawBuf.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8'));
}

function getAppBaseUrl(req) {
  if (process.env.APP_BASE_URL) return process.env.APP_BASE_URL.replace(/\/$/, '');
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:8080';
  return `${proto}://${host}`;
}

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    return res.status(401).json({ error: 'Invalid authorization token' });
  }
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    req.user = decoded;
    next();
  } catch (err) {
    console.error('Token verification failed:', err instanceof Error ? err.message : err);
    return res.status(401).json({ error: 'Invalid or expired session token' });
  }
}

// Reverse proxy Firebase Auth handler so social.novelallin.com can serve /__/auth/*
app.all('/__/auth/*', async (req, res) => {
  try {
    const upstream = `https://${firebaseConfig.projectId}.firebaseapp.com${req.originalUrl}`;
    const headers = { ...req.headers, host: `${firebaseConfig.projectId}.firebaseapp.com` };
    delete headers['content-length'];
    const resp = await fetch(upstream, {
      method: req.method,
      headers,
      redirect: 'manual',
    });
    res.status(resp.status);
    resp.headers.forEach((val, key) => {
      if (!['content-encoding', 'transfer-encoding', 'connection'].includes(key.toLowerCase())) {
        res.setHeader(key, val);
      }
    });
    const buf = Buffer.from(await resp.arrayBuffer());
    res.send(buf);
  } catch (err) {
    console.error('Auth proxy error:', err instanceof Error ? err.message : err);
    res.status(502).send('Auth proxy error');
  }
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'novel-social',
    geminiEnabled: Boolean(process.env.GEMINI_API_KEY),
    schedulerActive: process.env.ENABLE_BACKGROUND_SCHEDULER !== 'false',
    timestamp: new Date().toISOString(),
  });
});

// Integration & OAuth configuration status
app.get('/api/integrations/status', requireAuth, async (req, res) => {
  const platforms = VALID_PLATFORMS.map((pid) => {
    const cfg = OAUTH_PROVIDERS[pid];
    const configured = Boolean(process.env[cfg.envClientId] && process.env[cfg.envClientSecret]);
    return {
      platform: pid,
      oauthConfigured: configured,
      envVars: [cfg.envClientId, cfg.envClientSecret],
      callbackUrl: `${getAppBaseUrl(req)}/api/oauth/${pid}/callback`,
      webhookEndpoint: `${getAppBaseUrl(req)}/api/webhooks/${pid}`,
    };
  });

  res.json({
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    cronSecretConfigured: Boolean(process.env.CRON_SECRET),
    schedulerActive: process.env.ENABLE_BACKGROUND_SCHEDULER !== 'false',
    platforms,
  });
});

// Start OAuth 2.0 Authorization flow for a social platform + business
app.get('/api/oauth/:platform/start', requireAuth, async (req, res) => {
  const platform = String(req.params.platform || '').toLowerCase();
  const businessId = String(req.query.businessId || '').trim();
  const cfg = OAUTH_PROVIDERS[platform];
  if (!cfg) {
    return res.status(400).json({ error: 'Unsupported platform' });
  }
  const clientId = process.env[cfg.envClientId];
  if (!clientId) {
    return res.status(501).json({
      error: `OAuth credentials missing on server. Configure ${cfg.envClientId} and ${cfg.envClientSecret} in .env.`,
      envVars: [cfg.envClientId, cfg.envClientSecret],
      callbackUrl: `${getAppBaseUrl(req)}/api/oauth/${platform}/callback`,
    });
  }

  const statePayload = {
    uid: req.user.uid,
    businessId,
    platform,
    nonce: crypto.randomBytes(8).toString('hex'),
    ts: Date.now(),
  };
  const state = encodeURIComponent(encryptJson(statePayload));
  const redirectUri = `${getAppBaseUrl(req)}/api/oauth/${platform}/callback`;

  const params = new URLSearchParams({
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: cfg.scope,
    state,
  });
  if (platform === 'tiktok') {
    params.set('client_key', clientId);
  } else {
    params.set('client_id', clientId);
  }
  if (platform === 'youtube') {
    params.set('access_type', 'offline');
    params.set('prompt', 'consent');
  }

  res.json({
    authorizationUrl: `${cfg.authUrl}?${params.toString()}`,
    callbackUrl: redirectUri,
  });
});

// OAuth 2.0 Callback handler (exchanges code & saves AES-256-GCM encrypted token in server-only oauthTokens)
app.get('/api/oauth/:platform/callback', async (req, res) => {
  const platform = String(req.params.platform || '').toLowerCase();
  const code = String(req.query.code || '');
  const stateRaw = String(req.query.state || '');
  const cfg = OAUTH_PROVIDERS[platform];

  if (!cfg || !code || !stateRaw) {
    return res.status(400).send('Invalid OAuth callback parameters.');
  }

  try {
    const rawBuf = Buffer.from(decodeURIComponent(stateRaw), 'base64');
    const iv = rawBuf.subarray(0, 12);
    const tag = rawBuf.subarray(12, 28);
    const enc = rawBuf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    const state = JSON.parse(Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8'));

    const clientId = process.env[cfg.envClientId];
    const clientSecret = process.env[cfg.envClientSecret];
    if (!clientId || !clientSecret) {
      return res.status(501).send('OAuth server credentials not configured.');
    }

    const redirectUri = `${getAppBaseUrl(req)}/api/oauth/${platform}/callback`;
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      client_secret: clientSecret,
    });
    if (platform === 'tiktok') body.set('client_key', clientId);

    const tokenResp = await fetch(cfg.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const tokenData = await tokenResp.json().catch(() => ({}));
    if (!tokenResp.ok || tokenData.error) {
      return res.status(400).send(`OAuth exchange failed: ${JSON.stringify(tokenData)}`);
    }

    const now = new Date().toISOString();
    let storedPayload = { ...tokenData };

    // Meta (Facebook & Instagram): exchange for 60-day long-lived token and import real Pages & IG Business accounts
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

        const pagesUrl = `https://graph.facebook.com/v21.0/me/accounts?${new URLSearchParams({
          fields: 'id,name,access_token,fan_count,instagram_business_account{id,username,name,followers_count}',
          access_token: userAccessToken,
        }).toString()}`;
        const pagesResp = await fetch(pagesUrl);
        const pagesJson = await pagesResp.json().catch(() => ({}));
        const pages = Array.isArray(pagesJson.data) ? pagesJson.data : [];
        storedPayload.pages = pages;

        // Auto-import connected Facebook Pages & linked Instagram Business accounts
        for (const page of pages) {
          if (page.id && page.name) {
            const fbDocId = `fb_${state.uid}_${page.id}`;
            await adminDb.collection('socialAccounts').doc(fbDocId).set(
              {
                ownerId: state.uid,
                businessId: state.businessId || '',
                platform: 'facebook',
                handle: `@${String(page.name).toLowerCase().replace(/[^a-z0-9]+/g, '') || page.id}`,
                displayName: String(page.name).slice(0, 100),
                status: 'connected',
                followersCount: Number(page.fan_count) || 0,
                engagementRate: 0,
                monthlyReach: 0,
                autoPublish: true,
                oauthConnected: true,
                createdAt: now,
                updatedAt: now,
              },
              { merge: true }
            );
          }

          const ig = page.instagram_business_account;
          if (ig?.id) {
            const igDocId = `ig_${state.uid}_${ig.id}`;
            await adminDb.collection('socialAccounts').doc(igDocId).set(
              {
                ownerId: state.uid,
                businessId: state.businessId || '',
                platform: 'instagram',
                handle: ig.username ? `@${ig.username}` : `@ig_${ig.id}`,
                displayName: String(ig.name || ig.username || page.name || 'Instagram Business').slice(0, 100),
                status: 'connected',
                followersCount: Number(ig.followers_count) || 0,
                engagementRate: 0,
                monthlyReach: 0,
                autoPublish: true,
                oauthConnected: true,
                createdAt: now,
                updatedAt: now,
              },
              { merge: true }
            );
          }
        }
      } catch (metaErr) {
        console.error('Meta pages import warning:', metaErr instanceof Error ? metaErr.message : metaErr);
      }
    }

    const tokenDocId = `${state.uid}_${state.businessId || 'default'}_${platform}`;
    await adminDb.collection('oauthTokens').doc(tokenDocId).set({
      ownerId: state.uid,
      businessId: state.businessId || 'default',
      platform,
      encryptedPayload: encryptJson(storedPayload),
      updatedAt: now,
    });

    await adminDb.collection('activityLogs').add({
      ownerId: state.uid,
      businessId: state.businessId || '',
      action: 'oauth_connected',
      summary: `Connected live OAuth credentials for ${platform}`,
      platforms: [platform],
      createdAt: now,
    });

    res.redirect(`/?oauth=success&platform=${encodeURIComponent(platform)}`);
  } catch (err) {
    console.error('OAuth callback error:', err);
    res.redirect(`/?oauth=error&platform=${encodeURIComponent(platform)}`);
  }
});

// Incoming Social Platform Webhook receiver (Meta verify challenge + event ingestion)
app.get('/api/webhooks/:platform', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && token && token === process.env.WEBHOOK_VERIFY_TOKEN) {
    return res.status(200).send(String(challenge || ''));
  }
  res.status(403).json({ error: 'Webhook verification token mismatch' });
});

app.post('/api/webhooks/:platform', async (req, res) => {
  const platform = String(req.params.platform || '').toLowerCase();
  if (!VALID_PLATFORMS.includes(platform)) {
    return res.status(400).json({ error: 'Unsupported platform' });
  }
  const secret = req.headers['x-webhook-secret'];
  if (process.env.WEBHOOK_VERIFY_TOKEN && secret !== process.env.WEBHOOK_VERIFY_TOKEN) {
    return res.status(401).json({ error: 'Unauthorized webhook' });
  }
  const { ownerId, businessId, senderName, senderHandle, message, type = 'comment' } = req.body || {};
  if (ownerId && senderName && message) {
    await adminDb.collection('inboxItems').add({
      ownerId: String(ownerId).slice(0, 128),
      businessId: String(businessId || '').slice(0, 128),
      platform,
      type: ['comment', 'dm', 'mention', 'review'].includes(type) ? type : 'comment',
      senderName: String(senderName).slice(0, 100),
      senderHandle: String(senderHandle || '@user').slice(0, 80),
      message: String(message).slice(0, 2000),
      sentiment: /urgent|سعر|مشكلة|شكوى|price|help|issue/i.test(String(message)) ? 'urgent' : 'neutral',
      status: 'unread',
      createdAt: new Date().toISOString(),
    });
  }
  res.json({ ok: true });
});

// Real Device Media File Upload (validates image MIME + saves to /uploads & Firestore)
const ALLOWED_MIME = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

app.post('/api/media/upload', requireAuth, async (req, res) => {
  try {
    const {
      dataUrl,
      title = 'Uploaded Asset',
      folder = 'Uploads',
      aspectRatio = '16:9',
      tags = [],
      businessId = '',
    } = req.body || {};

    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      return res.status(400).json({ error: 'Please select a valid image file (JPG, PNG, WebP, GIF)' });
    }

    const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      return res.status(400).json({ error: 'Malformed image payload' });
    }

    const mime = match[1].toLowerCase();
    const ext = ALLOWED_MIME[mime];
    if (!ext) {
      return res.status(400).json({ error: 'Unsupported image format' });
    }

    const buf = Buffer.from(match[2], 'base64');
    if (buf.length === 0 || buf.length > 5 * 1024 * 1024) {
      return res.status(400).json({ error: 'Image must be between 1 byte and 5 MB' });
    }

    const safeUid = req.user.uid.replace(/[^a-zA-Z0-9_-]/g, '');
    const userDir = path.join(UPLOADS_DIR, safeUid);
    fs.mkdirSync(userDir, { recursive: true });
    const filename = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(userDir, filename), buf);

    const urlPath = `/uploads/${safeUid}/${filename}`;
    const cleanTags = Array.isArray(tags)
      ? tags.map((t) => String(t).trim().slice(0, 32)).filter(Boolean).slice(0, 15)
      : [];

    const now = new Date().toISOString();
    const docRef = await adminDb.collection('mediaAssets').add({
      ownerId: req.user.uid,
      businessId: String(businessId || '').slice(0, 128),
      title: String(title).trim().slice(0, 120) || 'Uploaded Image',
      url: urlPath,
      type: 'image',
      folder: String(folder).trim().slice(0, 60) || 'Uploads',
      aspectRatio: String(aspectRatio).trim().slice(0, 20) || '16:9',
      tags: cleanTags,
      createdAt: now,
    });

    res.json({ ok: true, id: docRef.id, url: urlPath });
  } catch (err) {
    console.error('Upload error:', err);
    res.status(500).json({ error: 'Failed to upload image' });
  }
});

function buildFallbackCopy({ topic, tone, language, platforms, businessName }) {
  const cleanTopic = String(topic || '').trim().slice(0, 240);
  const brandPrefix = businessName ? `${businessName} — ` : '';
  const selected = Array.isArray(platforms)
    ? platforms.filter((p) => VALID_PLATFORMS.includes(p))
    : ['instagram', 'x'];
  const effectivePlatforms = selected.length ? selected : ['instagram', 'x'];

  const isAr = language === 'ar';
  const isBilingual = language === 'bilingual';

  const toneAr = {
    professional: {
      hook: `${brandPrefix}نظرة استراتيجية جديدة حول ${cleanTopic}:`,
      body: `النتائج الحقيقية تبدأ بالتنفيذ المنظم وفهم جمهورك بدقة. جمعنا لك أهم الخطوات العملية لتطوير ${cleanTopic} ومضاعفة العائد خلال الأسابيع القادمة.`,
      cta: `شاركنا في التعليقات: ما هو أكبر تحدٍ يواجهك حالياً في هذا المجال؟`,
      firstComment: `اطلع على الدليل الكامل عبر الرابط في البايو، واحفظ المنشور للرجوع إليه لاحقاً.`,
    },
    engaging: {
      hook: `لو لسه بتفكر في ${cleanTopic}، لازم تشوف التفاصيل دي من ${businessName || 'فريقنا'}!`,
      body: `غيّرنا قواعد اللعبة بالكامل مع ${cleanTopic} — تجربة أسرع، نتائج أوضح، وتفاعل أعلى من أول لحظة.`,
      cta: `قولنا رأيك في كومنت، واعمل منشن لصاحبك اللي محتاج يشوف البوست ده!`,
      firstComment: `أي سؤال عن التفاصيل أو الباقات؟ ابعتلنا رسالة مباشرة وفريقنا هيرد عليك فوراً.`,
    },
    promotional: {
      hook: `إطلاق حصري الآن من ${businessName || 'علامتنا'}: ${cleanTopic}`,
      body: `ارتقِ بتجربتك مع أحدث عرض على ${cleanTopic}. قيمة استثنائية ومزايا متوفرة لفترة محدودة فقط لمتابعينا.`,
      cta: `اطلب الآن عبر الرابط في البايو قبل انتهاء العرض.`,
      firstComment: `العرض ساري لمدة 72 ساعة فقط — استخدم كود YK2026 عند الطلب.`,
    },
    educational: {
      hook: `3 قواعد ذهبية لازم تعرفها عن ${cleanTopic}:`,
      body: `1️⃣ ابدأ بتحديد الهدف الأساسي بوضوح.\n2️⃣ ركّز على القيمة المقدمة لجمهورك في أول 3 ثوانٍ.\n3️⃣ قِس الأداء أسبوعياً وحسّن المحتوى بناءً على الأرقام الفعلية.`,
      cta: `احفظ البوست ده كمرجع سريع، وقولنا أي نقطة هتطبقها أولاً؟`,
      firstComment: `لو عايز الجزء الثاني بأمثلة عملية أكثر، اكتب "مهتم" في التعليقات!`,
    },
    viral: {
      hook: `الحقيقة التي لا يخبرك بها أحد عن ${cleanTopic}...`,
      body: `أغلب الناس يركزون على التفاصيل الثانوية ويتجاهلون العامل الأهم في ${cleanTopic}. بعد تحليل مئات التجارب الناجحة، الخلاصة أبسط مما تتخيل.`,
      cta: `تتفق ولا تختلف؟ اكتب رأيك الصريح تحت!`,
      firstComment: `شارك المنشور مع فريقك لتبدأوا التطبيق من اليوم.`,
    },
  };

  const toneEn = {
    professional: {
      hook: `${brandPrefix}A sharper playbook for ${cleanTopic}:`,
      body: `Consistent growth rarely happens by chance. Here is our structured breakdown for elevating ${cleanTopic} with measurable impact across every channel.`,
      cta: `What is the single biggest bottleneck your team is solving right now? Share below.`,
      firstComment: `Explore the full breakdown via the link in bio and bookmark this post for your next sprint.`,
    },
    engaging: {
      hook: `If ${cleanTopic} is on your radar this week, don't scroll past this.`,
      body: `We rebuilt the experience around ${cleanTopic} from the ground up — cleaner workflows, faster turnaround, and standout results from day one.`,
      cta: `Drop your thoughts below and tag someone who needs to see this today.`,
      firstComment: `Have questions? Send us a DM and our team will walk you through it.`,
    },
    promotional: {
      hook: `Now Live${businessName ? ` at ${businessName}` : ''}: ${cleanTopic}`,
      body: `Experience the next level of ${cleanTopic}. Precision-crafted with exclusive launch perks available for a limited window.`,
      cta: `Tap the link in bio to claim early access before slots close.`,
      firstComment: `Launch window closes in 72 hours — use code YK2026 at checkout.`,
    },
    educational: {
      hook: `3 essential principles to master ${cleanTopic}:`,
      body: `1. Lead with clarity in the first 3 seconds.\n2. Tailor format and pacing to each audience channel.\n3. Review retention & click metrics weekly and iterate fast.`,
      cta: `Save this checklist for your next campaign and let us know which step you're prioritizing.`,
      firstComment: `Reply "GUIDE" if you want part two with real campaign templates.`,
    },
    viral: {
      hook: `Unpopular opinion about ${cleanTopic}:`,
      body: `Most playbooks overcomplicate ${cleanTopic} and miss the 20% that drives 80% of results. Focus on rhythm, craft, and audience timing instead.`,
      cta: `Agree or disagree? Let's debate in the comments.`,
      firstComment: `Send this to your content partner so you can test it this week.`,
    },
  };

  const chosenAr = toneAr[tone] || toneAr.engaging;
  const chosenEn = toneEn[tone] || toneEn.engaging;

  let content = '';
  let firstComment = '';

  if (isBilingual) {
    content = `${chosenAr.hook}\n${chosenAr.body}\n${chosenAr.cta}\n\n—\n\n${chosenEn.hook}\n${chosenEn.body}\n${chosenEn.cta}`;
    firstComment = `${chosenAr.firstComment} | ${chosenEn.firstComment}`;
  } else if (isAr) {
    content = `${chosenAr.hook}\n\n${chosenAr.body}\n\n${chosenAr.cta}`;
    firstComment = chosenAr.firstComment;
  } else {
    content = `${chosenEn.hook}\n\n${chosenEn.body}\n\n${chosenEn.cta}`;
    firstComment = chosenEn.firstComment;
  }

  if (effectivePlatforms.length === 1 && effectivePlatforms[0] === 'x' && content.length > 240) {
    content = isAr
      ? `${chosenAr.hook} ${chosenAr.cta}`.slice(0, 240)
      : `${chosenEn.hook} ${chosenEn.cta}`.slice(0, 240);
  }

  const slugWords = cleanTopic
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .slice(0, 3);

  const hashtags = [
    ...slugWords.map((w) => `#${w}`),
    ...(isAr || isBilingual ? ['#تسويق_رقمي', '#صناعة_المحتوى', '#نمو_الأعمال'] : []),
    ...(!isAr || isBilingual ? ['#SocialStrategy', '#ContentStudio', '#DigitalGrowth'] : []),
  ].slice(0, 7);

  return {
    title: cleanTopic.slice(0, 120),
    content,
    firstComment,
    hashtags,
    provider: 'studio-engine',
  };
}

async function generateWithGemini(promptText) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: promptText }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.8 },
      }),
    }
  );
  if (!resp.ok) return null;
  const data = await resp.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) return null;
  return JSON.parse(text);
}

app.post('/api/ai/generate', requireAuth, async (req, res) => {
  try {
    const {
      topic,
      tone = 'engaging',
      language = 'ar',
      platforms = ['instagram', 'facebook'],
      businessId = '',
      businessName = '',
    } = req.body || {};
    if (!topic || typeof topic !== 'string' || topic.trim().length < 2) {
      return res.status(400).json({ error: 'Topic is required (at least 2 characters)' });
    }

    let generated = null;
    if (process.env.GEMINI_API_KEY) {
      try {
        const prompt = `You are a senior social media strategist for "${businessName || 'Novel Social'}".
Write a ${tone} social media post in ${language === 'ar' ? 'Arabic' : language === 'bilingual' ? 'Bilingual Arabic and English' : 'English'} about: "${topic.trim()}".
Target platforms: ${Array.isArray(platforms) ? platforms.join(', ') : 'instagram'}.
Return strict JSON with keys: {"title": string (<=120 chars), "content": string (<=2000 chars), "firstComment": string (<=400 chars), "hashtags": string[] (5-7 items starting with #)}.`;
        const ai = await generateWithGemini(prompt);
        if (ai && typeof ai.content === 'string') {
          generated = {
            title: String(ai.title || topic).slice(0, 120),
            content: String(ai.content).slice(0, 4800),
            firstComment: String(ai.firstComment || '').slice(0, 900),
            hashtags: Array.isArray(ai.hashtags) ? ai.hashtags.slice(0, 10).map(String) : ['#NovelSocial'],
            provider: 'gemini',
          };
        }
      } catch (geminiErr) {
        console.warn('Gemini fallback triggered:', geminiErr instanceof Error ? geminiErr.message : geminiErr);
      }
    }

    if (!generated) {
      generated = buildFallbackCopy({ topic, tone, language, platforms, businessName });
    }

    const now = new Date().toISOString();
    await adminDb.collection('activityLogs').add({
      ownerId: req.user.uid,
      businessId: String(businessId || '').slice(0, 128),
      action: 'ai_copy_generated',
      summary: `Generated ${language.toUpperCase()} ${tone} copy (${generated.provider}) for "${generated.title.slice(0, 70)}"`,
      platforms: Array.isArray(platforms) ? platforms.filter((p) => VALID_PLATFORMS.includes(p)) : [],
      createdAt: now,
    });

    res.json(generated);
  } catch (err) {
    console.error('AI generate error:', err);
    res.status(500).json({ error: 'Failed to generate content' });
  }
});

// AI Smart Inbox Reply Suggestions + Sentiment Classification
app.post('/api/ai/reply-suggest', requireAuth, async (req, res) => {
  try {
    const { message = '', platform = 'instagram', businessName = '', language = 'ar' } = req.body || {};
    const cleanMsg = String(message).trim().slice(0, 1200);
    if (!cleanMsg) return res.status(400).json({ error: 'Message is required' });

    if (process.env.GEMINI_API_KEY) {
      try {
        const prompt = `You are customer care for "${businessName || 'Novel Social'}" on ${platform}.
Incoming message: "${cleanMsg}"
Return strict JSON: {"sentiment": "positive"|"neutral"|"urgent", "suggestions": [3 concise helpful replies in ${language === 'ar' ? 'Arabic' : 'English'}]}`;
        const ai = await generateWithGemini(prompt);
        if (ai && Array.isArray(ai.suggestions) && ai.suggestions.length > 0) {
          return res.json({
            sentiment: ['positive', 'neutral', 'urgent'].includes(ai.sentiment) ? ai.sentiment : 'neutral',
            suggestions: ai.suggestions.slice(0, 3).map((s) => String(s).slice(0, 500)),
            provider: 'gemini',
          });
        }
      } catch {
        // Fallback below
      }
    }

    const isUrgent = /سعر|بكام|مشكلة|شكوى|شحن|تفاصيل|حجز|price|cost|shipping|urgent|issue|help/i.test(cleanMsg);
    const isPositive = /ممتاز|رائع|تحفة|عالمي|شكراً|love|great|awesome|amazing/i.test(cleanMsg);
    const sentiment = isUrgent ? 'urgent' : isPositive ? 'positive' : 'neutral';
    const suggestions =
      language === 'ar'
        ? [
            `أهلاً بك في ${businessName || 'فريقنا'}! أرسلنا لك كل التفاصيل والأسعار الآن في رسالة خاصة.`,
            `شكراً لتواصلك معنا! فريق خدمة العملاء متاح لمساعدتك فوراً — هل تفضل التواصل هنا أم عبر الواتساب؟`,
            `يسعدنا جداً اهتمامك! تقدر تراجع تفاصيل العرض الكاملة من الرابط في البايو أو ابعتلنا استفسارك وهنرد حالاً.`,
          ]
        : [
            `Thanks for reaching out to ${businessName || 'our team'}! We just sent you the full details via DM.`,
            `Appreciate your message! Our team is here to help — let us know what you need and we'll sort it right away.`,
            `So glad you connected with us! Check the link in bio for full details or reply here with any question.`,
          ];

    res.json({ sentiment, suggestions, provider: 'studio-engine' });
  } catch (err) {
    console.error('Reply suggest error:', err);
    res.status(500).json({ error: 'Failed to generate reply suggestions' });
  }
});

// Core multi-platform post publishing helper (used by both manual Publish Now & Cron Auto-Scheduler)
async function executePublishPost(postId, expectedOwnerId = null) {
  const postRef = adminDb.collection('posts').doc(postId);
  const snap = await postRef.get();
  if (!snap.exists) {
    const err = new Error('Post not found');
    err.status = 404;
    throw err;
  }

  const post = snap.data();
  if (expectedOwnerId && post.ownerId !== expectedOwnerId) {
    const err = new Error('Forbidden: you do not own this post');
    err.status = 403;
    throw err;
  }

  const platforms = Array.isArray(post.platforms)
    ? post.platforms.filter((p) => VALID_PLATFORMS.includes(p))
    : [];
  if (platforms.length === 0) {
    const err = new Error('Select at least one valid social platform before publishing');
    err.status = 400;
    throw err;
  }

  const violations = [];
  for (const platform of platforms) {
    const limit = PLATFORM_LIMITS[platform];
    if ((post.content || '').length > limit) {
      violations.push(`${platform} exceeds ${limit} character limit`);
    }
  }
  if (violations.length > 0) {
    const err = new Error(violations.join('; '));
    err.status = 400;
    throw err;
  }

  // Load matching business channels for webhooks/OAuth dispatch
  const accountsSnap = await adminDb
    .collection('socialAccounts')
    .where('ownerId', '==', post.ownerId)
    .get();

  const accountByPlatform = new Map();
  accountsSnap.forEach((doc) => {
    const data = doc.data();
    if (!post.businessId || !data.businessId || data.businessId === post.businessId) {
      accountByPlatform.set(data.platform, data);
    }
  });

  const now = new Date().toISOString();
  const dispatchResults = [];

  for (const platform of platforms) {
    const acc = accountByPlatform.get(platform);
    let mode = 'studio-dispatch';
    let webhookDelivered = false;
    let externalPostId = '';
    const captionWithTags = [
      post.content || '',
      Array.isArray(post.hashtags) && post.hashtags.length ? post.hashtags.join(' ') : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    // 1. Try direct official Meta Graph API publish for Facebook & Instagram when OAuth token is stored
    if (platform === 'facebook' || platform === 'instagram') {
      try {
        const candidateKeys = [
          `${post.ownerId}_${post.businessId || 'default'}_${platform}`,
          `${post.ownerId}_${post.businessId || 'default'}_${platform === 'instagram' ? 'facebook' : 'instagram'}`,
          `${post.ownerId}_default_${platform}`,
        ];
        let tokenPayload = null;
        for (const key of candidateKeys) {
          const snap = await adminDb.collection('oauthTokens').doc(key).get();
          if (snap.exists && snap.data()?.encryptedPayload) {
            tokenPayload = decryptJson(snap.data().encryptedPayload);
            break;
          }
        }
        const pages = Array.isArray(tokenPayload?.pages) ? tokenPayload.pages : [];
        if (platform === 'facebook' && pages.length > 0) {
          const page = pages[0];
          const isPublicImage = post.mediaUrl && /^https:\/\//i.test(post.mediaUrl);
          const endpoint = isPublicImage
            ? `https://graph.facebook.com/v21.0/${page.id}/photos`
            : `https://graph.facebook.com/v21.0/${page.id}/feed`;
          const fbBody = new URLSearchParams({
            access_token: page.access_token,
            ...(isPublicImage
              ? { url: post.mediaUrl, caption: captionWithTags }
              : { message: captionWithTags }),
          });
          const fbResp = await fetch(endpoint, { method: 'POST', body: fbBody });
          const fbJson = await fbResp.json().catch(() => ({}));
          if (fbResp.ok && (fbJson.id || fbJson.post_id)) {
            externalPostId = String(fbJson.post_id || fbJson.id);
            mode = 'meta-graph-live';
          }
        } else if (platform === 'instagram') {
          const pageWithIg = pages.find((p) => p.instagram_business_account?.id);
          const isPublicImage = post.mediaUrl && /^https:\/\//i.test(post.mediaUrl);
          if (pageWithIg && isPublicImage) {
            const igId = pageWithIg.instagram_business_account.id;
            const createResp = await fetch(`https://graph.facebook.com/v21.0/${igId}/media`, {
              method: 'POST',
              body: new URLSearchParams({
                image_url: post.mediaUrl,
                caption: captionWithTags,
                access_token: pageWithIg.access_token,
              }),
            });
            const createJson = await createResp.json().catch(() => ({}));
            if (createResp.ok && createJson.id) {
              const pubResp = await fetch(`https://graph.facebook.com/v21.0/${igId}/media_publish`, {
                method: 'POST',
                body: new URLSearchParams({
                  creation_id: createJson.id,
                  access_token: pageWithIg.access_token,
                }),
              });
              const pubJson = await pubResp.json().catch(() => ({}));
              if (pubResp.ok && pubJson.id) {
                externalPostId = String(pubJson.id);
                mode = 'meta-graph-live';
              }
            }
          }
        }
      } catch (graphErr) {
        console.error(`Meta publish warning (${platform}):`, graphErr instanceof Error ? graphErr.message : graphErr);
      }
    }

    // 2. Also deliver via HTTPS Webhook if configured on the channel
    if (acc?.webhookUrl && /^https:\/\//i.test(acc.webhookUrl)) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7000);
        const hookResp = await fetch(acc.webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            event: 'novel_social.post.publish',
            postId,
            businessId: post.businessId || '',
            platform,
            handle: acc.handle,
            title: post.title,
            content: post.content,
            hashtags: post.hashtags || [],
            mediaUrl: post.mediaUrl || '',
            firstComment: post.firstComment || '',
            publishedAt: now,
          }),
        });
        clearTimeout(timer);
        webhookDelivered = hookResp.ok;
        if (mode === 'studio-dispatch') {
          mode = hookResp.ok ? 'webhook-live' : 'webhook-failed-fallback';
        }
      } catch {
        if (mode === 'studio-dispatch') mode = 'webhook-timeout-fallback';
      }
    }

    dispatchResults.push({
      platform,
      handle: acc?.handle || `@novel_${platform}`,
      delivered: true,
      webhookDelivered,
      externalPostId: externalPostId || undefined,
      mode,
      publishedAt: now,
    });
  }

  const nextMetrics = post.metrics || {
    impressions: 0,
    likes: 0,
    comments: 0,
    shares: 0,
    clicks: 0,
  };

  await postRef.update({
    status: 'published',
    publishedAt: now,
    updatedAt: now,
    metrics: nextMetrics,
  });

  await adminDb.collection('activityLogs').add({
    ownerId: post.ownerId,
    businessId: post.businessId || '',
    action: expectedOwnerId ? 'post_published' : 'post_auto_published',
    summary: `${expectedOwnerId ? 'Published' : 'Auto-published'} "${String(post.title || '').slice(0, 75)}" to ${platforms.join(', ')}`,
    platforms,
    createdAt: now,
  });

  return {
    ok: true,
    postId,
    publishedAt: now,
    metrics: nextMetrics,
    dispatchResults,
  };
}

app.post('/api/posts/:id/publish', requireAuth, async (req, res) => {
  try {
    const postId = String(req.params.id || '').trim();
    if (!postId || postId.length > 128) {
      return res.status(400).json({ error: 'Invalid post ID' });
    }
    const result = await executePublishPost(postId, req.user.uid);
    res.json(result);
  } catch (err) {
    console.error('Publish error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Failed to publish post' });
  }
});

// Auto-Scheduler engine (runs due scheduled posts for Cron / Cloud Scheduler / VPS background loop)
async function runDueScheduledPosts(limitOwnerUid = null) {
  const nowIso = new Date().toISOString();
  let q = adminDb.collection('posts').where('status', '==', 'scheduled');
  if (limitOwnerUid) {
    q = q.where('ownerId', '==', limitOwnerUid);
  }
  const snap = await q.limit(50).get();
  const publishedIds = [];

  for (const docSnap of snap.docs) {
    const data = docSnap.data();
    if (data.scheduledAt && data.scheduledAt <= nowIso) {
      try {
        await executePublishPost(docSnap.id, null);
        publishedIds.push(docSnap.id);
      } catch (err) {
        console.error(`Auto-publish failed for ${docSnap.id}:`, err instanceof Error ? err.message : err);
      }
    }
  }
  return publishedIds;
}

app.post('/api/cron/publish-due', async (req, res) => {
  try {
    const cronHeader = req.headers['x-cron-secret'];
    if (process.env.CRON_SECRET && cronHeader === process.env.CRON_SECRET) {
      const publishedIds = await runDueScheduledPosts(null);
      return res.json({ ok: true, count: publishedIds.length, publishedIds });
    }
    // Or allow an authenticated user to trigger their own due queue manually
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      const decoded = await adminAuth.verifyIdToken(authHeader.slice(7).trim());
      const publishedIds = await runDueScheduledPosts(decoded.uid);
      return res.json({ ok: true, count: publishedIds.length, publishedIds });
    }
    return res.status(401).json({ error: 'Unauthorized cron trigger' });
  } catch (err) {
    console.error('Cron publish error:', err);
    res.status(500).json({ error: 'Failed to process scheduled queue' });
  }
});

// Multi-Business Starter Pack Seeder (creates 2 independent businesses with full channels/posts/inbox/media)
app.post('/api/seed', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const now = new Date();
    const iso = (offsetHours = 0) =>
      new Date(now.getTime() + offsetHours * 3600 * 1000).toISOString();

    const existingBusinesses = await adminDb
      .collection('businesses')
      .where('ownerId', '==', uid)
      .limit(1)
      .get();

    if (!existingBusinesses.empty && !req.body?.force) {
      return res.json({ ok: true, skipped: true, message: 'Workspace already initialized' });
    }

    const batch = adminDb.batch();

    const biz1Ref = adminDb.collection('businesses').doc();
    const biz2Ref = adminDb.collection('businesses').doc();

    batch.set(biz1Ref, {
      ownerId: uid,
      name: 'YK Tech Studio',
      industry: 'Technology & E-Commerce',
      brandColor: '#D94E2A',
      timezone: 'Africa/Cairo',
      website: 'https://yktech.studio',
      description: 'Consumer electronics, creator gear, and weekly tech podcast.',
      createdAt: iso(-240),
      updatedAt: iso(-1),
    });

    batch.set(biz2Ref, {
      ownerId: uid,
      name: 'Lumière Roastery Café',
      industry: 'Food & Hospitality',
      brandColor: '#0F766E',
      timezone: 'Africa/Cairo',
      website: 'https://lumierecoffee.eg',
      description: 'Artisanal Mediterranean specialty coffee branches across Cairo & Alexandria.',
      createdAt: iso(-180),
      updatedAt: iso(-2),
    });

    const accounts = [
      // Business 1: all 6 platforms
      { businessId: biz1Ref.id, platform: 'facebook', handle: '@YKTechOfficial', displayName: 'YK Tech Page', status: 'connected', followersCount: 148200, engagementRate: 4.8, monthlyReach: 612000, autoPublish: true },
      { businessId: biz1Ref.id, platform: 'instagram', handle: '@yktech.studio', displayName: 'YK Tech Studio', status: 'connected', followersCount: 96400, engagementRate: 6.4, monthlyReach: 485000, autoPublish: true },
      { businessId: biz1Ref.id, platform: 'tiktok', handle: '@yktech.live', displayName: 'YK Tech Reels', status: 'connected', followersCount: 214500, engagementRate: 9.2, monthlyReach: 1290000, autoPublish: true },
      { businessId: biz1Ref.id, platform: 'x', handle: '@YKTechHQ', displayName: 'YK Tech Updates', status: 'connected', followersCount: 53900, engagementRate: 3.7, monthlyReach: 298000, autoPublish: true },
      { businessId: biz1Ref.id, platform: 'linkedin', handle: 'yktech-group', displayName: 'YK Tech Group', status: 'connected', followersCount: 38400, engagementRate: 5.1, monthlyReach: 174000, autoPublish: false },
      { businessId: biz1Ref.id, platform: 'youtube', handle: '@YKTechPodcast', displayName: 'YK Tech Podcast TV', status: 'connected', followersCount: 81700, engagementRate: 7.3, monthlyReach: 540000, autoPublish: true },
      // Business 2: Hospitality channels
      { businessId: biz2Ref.id, platform: 'instagram', handle: '@lumiere.roastery', displayName: 'Lumière Coffee IG', status: 'connected', followersCount: 64300, engagementRate: 8.1, monthlyReach: 410000, autoPublish: true },
      { businessId: biz2Ref.id, platform: 'facebook', handle: '@LumiereCafeEG', displayName: 'Lumière Café Egypt', status: 'connected', followersCount: 89100, engagementRate: 5.3, monthlyReach: 345000, autoPublish: true },
      { businessId: biz2Ref.id, platform: 'tiktok', handle: '@lumiere.brews', displayName: 'Lumière Barista Reels', status: 'connected', followersCount: 112000, engagementRate: 10.4, monthlyReach: 720000, autoPublish: true },
    ];

    for (const acc of accounts) {
      batch.set(adminDb.collection('socialAccounts').doc(), {
        ...acc,
        ownerId: uid,
        webhookUrl: '',
        oauthConnected: false,
        createdAt: iso(-200),
        updatedAt: iso(-2),
      });
    }

    const posts = [
      {
        businessId: biz1Ref.id,
        title: 'إطلاق حملة سماعات Studio Pro الجديدة',
        content: 'تجربة صوتية استثنائية وتصميم فائق الدقة — أطلقنا اليوم الإصدار الجديد من Studio Pro بتغطية شاملة على كل قنواتنا.\n\nMeet the next chapter of Studio Pro acoustics. Crafted for creators who never compromise on clarity.',
        platforms: ['instagram', 'facebook', 'tiktok', 'x'],
        status: 'published',
        publishedAt: iso(-18),
        scheduledAt: iso(-18),
        mediaUrl: '/media/campaign-launch.jpg',
        mediaType: 'image',
        hashtags: ['#StudioPro', '#إطلاق_جديد', '#TechLifestyle', '#YKTech'],
        campaign: 'Q1 Product Launch',
        firstComment: 'الطلب المسبق متاح الآن عبر الرابط في البايو بخصم 15% لأول 48 ساعة.',
        approvalNote: 'Approved by Creative Lead',
        metrics: { impressions: 84200, likes: 6840, comments: 412, shares: 928, clicks: 3150 },
        createdAt: iso(-48),
        updatedAt: iso(-18),
      },
      {
        businessId: biz1Ref.id,
        title: 'كواليس تجهيز محتوى الأسبوع — Creator Desk',
        content: 'كيف نخطط ونصور 30 محتوى عالي الجودة في يوم واحد فقط؟ إليك خطوات التنظيم داخل الاستوديو الخاص بنا.\n\nBehind the lens: our exact batch-production workflow for 6 platforms at once.',
        platforms: ['instagram', 'linkedin', 'tiktok'],
        status: 'scheduled',
        scheduledAt: iso(26),
        mediaUrl: '/media/creator-studio.jpg',
        mediaType: 'image',
        hashtags: ['#صناعة_المحتوى', '#CreatorWorkflow', '#BehindTheScenes'],
        campaign: 'Creator Playbook',
        firstComment: 'احفظ المنشور وجرّب التقسيم الأسبوعي مع فريقك!',
        approvalNote: 'Ready for auto-publish',
        metrics: { impressions: 0, likes: 0, comments: 0, shares: 0, clicks: 0 },
        createdAt: iso(-12),
        updatedAt: iso(-4),
      },
      {
        businessId: biz1Ref.id,
        title: 'الحلقة 14 من بودكاست نمو العلامات التجارية',
        content: 'في حلقة الليلة على يوتيوب، نناقش أسرار مضاعفة الوصول العضوي وبناء مجتمع حقيقي عبر المنصات القصيرة.\n\nEpisode 14 is almost here: scaling organic reach across YouTube Shorts, Reels, and TikTok.',
        platforms: ['youtube', 'facebook', 'linkedin', 'x'],
        status: 'pending_approval',
        scheduledAt: iso(52),
        mediaUrl: '/media/podcast-studio.jpg',
        mediaType: 'video',
        hashtags: ['#بودكاست', '#YouTubeCreator', '#تسويق_رقمي'],
        campaign: 'Podcast Season 2',
        firstComment: 'اشترك في القناة وفعل الجرس لتصلك الحلقة فور نزولها.',
        approvalNote: 'Waiting for final Arabic caption check',
        metrics: { impressions: 0, likes: 0, comments: 0, shares: 0, clicks: 0 },
        createdAt: iso(-6),
        updatedAt: iso(-2),
      },
      {
        businessId: biz2Ref.id,
        title: 'قائمة الصيف الجديدة — Iced Spanish Latte',
        content: 'تفاصيل صباحية هادئة تبدأ بأفضل كوب قهوة مختصة في فروع Lumière — شاركنا مشروبك المفضل!\n\nGolden-hour Mediterranean iced coffee crafted fresh every morning.',
        platforms: ['instagram', 'facebook', 'tiktok'],
        status: 'published',
        publishedAt: iso(-30),
        scheduledAt: iso(-30),
        mediaUrl: '/media/brand-coffee.jpg',
        mediaType: 'image',
        hashtags: ['#قهوة_مختصة', '#LumiereRoastery', '#CairoCoffee'],
        campaign: 'Summer Cold Brew',
        firstComment: 'فروعنا مفتوحة يومياً في الزمالك والشيخ زايد والتجمع من 7 صباحاً.',
        approvalNote: 'Approved',
        metrics: { impressions: 63400, likes: 5410, comments: 320, shares: 690, clicks: 1940 },
        createdAt: iso(-60),
        updatedAt: iso(-30),
      },
    ];

    for (const post of posts) {
      batch.set(adminDb.collection('posts').doc(), { ...post, ownerId: uid });
    }

    const inbox = [
      {
        businessId: biz1Ref.id,
        platform: 'instagram',
        type: 'dm',
        senderName: 'سارة محمود',
        senderHandle: '@sara.mahmoud.eg',
        message: 'مساء الخير، هل عرض سماعات Studio Pro يشمل الشحن المجاني للقاهرة والإسكندرية؟',
        sentiment: 'urgent',
        status: 'unread',
        createdAt: iso(-1),
      },
      {
        businessId: biz1Ref.id,
        platform: 'tiktok',
        type: 'comment',
        senderName: 'كريم طارق',
        senderHandle: '@kareem.creates',
        message: 'التصوير والإضاءة في الفيديو الأخير عالمية بجد! ممكن تشاركونا نوع الكاميرا؟',
        sentiment: 'positive',
        status: 'unread',
        createdAt: iso(-3),
      },
      {
        businessId: biz1Ref.id,
        platform: 'linkedin',
        type: 'mention',
        senderName: 'Nadia El-Sayed',
        senderHandle: 'nadia-elsayed-cmo',
        message: 'Great breakdown by @YKTech Group on cross-channel attribution for MENA brands.',
        sentiment: 'positive',
        status: 'replied',
        replyText: 'Thank you Nadia! Thrilled the playbook resonated with your team.',
        repliedAt: iso(-4),
        createdAt: iso(-7),
      },
      {
        businessId: biz2Ref.id,
        platform: 'instagram',
        type: 'dm',
        senderName: 'نور الهدى',
        senderHandle: '@nour.hoda',
        message: 'هل فيه حجز ترابيزات لمجموعة 8 أشخاص في فرع الزمالك يوم الجمعة؟',
        sentiment: 'urgent',
        status: 'unread',
        createdAt: iso(-2),
      },
      {
        businessId: biz2Ref.id,
        platform: 'facebook',
        type: 'review',
        senderName: 'طارق منصور',
        senderHandle: 'tarek.mansour',
        message: 'أحلى Iced Spanish Latte في القاهرة والخدمة سريعة جداً!',
        sentiment: 'positive',
        status: 'unread',
        createdAt: iso(-5),
      },
    ];

    for (const item of inbox) {
      batch.set(adminDb.collection('inboxItems').doc(), { ...item, ownerId: uid });
    }

    const assets = [
      { businessId: biz1Ref.id, title: 'Studio Pro Product Launch Hero', url: '/media/campaign-launch.jpg', type: 'image', folder: 'Product Launches', aspectRatio: '16:9', tags: ['headphones', 'launch', 'hero'], createdAt: iso(-60) },
      { businessId: biz1Ref.id, title: 'Creator Workflow Overhead Flatlay', url: '/media/creator-studio.jpg', type: 'image', folder: 'Creator Studio', aspectRatio: '1:1', tags: ['workspace', 'instagram', 'reels'], createdAt: iso(-48) },
      { businessId: biz1Ref.id, title: 'Podcast Season 2 YouTube Studio', url: '/media/podcast-studio.jpg', type: 'video', folder: 'Video Covers', aspectRatio: '16:9', tags: ['podcast', 'youtube', 'thumbnail'], createdAt: iso(-24) },
      { businessId: biz2Ref.id, title: 'Mediterranean Iced Coffee Campaign', url: '/media/brand-coffee.jpg', type: 'image', folder: 'Summer Menu', aspectRatio: '4:3', tags: ['coffee', 'lifestyle', 'story'], createdAt: iso(-36) },
    ];

    for (const asset of assets) {
      batch.set(adminDb.collection('mediaAssets').doc(), { ...asset, ownerId: uid });
    }

    const team = [
      { businessId: biz1Ref.id, name: 'يوسف كمال', email: 'youssef@yktech.studio', role: 'admin', status: 'active', assignedPlatforms: ['facebook', 'instagram', 'tiktok', 'x', 'linkedin', 'youtube'], createdAt: iso(-200) },
      { businessId: biz1Ref.id, name: 'مريم عادل', email: 'mariam@yktech.studio', role: 'editor', status: 'active', assignedPlatforms: ['instagram', 'tiktok', 'facebook'], createdAt: iso(-140) },
      { businessId: biz2Ref.id, name: 'سلمى شريف', email: 'salma@lumierecoffee.eg', role: 'approver', status: 'active', assignedPlatforms: ['instagram', 'facebook', 'tiktok'], createdAt: iso(-90) },
    ];

    for (const member of team) {
      batch.set(adminDb.collection('teamMembers').doc(), { ...member, ownerId: uid });
    }

    batch.set(adminDb.collection('activityLogs').doc(), {
      ownerId: uid,
      businessId: biz1Ref.id,
      action: 'workspace_initialized',
      summary: 'Initialized YK Tech Studio (6 channels) & Lumière Roastery Café (3 channels)',
      platforms: VALID_PLATFORMS,
      createdAt: iso(0),
    });

    await batch.commit();
    res.json({ ok: true, seeded: true, businesses: [biz1Ref.id, biz2Ref.id] });
  } catch (err) {
    console.error('Seed error:', err);
    res.status(500).json({ error: 'Failed to seed workspace' });
  }
});

// Serve Vite build output
const distDir = path.join(__dirname, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

// Background scheduler loop (ideal for self-hosted VPS/PM2; can also be triggered via /api/cron/publish-due)
if (process.env.ENABLE_BACKGROUND_SCHEDULER !== 'false') {
  setInterval(() => {
    runDueScheduledPosts(null).catch((err) => {
      console.error('Background scheduler tick error:', err instanceof Error ? err.message : err);
    });
  }, 60 * 1000);
}

const PORT = Number(process.env.PORT) || 8080;
const IS_PASSENGER = Boolean(
  process.env.PASSENGER_APP_ENV ||
    process.env.LSNODE_SOCKET ||
    typeof globalThis.PhusionPassenger !== 'undefined'
);

if (IS_PASSENGER) {
  app.listen(PORT, () => {
    console.log(`Novel Social running under Passenger on port ${PORT}`);
  });
} else {
  const HOST = process.env.K_SERVICE || process.env.BIND_ALL === 'true' ? '0.0.0.0' : '127.0.0.1';
  app.listen(PORT, HOST, () => {
    console.log(`Novel Social server running at http://localhost:${PORT}`);
  });
}
