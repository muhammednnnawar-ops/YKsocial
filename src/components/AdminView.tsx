import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  Activity,
  Building2,
  CheckCircle2,
  Clock,
  Link2,
  Megaphone,
  Save,
  Server,
  Shield,
  Users,
} from 'lucide-react';
import { getApiBaseUrl } from '../lib/capacitorBridge';
import { db } from '../lib/firebase';
import type { AppSettings, Language, UserProfile } from '../types/social';
import type { PlatformIntegrationStatus } from './ChannelsView';

interface AdminViewProps {
  lang: Language;
  integrations: PlatformIntegrationStatus[];
  onRunScheduler: () => Promise<void>;
  onToast: (msg: string) => void;
}

interface HealthSnapshot {
  ok: boolean;
  service?: string;
  geminiEnabled?: boolean;
  schedulerActive?: boolean;
  timestamp?: string;
}

export const AdminView: React.FC<AdminViewProps> = ({
  lang,
  integrations,
  onRunScheduler,
  onToast,
}) => {
  const isAr = lang === 'ar';
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [bizCount, setBizCount] = useState(0);
  const [accountCount, setAccountCount] = useState(0);
  const [postCount, setPostCount] = useState(0);
  const [health, setHealth] = useState<HealthSnapshot | null>(null);
  const [runningCron, setRunningCron] = useState(false);

  const [settings, setSettings] = useState<AppSettings>({
    appName: 'Novel Social',
    announcement: '',
    registrationOpen: true,
    maintenanceMode: false,
  });
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    const unsubs: Unsubscribe[] = [];

    unsubs.push(
      onSnapshot(
        collection(db, 'users'),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ uid: d.id, ...(d.data() as Omit<UserProfile, 'uid'>) }))
            .sort((a, b) => (b.lastSeenAt || '').localeCompare(a.lastSeenAt || ''));
          setUsers(list);
        },
        () => {}
      ),
      onSnapshot(collection(db, 'businesses'), (snap) => setBizCount(snap.size), () => {}),
      onSnapshot(collection(db, 'socialAccounts'), (snap) => setAccountCount(snap.size), () => {}),
      onSnapshot(collection(db, 'posts'), (snap) => setPostCount(snap.size), () => {}),
      onSnapshot(
        doc(db, 'appSettings', 'global'),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as Partial<AppSettings>;
            setSettings({
              appName: data.appName || 'Novel Social',
              announcement: data.announcement || '',
              registrationOpen: data.registrationOpen !== false,
              maintenanceMode: Boolean(data.maintenanceMode),
              updatedAt: data.updatedAt,
            });
          }
        },
        () => {}
      )
    );

    fetch(`${getApiBaseUrl()}/api/health`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setHealth(data);
      })
      .catch(() => {});

    return () => {
      unsubs.forEach((u) => u());
    };
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await setDoc(
        doc(db, 'appSettings', 'global'),
        {
          appName: settings.appName.trim().slice(0, 80) || 'Novel Social',
          announcement: settings.announcement.trim().slice(0, 400),
          registrationOpen: settings.registrationOpen,
          maintenanceMode: settings.maintenanceMode,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      onToast(isAr ? 'تم حفظ إعدادات التطبيق العامة' : 'Global app settings saved');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleUpdateUser = async (
    uid: string,
    patch: Partial<Pick<UserProfile, 'plan' | 'status' | 'role'>>
  ) => {
    try {
      await updateDoc(doc(db, 'users', uid), patch);
      onToast(isAr ? 'تم تحديث بيانات المستخدم' : 'User updated');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update user');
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
              ? 'إدارة المستخدمين، مراقبة الأنشطة والمنشورات، وحالة السيرفر وإعدادات التطبيق العامة.'
              : 'Manage users, monitor global workspaces, server health, and system-wide settings.'}
          </p>
        </div>
        <div className="page-header-actions">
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
            {users.length}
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
            {bizCount}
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
            {accountCount}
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
            {postCount}
          </div>
        </div>
      </div>

      {/* System Health + Global Settings */}
      <div className="grid-2">
        <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Server size={18} style={{ color: 'var(--accent)' }} />
            <h2 className="card-title">{isAr ? 'حالة السيرفر والتكاملات' : 'Server & Integrations Health'}</h2>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="admin-status-row">
              <span>{isAr ? 'سيرفر التطبيق (HostArmada API)' : 'Application Server'}</span>
              <span className={`status-pill ${health?.ok ? 'status-connected' : 'status-failed'}`}>
                <CheckCircle2 size={12} /> {health?.ok ? (isAr ? 'يعمل بنجاح' : 'Online') : (isAr ? 'غير متصل' : 'Offline')}
              </span>
            </div>
            <div className="admin-status-row">
              <span>{isAr ? 'مجدول النشر التلقائي (Background Scheduler)' : 'Background Scheduler'}</span>
              <span className={`status-pill ${health?.schedulerActive ? 'status-connected' : 'status-paused'}`}>
                {health?.schedulerActive ? (isAr ? 'نشط' : 'Active') : (isAr ? 'متوقف' : 'Paused')}
              </span>
            </div>
            <div className="admin-status-row">
              <span>{isAr ? 'الذكاء الاصطناعي (Gemini AI)' : 'Gemini AI'}</span>
              <span className={`status-pill ${health?.geminiEnabled ? 'status-connected' : 'status-scheduled'}`}>
                {health?.geminiEnabled ? (isAr ? 'مفعّل' : 'Configured') : (isAr ? 'وضع ذكي بديل' : 'Fallback Mode')}
              </span>
            </div>
            <div className="admin-status-row">
              <span>{isAr ? 'منصات OAuth المفعّلة' : 'Configured OAuth Platforms'}</span>
              <span className="status-pill status-connected tabular">{configuredOAuthCount} / 6</span>
            </div>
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
            <span className="field-label">{isAr ? 'رسالة إعلان عامة للمستخدمين (اختياري)' : 'Global Announcement Banner'}</span>
            <input
              className="input"
              value={settings.announcement}
              onChange={(e) => setSettings((s) => ({ ...s, announcement: e.target.value }))}
              placeholder={isAr ? 'مثال: تم إضافة دعم النشر التلقائي على تيك توك!' : 'e.g. TikTok auto-publishing is now live!'}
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

        {users.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)' }}>
            {isAr ? 'سيظهر المستخدمون هنا تلقائياً فور تسجيل دخولهم.' : 'Users will appear here automatically upon sign-in.'}
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {users.map((u) => (
              <div key={u.uid} className="admin-user-row">
                <div style={{ flex: 1, minWidth: 180 }}>
                  <div style={{ fontWeight: 700, fontSize: 14.5, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span>{u.displayName || u.email}</span>
                    {u.role === 'admin' ? (
                      <span className="status-pill status-connected">Admin</span>
                    ) : null}
                    <span className={`status-pill ${u.status === 'suspended' ? 'status-failed' : 'status-active'}`}>
                      {u.status === 'suspended' ? (isAr ? 'موقوف' : 'Suspended') : (isAr ? 'نشط' : 'Active')}
                    </span>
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
                    onChange={(e) =>
                      handleUpdateUser(u.uid, { plan: e.target.value as UserProfile['plan'] })
                    }
                    aria-label="User plan"
                  >
                    <option value="free">Free</option>
                    <option value="pro">Pro</option>
                    <option value="agency">Agency</option>
                  </select>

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
                      {u.status === 'suspended'
                        ? isAr
                          ? 'تفعيل'
                          : 'Activate'
                        : isAr
                          ? 'إيقاف'
                          : 'Suspend'}
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
};
