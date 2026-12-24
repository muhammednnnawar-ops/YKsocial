import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Building2,
  CalendarClock,
  CheckCircle2,
  Download,
  Globe,
  Inbox,
  Layers,
  LogIn,
  Moon,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  UserPlus,
} from 'lucide-react';
import { PLATFORM_LIST, type Language, type ThemeMode } from '../types/social';
import { PlatformBadge } from './PlatformBadge';

interface LandingPageProps {
  lang: Language;
  theme: ThemeMode;
  onToggleLang: () => void;
  onToggleTheme: () => void;
  onOpenSignIn: () => void;
  onOpenSignUp: () => void;
  onTryPreview: () => void;
}

const APK_DOWNLOAD_URL =
  'https://github.com/muhammednnnawar-ops/novel-social/releases/download/latest-apk/NovelSocial.apk';

export const LandingPage: React.FC<LandingPageProps> = ({
  lang,
  theme,
  onToggleLang,
  onToggleTheme,
  onOpenSignIn,
  onOpenSignUp,
  onTryPreview,
}) => {
  const isAr = lang === 'ar';
  const ArrowIcon = isAr ? ArrowLeft : ArrowRight;

  const features = [
    {
      icon: <Building2 size={20} />,
      title: isAr ? 'إدارة عدة بيزنس مستقلة' : 'Multi-Business Workspaces',
      desc: isAr
        ? 'افصل قنوات ومنشورات ورسائل كل براند أو عميل في مساحة مستقلة، وبدّل بينهم بضغطة واحدة.'
        : 'Keep every brand or client isolated with its own channels, calendar, inbox, and media library.',
    },
    {
      icon: <Sparkles size={20} />,
      title: isAr ? 'كتابة محتوى بالذكاء الاصطناعي' : 'AI Content & Reply Studio',
      desc: isAr
        ? 'ولّد كابشن وهاشتاجات وردود ذكية لكل منصة بالعربي أو الإنجليزي عبر Gemini AI.'
        : 'Draft platform-tuned captions, hashtags, and smart inbox replies in Arabic or English.',
    },
    {
      icon: <CalendarClock size={20} />,
      title: isAr ? 'جدولة ونشر تلقائي 24/7' : 'Automated 24/7 Scheduling',
      desc: isAr
        ? 'خطّط محتوى الشهر بالكامل على التقويم، والسيرفر ينشر تلقائياً في الموعد المحدد.'
        : 'Plan weeks ahead on a visual calendar while our background scheduler publishes on time.',
    },
    {
      icon: <Inbox size={20} />,
      title: isAr ? 'صندوق رسائل وتعليقات موحّد' : 'Unified Social Inbox',
      desc: isAr
        ? 'تابع كل الرسائل والتعليقات من المنصات الـ 6 في شاشة واحدة مع اقتراح ردود فورية.'
        : 'Respond to DMs and comments across all 6 networks from a single focused workspace.',
    },
    {
      icon: <BarChart3 size={20} />,
      title: isAr ? 'تحليلات وأفضل أوقات النشر' : 'Performance & Timing Analytics',
      desc: isAr
        ? 'راقب التفاعل ونمو المتابعين ومعدل النشر لكل بيزنس ولكل منصة بوضوح تام.'
        : 'Track engagement, reach, follower growth, and top publishing windows across brands.',
    },
    {
      icon: <ShieldCheck size={20} />,
      title: isAr ? 'ربط رسمي آمن OAuth & Webhooks' : 'Secure OAuth 2.0 & Webhooks',
      desc: isAr
        ? 'ربط مشفّر بـ AES-256-GCM مع دعم Make و Zapier و n8n للتحكم الكامل في النشر.'
        : 'Encrypted OAuth 2.0 token storage plus native HTTPS webhooks for Make, Zapier, and n8n.',
    },
  ];

  return (
    <div className="landing-page">
      {/* Sticky Navigation */}
      <header className="landing-nav">
        <div className="landing-container landing-nav-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="brand-mark">
              N
              <span className="brand-mark-dot" />
            </div>
            <div>
              <div className="brand-title">Novel Social</div>
              <div className="brand-sub">
                {isAr ? 'من شركة Novel للحلول المتكاملة' : 'by Novel Integrated Solutions'}
              </div>
            </div>
          </div>

          <nav className="landing-nav-links" aria-label="Landing navigation">
            <a href="#platforms">{isAr ? 'المنصات' : 'Platforms'}</a>
            <a href="#features">{isAr ? 'المميزات' : 'Features'}</a>
            <a href="#mobile-app">{isAr ? 'تطبيق الأندرويد' : 'Android App'}</a>
            <a href="https://novelallin.com" target="_blank" rel="noopener noreferrer">
              {isAr ? 'عن Novel' : 'About Novel'}
            </a>
          </nav>

          <div className="landing-nav-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onToggleLang}
              aria-label="Switch language"
            >
              <Globe size={14} />
              <span>{isAr ? 'EN' : 'عربي'}</span>
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
            >
              {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>
            <button
              id="landing-signin-btn"
              type="button"
              className="btn btn-secondary btn-sm landing-hide-xs"
              onClick={onOpenSignIn}
            >
              <LogIn size={14} />
              <span>{isAr ? 'تسجيل الدخول' : 'Sign In'}</span>
            </button>
            <button
              id="landing-signup-btn"
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onOpenSignUp}
            >
              <UserPlus size={14} />
              <span>{isAr ? 'حساب جديد' : 'Get Started'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="landing-hero">
        <div className="landing-container landing-hero-grid">
          <div className="landing-hero-copy">
            <h1 className="landing-h1">
              {isAr
                ? 'فكرة واحدة. سبع منصات تتنفّس معها — حضور رقمي له اتجاه واضح.'
                : 'One idea. Seven channels breathing together — digital presence with clear direction.'}
            </h1>
            <p className="landing-lead">
              {isAr
                ? 'منصة Novel Social تجمع الاستراتيجية، المحتوى، الجدولة، والردود لكل بيزنس تديره في مكان واحد — عبر فيسبوك، إنستجرام، سناب شات، تيك توك، X، لينكدإن، ويوتيوب على الويب والأندرويد.'
                : 'Novel Social brings strategy, content, scheduling, and unified inbox replies for every brand you run into one focused workspace — across Facebook, Instagram, Snapchat, TikTok, X, LinkedIn, and YouTube.'}
            </p>

            <div className="landing-hero-ctas">
              <button
                id="hero-signup-btn"
                type="button"
                className="btn btn-primary landing-cta-lg"
                onClick={onOpenSignUp}
              >
                <span>{isAr ? 'ابدأ مع Novel Social' : 'Start with Novel Social'}</span>
                <ArrowIcon size={17} />
              </button>
              <button
                id="hero-signin-btn"
                type="button"
                className="btn btn-secondary landing-cta-lg"
                onClick={onOpenSignIn}
              >
                <LogIn size={16} />
                <span>{isAr ? 'تسجيل الدخول' : 'Sign In'}</span>
              </button>
            </div>

            <div className="landing-trust-row">
              <span>
                <CheckCircle2 size={15} /> {isAr ? '7 منصات رئيسية' : '7 Major Networks'}
              </span>
              <span>
                <CheckCircle2 size={15} /> {isAr ? 'إدارة عدة أنشطة تجارية' : 'Multi-Business Workspaces'}
              </span>
              <button type="button" className="text-link-btn" onClick={onTryPreview}>
                {isAr ? 'أو جرّب المعاينة السريعة' : 'Or try live preview'}
              </button>
            </div>
          </div>

          {/* Editorial Product Preview Card */}
          <div className="landing-preview-card" aria-hidden="true">
            <div className="landing-preview-topbar">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="landing-biz-dot" />
                <strong style={{ fontSize: 13.5 }}>
                  {isAr ? 'Novel Studio — 7 قنوات في خطة واحدة' : 'Novel Studio — 7 Channels in One Plan'}
                </strong>
              </div>
              <span className="status-pill status-connected">
                {isAr ? 'نَفَس · نبض' : 'Live Sync'}
              </span>
            </div>

            <div className="landing-preview-kpis">
              <div className="landing-mini-kpi">
                <span className="landing-mini-label">{isAr ? 'المنصات المدعومة' : 'Networks'}</span>
                <strong className="tabular">7</strong>
              </div>
              <div className="landing-mini-kpi">
                <span className="landing-mini-label">{isAr ? 'نشر وجدولة' : 'Scheduling'}</span>
                <strong className="tabular">24/7</strong>
              </div>
              <div className="landing-mini-kpi">
                <span className="landing-mini-label">{isAr ? 'تعدد الأنشطة' : 'Brands'}</span>
                <strong className="tabular">∞</strong>
              </div>
            </div>

            <div className="landing-preview-platforms">
              {PLATFORM_LIST.map((p) => (
                <PlatformBadge key={p.id} platform={p.id} lang={lang} />
              ))}
            </div>

            <div className="landing-preview-post">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent)' }}>
                  {isAr ? 'تفاصيل متصلة بهوية واحدة' : 'Connected Details, One Brand Voice'}
                </span>
                <span className="status-pill status-scheduled">
                  {isAr ? 'مجدول تلقائياً' : 'Auto-Scheduled'}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                {isAr
                  ? 'هويتك تظهر بنفس الروح في كل منشور وتعليق وحملة — مع ربط رسمي آمن وتحليلات فعلية لكل بيزنس.'
                  : 'Your brand voice stays consistent across every post, reply, and campaign — with official OAuth and real analytics.'}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Platforms Strip */}
      <section id="platforms" className="landing-section landing-section-alt">
        <div className="landing-container">
          <div className="landing-section-head">
            <h2>{isAr ? 'اربط كل قنوات السوشيال ميديا الخاصة بك' : 'Connect all 7 social networks'}</h2>
            <p>
              {isAr
                ? 'دعم كامل للربط الرسمي عبر OAuth 2.0 بالإضافة إلى Webhooks المباشرة للنشر التلقائي.'
                : 'Official OAuth 2.0 connectors plus direct HTTPS webhooks for automated publishing.'}
            </p>
          </div>
          <div className="landing-platforms-grid">
            {PLATFORM_LIST.map((p) => (
              <div key={p.id} className="card card-pad landing-platform-tile">
                <PlatformBadge platform={p.id} lang={lang} />
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 8 }}>
                  {isAr
                    ? 'نشر، جدولة، متابعة رسائل، وتحليلات'
                    : 'Publish, schedule, inbox & analytics'}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features Grid */}
      <section id="features" className="landing-section">
        <div className="landing-container">
          <div className="landing-section-head">
            <h2>{isAr ? 'أنظمة تربط العمل، وأدوات تختصر خطواته' : 'Systems that connect work, tools that save steps'}</h2>
            <p>
              {isAr
                ? 'مصمّم لفرق التسويق وأصحاب المشاريع المتعددة بنفس فلسفة Novel: نطاق واضح، تفاصيل متصلة، وتشغيل سلس.'
                : 'Built with Novel’s integrated philosophy for marketing teams and multi-brand founders across web and mobile.'}
            </p>
          </div>
          <div className="grid-3">
            {features.map((f, idx) => (
              <article key={idx} className="card card-pad landing-feature-card">
                <div className="landing-feature-icon">{f.icon}</div>
                <h3 style={{ margin: '12px 0 6px', fontSize: 16 }}>{f.title}</h3>
                <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                  {f.desc}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Mobile App Download CTA */}
      <section id="mobile-app" className="landing-section landing-section-alt">
        <div className="landing-container">
          <div className="card card-pad landing-mobile-banner">
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, flex: 1, minWidth: 240 }}>
              <div className="landing-feature-icon" style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}>
                <Smartphone size={22} />
              </div>
              <div>
                <h2 style={{ margin: '0 0 6px', fontSize: 20 }}>
                  {isAr ? 'تطبيق Novel Social للأندرويد جاهز للتحميل' : 'Novel Social Android App Ready to Install'}
                </h2>
                <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                  {isAr
                    ? 'حمّل ملف الـ APK مباشرة وتابع كل بيزنس وقنواتك من الموبايل مع مزامنة فورية مع الموقع.'
                    : 'Download the native Android APK directly and manage every business on the go with real-time sync.'}
                </p>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <a
                href={APK_DOWNLOAD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary"
                style={{ textDecoration: 'none' }}
              >
                <Download size={16} />
                <span>{isAr ? 'تحميل تطبيق Android (APK)' : 'Download Android APK'}</span>
              </a>
              <button type="button" className="btn btn-secondary" onClick={onOpenSignUp}>
                <Layers size={16} />
                <span>{isAr ? 'افتح نسخة الويب' : 'Start on Web'}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="landing-footer">
        <div className="landing-container landing-footer-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div className="brand-mark" style={{ width: 30, height: 30, fontSize: 13 }}>
              N
              <span className="brand-mark-dot" />
            </div>
            <span style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
              © {new Date().getFullYear()} Novel Social —{' '}
              {isAr ? 'أحد حلول شركة Novel' : 'A product of Novel'}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
            <a
              href="https://novelallin.com"
              target="_blank"
              rel="noopener noreferrer"
              className="text-link-btn"
            >
              novelallin.com
            </a>
            <a href="mailto:hello@novelallin.com" className="text-link-btn">
              hello@novelallin.com
            </a>
            <button type="button" className="text-link-btn" onClick={onOpenSignIn}>
              {isAr ? 'تسجيل الدخول' : 'Sign In'}
            </button>
            <button type="button" className="text-link-btn" onClick={onOpenSignUp}>
              {isAr ? 'إنشاء حساب' : 'Sign Up'}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
