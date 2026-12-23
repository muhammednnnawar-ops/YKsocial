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

export function getAuthHeaders(): Record<string, string> {
  const token = getAuthToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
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
  const resp = await fetch(`${getApiBaseUrl()}${path}`, {
    method: options.method || 'GET',
    headers: getAuthHeaders(),
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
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

export async function fetchSession(): Promise<{
  user: UserProfile | null;
  appSettings?: AppSettings;
}> {
  if (!getAuthToken()) return { user: null };
  try {
    return await apiRequest<{ user: UserProfile; appSettings: AppSettings }>('/api/auth/me');
  } catch (err) {
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
      setAuthToken('');
    }
    return { user: null };
  }
}

export function logoutAccount(): void {
  setAuthToken('');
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
      return isAr ? 'كلمة المرور ضعيفة، استخدم 6 أحرف على الأقل.' : 'Password must be at least 6 characters.';
    case 'auth/invalid-credential':
      return isAr ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' : 'Incorrect email or password.';
    default:
      if (/suspended/i.test(msg)) {
        return isAr ? 'تم إيقاف هذا الحساب من قِبل الإدارة.' : 'This account has been suspended.';
      }
      if (/closed/i.test(msg)) {
        return isAr ? 'التسجيل مغلق مؤقتاً من قِبل الإدارة.' : 'Registration is currently closed.';
      }
      return msg || (isAr ? 'حدث خطأ أثناء الاتصال بالسيرفر.' : 'Connection failed. Please try again.');
  }
}
