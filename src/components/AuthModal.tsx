import React, { useState } from 'react';
import { Eye, EyeOff, Globe, Lock, Mail, Moon, Sun, User as UserIcon, X } from 'lucide-react';
import { loginAccount, mapAuthError, registerAccount } from '../lib/api';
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
