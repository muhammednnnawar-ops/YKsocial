import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Download, Globe, Menu, Moon, Send, Sun, X } from 'lucide-react';
import { PLATFORM_LIST, type Language, type PlatformId, type ThemeMode } from '../types/social';
import { Logo, LogoMark } from './Logo';
import { PlatformIcon } from './PlatformBadge';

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

/** Which days of the sample week have a post, and where it goes. */
const WEEK: (PlatformId[] | null)[] = [['instagram'], null, ['facebook', 'x'], ['tiktok'], null, ['youtube', 'linkedin'], ['instagram']];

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
  const tr = (ar: string, en: string) => (isAr ? ar : en);
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);
  const themeLabel = theme === 'light' ? tr('الوضع الداكن', 'Dark mode') : tr('الوضع الفاتح', 'Light mode');
  const ThemeIcon = theme === 'light' ? Moon : Sun;

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const links = (
    <>
      <a href="#features" onClick={closeMenu}>{tr('المميزات', 'Features')}</a>
      <a href="#mobile-app" onClick={closeMenu}>{tr('تطبيق الأندرويد', 'Android app')}</a>
      <a href="https://novelallin.com" target="_blank" rel="noopener noreferrer" onClick={closeMenu}>
        {tr('عن Novel', 'About Novel')}
      </a>
    </>
  );
  const Arrow = isAr ? ArrowLeft : ArrowRight;
  const days = isAr ? ['س', 'ح', 'ن', 'ث', 'ر', 'خ', 'ج'] : ['S', 'S', 'M', 'T', 'W', 'T', 'F'];

  const more = [
    {
      title: tr('كل بيزنس لوحده', 'Every business on its own'),
      desc: tr(
        'قنوات ومنشورات ورسايل كل براند منفصلة، وبتبدّل بينهم بضغطة.',
        'Channels, posts and messages stay separate for each brand, one click apart.'
      ),
    },
    {
      title: tr('فريقك معاك', 'Your team is in'),
      desc: tr(
        'واحد يكتب وواحد يوافق، والعميل يراجع من رابط من غير حساب.',
        'One person writes, another approves, and clients review from a link without an account.'
      ),
    },
    {
      title: tr('أرقام تفهمها', 'Numbers that make sense'),
      desc: tr(
        'إيه اللي نجح، وإمتى تنشر، وتقرير PDF جاهز للعميل.',
        'What worked, when to post, and a PDF report ready for the client.'
      ),
    },
    {
      title: tr('حساباتك في أمان', 'Your accounts stay safe'),
      desc: tr(
        'ربط رسمي من غير ما تدينا باسوردك، والمفاتيح متخزنة مشفّرة.',
        'Official sign-in, so we never see your passwords, and access keys are stored encrypted.'
      ),
    },
  ];

  return (
    <div className="landing">
      <div className="landing-top on-indigo">
        <header className="wrap landing-nav">
          <Logo size={38} />
          <nav aria-label={tr('أقسام الصفحة', 'Page sections')}>
            {links}
          </nav>
          <div className="landing-nav-actions">
            <button type="button" className="icon-btn" onClick={onToggleLang} aria-label={tr('English', 'العربية')}>
              <Globe size={17} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={onToggleTheme}
              aria-label={themeLabel}
            >
              <ThemeIcon size={17} />
            </button>
            <button id="landing-signin-btn" type="button" className="btn btn-subtle btn-sm" onClick={onOpenSignIn}>
              {tr('تسجيل الدخول', 'Sign in')}
            </button>
          </div>
          <button
            id="landing-menu-btn"
            type="button"
            className="icon-btn"
            onClick={() => setMenuOpen((open) => !open)}
            aria-expanded={menuOpen}
            aria-controls="landing-menu"
            aria-label={menuOpen ? tr('قفل القايمة', 'Close menu') : tr('فتح القايمة', 'Open menu')}
          >
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          {menuOpen ? (
            <>
              <div className="landing-menu-backdrop" onClick={closeMenu} />
              <div id="landing-menu" className="landing-menu">
                <nav aria-label={tr('أقسام الصفحة', 'Page sections')}>{links}</nav>
                <div className="landing-menu-group">
                  <button type="button" onClick={onToggleLang}>
                    <Globe size={18} /> {tr('English', 'العربية')}
                  </button>
                  <button type="button" onClick={onToggleTheme}>
                    <ThemeIcon size={18} /> {themeLabel}
                  </button>
                </div>
                <div className="landing-menu-actions">
                  <button type="button" className="btn btn-emerald" onClick={() => { closeMenu(); onOpenSignUp(); }}>
                    {tr('إنشاء حساب', 'Sign up')}
                  </button>
                  <button id="landing-menu-signin" type="button" className="btn btn-subtle" onClick={() => { closeMenu(); onOpenSignIn(); }}>
                    {tr('تسجيل الدخول', 'Sign in')}
                  </button>
                </div>
              </div>
            </>
          ) : null}
        </header>

        <section className="wrap landing-hero">
          <div className="landing-copy">
            <h1>{tr('فكرة واحدة. سبع منصات تتنفّس معها.', 'One idea. Seven channels breathing with it.')}</h1>
            <p>
              {tr(
                'اكتب مرة، وانشر وجدول ورد على عملائك في كل منصاتك من مكان واحد، على الويب والأندرويد.',
                'Write once, then publish, schedule and answer your customers on every platform from one place, on the web and Android.'
              )}
            </p>
            <div className="landing-ctas">
              <button id="hero-signup-btn" type="button" className="btn btn-emerald btn-lg" onClick={onOpenSignUp}>
                {tr('ابدأ دلوقتي', 'Get started')}
                <Arrow size={18} className="arrow" />
              </button>
              <button id="hero-signin-btn" type="button" className="btn btn-subtle btn-lg" onClick={onOpenSignIn}>
                {tr('عندي حساب', 'I have an account')}
              </button>
            </div>
            <button id="landing-preview-btn" type="button" className="landing-peek" onClick={onTryPreview}>
              {tr('أو اتفرج عليه من جوه من غير تسجيل', 'Or look inside without signing up')}
            </button>
          </div>

          <div className="orbit" role="img" aria-label={PLATFORM_LIST.map((p) => (isAr ? p.nameAr : p.nameEn)).join(', ')}>
            <span className="orbit-ring" />
            <LogoMark className="orbit-mark" />
            {PLATFORM_LIST.map((p, i) => (
              <span
                key={p.id}
                className="orbit-seat"
                style={{ '--a': `${(360 / PLATFORM_LIST.length) * i - 90}deg` } as React.CSSProperties}
              >
                <span className="orbit-tile">
                  <PlatformIcon platform={p.id} size={28} />
                </span>
              </span>
            ))}
          </div>
        </section>
      </div>

      <section id="features" className="wrap landing-section">
        <h2>{tr('من الفكرة لحد الرد على العميل', 'From the idea to the customer reply')}</h2>
        <div className="story">
          <article className="story-card story-write">
            <div>
              <h3>{tr('اكتب مرة واحدة', 'Write once')}</h3>
              <p>
                {tr(
                  'الذكاء الاصطناعي يساعدك في النص، وكل منصة تاخد النسخة اللي تناسبها.',
                  'AI helps with the words, and every platform gets the version that suits it.'
                )}
              </p>
            </div>
            <div className="mock" aria-hidden="true">
              <p className="mock-text">
                {tr('قهوة الصيف وصلت. أول كوباية علينا.', 'Summer coffee is here. The first cup is on us.')}
                <span className="caret" />
              </p>
              <div className="mock-row">
                {(['instagram', 'facebook', 'x', 'linkedin'] as const).map((id) => (
                  <span key={id} className="mock-dot">
                    <PlatformIcon platform={id} size={16} />
                  </span>
                ))}
                <span className="mock-send">
                  <Send size={15} />
                </span>
              </div>
            </div>
          </article>

          <article className="story-card story-plan">
            <div>
              <h3>{tr('جدول الأسبوع كله', 'Plan the whole week')}</h3>
              <p>{tr('حط منشوراتك على التقويم، وهي تتنشر في ميعادها لوحدها.', 'Put posts on the calendar and they go out on time by themselves.')}</p>
            </div>
            <div className="week" aria-hidden="true">
              {WEEK.map((ids, i) => (
                <div key={i} className={ids ? 'week-day has-post' : 'week-day'}>
                  <span>{days[i]}</span>
                  {(ids || []).map((id) => (
                    <PlatformIcon key={id} platform={id} size={15} />
                  ))}
                </div>
              ))}
            </div>
          </article>

          <article className="story-card story-reply">
            <div>
              <h3>{tr('رد من مكان واحد', 'Reply from one place')}</h3>
              <p>{tr('تعليقات ورسايل كل المنصات قدامك، ومعاها ردود مقترحة.', 'Comments and messages from every platform, with suggested replies.')}</p>
            </div>
            <div className="chat" aria-hidden="true">
              <span className="chat-in">
                <PlatformIcon platform="instagram" size={15} />
                {tr('العرض شغال النهاردة؟', 'Is the offer on today?')}
              </span>
              <span className="chat-out">{tr('أيوه، ومستنيينك', 'Yes, see you soon')}</span>
            </div>
          </article>
        </div>

        <dl className="more">
          {more.map((item) => (
            <div key={item.title}>
              <dt>{item.title}</dt>
              <dd>{item.desc}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section id="mobile-app" className="landing-app">
        <div className="wrap">
          <div>
            <h2>{tr('شغلك في جيبك', 'Your work in your pocket')}</h2>
            <p>
              {tr(
                'تطبيق الأندرويد فيه كل حاجة، ومتزامن مع الموقع لحظة بلحظة.',
                'The Android app has everything, in sync with the website.'
              )}
            </p>
            <a href={APK_DOWNLOAD_URL} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-lg">
              <Download size={18} />
              {tr('حمّل التطبيق (APK)', 'Download the app (APK)')}
            </a>
          </div>
          <div className="phone" aria-hidden="true">
            <LogoMark />
          </div>
        </div>
      </section>

      <footer className="landing-foot on-indigo">
        <div className="wrap">
          <Logo size={34} tagline={tr('من شركة Novel', 'by Novel')} />
          <nav aria-label={tr('روابط', 'Links')}>
            <a href="https://novelallin.com" target="_blank" rel="noopener noreferrer">
              novelallin.com
            </a>
            <a href="mailto:contact@novelallin.com">contact@novelallin.com</a>
          </nav>
          <span dir="ltr">© {new Date().getFullYear()} Novel</span>
        </div>
      </footer>
    </div>
  );
};
