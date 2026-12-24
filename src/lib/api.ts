import { getApiBaseUrl } from './capacitorBridge';
import type { AppSettings, Language, UserProfile } from '../types/social';

const TOKEN_STORAGE_KEY = 'novel_social_auth_token';

export function getAuthToken(): string {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setAuthToken(token: string): void {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage restrictions
  }
}

/** Language and theme, remembered on this device. */
export function loadPreference<T extends string>(key: 'lang' | 'theme', allowed: readonly T[]): T {
  try {
    const saved = localStorage.getItem(`novel_social_${key}`) as T;
    return allowed.includes(saved) ? saved : allowed[0];
  } catch {
    return allowed[0];
  }
}

export function savePreference(key: 'lang' | 'theme', value: string): void {
  try {
    localStorage.setItem(`novel_social_${key}`, value);
  } catch {
    // ignore storage restrictions
  }
}

const WORKSPACE_KEY = 'novel_social_workspace';

/** Id of the joined workspace on screen, or '' for the user's own. */
export function getWorkspaceId(): string {
  try {
    return localStorage.getItem(WORKSPACE_KEY) || '';
  } catch {
    return '';
  }
}

export function setWorkspaceId(id: string): void {
  try {
    if (id) localStorage.setItem(WORKSPACE_KEY, id);
    else localStorage.removeItem(WORKSPACE_KEY);
  } catch {
    // ignore storage restrictions
  }
}

/** Fired on window when a request finds the app in maintenance, or the open workspace out of reach. */
export const MAINTENANCE_EVENT = 'novel-social:maintenance';
export const WORKSPACE_DENIED_EVENT = 'novel-social:workspace-denied';

export function getAuthHeaders(): Record<string, string> {
  const token = getAuthToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (token && getWorkspaceId()) headers['X-Workspace-Id'] = getWorkspaceId();
  return headers;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T = unknown>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const signedIn = Boolean(getAuthToken());
  const resp = await fetch(`${getApiBaseUrl()}${path}`, {
    method: options.method || 'GET',
    headers: getAuthHeaders(),
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    if (signedIn && data?.code === 'maintenance') window.dispatchEvent(new Event(MAINTENANCE_EVENT));
    if (data?.code === 'workspace/denied' && getWorkspaceId()) {
      setWorkspaceId('');
      window.dispatchEvent(new Event(WORKSPACE_DENIED_EVENT));
    }
    throw new ApiError(data?.error || `Request failed (${resp.status})`, resp.status, data?.code);
  }
  return data as T;
}

export async function registerAccount(
  displayName: string,
  email: string,
  password: string
): Promise<UserProfile> {
  const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/register', {
    method: 'POST',
    body: { displayName, email, password },
  });
  setAuthToken(res.token);
  return res.user;
}

export async function loginAccount(email: string, password: string): Promise<UserProfile> {
  const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  setAuthToken(res.token);
  return res.user;
}

/** Finishes sign-up with the emailed link and the chosen password. */
export async function confirmEmail(token: string, password: string): Promise<UserProfile> {
  const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/verify', { method: 'POST', body: { token, password } });
  setAuthToken(res.token);
  return res.user;
}

const LOGIN_VERIFIER_KEY = 'novel_social_login_verifier';

/** Starts Google / Facebook sign-in and returns the provider page to open. */
export async function startSocialLogin(provider: 'google' | 'facebook', android: boolean): Promise<string> {
  const res = await apiRequest<{ authorizationUrl: string; verifier: string }>(
    `/api/auth/oauth/${provider}/start${android ? '?client=android' : ''}`
  );
  localStorage.setItem(LOGIN_VERIFIER_KEY, res.verifier);
  return res.authorizationUrl;
}

/** Trades the one-time code from the redirect for a session. Only works where the sign-in started. */
export async function exchangeLoginCode(code: string): Promise<void> {
  const verifier = localStorage.getItem(LOGIN_VERIFIER_KEY) || '';
  localStorage.removeItem(LOGIN_VERIFIER_KEY);
  const res = await apiRequest<{ token: string }>('/api/auth/oauth/exchange', {
    method: 'POST',
    body: { code, verifier },
  });
  setAuthToken(res.token);
}

export interface LoginRedirectResult {
  status: 'none' | 'success' | 'error';
  provider: string;
  announced: boolean;
}

let loginRedirect: Promise<LoginRedirectResult> | null = null;

/** Handles the ?auth_code= / ?auth_error= return once per page load, however often it is called. */
export function consumeLoginRedirect(): Promise<LoginRedirectResult> {
  loginRedirect ??= (async (): Promise<LoginRedirectResult> => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('auth_code');
    const authError = params.get('auth_error');
    const provider = params.get('auth_provider') || authError || '';
    if (!code && !authError) return { status: 'none', provider, announced: true };
    for (const key of ['auth_code', 'auth_provider', 'auth_error']) params.delete(key);
    const query = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
    if (!code) return { status: 'error', provider, announced: false };
    try {
      await exchangeLoginCode(code);
      return { status: 'success', provider, announced: false };
    } catch {
      return { status: 'error', provider, announced: false };
    }
  })();
  return loginRedirect;
}

export async function fetchSession(): Promise<{
  user: UserProfile | null;
  appSettings?: AppSettings;
}> {
  if (!getAuthToken()) return { user: null };
  try {
    return await apiRequest<{ user: UserProfile; appSettings: AppSettings }>('/api/auth/me');
  } catch (err) {
    // The joined workspace is gone, not the session: continue in the user's own
    if (err instanceof ApiError && err.code === 'workspace/denied') return fetchSession();
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
      setAuthToken('');
    }
    return { user: null };
  }
}

export function logoutAccount(): void {
  setAuthToken('');
  setWorkspaceId('');
}

export function mapAuthError(err: unknown, lang: Language): string {
  const isAr = lang === 'ar';
  const code = err instanceof ApiError ? err.code || '' : '';
  const msg = err instanceof Error ? err.message : '';
  switch (code) {
    case 'auth/email-already-in-use':
      return isAr
        ? 'هذا البريد الإلكتروني مسجّل بالفعل. جرّب تسجيل الدخول.'
        : 'This email is already registered. Try signing in.';
    case 'auth/invalid-email':
      return isAr ? 'صيغة البريد الإلكتروني غير صحيحة.' : 'Invalid email address.';
    case 'auth/weak-password':
      return isAr ? 'كلمة المرور ضعيفة، استخدم 8 أحرف على الأقل.' : 'Password must be at least 8 characters.';
    case 'auth/invalid-credential':
      return isAr ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' : 'Incorrect email or password.';
    case 'auth/too-many-requests':
      return isAr
        ? 'محاولات كثيرة. انتظر 15 دقيقة ثم حاول مرة أخرى.'
        : 'Too many attempts. Wait 15 minutes and try again.';
    case 'auth/reset-unavailable':
      return isAr
        ? 'التطبيق مش متظبط لإرسال الإيميلات. اطلب من مسؤول التطبيق رابط لتغيير كلمة المرور.'
        : 'This app cannot send emails yet. Ask the app administrator for a password link.';
    case 'auth/verify-email':
      return isAr
        ? 'باقي خطوة: افتح بريدك واضغط على رابط التأكيد. لو مش لاقي الرسالة، بص في الرسايل المزعجة (Spam).'
        : 'One more step: open your email and use the confirmation link. If you cannot find it, check your spam folder.';
    case 'auth/email-failed':
      return isAr
        ? 'مش قادرين نبعت رسالة التأكيد. راجع البريد، أو جرّب تاني بعد شوية.'
        : 'The confirmation email could not be sent. Check the address or try again later.';
    case 'auth/verify-invalid':
      return isAr
        ? 'الرابط ده انتهى أو اتستخدم. لو لسه ما أكدتش بريدك، سجّل دخولك وهنبعتلك رابط جديد.'
        : 'This link has expired or was already used. If your email is not confirmed yet, sign in to get a new one.';
    case 'auth/reset-invalid':
      return isAr ? 'الرابط ده انتهى أو اتستخدم قبل كده. اطلب رابط جديد.' : 'This link has expired or was already used. Ask for a new one.';
    case 'auth/email-reserved':
      return isAr
        ? 'هذا البريد يسجّل الدخول عبر Google أو Facebook فقط.'
        : 'This email can only sign in with Google or Facebook.';
    case 'maintenance':
      return isAr ? 'التطبيق في صيانة دلوقتي. جرّب تاني بعد شوية.' : 'The app is under maintenance. Please try again later.';
    default:
      if (err instanceof TypeError) {
        return isAr ? 'مش قادرين نوصل للسيرفر. اتأكد من الإنترنت وجرّب تاني.' : 'Could not reach the server. Check your connection and try again.';
      }
      if (/suspended/i.test(msg)) {
        return isAr ? 'تم إيقاف هذا الحساب من قِبل الإدارة.' : 'This account has been suspended.';
      }
      if (/closed/i.test(msg)) {
        return isAr ? 'التسجيل مغلق مؤقتاً من قِبل الإدارة.' : 'Registration is currently closed.';
      }
      return msg || (isAr ? 'حدث خطأ أثناء الاتصال بالسيرفر.' : 'Connection failed. Please try again.');
  }
}
