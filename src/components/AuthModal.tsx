import React, { useState } from 'react';
import { Eye, EyeOff, Globe, Lock, Mail, Moon, Sun, User as UserIcon, X } from 'lucide-react';
import { ApiError, apiRequest, confirmEmail, loginAccount, mapAuthError, registerAccount, startSocialLogin } from '../lib/api';
import { isNativeAndroid, openInAppAuth } from '../lib/capacitorBridge';
import type { Language, ThemeMode, UserProfile } from '../types/social';

export type AuthMode = 'signin' | 'signup' | 'forgot' | 'reset' | 'verify';

/** For new passwords. Must match the server. Older accounts may still sign in with a shorter one. */
const MIN_PASSWORD = 8;

interface AuthModalProps {
  lang: Language;
  theme: ThemeMode;
  initialMode?: AuthMode;
  standalone?: boolean;
  /** From the emailed link. Needed for the 'reset' and 'verify' modes. */
  linkToken?: string;
  onPasswordReset?: () => void;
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
  linkToken = '',
  onPasswordReset,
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
  const [notice, setNotice] = useState('');

  const isAr = lang === 'ar';
  const choosesPassword = mode === 'signup' || mode === 'reset';

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError('');
    setNotice('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    const cleanEmail = email.trim();
    if (mode !== 'reset' && mode !== 'verify' && !cleanEmail) {
      setError(isAr ? 'اكتب البريد الإلكتروني.' : 'Please enter your email.');
      return;
    }
    if (choosesPassword && password.length < MIN_PASSWORD) {
      setError(
        isAr ? `كلمة المرور يجب أن تكون ${MIN_PASSWORD} أحرف على الأقل.` : `Password must be at least ${MIN_PASSWORD} characters.`
      );
      return;
    }

    if (mode === 'signup' && !fullName.trim()) {
      setError(isAr ? 'اكتب اسمك الكامل.' : 'Please enter your full name.');
      return;
    }
    if (choosesPassword && password !== confirmPassword) {
      setError(isAr ? 'كلمتا المرور غير متطابقتين.' : 'Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'forgot') {
        await apiRequest('/api/auth/forgot', { method: 'POST', body: { email: cleanEmail } });
        setNotice(
          isAr
            ? 'لو البريد ده عليه حساب، هيوصلك رابط لتغيير كلمة المرور خلال دقايق. بص في الرسايل المزعجة (Spam) كمان.'
            : 'If this email has an account, a password link will arrive in a few minutes. Check your spam folder too.'
        );
      } else if (mode === 'reset') {
        await apiRequest('/api/auth/reset', { method: 'POST', body: { token: linkToken, password } });
        onPasswordReset?.();
      } else if (mode === 'verify') {
        const user = await confirmEmail(linkToken, password);
        onSuccess(user, isAr ? 'بريدك اتأكد. أهلاً بيك في Novel Social' : 'Email confirmed. Welcome to Novel Social');
      } else if (mode === 'signup') {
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
      if (err instanceof ApiError && err.code === 'auth/verify-email') {
        // Not a mistake: the account is waiting for the link in the email
        setMode('signin');
        setNotice(mapAuthError(err, lang));
        return;
      }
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

      {mode === 'forgot' || mode === 'reset' ? (
        <div style={{ marginBottom: 14 }}>
          <h2 style={{ margin: '0 0 4px', fontSize: 18 }}>
            {mode === 'reset' ? (isAr ? 'اختار كلمة مرور جديدة' : 'Choose a new password') : isAr ? 'نسيت كلمة المرور؟' : 'Forgot your password?'}
          </h2>
          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.6, color: 'var(--text-secondary)' }}>
            {mode === 'reset'
              ? isAr ? 'بعد الحفظ هتسجّل دخول بيها على كل أجهزتك.' : 'After saving, sign in with it on all your devices.'
              : isAr ? 'اكتب بريدك وهنبعتلك رابط تختار بيه كلمة مرور جديدة.' : 'Enter your email and we will send you a link to choose a new one.'}
          </p>
        </div>
      ) : null}

      {mode === 'verify' ? (
        <div style={{ marginBottom: 14 }}>
          <h2 style={{ margin: '0 0 4px', fontSize: 18 }}>{isAr ? 'أكّد بريدك' : 'Confirm your email'}</h2>
          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.6, color: 'var(--text-secondary)' }}>
            {isAr
              ? 'اكتب كلمة المرور اللي اخترتها وقت التسجيل. لو مش إنت اللي سجلت، اقفل الصفحة دي.'
              : 'Enter the password you chose when signing up. If you did not sign up, close this page.'}
          </p>
        </div>
      ) : null}

      {mode === 'signin' || mode === 'signup' ? <div className="auth-tabs" role="tablist">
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
      </div> : null}

      {error ? (
        <div role="alert" className="auth-alert auth-alert-error">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div role="status" className="auth-alert auth-alert-success">
          {notice}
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

        {mode !== 'reset' && mode !== 'verify' ? <label className="field">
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
        </label> : null}

        {mode !== 'forgot' ? <label className="field">
          <span className="field-label">
            {mode === 'reset' ? (isAr ? 'كلمة المرور الجديدة' : 'New password') : isAr ? 'كلمة المرور' : 'Password'}
          </span>
          <div className="input-with-icon">
            <Lock size={16} className="input-icon" />
            <input
              id="auth-password-input"
              type={showPassword ? 'text' : 'password'}
              className="input"
              required
              minLength={choosesPassword ? MIN_PASSWORD : undefined}
              autoComplete={choosesPassword ? 'new-password' : 'current-password'}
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
        </label> : null}

        {mode === 'signin' || mode === 'verify' ? (
          <button
            id="auth-forgot-btn"
            type="button"
            className="text-link-btn"
            style={{ alignSelf: 'flex-start' }}
            onClick={() => switchMode('forgot')}
          >
            {isAr ? 'نسيت كلمة المرور؟' : 'Forgot your password?'}
          </button>
        ) : null}

        {choosesPassword ? (
          <label className="field">
            <span className="field-label">{isAr ? 'تأكيد كلمة المرور' : 'Confirm Password'}</span>
            <div className="input-with-icon">
              <Lock size={16} className="input-icon" />
              <input
                id="auth-confirm-password-input"
                type={showPassword ? 'text' : 'password'}
                className="input"
                required
                minLength={MIN_PASSWORD}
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
            : mode === 'verify'
              ? isAr ? 'تأكيد ودخول' : 'Confirm and sign in'
              : mode === 'forgot'
              ? isAr ? 'ابعتلي الرابط' : 'Send me the link'
              : mode === 'reset'
              ? isAr ? 'حفظ كلمة المرور' : 'Save password'
              : mode === 'signup'
              ? isAr
                ? 'إنشاء الحساب والبدء'
                : 'Create Account'
              : isAr
                ? 'تسجيل الدخول'
                : 'Sign In'}
        </button>
      </form>

      {mode === 'forgot' || mode === 'reset' || mode === 'verify' ? (
        <button
          id="auth-back-btn"
          type="button"
          className="text-link-btn"
          style={{ marginTop: 14 }}
          onClick={() => switchMode(mode === 'reset' ? 'forgot' : 'signin')}
        >
          {mode === 'reset' ? (isAr ? 'اطلب رابط جديد' : 'Ask for a new link') : isAr ? 'رجوع لتسجيل الدخول' : 'Back to sign in'}
        </button>
      ) : null}

      {mode === 'signin' || mode === 'signup' ? <><div className="auth-divider">
        <span>{isAr ? 'أو المتابعة بسرعة عبر' : 'or continue with'}</span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
        <button
          id="auth-google-btn"
          type="button"
          className="btn btn-secondary auth-google-btn"
          disabled={submitting}
          onClick={async () => {
            setError('');
            setSubmitting(true);
            try {
              await openInAppAuth(await startSocialLogin('google', isNativeAndroid()));
            } catch (err) {
              if (err instanceof ApiError) {
                setError(isAr ? 'تعذر بدء تسجيل الدخول عبر Google حالياً.' : err.message);
              } else {
                setError(isAr ? 'تعذر الاتصال بخدمة Google.' : 'Could not start Google login.');
              }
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
          <span style={{ fontSize: 13.5 }}>Google</span>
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
              await openInAppAuth(await startSocialLogin('facebook', isNativeAndroid()));
            } catch (err) {
              if (err instanceof ApiError) {
                setError(isAr ? 'تعذر بدء تسجيل الدخول عبر Facebook حالياً.' : err.message);
              } else {
                setError(isAr ? 'تعذر الاتصال بخدمة Facebook.' : 'Could not start Facebook login.');
              }
            } finally {
              setSubmitting(false);
            }
          }}
        >
          <svg width="17" height="17" viewBox="0 0 24 24" fill="#1877F2" aria-hidden="true">
            <path d="M24 12.07C24 5.41 18.63 0 12 0S0 5.41 0 12.07C0 18.1 4.39 23.09 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.96h-1.51c-1.49 0-1.95.93-1.95 1.88v2.26h3.33l-.53 3.49h-2.8V24C19.61 23.09 24 18.1 24 12.07z" />
          </svg>
          <span style={{ fontSize: 13.5 }}>Facebook</span>
        </button>
      </div></> : null}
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
