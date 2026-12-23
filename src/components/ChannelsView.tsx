import React, { useState } from 'react';
import { Pause, Play, Plus, Smartphone, Trash2 } from 'lucide-react';
import type { TranslationBundle } from '../i18n/translations';
import { getRuntimePlatform } from '../lib/capacitorBridge';
import {
  PLATFORM_LIST,
  type Language,
  type PlatformId,
  type SocialAccount,
} from '../types/social';
import { PlatformBadge } from './PlatformBadge';

interface ChannelsViewProps {
  t: TranslationBundle;
  lang: Language;
  accounts: SocialAccount[];
  onAddChannel: (payload: {
    platform: PlatformId;
    displayName: string;
    handle: string;
    followersCount: number;
    autoPublish: boolean;
    webhookUrl: string;
  }) => Promise<void>;
  onToggleStatus: (acc: SocialAccount) => Promise<void>;
  onToggleAutoPublish: (acc: SocialAccount) => Promise<void>;
  onDeleteChannel: (id: string) => Promise<void>;
}

export const ChannelsView: React.FC<ChannelsViewProps> = ({
  t,
  lang,
  accounts,
  onAddChannel,
  onToggleStatus,
  onToggleAutoPublish,
  onDeleteChannel,
}) => {
  const [showAdd, setShowAdd] = useState(false);
  const [platform, setPlatform] = useState<PlatformId>('instagram');
  const [displayName, setDisplayName] = useState('');
  const [handle, setHandle] = useState('');
  const [followers, setFollowers] = useState('12500');
  const [autoPublish, setAutoPublish] = useState(true);
  const [webhookUrl, setWebhookUrl] = useState('');

  const runtime = getRuntimePlatform();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim() || !handle.trim()) return;
    await onAddChannel({
      platform,
      displayName: displayName.trim().slice(0, 100),
      handle: handle.trim().slice(0, 80),
      followersCount: Math.max(0, Number(followers) || 0),
      autoPublish,
      webhookUrl: webhookUrl.trim().slice(0, 300),
    });
    setDisplayName('');
    setHandle('');
    setWebhookUrl('');
    setShowAdd(false);
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t.channels.title}</h1>
          <p className="page-subtitle">{t.channels.subtitle}</p>
        </div>
        <button id="channels-add-btn" className="btn btn-primary" onClick={() => setShowAdd(true)}>
          <Plus size={15} /> {t.actions.addChannel}
        </button>
      </div>

      <div className="grid-3">
        {accounts.map((acc) => (
          <article key={acc.id} className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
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
            </div>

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
                onClick={() => onToggleStatus(acc)}
              >
                {acc.status === 'connected' ? <Pause size={13} /> : <Play size={13} />}
                {acc.status === 'connected' ? t.channels.paused : t.channels.connected}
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

      {/* Android App Sync Info Card */}
      <section className="card card-pad" style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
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
        <div style={{ flex: 1, minWidth: 220 }}>
          <h2 className="card-title" style={{ marginBottom: 4 }}>
            {t.channels.androidSectionTitle}
          </h2>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)' }}>
            {t.channels.androidSectionDesc}
          </p>
        </div>
        <span className="status-pill status-connected">
          {runtime === 'android' ? t.banners.androidReady : t.banners.webMode}
        </span>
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
                  maxLength={100}
                />
              </label>
              <div className="grid-2">
                <label className="field">
                  <span className="field-label">{t.channels.handle}</span>
                  <input
                    className="input"
                    required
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
                    onChange={(e) => setFollowers(e.target.value)}
                  />
                </label>
              </div>
              <label className="field">
                <span className="field-label">{t.channels.webhookUrl}</span>
                <input
                  className="input"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://hooks.example.com/..."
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
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-subtle" onClick={() => setShowAdd(false)}>
                  {t.actions.cancel}
                </button>
                <button type="submit" className="btn btn-primary">
                  {t.actions.save}
                </button>
              </div>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
};
