import React, { useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  FolderKanban,
  Link2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Server,
  Settings,
  Smartphone,
  Trash2,
} from 'lucide-react';
import type { TranslationBundle } from '../i18n/translations';
import {
  getApiBaseUrl,
  getCustomServerUrl,
  getRuntimePlatform,
  setCustomServerUrl,
} from '../lib/capacitorBridge';
import {
  PLATFORM_LIST,
  type Business,
  type Language,
  type PlatformId,
  type SocialAccount,
} from '../types/social';
import { DIRECT_PUBLISH_PLATFORMS } from '../lib/publishing';
import { PlatformBadge } from './PlatformBadge';

export interface PlatformIntegrationStatus {
  platform: PlatformId;
  oauthConfigured: boolean;
  envVars: string[];
  callbackUrl: string;
  webhookEndpoint: string;
}

const DEVELOPER_PORTALS: Record<PlatformId, { labelAr: string; labelEn: string; url: string }> = {
  facebook: {
    labelAr: 'بوابة مطوري Meta (Facebook)',
    labelEn: 'Meta for Developers',
    url: 'https://developers.facebook.com/apps/',
  },
  instagram: {
    labelAr: 'بوابة مطوري Meta (Instagram Graph)',
    labelEn: 'Meta Instagram Graph API',
    url: 'https://developers.facebook.com/docs/instagram-platform/',
  },
  tiktok: {
    labelAr: 'بوابة مطوري TikTok',
    labelEn: 'TikTok for Developers',
    url: 'https://developers.tiktok.com/',
  },
  x: {
    labelAr: 'بوابة مطوري X (Twitter)',
    labelEn: 'X Developer Portal',
    url: 'https://developer.x.com/en/portal/dashboard',
  },
  linkedin: {
    labelAr: 'بوابة مطوري LinkedIn',
    labelEn: 'LinkedIn Developers',
    url: 'https://www.linkedin.com/developers/apps',
  },
  youtube: {
    labelAr: 'Google Cloud (YouTube Data API)',
    labelEn: 'Google Cloud YouTube API',
    url: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com',
  },
  snapchat: {
    labelAr: 'بوابة مطوري Snapchat (Snap Kit / Business)',
    labelEn: 'Snapchat for Developers',
    url: 'https://developers.snap.com/',
  },
};

const DEFAULT_ENV_VARS: Record<PlatformId, string[]> = {
  facebook: ['META_APP_ID', 'META_APP_SECRET'],
  instagram: ['META_APP_ID', 'META_APP_SECRET'],
  tiktok: ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'],
  x: ['X_CLIENT_ID', 'X_CLIENT_SECRET'],
  linkedin: ['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET'],
  youtube: ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET'],
  snapchat: ['SNAPCHAT_CLIENT_ID', 'SNAPCHAT_CLIENT_SECRET'],
};

interface ChannelsViewProps {
  t: TranslationBundle;
  lang: Language;
  accounts: SocialAccount[];
  businesses?: Business[];
  integrations: PlatformIntegrationStatus[];
  onAddChannel: (payload: {
    platform: PlatformId;
    displayName: string;
    handle: string;
    followersCount: number;
    autoPublish: boolean;
    webhookUrl: string;
  }) => Promise<boolean>;
  onStartOAuth: (platform: PlatformId) => Promise<void>;
  onRunScheduler: () => Promise<void>;
  onToggleStatus: (acc: SocialAccount) => Promise<void>;
  onToggleAutoPublish: (acc: SocialAccount) => Promise<void>;
  onSaveWebhook: (acc: SocialAccount, webhookUrl: string) => Promise<void>;
  onMoveChannelBusiness?: (acc: SocialAccount, businessId: string) => Promise<void>;
  onOpenBusinesses?: () => void;
  onDeleteChannel: (id: string) => Promise<void>;
  /** Linking an account with OAuth stores its token under the owner, so only the owner may do it. */
  mayLink: boolean;
  onSaveServerUrl: (url: string) => void;
}

export const ChannelsView: React.FC<ChannelsViewProps> = ({
  t,
  lang,
  accounts,
  businesses = [],
  integrations,
  onAddChannel,
  onStartOAuth,
  onRunScheduler,
  onToggleStatus,
  onToggleAutoPublish,
  onSaveWebhook,
  onMoveChannelBusiness,
  onOpenBusinesses,
  onDeleteChannel,
  mayLink,
  onSaveServerUrl,
}) => {
  const [showAdd, setShowAdd] = useState(false);
  const [platform, setPlatform] = useState<PlatformId>('instagram');
  const [displayName, setDisplayName] = useState('');
  const [handle, setHandle] = useState('');
  const [followers, setFollowers] = useState('');
  const [autoPublish, setAutoPublish] = useState(true);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookEdit, setWebhookEdit] = useState<{ id: string; url: string } | null>(null);
  const [serverInput, setServerInput] = useState(() => getCustomServerUrl());
  const [runningCron, setRunningCron] = useState(false);
  const [expandedPlatform, setExpandedPlatform] = useState<PlatformId | null>(null);
  const [showAdvancedDev, setShowAdvancedDev] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const runtime = getRuntimePlatform();
  const isAr = lang === 'ar';
  const baseUrl =
    getApiBaseUrl() || (typeof window !== 'undefined' ? window.location.origin : 'https://social.novelallin.com');

  const connectedPlatformsCount = new Set(
    accounts.filter((a) => a.status === 'connected').map((a) => a.platform)
  ).size;

  const openQuickAdd = (pl: PlatformId) => {
    setPlatform(pl);
    setShowAdd(true);
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim() || !handle.trim()) return;
    const added = await onAddChannel({
      platform,
      displayName: displayName.trim().slice(0, 100),
      handle: handle.trim().slice(0, 80),
      followersCount: Math.max(0, Number(followers) || 0),
      autoPublish,
      webhookUrl: webhookUrl.trim().slice(0, 300),
    });
    if (!added) return;
    setDisplayName('');
    setHandle('');
    setFollowers('');
    setWebhookUrl('');
    setShowAdd(false);
  };

  const handleServerSave = () => {
    setCustomServerUrl(serverInput);
    onSaveServerUrl(serverInput.trim());
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t.channels.title}</h1>
          <p className="page-subtitle">
            {isAr
              ? `تم ربط ${connectedPlatformsCount} من أصل ${PLATFORM_LIST.length} منصات سوشيال ميديا — مع تجديد تلقائي للتوكنات.`
              : `${connectedPlatformsCount} of ${PLATFORM_LIST.length} social platforms connected — with automatic token renewal.`}
          </p>
        </div>
        <div className="page-header-actions">
          {mayLink && onOpenBusinesses && accounts.length > 0 ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onOpenBusinesses}
            >
              <FolderKanban size={15} /> {isAr ? 'تنظيم الصفحات بالأنشطة' : 'Organize by Business'}
            </button>
          ) : null}
          <button id="channels-add-btn" className="btn btn-primary" onClick={() => setShowAdd(true)}>
            <Plus size={15} /> {t.actions.addChannel}
          </button>
        </div>
      </div>

      {/* Unified Platform Connection Hub */}
      <section className="card card-pad">
        <div className="card-header" style={{ marginBottom: 14 }}>
          <div>
            <h2 className="card-title">{t.channels.oauthSectionTitle}</h2>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
              {isAr
                ? `اربط أي منصة من الـ ${PLATFORM_LIST.length} عبر OAuth 2.0 الرسمي أو عبر رابط Webhook مباشر (Make / Zapier / n8n).`
                : `Connect any of the ${PLATFORM_LIST.length} platforms via official OAuth 2.0 or a direct HTTPS Webhook (Make / Zapier / n8n).`}
            </p>
          </div>
          <span className="status-pill status-connected tabular">
            {connectedPlatformsCount} / {PLATFORM_LIST.length}
          </span>
        </div>

        <div className="grid-3">
          {PLATFORM_LIST.map((pl) => {
            const info = integrations.find((i) => i.platform === pl.id);
            const ready = Boolean(info?.oauthConfigured);
            const linkedCount = accounts.filter(
              (a) => a.platform === pl.id && a.status === 'connected'
            ).length;
            const callbackUrl = info?.callbackUrl || `${baseUrl}/api/oauth/${pl.id}/callback`;
            const webhookEndpoint = info?.webhookEndpoint || `${baseUrl}/api/webhooks/${pl.id}`;
            const envVars = info?.envVars || DEFAULT_ENV_VARS[pl.id];
            const portal = DEVELOPER_PORTALS[pl.id];
            const isExpanded = expandedPlatform === pl.id;

            return (
              <div key={pl.id} className="platform-hub-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <PlatformBadge platform={pl.id} lang={lang} />
                  {linkedCount > 0 ? (
                    <span className="status-pill status-connected">
                      <CheckCircle2 size={12} />{' '}
                      {isAr ? `${linkedCount} متصل` : `${linkedCount} linked`}
                    </span>
                  ) : (
                    <span className={`status-pill ${ready ? 'status-connected' : 'status-scheduled'}`}>
                      {ready ? t.channels.oauthReady : isAr ? 'جاهز للربط' : 'Ready to link'}
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {mayLink ? <button
                    type="button"
                    className={`btn btn-sm ${ready ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ flex: 1, minWidth: 110 }}
                    onClick={() => onStartOAuth(pl.id)}
                  >
                    <ExternalLink size={13} /> {isAr ? 'ربط OAuth' : 'OAuth Connect'}
                  </button> : null}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ flex: 1, minWidth: 110 }}
                    onClick={() => openQuickAdd(pl.id)}
                  >
                    <Link2 size={13} /> {isAr ? 'ربط سريع' : 'Quick Link'}
                  </button>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {DIRECT_PUBLISH_PLATFORMS.includes(pl.id)
                    ? isAr ? 'نشر مباشر بعد ربط OAuth' : 'Publishes directly after OAuth'
                    : isAr ? 'النشر عن طريق Webhook بس. الربط بـ OAuth بيعرّف الحساب من غير نشر' : 'Publishes through a webhook only. OAuth identifies the account but does not publish'}
                </div>

                <button
                  type="button"
                  className="platform-dev-toggle"
                  onClick={() => setExpandedPlatform(isExpanded ? null : pl.id)}
                >
                  <span>{isAr ? 'إعدادات المطور وروابط الربط' : 'Developer Callback & Webhook'}</span>
                  {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>

                {isExpanded ? (
                  <div className="platform-dev-box">
                    <div>
                      <div className="platform-dev-label">OAuth Callback URL</div>
                      <div className="platform-copy-row">
                        <span className="mono platform-copy-val">{callbackUrl}</span>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 28, height: 28 }}
                          onClick={() => copyText(`cb-${pl.id}`, callbackUrl)}
                          aria-label="Copy callback URL"
                        >
                          {copiedKey === `cb-${pl.id}` ? <Check size={13} /> : <Copy size={13} />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="platform-dev-label">Webhook Endpoint</div>
                      <div className="platform-copy-row">
                        <span className="mono platform-copy-val">{webhookEndpoint}</span>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 28, height: 28 }}
                          onClick={() => copyText(`wh-${pl.id}`, webhookEndpoint)}
                          aria-label="Copy webhook URL"
                        >
                          {copiedKey === `wh-${pl.id}` ? <Check size={13} /> : <Copy size={13} />}
                        </button>
                      </div>
                      <p style={{ margin: '6px 0 0', fontSize: 12, lineHeight: 1.6, color: 'var(--text-muted)' }}>
                        {isAr
                          ? <>عشان الردود من صندوق الوارد توصل للعميل، ابعت مع كل رسالة <bdi className="mono">replyUrl</bdi> (رابط HTTPS بيستقبل الرد) و <bdi className="mono">messageId</bdi>.</>
                          : <>To deliver inbox replies to the customer, send <span className="mono">replyUrl</span> (an HTTPS address that receives the reply) and <span className="mono">messageId</span> with every message.</>}
                      </p>
                    </div>

                    <div>
                      <div className="platform-dev-label">.env Keys</div>
                      <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        {envVars.join(' , ')}
                      </div>
                    </div>

                    <a
                      href={portal.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-link-btn"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12 }}
                    >
                      <ExternalLink size={12} />
                      <span>{isAr ? portal.labelAr : portal.labelEn}</span>
                    </a>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      {/* Connected Channels List */}
      {accounts.length > 0 ? (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 className="card-title" style={{ margin: 0 }}>
            {isAr ? 'القنوات المربوطة حالياً' : 'Connected Accounts'} ({accounts.length})
          </h2>
          <div className="grid-3">
            {accounts.map((acc) => (
              <article key={acc.id} className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <PlatformBadge platform={acc.platform} lang={lang} />
                  <span className={`status-pill status-${acc.status}`}>
                    {t.channels[acc.status]}
                  </span>
                </div>

                <div>
                  <div style={{ fontWeight: 700, fontSize: 16 }}>{acc.displayName}</div>
                  <div className="mono" style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                    {acc.handle}
                  </div>
                  {acc.oauthConnected && acc.status === 'connected' ? (
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        fontSize: 11.5,
                        color: 'var(--emerald)',
                        marginTop: 5,
                        fontWeight: 600,
                      }}
                    >
                      <RefreshCw size={11} />
                      <span>
                        {DIRECT_PUBLISH_PLATFORMS.includes(acc.platform)
                          ? isAr ? 'توكن دائم • تجديد تلقائي نشط' : 'Permanent token • Auto-renew active'
                          : isAr ? 'تجديد تلقائي للتوكن نشط' : 'Auto-renew active'}
                      </span>
                    </div>
                  ) : null}
                  {acc.webhookUrl ? (
                    <div
                      className="mono"
                      style={{
                        fontSize: 11,
                        color: 'var(--emerald)',
                        marginTop: 4,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Webhook: {acc.webhookUrl}
                    </div>
                  ) : null}
                  {!acc.webhookUrl && !(acc.oauthConnected && DIRECT_PUBLISH_PLATFORMS.includes(acc.platform)) ? (
                    <div style={{ fontSize: 12, color: 'var(--amber)', marginTop: 4 }}>
                      {isAr ? 'القناة دي مش هتنشر من غير رابط Webhook' : 'This channel cannot publish without a webhook URL'}
                    </div>
                  ) : null}
                  {webhookEdit?.id === acc.id ? (
                    <form
                      style={{ display: 'flex', gap: 6, marginTop: 8 }}
                      onSubmit={async (e) => {
                        e.preventDefault();
                        await onSaveWebhook(acc, webhookEdit.url.trim());
                        setWebhookEdit(null);
                      }}
                    >
                      <input
                        className="input"
                        dir="ltr"
                        type="url"
                        placeholder="https://"
                        maxLength={300}
                        value={webhookEdit.url}
                        onChange={(e) => setWebhookEdit({ id: acc.id, url: e.target.value })}
                        aria-label="Webhook URL"
                      />
                      <button type="submit" className="btn btn-primary btn-sm" aria-label={isAr ? 'حفظ' : 'Save'}>
                        <Check size={13} />
                      </button>
                    </form>
                  ) : acc.oauthConnected && DIRECT_PUBLISH_PLATFORMS.includes(acc.platform) ? null : (
                    <button
                      type="button"
                      className="text-link-btn"
                      style={{ fontSize: 12, marginTop: 4 }}
                      onClick={() => setWebhookEdit({ id: acc.id, url: acc.webhookUrl || '' })}
                    >
                      {acc.webhookUrl ? (isAr ? 'تعديل الـ Webhook' : 'Edit webhook') : isAr ? 'إضافة Webhook' : 'Add webhook'}
                    </button>
                  )}
                </div>

                {mayLink && onMoveChannelBusiness && businesses.length > 0 ? (
                  <label className="field" style={{ gap: 4 }}>
                    <span className="field-label" style={{ fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Building2 size={12} /> {isAr ? 'النشاط التجاري' : 'Assigned Business'}
                    </span>
                    <select
                      className="select"
                      style={{ paddingTop: 6, paddingBottom: 6, fontSize: 12.5 }}
                      value={acc.businessId || ''}
                      onChange={(e) => onMoveChannelBusiness(acc, e.target.value)}
                    >
                      <option value="">{isAr ? 'غير مصنّف (الافتراضي)' : 'Unassigned (Default)'}</option>
                      {businesses.map((biz) => (
                        <option key={biz.id} value={biz.id}>
                          {biz.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}

                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '9px 12px',
                    borderRadius: 8,
                    background: 'var(--bg-canvas)',
                    border: '1px solid var(--border-hairline)',
                    fontSize: 13,
                    cursor: 'pointer',
                  }}
                >
                  <span>{t.channels.autoPublish}</span>
                  <input
                    type="checkbox"
                    checked={acc.autoPublish}
                    onChange={() => onToggleAutoPublish(acc)}
                  />
                </label>

                <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
                  <button
                    className="btn btn-secondary btn-sm"
                    style={{ flex: 1 }}
                    onClick={() =>
                      acc.status === 'reconnect_needed' && acc.oauthConnected && mayLink ? onStartOAuth(acc.platform) : onToggleStatus(acc)
                    }
                  >
                    {acc.status === 'connected' ? <Pause size={13} /> : <Play size={13} />}
                    {acc.status === 'connected'
                      ? isAr ? 'إيقاف مؤقت' : 'Pause'
                      : acc.status === 'paused'
                        ? isAr ? 'تشغيل' : 'Resume'
                        : isAr ? 'إعادة الربط' : 'Reconnect'}
                  </button>
                  <button
                    className="btn btn-danger-soft btn-sm"
                    onClick={() => onDeleteChannel(acc.id)}
                    aria-label={t.actions.delete}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {/* Collapsible Advanced / Developer Settings */}
      <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <button
          type="button"
          className="platform-dev-toggle"
          style={{ padding: 0, border: 'none', background: 'transparent' }}
          onClick={() => setShowAdvancedDev((v) => !v)}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14, color: 'var(--text-primary)' }}>
            <Settings size={16} style={{ color: 'var(--accent)' }} />
            <span>{isAr ? 'إعدادات متقدمة (السيرفر، المجدول اليدوي، ومزامنة الموبايل)' : 'Advanced Settings (Server URL, Manual Scheduler & Mobile Sync)'}</span>
          </span>
          {showAdvancedDev ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>

        {showAdvancedDev ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 12px', borderRadius: 10, background: 'var(--bg-subtle)' }}>
              <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                {isAr ? 'تشغيل فحص المنشورات المجدولة المستحقة يدوياً الآن' : 'Manually trigger due scheduled posts check now'}
              </span>
              <button
                id="channels-run-scheduler-btn"
                className="btn btn-secondary btn-sm"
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
                <Clock size={14} /> {runningCron ? '...' : t.actions.runScheduler}
              </button>
            </div>

            <div className="grid-2">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, borderRadius: 12, border: '1px solid var(--border-hairline)', background: 'var(--bg-subtle)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Server size={18} style={{ color: 'var(--accent)' }} />
                  <h3 className="card-title" style={{ fontSize: 14.5 }}>{t.channels.serverUrlTitle}</h3>
                </div>
                <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                  {t.channels.serverUrlDesc}
                </p>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    id="custom-server-url-input"
                    className="input mono"
                    style={{ flex: 1, minWidth: 180 }}
                    dir="ltr"
                    value={serverInput}
                    onChange={(e) => setServerInput(e.target.value)}
                    placeholder={t.channels.serverUrlPlaceholder}
                  />
                  <button className="btn btn-primary btn-sm" onClick={handleServerSave}>
                    {t.actions.save}
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', padding: 14, borderRadius: 12, border: '1px solid var(--border-hairline)', background: 'var(--bg-subtle)' }}>
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 12,
                    background: 'var(--emerald-soft)',
                    color: 'var(--emerald)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Smartphone size={22} />
                </div>
                <div style={{ flex: 1, minWidth: 170 }}>
                  <h3 className="card-title" style={{ marginBottom: 4, fontSize: 14.5 }}>
                    {t.channels.androidSectionTitle}
                  </h3>
                  <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    {t.channels.androidSectionDesc}
                  </p>
                </div>
                <span className="status-pill status-connected">
                  {runtime === 'android' ? t.banners.androidReady : t.banners.webMode}
                </span>
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {showAdd ? (
        <div className="modal-backdrop" onClick={() => setShowAdd(false)}>
          <form className="modal-card" onSubmit={handleSubmit} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 14px' }}>{t.actions.addChannel}</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label className="field">
                <span className="field-label">{t.channels.platform}</span>
                <select
                  className="select"
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value as PlatformId)}
                >
                  {PLATFORM_LIST.map((p) => (
                    <option key={p.id} value={p.id}>
                      {lang === 'ar' ? p.nameAr : p.nameEn}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field-label">{t.channels.displayName}</span>
                <input
                  className="input"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={isAr ? 'مثال: صفحة المتجر الرسمية' : 'e.g. Official Brand Page'}
                  maxLength={100}
                />
              </label>
              <div className="grid-2">
                <label className="field">
                  <span className="field-label">{t.channels.handle}</span>
                  <input
                    className="input"
                    required
                    dir="ltr"
                    value={handle}
                    onChange={(e) => setHandle(e.target.value)}
                    placeholder="@brand"
                    maxLength={80}
                  />
                </label>
                <label className="field">
                  <span className="field-label">{t.channels.followers}</span>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    value={followers}
                    placeholder="0"
                    onChange={(e) => setFollowers(e.target.value)}
                  />
                </label>
              </div>
              <label className="field">
                <span className="field-label">{t.channels.webhookUrl}</span>
                <input
                  className="input mono"
                  dir="ltr"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://hook.eu2.make.com/..."
                  maxLength={300}
                />
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}>
                <input
                  type="checkbox"
                  checked={autoPublish}
                  onChange={(e) => setAutoPublish(e.target.checked)}
                />
                <span>{t.channels.autoPublish}</span>
              </label>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setShowAdd(false)}>
                {t.actions.cancel}
              </button>
              <button type="submit" className="btn btn-primary">
                {t.actions.save}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
};
