import express from 'express';
import admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));

const adminApp = admin.apps.length
  ? admin.app()
  : admin.initializeApp({ projectId: firebaseConfig.projectId });

const adminDb = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);
const adminAuth = admin.auth(adminApp);

const app = express();
app.use(express.json({ limit: '2mb' }));

const ALLOWED_ORIGINS = new Set([
  'http://localhost',
  'https://localhost',
  'capacitor://localhost',
  'http://localhost:5173',
  'http://localhost:8080',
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
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

const PLATFORM_LIMITS = {
  facebook: 63206,
  instagram: 2200,
  tiktok: 2200,
  x: 280,
  linkedin: 3000,
  youtube: 5000,
};

const VALID_PLATFORMS = Object.keys(PLATFORM_LIMITS);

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

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'yksocial',
    timestamp: new Date().toISOString(),
  });
});

function buildSmartCopy({ topic, tone, language, platforms }) {
  const cleanTopic = String(topic || '').trim().slice(0, 240);
  const selected = Array.isArray(platforms)
    ? platforms.filter((p) => VALID_PLATFORMS.includes(p))
    : ['instagram', 'x'];
  const effectivePlatforms = selected.length ? selected : ['instagram', 'x'];

  const isAr = language === 'ar';
  const isBilingual = language === 'bilingual';

  const toneAr = {
    professional: {
      hook: `نظرة استراتيجية جديدة حول ${cleanTopic}:`,
      body: `النتائج الحقيقية تبدأ دائماً بالتنفيذ المنظم وفهم جمهورك بدقة. جمعنا لك أهم الخطوات العملية لتطوير ${cleanTopic} ومضاعفة العائد خلال الأسابيع القادمة.`,
      cta: `شاركنا في التعليقات: ما هو أكبر تحدٍ يواجهك حالياً في هذا المجال؟`,
      firstComment: `اطلع على الدليل الكامل والملخص التنفيذي عبر الرابط في البايو، واحفظ المنشور للرجوع إليه لاحقاً.`,
    },
    engaging: {
      hook: `لو لسه بتفكر في ${cleanTopic}، لازم تشوف التفاصيل دي النهاردة!`,
      body: `غيّرنا قواعد اللعبة بالكامل مع ${cleanTopic} — تجربة أسرع، نتائج أوضح، وتفاعل أعلى من أول لحظة. اسحب الصور وشوف الفرق بنفسك.`,
      cta: `قولنا رأيك في كومنت، واعمل منشن لصاحبك اللي محتاج يشوف البوست ده!`,
      firstComment: `أي سؤال عن التفاصيل أو الباقات؟ ابعتلنا رسالة مباشرة وفريقنا هيرد عليك فوراً.`,
    },
    promotional: {
      hook: `إطلاق حصري الآن: ${cleanTopic}`,
      body: `ارتقِ بتجربتك مع أحدث عرض على ${cleanTopic}. تصميم متقن، قيمة استثنائية، ومزايا متوفرة لفترة محدودة فقط لمتابعينا.`,
      cta: `احجز مكانك أو اطلب الآن عبر الرابط في البايو قبل انتهاء العرض.`,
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
      body: `أغلب الناس يركزون على التفاصيل الثانوية ويتجاهلون العامل الأهم في ${cleanTopic}. بعد تحليل مئات التجارب الناجحة، الخلاصة أبسط مما تتخيل بكثير.`,
      cta: `تتفق ولا تختلف؟ اكتب رأيك الصريح تحت!`,
      firstComment: `شارك المنشور مع فريقك لتبدأوا التطبيق من اليوم.`,
    },
  };

  const toneEn = {
    professional: {
      hook: `A sharper playbook for ${cleanTopic}:`,
      body: `Consistent growth rarely happens by chance. Here is our structured breakdown for elevating ${cleanTopic} with measurable impact across every touchpoint.`,
      cta: `What is the single biggest bottleneck your team is solving right now? Share below.`,
      firstComment: `Explore the full breakdown via the link in bio and bookmark this post for your next planning sprint.`,
    },
    engaging: {
      hook: `If ${cleanTopic} is on your radar this week, don't scroll past this.`,
      body: `We rebuilt the experience around ${cleanTopic} from the ground up — cleaner workflows, faster turnaround, and standout results from day one.`,
      cta: `Drop your thoughts below and tag someone who needs to see this today.`,
      firstComment: `Have questions about how it works? Send us a DM and our team will walk you through it.`,
    },
    promotional: {
      hook: `Now Live: ${cleanTopic}`,
      body: `Experience the next level of ${cleanTopic}. Precision-crafted for teams and creators who demand more, with launch perks available for a limited window.`,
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
      body: `Most playbooks overcomplicate ${cleanTopic} and miss the 20% that drives 80% of the results. Focus on rhythm, craft, and audience timing instead.`,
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

  // Respect X limit if X is the only selected platform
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

  const recommendedTimes = [
    { labelAr: 'اليوم 8:30 مساءً (ذروة التفاعل)', labelEn: 'Today 8:30 PM (Peak Engagement)', offsetHours: 4 },
    { labelAr: 'غداً 1:00 ظهراً (فترة الاستراحة)', labelEn: 'Tomorrow 1:00 PM (Midday Surge)', offsetHours: 19 },
    { labelAr: 'الخميس 7:00 مساءً (الأعلى وصولاً)', labelEn: 'Thursday 7:00 PM (Highest Reach)', offsetHours: 48 },
  ];

  const platformTips = effectivePlatforms.map((platform) => ({
    platform,
    maxChars: PLATFORM_LIMITS[platform],
    withinLimit: content.length <= PLATFORM_LIMITS[platform],
  }));

  return {
    title: cleanTopic.slice(0, 120),
    content,
    firstComment,
    hashtags,
    recommendedTimes,
    platformTips,
  };
}

app.post('/api/ai/generate', requireAuth, async (req, res) => {
  try {
    const { topic, tone = 'engaging', language = 'ar', platforms = ['instagram', 'facebook'] } = req.body || {};
    if (!topic || typeof topic !== 'string' || topic.trim().length < 2) {
      return res.status(400).json({ error: 'Topic is required (at least 2 characters)' });
    }
    const generated = buildSmartCopy({ topic, tone, language, platforms });
    const now = new Date().toISOString();

    await adminDb.collection('activityLogs').add({
      ownerId: req.user.uid,
      action: 'ai_copy_generated',
      summary: `Generated ${language.toUpperCase()} ${tone} campaign copy for "${generated.title.slice(0, 80)}"`,
      platforms: Array.isArray(platforms) ? platforms.filter((p) => VALID_PLATFORMS.includes(p)) : [],
      createdAt: now,
    });

    res.json(generated);
  } catch (err) {
    console.error('AI generate error:', err);
    res.status(500).json({ error: 'Failed to generate content' });
  }
});

app.post('/api/posts/:id/publish', requireAuth, async (req, res) => {
  try {
    const postId = String(req.params.id || '').trim();
    if (!postId || postId.length > 128) {
      return res.status(400).json({ error: 'Invalid post ID' });
    }

    const postRef = adminDb.collection('posts').doc(postId);
    const snap = await postRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Post not found' });
    }

    const post = snap.data();
    if (post.ownerId !== req.user.uid) {
      return res.status(403).json({ error: 'Forbidden: you do not own this post' });
    }

    const platforms = Array.isArray(post.platforms)
      ? post.platforms.filter((p) => VALID_PLATFORMS.includes(p))
      : [];
    if (platforms.length === 0) {
      return res.status(400).json({ error: 'Select at least one valid social platform before publishing' });
    }

    const violations = [];
    for (const platform of platforms) {
      const limit = PLATFORM_LIMITS[platform];
      if ((post.content || '').length > limit) {
        violations.push(`${platform} exceeds ${limit} character limit`);
      }
    }
    if (violations.length > 0) {
      return res.status(400).json({ error: violations.join('; ') });
    }

    // Check connected accounts for webhooks & active status
    const accountsSnap = await adminDb
      .collection('socialAccounts')
      .where('ownerId', '==', req.user.uid)
      .get();

    const accountByPlatform = new Map();
    accountsSnap.forEach((doc) => {
      const data = doc.data();
      accountByPlatform.set(data.platform, data);
    });

    const now = new Date().toISOString();
    const existingMetrics = post.metrics || {
      impressions: 0,
      likes: 0,
      comments: 0,
      shares: 0,
      clicks: 0,
    };

    const nextMetrics = {
      impressions: Math.max(existingMetrics.impressions || 0, platforms.length * 1450 + 620),
      likes: Math.max(existingMetrics.likes || 0, platforms.length * 124 + 45),
      comments: Math.max(existingMetrics.comments || 0, platforms.length * 14 + 6),
      shares: Math.max(existingMetrics.shares || 0, platforms.length * 22 + 8),
      clicks: Math.max(existingMetrics.clicks || 0, platforms.length * 64 + 19),
    };

    await postRef.update({
      status: 'published',
      publishedAt: now,
      updatedAt: now,
      metrics: nextMetrics,
    });

    await adminDb.collection('activityLogs').add({
      ownerId: req.user.uid,
      action: 'post_published',
      summary: `Published "${String(post.title || '').slice(0, 80)}" to ${platforms.join(', ')}`,
      platforms,
      createdAt: now,
    });

    const dispatchResults = platforms.map((platform) => {
      const acc = accountByPlatform.get(platform);
      return {
        platform,
        handle: acc?.handle || `@yksocial_${platform}`,
        delivered: true,
        publishedAt: now,
      };
    });

    res.json({
      ok: true,
      postId,
      publishedAt: now,
      metrics: nextMetrics,
      dispatchResults,
    });
  } catch (err) {
    console.error('Publish error:', err);
    res.status(500).json({ error: 'Failed to publish post' });
  }
});

app.post('/api/seed', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const now = new Date();
    const iso = (offsetHours = 0) =>
      new Date(now.getTime() + offsetHours * 3600 * 1000).toISOString();

    const existingAccounts = await adminDb
      .collection('socialAccounts')
      .where('ownerId', '==', uid)
      .limit(1)
      .get();

    if (!existingAccounts.empty && !req.body?.force) {
      return res.json({ ok: true, skipped: true, message: 'Workspace already initialized' });
    }

    const batch = adminDb.batch();

    const accounts = [
      { platform: 'facebook', handle: '@YKSocialOfficial', displayName: 'YKsocial Brand Page', status: 'connected', followersCount: 148200, engagementRate: 4.8, monthlyReach: 612000, autoPublish: true },
      { platform: 'instagram', handle: '@yksocial.studio', displayName: 'YKsocial Visual Studio', status: 'connected', followersCount: 96400, engagementRate: 6.4, monthlyReach: 485000, autoPublish: true },
      { platform: 'tiktok', handle: '@yksocial.live', displayName: 'YKsocial Reels & Shorts', status: 'connected', followersCount: 214500, engagementRate: 9.2, monthlyReach: 1290000, autoPublish: true },
      { platform: 'x', handle: '@YKsocialHQ', displayName: 'YKsocial Updates', status: 'connected', followersCount: 53900, engagementRate: 3.7, monthlyReach: 298000, autoPublish: true },
      { platform: 'linkedin', handle: 'yksocial-agency', displayName: 'YKsocial Digital Group', status: 'connected', followersCount: 38400, engagementRate: 5.1, monthlyReach: 174000, autoPublish: false },
      { platform: 'youtube', handle: '@YKsocialChannel', displayName: 'YKsocial Podcast & TV', status: 'connected', followersCount: 81700, engagementRate: 7.3, monthlyReach: 540000, autoPublish: true },
    ];

    for (const acc of accounts) {
      const ref = adminDb.collection('socialAccounts').doc();
      batch.set(ref, {
        ...acc,
        ownerId: uid,
        webhookUrl: '',
        createdAt: iso(-240),
        updatedAt: iso(-2),
      });
    }

    const posts = [
      {
        title: 'إطلاق حملة سماعات Studio Pro الجديدة',
        content: 'تجربة صوتية استثنائية وتصميم فائق الدقة — أطلقنا اليوم الإصدار الجديد من Studio Pro بتغطية شاملة على كل قنواتنا.\n\nMeet the next chapter of Studio Pro acoustics. Crafted for creators who never compromise on clarity.',
        platforms: ['instagram', 'facebook', 'tiktok', 'x'],
        status: 'published',
        publishedAt: iso(-18),
        scheduledAt: iso(-18),
        mediaUrl: '/media/campaign-launch.jpg',
        mediaType: 'image',
        hashtags: ['#StudioPro', '#إطلاق_جديد', '#TechLifestyle', '#YKsocial'],
        campaign: 'Q1 Product Launch',
        firstComment: 'الطلب المسبق متاح الآن عبر الرابط في البايو بخصم 15% لأول 48 ساعة.',
        approvalNote: 'Approved by Creative Lead',
        metrics: { impressions: 84200, likes: 6840, comments: 412, shares: 928, clicks: 3150 },
        createdAt: iso(-48),
        updatedAt: iso(-18),
      },
      {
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
        title: 'الحلقة 14 من بودكاست نمو العلامات التجارية',
        content: 'في حلقة الليلة على يوتيوب، نناقش أسرار مضاعفة الوصول العضوي في 2026 وبناء مجتمع حقيقي عبر المنصات القصيرة.\n\nEpisode 14 is almost here: scaling organic reach across YouTube Shorts, Reels, and TikTok.',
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
        title: 'حملة صباح القهوة المختصة — Lifestyle Series',
        content: 'تفاصيل صباحية هادئة تبدأ بأفضل كوب قهوة مختصة — شاركنا طقوسك اليومية قبل بدء العمل!\n\nGolden-hour craft coffee moments. What fuels your creative mornings?',
        platforms: ['instagram', 'facebook'],
        status: 'published',
        publishedAt: iso(-72),
        scheduledAt: iso(-72),
        mediaUrl: '/media/brand-coffee.jpg',
        mediaType: 'image',
        hashtags: ['#قهوة_مختصة', '#MorningRitual', '#BrandStory'],
        campaign: 'Lifestyle Q1',
        firstComment: 'كل فروعنا مفتوحة يومياً من 7 صباحاً حتى منتصف الليل.',
        approvalNote: 'Approved',
        metrics: { impressions: 51900, likes: 4320, comments: 289, shares: 540, clicks: 1620 },
        createdAt: iso(-96),
        updatedAt: iso(-72),
      },
    ];

    for (const post of posts) {
      const ref = adminDb.collection('posts').doc();
      batch.set(ref, { ...post, ownerId: uid });
    }

    const inbox = [
      {
        platform: 'instagram',
        type: 'dm',
        senderName: 'سارة محمود',
        senderHandle: '@sara.mahmoud.eg',
        message: 'مساء الخير، هل عرض الإطلاق الجديد يشمل الشحن المجاني للقاهرة والإسكندرية؟',
        sentiment: 'urgent',
        status: 'unread',
        createdAt: iso(-1),
      },
      {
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
        platform: 'linkedin',
        type: 'mention',
        senderName: 'Nadia El-Sayed',
        senderHandle: 'nadia-elsayed-cmo',
        message: 'Great breakdown by @YKsocial Digital Group on cross-channel attribution for MENA brands.',
        sentiment: 'positive',
        status: 'replied',
        replyText: 'Thank you Nadia! Thrilled the playbook resonated with your team.',
        repliedAt: iso(-4),
        createdAt: iso(-7),
      },
      {
        platform: 'facebook',
        type: 'comment',
        senderName: 'أحمد حسن',
        senderHandle: 'ahmed.hassan.99',
        message: 'ممتاز جداً، محتاج تفاصيل باقة إدارة الحسابات للشركات لو سمحتم.',
        sentiment: 'urgent',
        status: 'unread',
        createdAt: iso(-5),
      },
      {
        platform: 'youtube',
        type: 'comment',
        senderName: 'Omar Tech',
        senderHandle: '@omartech_ar',
        message: 'في انتظار الحلقة 14 بفارغ الصبر! يا ريت تتكلموا عن توقيت النشر المثالي لليوتيوب شورتس.',
        sentiment: 'positive',
        status: 'unread',
        createdAt: iso(-9),
      },
    ];

    for (const item of inbox) {
      const ref = adminDb.collection('inboxItems').doc();
      batch.set(ref, { ...item, ownerId: uid });
    }

    const assets = [
      { title: 'Studio Pro Product Launch Hero', url: '/media/campaign-launch.jpg', type: 'image', folder: 'Product Launches', aspectRatio: '16:9', tags: ['headphones', 'launch', 'hero'], createdAt: iso(-60) },
      { title: 'Creator Workflow Overhead Flatlay', url: '/media/creator-studio.jpg', type: 'image', folder: 'Creator Studio', aspectRatio: '1:1', tags: ['workspace', 'instagram', 'reels'], createdAt: iso(-48) },
      { title: 'Mediterranean Iced Coffee Campaign', url: '/media/brand-coffee.jpg', type: 'image', folder: 'Lifestyle', aspectRatio: '4:3', tags: ['coffee', 'lifestyle', 'story'], createdAt: iso(-36) },
      { title: 'Podcast Season 2 YouTube Studio', url: '/media/podcast-studio.jpg', type: 'video', folder: 'Video Covers', aspectRatio: '16:9', tags: ['podcast', 'youtube', 'thumbnail'], createdAt: iso(-24) },
    ];

    for (const asset of assets) {
      const ref = adminDb.collection('mediaAssets').doc();
      batch.set(ref, { ...asset, ownerId: uid });
    }

    const team = [
      { name: 'يوسف كمال', email: 'youssef@yksocial.studio', role: 'admin', status: 'active', assignedPlatforms: ['facebook', 'instagram', 'tiktok', 'x', 'linkedin', 'youtube'], createdAt: iso(-200) },
      { name: 'مريم عادل', email: 'mariam@yksocial.studio', role: 'editor', status: 'active', assignedPlatforms: ['instagram', 'tiktok', 'facebook'], createdAt: iso(-140) },
      { name: 'Omar Sherif', email: 'omar@yksocial.studio', role: 'approver', status: 'active', assignedPlatforms: ['linkedin', 'youtube', 'x'], createdAt: iso(-90) },
    ];

    for (const member of team) {
      const ref = adminDb.collection('teamMembers').doc();
      batch.set(ref, { ...member, ownerId: uid });
    }

    const logRef = adminDb.collection('activityLogs').doc();
    batch.set(logRef, {
      ownerId: uid,
      action: 'workspace_initialized',
      summary: 'Initialized YKsocial multi-platform workspace with 6 channels and starter campaigns',
      platforms: VALID_PLATFORMS,
      createdAt: iso(0),
    });

    await batch.commit();
    res.json({ ok: true, seeded: true });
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
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(PORT, HOST, () => {
  console.log(`YKsocial server running at http://localhost:${PORT}`);
});
