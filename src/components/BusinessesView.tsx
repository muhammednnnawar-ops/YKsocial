import React, { useState } from 'react';
import { Building2, Check, Globe, Plus, Trash2 } from 'lucide-react';
import type { TranslationBundle } from '../i18n/translations';
import type { Business, InboxItem, SocialAccount, SocialPost } from '../types/social';

interface BusinessesViewProps {
  t: TranslationBundle;
  businesses: Business[];
  activeBusinessId: string;
  allAccounts: SocialAccount[];
  allPosts: SocialPost[];
  allInbox: InboxItem[];
  onSelectBusiness: (id: string) => void;
  onCreateBusiness: (payload: {
    name: string;
    industry: string;
    brandColor: string;
    timezone: string;
    website?: string;
    description?: string;
  }) => Promise<void>;
  onDeleteBusiness: (id: string) => Promise<void>;
  mayManage: boolean;
}

const BRAND_SWATCHES = ['#D94E2A', '#0F766E', '#1D4ED8', '#B45309', '#BE185D', '#1E293B'];

export const BusinessesView: React.FC<BusinessesViewProps> = ({
  t,
  businesses,
  activeBusinessId,
  allAccounts,
  allPosts,
  allInbox,
  onSelectBusiness,
  onCreateBusiness,
  onDeleteBusiness,
  mayManage,
}) => {
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('');
  const [brandColor, setBrandColor] = useState('#D94E2A');
  const [timezone, setTimezone] = useState('Africa/Cairo');
  const [website, setWebsite] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !industry.trim()) return;
    setSaving(true);
    try {
      let cleanWebsite = website.trim().slice(0, 250);
      if (cleanWebsite && !/^https?:\/\//i.test(cleanWebsite)) {
        cleanWebsite = `https://${cleanWebsite}`;
      }
      await onCreateBusiness({
        name: name.trim().slice(0, 100),
        industry: industry.trim().slice(0, 60),
        brandColor,
        timezone: timezone.trim().slice(0, 60) || 'Africa/Cairo',
        website: cleanWebsite || undefined,
        description: description.trim().slice(0, 400) || undefined,
      });
      setName('');
      setIndustry('');
      setWebsite('');
      setDescription('');
      setShowAdd(false);
    } catch {
      // Toast already shown by parent handler
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t.businesses.title}</h1>
          <p className="page-subtitle">{t.businesses.subtitle}</p>
        </div>
        {mayManage ? <button
          id="businesses-add-btn"
          className="btn btn-primary"
          onClick={() => setShowAdd(true)}
        >
          <Plus size={15} /> {t.businesses.addBusiness}
        </button> : null}
      </div>

      <div className="grid-3">
        {businesses.map((biz, idx) => {
          const isActive = biz.id === activeBusinessId;
          const matchesBiz = (item: { businessId?: string }) =>
            item.businessId === biz.id || (!item.businessId && idx === 0);

          const chCount = allAccounts.filter(matchesBiz).length;
          const postCount = allPosts.filter(matchesBiz).length;
          const unread = allInbox.filter((i) => matchesBiz(i) && i.status === 'unread').length;

          return (
            <article
              key={biz.id}
              className="card card-pad"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                borderColor: isActive ? biz.brandColor : undefined,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <div
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 10,
                      background: biz.brandColor,
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Building2 size={18} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: 'block', fontSize: 15.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {biz.name}
                    </strong>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{biz.industry}</span>
                  </div>
                </div>
                {isActive ? (
                  <span className="status-pill status-connected">
                    <Check size={12} /> {t.businesses.activeBadge}
                  </span>
                ) : null}
              </div>

              {biz.description ? (
                <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                  {biz.description}
                </p>
              ) : null}

              {biz.website ? (
                <div className="mono" style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Globe size={12} />
                  <span>{biz.website}</span>
                </div>
              ) : null}

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: 8,
                  paddingTop: 10,
                  borderTop: '1px solid var(--border-hairline)',
                }}
              >
                <div>
                  <div className="tabular" style={{ fontWeight: 800, fontSize: 16 }}>{chCount}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t.businesses.channelsCount}</div>
                </div>
                <div>
                  <div className="tabular" style={{ fontWeight: 800, fontSize: 16 }}>{postCount}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t.businesses.postsCount}</div>
                </div>
                <div>
                  <div className="tabular" style={{ fontWeight: 800, fontSize: 16, color: unread > 0 ? 'var(--accent)' : undefined }}>
                    {unread}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t.businesses.unreadCount}</div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, marginTop: 'auto', paddingTop: 4 }}>
                <button
                  className={`btn btn-sm ${isActive ? 'btn-subtle' : 'btn-primary'}`}
                  style={{ flex: 1 }}
                  disabled={isActive}
                  onClick={() => onSelectBusiness(biz.id)}
                >
                  {isActive ? t.businesses.activeBadge : t.businesses.switchTo}
                </button>
                {mayManage && businesses.length > 1 ? (
                  <button
                    className="btn btn-danger-soft btn-sm"
                    onClick={() => onDeleteBusiness(biz.id)}
                    aria-label={t.actions.delete}
                  >
                    <Trash2 size={13} />
                  </button>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>

      {showAdd ? (
        <div className="modal-backdrop" onClick={() => setShowAdd(false)}>
          <form className="modal-card" onSubmit={handleSubmit} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 14px' }}>{t.businesses.addBusiness}</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label className="field">
                <span className="field-label">{t.businesses.name}</span>
                <input
                  id="business-name-input"
                  className="input"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t.businesses.namePlaceholder}
                  maxLength={100}
                />
              </label>
              <div className="grid-2">
                <label className="field">
                  <span className="field-label">{t.businesses.industry}</span>
                  <input
                    id="business-industry-input"
                    className="input"
                    required
                    value={industry}
                    onChange={(e) => setIndustry(e.target.value)}
                    placeholder={t.businesses.industryPlaceholder}
                    maxLength={60}
                  />
                </label>
                <label className="field">
                  <span className="field-label">{t.businesses.timezone}</span>
                  <select
                    className="select"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                  >
                    <option value="Africa/Cairo">Africa/Cairo (GMT+2)</option>
                    <option value="Asia/Riyadh">Asia/Riyadh (GMT+3)</option>
                    <option value="Asia/Dubai">Asia/Dubai (GMT+4)</option>
                    <option value="Europe/London">Europe/London (GMT)</option>
                    <option value="America/New_York">America/New_York (EST)</option>
                  </select>
                </label>
              </div>
              <div className="field">
                <span className="field-label">{t.businesses.brandColor}</span>
                <div style={{ display: 'flex', gap: 8 }}>
                  {BRAND_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setBrandColor(hex)}
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: '50%',
                        background: hex,
                        border: brandColor === hex ? '3px solid var(--text-primary)' : '2px solid transparent',
                        cursor: 'pointer',
                      }}
                      aria-label={hex}
                    />
                  ))}
                </div>
              </div>
              <label className="field">
                <span className="field-label">{t.businesses.website}</span>
                <input
                  className="input"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="https://example.com"
                  maxLength={250}
                />
              </label>
              <label className="field">
                <span className="field-label">{t.businesses.description}</span>
                <textarea
                  className="textarea"
                  style={{ minHeight: 80 }}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={400}
                />
              </label>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-subtle" onClick={() => setShowAdd(false)}>
                  {t.actions.cancel}
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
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
