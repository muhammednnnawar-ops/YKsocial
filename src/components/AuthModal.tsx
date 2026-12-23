import React, { useState } from 'react';
import { Eye, EyeOff, Globe, Lock, Mail, Moon, Sun, User as UserIcon, X } from 'lucide-react';
import { loginAccount, mapAuthError, registerAccount } from '../lib/api';
import { getApiBaseUrl } from '../lib/capacitorBridge';
import type { Language, ThemeMode, UserProfile } from '../types/social';

export type AuthMode = 'signin' | 'signup';

interface AuthModalProps {
  lang: Language;
  theme: ThemeMode;
  initialMode?: AuthMode;
  standalone?: boolean;
  onClose?: () => void;
  onToggleLang?: () => void;
  onToggleTheme?: () => void;
  onSuccess: (user: UserProfile, message: string) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  lang,
  theme,
  initialMode = 'signin',
  standalone = false,
  onClose,
  onToggleLang,
  onToggleTheme,
  onSuccess,
}) => {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const isAr = lang === 'ar';

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError(isAr ? 'اكتب البريد الإلكتروني.' : 'Please enter your email.');
      return;
    }
    if (password.length < 6) {
      setError(
        isAr ? 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' : 'Password must be at least 6 characters.'
      );
      return;
    }

    if (mode === 'signup') {
      if (!fullName.trim()) {
        setError(isAr ? 'اكتب اسمك الكامل.' : 'Please enter your full name.');
        return;
      }
      if (password !== confirmPassword) {
        setError(isAr ? 'كلمتا المرور غير متطابقتين.' : 'Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'signup') {
        const user = await registerAccount(fullName.trim(), cleanEmail, password);
        onSuccess(
          user,
          isAr
            ? 'تم إنشاء حسابك بنجاح! مرحباً بك في Novel Social'
            : 'Account created! Welcome to Novel Social'
        );
      } else {
        const user = await loginAccount(cleanEmail, password);
        onSuccess(user, isAr ? 'تم تسجيل الدخول بنجاح' : 'Signed in successfully');
      }
    } catch (err) {
      setError(mapAuthError(err, lang));
    } finally {
      setSubmitting(false);
    }
  };

  const card = (
    <div
      className={standalone ? 'auth-standalone-card' : 'modal-card auth-modal-card'}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="auth-card-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="brand-mark">
            N
            <span className="brand-mark-dot" />
          </div>
          <div>
            <div className="brand-title">Novel Social</div>
            <div className="brand-sub">
              {isAr ? 'من Novel • حضور رقمي له اتجاه واضح' : 'by Novel • Digital Presence with Direction'}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {standalone && onToggleLang ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onToggleLang}>
              <Globe size={14} /> {isAr ? 'EN' : 'عربي'}
            </button>
          ) : null}
          {standalone && onToggleTheme ? (
            <button type="button" className="icon-btn" onClick={onToggleTheme} aria-label="Toggle theme">
              {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>
          ) : null}
          {!standalone && onClose ? (
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          ) : null}
        </div>
      </div>

      <div className="auth-tabs" role="tablist">
        <button
          id="auth-tab-signin"
          type="button"
          role="tab"
          aria-selected={mode === 'signin'}
          className={`auth-tab ${mode === 'signin' ? 'active' : ''}`}
          onClick={() => switchMode('signin')}
        >
          {isAr ? 'تسجيل الدخول' : 'Sign In'}
        </button>
        <button
          id="auth-tab-signup"
          type="button"
          role="tab"
          aria-selected={mode === 'signup'}
          className={`auth-tab ${mode === 'signup' ? 'active' : ''}`}
          onClick={() => switchMode('signup')}
        >
          {isAr ? 'إنشاء حساب جديد' : 'Create Account'}
        </button>
      </div>

      {error ? (
        <div role="alert" className="auth-alert auth-alert-error">
          {error}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {mode === 'signup' ? (
          <label className="field">
            <span className="field-label">{isAr ? 'الاسم الكامل' : 'Full Name'}</span>
            <div className="input-with-icon">
              <UserIcon size={16} className="input-icon" />
              <input
                id="auth-name-input"
                type="text"
                className="input"
                required
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={isAr ? 'مثال: محمد نوار' : 'e.g. Muhammed Nawar'}
              />
            </div>
          </label>
        ) : null}

        <label className="field">
          <span className="field-label">{isAr ? 'البريد الإلكتروني' : 'Email Address'}</span>
          <div className="input-with-icon">
            <Mail size={16} className="input-icon" />
            <input
              id="auth-email-input"
              type="email"
              className="input"
              required
              autoComplete="email"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@novelallin.com"
            />
          </div>
        </label>

        <label className="field">
          <span className="field-label">{isAr ? 'كلمة المرور' : 'Password'}</span>
          <div className="input-with-icon">
            <Lock size={16} className="input-icon" />
            <input
              id="auth-password-input"
              type={showPassword ? 'text' : 'password'}
              className="input"
              required
              minLength={6}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              dir="ltr"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />
            <button
              type="button"
              className="input-trailing-btn"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </label>

        {mode === 'signup' ? (
          <label className="field">
            <span className="field-label">{isAr ? 'تأكيد كلمة المرور' : 'Confirm Password'}</span>
            <div className="input-with-icon">
              <Lock size={16} className="input-icon" />
              <input
                id="auth-confirm-password-input"
                type={showPassword ? 'text' : 'password'}
                className="input"
                required
                minLength={6}
                autoComplete="new-password"
                dir="ltr"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>
          </label>
        ) : null}

        <button
          id="auth-submit-btn"
          type="submit"
          className="btn btn-primary auth-submit-btn"
          disabled={submitting}
          style={{ marginTop: 4 }}
        >
          {submitting
            ? isAr
              ? 'جاري التنفيذ...'
              : 'Please wait...'
            : mode === 'signup'
              ? isAr
                ? 'إنشاء الحساب والبدء'
                : 'Create Account'
              : isAr
                ? 'تسجيل الدخول'
                : 'Sign In'}
        </button>
      </form>

      <div className="auth-divider">
        <span>{isAr ? 'أو المتابعة بسرعة عبر' : 'or continue with'}</span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
        <button
          id="auth-google-btn"
          type="button"
          className="btn btn-secondary auth-google-btn"
          disabled={submitting}
          onClick={async () => {
            setError('');
            setSubmitting(true);
            try {
              const res = await fetch(`${getApiBaseUrl()}/api/auth/oauth/google/start`);
              const data = await res.json().catch(() => ({}));
              if (!res.ok || !data.authorizationUrl) {
                setError(
                  isAr
                    ? 'الدخول بجوجل غير مفعّل بعد (أضف GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET في السيرفر).'
                    : data.error || 'Google Sign-In is not configured yet.'
                );
                return;
              }
              window.location.href = data.authorizationUrl;
            } catch {
              setError(isAr ? 'تعذر الاتصال بخدمة Google.' : 'Could not start Google login.');
            } finally {
              setSubmitting(false);
            }
          }}
        >
          <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
            <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
            <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
            <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
          </svg>
          <span style={{ fontSize: 13 }}>Google</span>
        </button>

        <button
          id="auth-apple-btn"
          type="button"
          className="btn btn-secondary auth-google-btn"
          disabled={submitting}
          onClick={async () => {
            setError('');
            setSubmitting(true);
            try {
              const res = await fetch(`${getApiBaseUrl()}/api/auth/oauth/apple/start`);
              const data = await res.json().catch(() => ({}));
              if (!res.ok || !data.authorizationUrl) {
                setError(
                  isAr
                    ? 'الدخول بـ Apple غير مفعّل بعد (أضف APPLE_CLIENT_ID في السيرفر).'
                    : data.error || 'Apple Sign-In is not configured yet.'
                );
                return;
              }
              window.location.href = data.authorizationUrl;
            } catch {
              setError(isAr ? 'تعذر الاتصال بخدمة Apple.' : 'Could not start Apple login.');
            } finally {
              setSubmitting(false);
            }
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M16.37 1.64c0 1.14-.42 2.2-1.15 2.98-.76.81-1.97 1.44-3.16 1.35-.14-1.11.43-2.29 1.13-3.02.77-.81 2.05-1.41 3.18-1.31zM20.66 17.34c-.54 1.22-.8 1.77-1.5 2.85-.97 1.49-2.34 3.35-4.04 3.37-1.51.02-1.9-.98-3.95-.97-2.05.01-2.48.99-3.99.97-1.7-.02-3-1.7-3.97-3.19-2.72-4.16-3-9.04-1.33-11.63 1.19-1.84 3.07-2.92 4.84-2.92 1.8 0 2.93.99 4.42.99 1.44 0 2.32-.99 4.4-.99 1.57 0 3.24.86 4.42 2.34-3.88 2.13-3.25 7.66.7 9.18z" />
          </svg>
          <span style={{ fontSize: 13 }}>Apple</span>
        </button>

        <button
          id="auth-facebook-btn"
          type="button"
          className="btn btn-secondary auth-google-btn"
          disabled={submitting}
          onClick={async () => {
            setError('');
            setSubmitting(true);
            try {
              const res = await fetch(`${getApiBaseUrl()}/api/auth/oauth/facebook/start`);
              const data = await res.json().catch(() => ({}));
              if (!res.ok || !data.authorizationUrl) {
                setError(
                  isAr
                    ? 'الدخول بفيسبوك غير مفعّل بعد.'
                    : data.error || 'Facebook Login is not configured yet.'
                );
                return;
              }
              window.location.href = data.authorizationUrl;
            } catch {
              setError(isAr ? 'تعذر الاتصال بخدمة Facebook.' : 'Could not start Facebook login.');
            } finally {
              setSubmitting(false);
            }
          }}
        >
          <svg width="17" height="17" viewBox="0 0 24 24" fill="#1877F2" aria-hidden="true">
            <path d="M24 12.07C24 5.41 18.63 0 12 0S0 5.41 0 12.07C0 18.1 4.39 23.09 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.96h-1.51c-1.49 0-1.95.93-1.95 1.88v2.26h3.33l-.53 3.49h-2.8V24C19.61 23.09 24 18.1 24 12.07z" />
          </svg>
          <span style={{ fontSize: 13 }}>Facebook</span>
        </button>
      </div>
    </div>
  );

  if (standalone) {
    return <div className="auth-standalone-shell">{card}</div>;
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      {card}
    </div>
  );
};
