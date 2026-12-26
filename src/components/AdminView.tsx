import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  Link2,
  Megaphone,
  RefreshCw,
  Save,
  Server,
  Shield,
  Users,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { getApiBaseUrl } from '../lib/capacitorBridge';
import { publishErrorText } from '../lib/publishing';
import type { AppSettings, Language, UserProfile } from '../types/social';
import type { PlatformIntegrationStatus } from './ChannelsView';

interface AdminViewProps {
  lang: Language;
  integrations: PlatformIntegrationStatus[];
  onRunScheduler: () => Promise<void>;
  onSettingsUpdated?: (settings: AppSettings) => void;
  onToast: (msg: string) => void;
}

interface HealthSnapshot {
  ok: boolean;
  service?: string;
  database?: string;
  geminiEnabled?: boolean;
  emailEnabled?: boolean;
  schedulerActive?: boolean;
}

export const AdminView: React.FC<AdminViewProps> = ({
  lang,
  integrations,
  onRunScheduler,
  onSettingsUpdated,
  onToast,
}) => {
  const isAr = lang === 'ar';
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [stats, setStats] = useState({ users: 0, businesses: 0, accounts: 0, posts: 0 });
  const [health, setHealth] = useState<HealthSnapshot | null>(null);
  const [appReleaseVersion, setAppReleaseVersion] = useState<string>('');
  const [runningCron, setRunningCron] = useState(false);
  const [loading, setLoading] = useState(true);
  const [resetLink, setResetLink] = useState<{ uid: string; url: string } | null>(null);

  const [settings, setSettings] = useState<AppSettings>({
    appName: 'Novel Social',
    announcement: '',
    registrationOpen: true,
    maintenanceMode: false,
    geminiModel: 'gemini-2.5-flash',
  });
  const [savingSettings, setSavingSettings] = useState(false);

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    try {
      const [overview, healthRes, versionRes] = await Promise.all([
        apiRequest<{
          users: UserProfile[];
          stats: { users: number; businesses: number; accounts: number; posts: number };
          settings: AppSettings;
        }>('/api/admin/overview'),
        fetch(`${getApiBaseUrl()}/api/health`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch(`${getApiBaseUrl()}/api/app/version`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      setUsers(overview.users || []);
      setStats(overview.stats || { users: 0, businesses: 0, accounts: 0, posts: 0 });
      if (overview.settings) {
        setSettings({
          ...overview.settings,
          geminiModel: overview.settings.geminiModel || 'gemini-2.5-flash',
        });
      }
      if (healthRes) setHealth(healthRes);
      if (versionRes?.version) setAppReleaseVersion(`v${versionRes.version} (build ${versionRes.versionCode || 1})`);
    } catch (err) {
      onToast(publishErrorText(err, lang, 'Failed to load admin console'));
    } finally {
      setLoading(false);
    }
  }, [lang, onToast]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await apiRequest('/api/admin/settings', { method: 'PUT', body: settings });
      onSettingsUpdated?.(settings);
      onToast(isAr ? 'تم حفظ إعدادات التطبيق العامة' : 'Global app settings saved');
    } catch (err) {
      onToast(publishErrorText(err, lang, 'Failed to save settings'));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleUpdateUser = async (
    uid: string,
    patch: Partial<Pick<UserProfile, 'plan' | 'status' | 'role'>>
  ) => {
    try {
      await apiRequest(`/api/admin/users/${uid}`, { method: 'PATCH', body: patch });
      setUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, ...patch } : u)));
      onToast(isAr ? 'تم تحديث بيانات المستخدم' : 'User updated');
    } catch (err) {
      onToast(publishErrorText(err, lang, 'Failed to update user'));
    }
  };

  const handleResetLink = async (u: UserProfile) => {
    if (
      !window.confirm(
        isAr
          ? `تعمل رابط كلمة مرور جديدة لـ ${u.email}؟\n\nأي حد معاه الرابط يقدر يدخل الحساب، فابعته لصاحبه بس. الرابط شغال 24 ساعة ولمرة واحدة.`
          : `Create a new password link for ${u.email}?\n\nAnyone with the link can get into the account, so send it only to its owner. It works once, for 24 hours.`
      )
    ) {
      return;
    }
    try {
      const { resetUrl } = await apiRequest<{ resetUrl: string }>(`/api/admin/users/${u.uid}/reset-link`, { method: 'POST' });
      setResetLink({ uid: u.uid, url: resetUrl });
    } catch (err) {
      onToast(publishErrorText(err, lang, 'Could not create the link'));
    }
  };

  const copyResetLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      onToast(isAr ? 'الرابط اتنسخ' : 'Link copied');
    } catch {
      (document.getElementById('admin-reset-link') as HTMLInputElement | null)?.select();
    }
  };

  const configuredOAuthCount = integrations.filter((i) => i.oauthConfigured).length;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Shield size={24} style={{ color: 'var(--accent)' }} />
            <span>{isAr ? 'لوحة تحكم مدير التطبيق (Super Admin)' : 'Super Admin Console'}</span>
          </h1>
          <p className="page-subtitle">
            {isAr
              ? 'إدارة المستخدمين، قاعدة بيانات MySQL، حالة السيرفر، وإعدادات Novel Social العامة.'
              : 'Manage users, HostArmada MySQL database, server health, and Novel Social global settings.'}
          </p>
        </div>
        <div className="page-header-actions">
          <button type="button" className="btn btn-secondary" onClick={loadAdminData} disabled={loading}>
            <RefreshCw size={15} /> {isAr ? 'تحديث' : 'Refresh'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={runningCron}
            onClick={async () => {
              setRunningCron(true);
              try {
                await onRunScheduler();
              } finally {
                setRunningCron(false);
              }
            }}
          >
            <Clock size={15} />
            <span>{runningCron ? '...' : isAr ? 'تشغيل الجدولة الآن' : 'Run Scheduler Now'}</span>
          </button>
        </div>
      </div>

      {/* Global KPIs */}
      <div className="kpi-grid">
        <div className="card card-pad">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
              {isAr ? 'إجمالي المستخدمين' : 'Total Users'}
            </span>
            <Users size={16} style={{ color: 'var(--accent)' }} />
          </div>
          <div className="tabular" style={{ fontSize: 26, fontWeight: 800 }}>
            {stats.users}
          </div>
        </div>

        <div className="card card-pad">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
              {isAr ? 'إجمالي الأنشطة (Businesses)' : 'Total Businesses'}
            </span>
            <Building2 size={16} style={{ color: 'var(--emerald)' }} />
          </div>
          <div className="tabular" style={{ fontSize: 26, fontWeight: 800 }}>
            {stats.businesses}
          </div>
        </div>

        <div className="card card-pad">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
              {isAr ? 'القنوات المربوطة' : 'Connected Channels'}
            </span>
            <Link2 size={16} style={{ color: 'var(--amber)' }} />
          </div>
          <div className="tabular" style={{ fontSize: 26, fontWeight: 800 }}>
            {stats.accounts}
          </div>
        </div>

        <div className="card card-pad">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
              {isAr ? 'إجمالي المنشورات' : 'Total Posts'}
            </span>
            <Activity size={16} style={{ color: 'var(--accent)' }} />
          </div>
          <div className="tabular" style={{ fontSize: 26, fontWeight: 800 }}>
            {stats.posts}
          </div>
        </div>
      </div>

      {/* System Health + Global Settings */}
      <div className="grid-2">
        <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Server size={18} style={{ color: 'var(--accent)' }} />
            <h2 className="card-title">{isAr ? 'حالة السيرفر وقاعدة البيانات' : 'Server & MySQL Health'}</h2>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="admin-status-row">
              <span>{isAr ? 'سيرفر التطبيق (HostArmada)' : 'Application Server'}</span>
              <span className={`status-pill ${health?.ok ? 'status-connected' : 'status-failed'}`}>
                <CheckCircle2 size={12} /> {health?.ok ? (isAr ? 'يعمل بنجاح' : 'Online') : (isAr ? 'غير متصل' : 'Offline')}
              </span>
            </div>
            <div className="admin-status-row">
              <span>{isAr ? 'قاعدة البيانات (MySQL Local)' : 'Database (HostArmada MySQL)'}</span>
              <span className={`status-pill ${health?.database === 'mysql' ? 'status-connected' : 'status-failed'}`}>
                {health?.database === 'mysql' ? 'MySQL Connected' : 'Disconnected'}
              </span>
            </div>
            <div className="admin-status-row">
              <span>{isAr ? 'مجدول النشر التلقائي' : 'Background Scheduler'}</span>
              <span className={`status-pill ${health?.schedulerActive ? 'status-connected' : 'status-paused'}`}>
                {health?.schedulerActive ? (isAr ? 'نشط' : 'Active') : (isAr ? 'متوقف' : 'Paused')}
              </span>
            </div>
            <div className="admin-status-row">
              <span>{isAr ? 'منصات OAuth المفعّلة' : 'Configured OAuth Platforms'}</span>
              <span className="status-pill status-connected tabular">
                <bdi dir="ltr">{configuredOAuthCount} / {integrations.length || 7}</bdi>
              </span>
            </div>
            <div className="admin-status-row">
              <span>{isAr ? 'الذكاء الاصطناعي (Gemini)' : 'AI writing (Gemini)'}</span>
              <span className={`status-pill ${health?.geminiEnabled ? 'status-connected' : 'status-paused'}`}>
                {health?.geminiEnabled ? (isAr ? 'متفعّل' : 'Enabled') : isAr ? 'مش متفعّل: نصوص جاهزة بس' : 'Off: ready-made text only'}
              </span>
            </div>
            <div className="admin-status-row">
              <span>{isAr ? 'إيميلات التأكيد وكلمة المرور' : 'Confirmation and password emails'}</span>
              <span className={`status-pill ${health?.emailEnabled ? 'status-connected' : 'status-paused'}`}>
                {health?.emailEnabled ? (isAr ? 'متفعّل' : 'Enabled') : isAr ? 'مش متفعّل: ابعت الرابط بنفسك' : 'Off: send links yourself'}
              </span>
            </div>
            {appReleaseVersion ? (
              <div className="admin-status-row">
                <span>{isAr ? 'آخر إصدار لتطبيق Android' : 'Latest Android APK Release'}</span>
                <span className="status-pill status-active mono">{appReleaseVersion}</span>
              </div>
            ) : null}
          </div>
        </section>

        <form className="card card-pad" onSubmit={handleSaveSettings} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Megaphone size={18} style={{ color: 'var(--accent)' }} />
            <h2 className="card-title">{isAr ? 'إعدادات التطبيق العامة' : 'Global App Settings'}</h2>
          </div>

          <label className="field">
            <span className="field-label">{isAr ? 'اسم التطبيق' : 'App Name'}</span>
            <input
              className="input"
              value={settings.appName}
              onChange={(e) => setSettings((s) => ({ ...s, appName: e.target.value }))}
              maxLength={80}
            />
          </label>

          <label className="field">
            <span className="field-label">
              {isAr ? 'موديل الذكاء الاصطناعي لكتابة المحتوى والردود' : 'AI Content & Reply Model (Gemini)'}
            </span>
            <select
              className="select"
              value={settings.geminiModel || 'gemini-2.5-flash'}
              onChange={(e) => setSettings((s) => ({ ...s, geminiModel: e.target.value }))}
            >
              <option value="gemini-2.5-flash">
                {isAr
                  ? 'Gemini 2.5 Flash: الأنسب للشغل اليومي (سريع + ذكي + اقتصادي) [موصى به]'
                  : 'Gemini 2.5 Flash: Best for daily social content (Fast + Smart) [Recommended]'}
              </option>
              <option value="gemini-2.5-pro">
                {isAr
                  ? 'Gemini 2.5 Pro: للحملات الاستراتيجية والكتابة الإبداعية المتقدمة'
                  : 'Gemini 2.5 Pro: Deep strategic campaigns & advanced copywriting'}
              </option>
              <option value="gemini-2.0-flash">
                {isAr
                  ? 'Gemini 2.0 Flash: خفيف وسريع جداً للردود الفورية'
                  : 'Gemini 2.0 Flash: Lightweight & ultra-fast for quick replies'}
              </option>
            </select>
          </label>

          <label className="field">
            <span className="field-label">{isAr ? 'رسالة إعلان عامة للمستخدمين (اختياري)' : 'Global Announcement Banner'}</span>
            <input
              className="input"
              value={settings.announcement}
              onChange={(e) => setSettings((s) => ({ ...s, announcement: e.target.value }))}
              placeholder={isAr ? 'مثال: تم تفعيل الربط الرسمي مع فيسبوك وإنستجرام!' : 'e.g. Official Meta OAuth is now live!'}
              maxLength={400}
            />
          </label>

          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={settings.registrationOpen}
                onChange={(e) => setSettings((s) => ({ ...s, registrationOpen: e.target.checked }))}
              />
              <span>{isAr ? 'فتح التسجيل للمستخدمين الجدد' : 'Allow New Registrations'}</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={settings.maintenanceMode}
                onChange={(e) => setSettings((s) => ({ ...s, maintenanceMode: e.target.checked }))}
              />
              <span>{isAr ? 'وضع الصيانة' : 'Maintenance Mode'}</span>
            </label>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-primary btn-sm" disabled={savingSettings}>
              <Save size={14} /> {savingSettings ? '...' : isAr ? 'حفظ الإعدادات' : 'Save Settings'}
            </button>
          </div>
        </form>
      </div>

      {/* Registered Users Management */}
      <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="card-header" style={{ marginBottom: 0 }}>
          <h2 className="card-title">
            {isAr ? 'المستخدمون المسجّلون' : 'Registered Users'} ({users.length})
          </h2>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {users.map((u) => (
            <div key={u.uid} className="admin-user-row">
              <div style={{ flex: 1, minWidth: 180 }}>
                <div style={{ fontWeight: 700, fontSize: 14.5, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span>{u.displayName || u.email}</span>
                  {u.role === 'admin' ? <span className="status-pill status-connected">Admin</span> : null}
                  <span className={`status-pill ${u.status === 'suspended' ? 'status-failed' : 'status-active'}`}>
                    {u.status === 'suspended' ? (isAr ? 'موقوف' : 'Suspended') : (isAr ? 'نشط' : 'Active')}
                  </span>
                  {u.emailPending ? <span className="status-pill status-paused">{isAr ? 'لسه ما أكدش بريده' : 'Email not confirmed'}</span> : null}
                </div>
                <div className="mono" style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                  {u.email}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <select
                  className="select"
                  style={{ width: 120, paddingTop: 6, paddingBottom: 6, fontSize: 12.5 }}
                  value={u.plan || 'free'}
                  onChange={(e) => handleUpdateUser(u.uid, { plan: e.target.value as UserProfile['plan'] })}
                  aria-label="User plan"
                >
                  <option value="free">Free</option>
                  <option value="pro">Pro</option>
                  <option value="agency">Agency</option>
                </select>

                {u.role !== 'admin' && u.status !== 'suspended' ? (
                  <button type="button" className="btn btn-sm btn-secondary" onClick={() => handleResetLink(u)}>
                    <KeyRound size={14} /> {isAr ? 'رابط كلمة المرور' : 'Password link'}
                  </button>
                ) : null}

                {u.role !== 'admin' ? (
                  <button
                    type="button"
                    className={`btn btn-sm ${u.status === 'suspended' ? 'btn-primary' : 'btn-danger-soft'}`}
                    onClick={() =>
                      handleUpdateUser(u.uid, {
                        status: u.status === 'suspended' ? 'active' : 'suspended',
                      })
                    }
                  >
                    {u.status === 'suspended' ? (isAr ? 'تفعيل' : 'Activate') : (isAr ? 'إيقاف' : 'Suspend')}
                  </button>
                ) : null}
              </div>

              {resetLink?.uid === u.uid ? (
                <div style={{ flexBasis: '100%', display: 'flex', gap: 8 }}>
                  <input
                    id="admin-reset-link"
                    className="input mono"
                    dir="ltr"
                    readOnly
                    value={resetLink.url}
                    onFocus={(e) => e.target.select()}
                    aria-label={isAr ? 'رابط كلمة المرور' : 'Password link'}
                  />
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => copyResetLink(resetLink.url)}>
                    <Copy size={14} /> {isAr ? 'نسخ' : 'Copy'}
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </section>
    </>
  );
};
