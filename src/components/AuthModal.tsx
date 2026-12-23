import React, { useState } from 'react';
import { Eye, EyeOff, Globe, Lock, Mail, Moon, Sun, User as UserIcon, X } from 'lucide-react';
import {
  mapAuthError,
  resetPasswordEmail,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../lib/firebase';
import type { Language, ThemeMode } from '../types/social';

export type AuthMode = 'signin' | 'signup' | 'reset';

interface AuthModalProps {
  lang: Language;
  theme: ThemeMode;
  initialMode?: AuthMode;
  standalone?: boolean;
  onClose?: () => void;
  onToggleLang?: () => void;
  onToggleTheme?: () => void;
  onSuccess: (message: string) => void;
  onGooglePopupBlocked?: () => void;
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
  onGooglePopupBlocked,
}) => {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const isAr = lang === 'ar';

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError('');
    setInfo('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError(isAr ? 'اكتب البريد الإلكتروني.' : 'Please enter your email.');
      return;
    }

    if (mode === 'reset') {
      setSubmitting(true);
      try {
        await resetPasswordEmail(cleanEmail);
        setInfo(
          isAr
            ? 'تم إرسال رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني.'
            : 'Password reset link sent to your email.'
        );
      } catch (err) {
        setError(mapAuthError(err, lang));
      } finally {
        setSubmitting(false);
      }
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
        await signUpWithEmail(fullName.trim(), cleanEmail, password);
        onSuccess(
          isAr
            ? 'تم إنشاء حسابك بنجاح! مرحباً بك في Novel Social'
            : 'Account created! Welcome to Novel Social'
        );
      } else {
        await signInWithEmail(cleanEmail, password);
        onSuccess(isAr ? 'تم تسجيل الدخول بنجاح' : 'Signed in successfully');
      }
    } catch (err) {
      setError(mapAuthError(err, lang));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setError('');
    setInfo('');
    setSubmitting(true);
    try {
      const res = await signInWithGoogle();
      if (res.needsExternalBrowser) {
        onGooglePopupBlocked?.();
        setError(
          isAr
            ? 'المتصفح منع نافذة Google، يمكنك التسجيل بالبريد الإلكتروني وكلمة المرور مباشرة.'
            : 'Browser blocked the Google popup. You can sign in with Email & Password below.'
        );
      } else if (res.user) {
        onSuccess(isAr ? 'تم تسجيل الدخول بحساب Google بنجاح' : 'Signed in with Google');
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

      {mode !== 'reset' ? (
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
      ) : (
        <div style={{ marginBottom: 14 }}>
          <h2 style={{ margin: '0 0 4px', fontSize: 18 }}>
            {isAr ? 'استعادة كلمة المرور' : 'Reset Password'}
          </h2>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
            {isAr
              ? 'أدخل بريدك الإلكتروني وسنرسل لك رابطاً لتعيين كلمة مرور جديدة.'
              : 'Enter your email and we will send a password reset link.'}
          </p>
        </div>
      )}

      {error ? (
        <div role="alert" className="auth-alert auth-alert-error">
          {error}
        </div>
      ) : null}

      {info ? (
        <div role="status" className="auth-alert auth-alert-success">
          {info}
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
                placeholder={isAr ? 'مثال: محمد نوار' : 'e.g. Alex Rivera'}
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
              placeholder="name@company.com"
            />
          </div>
        </label>

        {mode !== 'reset' ? (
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
        ) : null}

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

        {mode === 'signin' ? (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="text-link-btn"
              onClick={() => switchMode('reset')}
            >
              {isAr ? 'نسيت كلمة المرور؟' : 'Forgot password?'}
            </button>
          </div>
        ) : null}

        <button
          id="auth-submit-btn"
          type="submit"
          className="btn btn-primary auth-submit-btn"
          disabled={submitting}
        >
          {submitting
            ? isAr
              ? 'جاري التنفيذ...'
              : 'Please wait...'
            : mode === 'signup'
              ? isAr
                ? 'إنشاء الحساب والبدء'
                : 'Create Account'
              : mode === 'reset'
                ? isAr
                  ? 'إرسال رابط الاستعادة'
                  : 'Send Reset Link'
                : isAr
                  ? 'تسجيل الدخول'
                  : 'Sign In'}
        </button>

        {mode === 'reset' ? (
          <button
            type="button"
            className="btn btn-secondary"
            style={{ width: '100%' }}
            onClick={() => switchMode('signin')}
          >
            {isAr ? 'العودة لتسجيل الدخول' : 'Back to Sign In'}
          </button>
        ) : null}
      </form>

      {mode !== 'reset' ? (
        <>
          <div className="auth-divider">
            <span>{isAr ? 'أو المتابعة عبر' : 'or continue with'}</span>
          </div>

          <button
            id="auth-google-btn"
            type="button"
            className="btn btn-secondary auth-google-btn"
            disabled={submitting}
            onClick={handleGoogle}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
              />
            </svg>
            <span>{isAr ? 'الدخول بحساب Google' : 'Continue with Google'}</span>
          </button>
        </>
      ) : null}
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
