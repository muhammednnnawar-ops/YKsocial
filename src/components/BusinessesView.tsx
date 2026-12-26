import React, { useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Edit3,
  FolderKanban,
  Globe,
  Hash,
  Layers,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { TranslationBundle } from '../i18n/translations';
import type { Business, InboxItem, Language, PlatformId, SocialAccount, SocialPost } from '../types/social';
import { PlatformBadge, PlatformIcon } from './PlatformBadge';

interface BusinessFormPayload {
  name: string;
  industry: string;
  brandColor: string;
  timezone: string;
  website?: string;
  description?: string;
  brandVoice?: string;
  defaultHashtags?: string[];
}

interface BusinessesViewProps {
  t: TranslationBundle;
  lang: Language;
  businesses: Business[];
  activeBusinessId: string;
  allAccounts: SocialAccount[];
  allPosts: SocialPost[];
  allInbox: InboxItem[];
  onSelectBusiness: (id: string) => void;
  onCreateBusiness: (payload: BusinessFormPayload) => Promise<void>;
  onUpdateBusiness: (id: string, payload: BusinessFormPayload) => Promise<void>;
  onDeleteBusiness: (id: string) => Promise<void>;
  onBulkAssignChannels: (payload: {
    accountIds: string[];
    businessId?: string;
    newBusiness?: { name: string; industry: string; brandColor: string };
  }) => Promise<void>;
  onAutoOrganize: (accountIds?: string[]) => Promise<void>;
  mayManage: boolean;
}

const BRAND_SWATCHES = ['#F06440', '#0F766E', '#2563EB', '#D97706', '#DB2777', '#7C3AED'];

export const BusinessesView: React.FC<BusinessesViewProps> = ({
  t,
  lang,
  businesses,
  activeBusinessId,
  allAccounts,
  allPosts,
  allInbox,
  onSelectBusiness,
  onCreateBusiness,
  onUpdateBusiness,
  onDeleteBusiness,
  onBulkAssignChannels,
  onAutoOrganize,
  mayManage,
}) => {
  const isAr = lang === 'ar';
  const [showForm, setShowForm] = useState(false);
  const [editingBiz, setEditingBiz] = useState<Business | null>(null);
  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('');
  const [brandColor, setBrandColor] = useState('#F06440');
  const [timezone, setTimezone] = useState('Africa/Cairo');
  const [website, setWebsite] = useState('');
  const [description, setDescription] = useState('');
  const [brandVoice, setBrandVoice] = useState('');
  const [hashtagsInput, setHashtagsInput] = useState('');
  const [saving, setSaving] = useState(false);

  // Channel Organizer state
  const [showOrganizer, setShowOrganizer] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [orgFilter, setOrgFilter] = useState<'all' | 'unassigned' | PlatformId>('all');
  const [orgMode, setOrgMode] = useState<'existing' | 'new'>('existing');
  const [targetBizId, setTargetBizId] = useState<string>('');
  const [newBizName, setNewBizName] = useState('');
  const [newBizIndustry, setNewBizIndustry] = useState('');
  const [newBizColor, setNewBizColor] = useState('#F06440');
  const [organizing, setOrganizing] = useState(false);

  const bizMap = useMemo(() => new Map(businesses.map((b) => [b.id, b])), [businesses]);

  const openCreateModal = () => {
    setEditingBiz(null);
    setName('');
    setIndustry('');
    setBrandColor('#F06440');
    setTimezone('Africa/Cairo');
    setWebsite('');
    setDescription('');
    setBrandVoice('');
    setHashtagsInput('');
    setShowForm(true);
  };

  const openEditModal = (biz: Business) => {
    setEditingBiz(biz);
    setName(biz.name);
    setIndustry(biz.industry);
    setBrandColor(biz.brandColor || '#F06440');
    setTimezone(biz.timezone || 'Africa/Cairo');
    setWebsite(biz.website || '');
    setDescription(biz.description || '');
    setBrandVoice(biz.brandVoice || '');
    setHashtagsInput((biz.defaultHashtags || []).join(' '));
    setShowForm(true);
  };

  const openOrganizerModal = () => {
    setSelectedIds([]);
    setOrgFilter('all');
    setOrgMode(businesses.length ? 'existing' : 'new');
    setTargetBizId(businesses[0]?.id || '');
    setNewBizName('');
    setNewBizIndustry('');
    setNewBizColor(BRAND_SWATCHES[businesses.length % BRAND_SWATCHES.length]);
    setShowOrganizer(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !industry.trim()) return;
    setSaving(true);
    try {
      let cleanWebsite = website.trim().slice(0, 250);
      if (cleanWebsite && !/^https?:\/\//i.test(cleanWebsite)) {
        cleanWebsite = `https://${cleanWebsite}`;
      }
      const parsedTags = hashtagsInput
        .split(/[\s,،]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => (s.startsWith('#') ? s : `#${s}`))
        .slice(0, 15);
      const payload: BusinessFormPayload = {
        name: name.trim().slice(0, 100),
        industry: industry.trim().slice(0, 60),
        brandColor,
        timezone: timezone.trim().slice(0, 60) || 'Africa/Cairo',
        website: cleanWebsite || undefined,
        description: description.trim().slice(0, 400) || undefined,
        brandVoice: brandVoice.trim().slice(0, 200) || undefined,
        defaultHashtags: parsedTags,
      };
      if (editingBiz) {
        await onUpdateBusiness(editingBiz.id, payload);
      } else {
        await onCreateBusiness(payload);
      }
      setShowForm(false);
    } catch {
      // Toast already shown by parent handler
    } finally {
      setSaving(false);
    }
  };

  const filteredAccounts = useMemo(() => {
    return allAccounts.filter((acc) => {
      if (orgFilter === 'all') return true;
      if (orgFilter === 'unassigned') return !acc.businessId || !bizMap.has(acc.businessId);
      return acc.platform === orgFilter;
    });
  }, [allAccounts, bizMap, orgFilter]);

  const toggleSelectAccount = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleApplyOrganizer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIds.length) return;
    setOrganizing(true);
    try {
      if (orgMode === 'new') {
        if (!newBizName.trim()) return;
        await onBulkAssignChannels({
          accountIds: selectedIds,
          newBusiness: {
            name: newBizName.trim(),
            industry: newBizIndustry.trim() || (isAr ? 'علامة تجارية' : 'Social Brand'),
            brandColor: newBizColor,
          },
        });
      } else {
        await onBulkAssignChannels({
          accountIds: selectedIds,
          businessId: targetBizId,
        });
      }
      setSelectedIds([]);
      setNewBizName('');
      setNewBizIndustry('');
    } finally {
      setOrganizing(false);
    }
  };

  const handleAutoSplitAll = async () => {
    setOrganizing(true);
    try {
      await onAutoOrganize(selectedIds.length ? selectedIds : undefined);
      setSelectedIds([]);
      setShowOrganizer(false);
    } finally {
      setOrganizing(false);
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t.businesses.title}</h1>
          <p className="page-subtitle">{t.businesses.subtitle}</p>
        </div>
        {mayManage ? (
          <div className="page-header-actions">
            {allAccounts.length > 0 ? (
              <button
                id="businesses-organize-btn"
                type="button"
                className="btn btn-secondary"
                onClick={openOrganizerModal}
              >
                <FolderKanban size={15} />
                <span>{isAr ? 'تنظيم الصفحات والقنوات' : 'Organize Channels'}</span>
              </button>
            ) : null}
            <button
              id="businesses-add-btn"
              className="btn btn-primary"
              onClick={openCreateModal}
            >
              <Plus size={15} /> {t.businesses.addBusiness}
            </button>
          </div>
        ) : null}
      </div>

      {/* Quick Agency Banner when multiple channels exist */}
      {mayManage && allAccounts.length >= 2 && businesses.length <= 1 ? (
        <div className="banner banner-accent" style={{ alignItems: 'center' }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <strong style={{ display: 'block', fontSize: 14, marginBottom: 3 }}>
              {isAr
                ? `عندك ${allAccounts.length} قناة مربوطة ، رتّبهم في أنشطة تجارية منفصلة بضغطة واحدة!`
                : `You have ${allAccounts.length} connected channels. Group them into separate businesses!`}
            </strong>
            <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
              {isAr
                ? 'تقدر تختار كل صفحة فيسبوك مع حساب إنستجرام بتاعها في نشاط تجاري مستقل، أو تخلي النظام يعمل نشاط لكل صفحة أوتوماتيك.'
                : 'Group each Facebook Page with its linked Instagram account into its own Business, or auto-organize with 1 click.'}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={openOrganizerModal}>
              <FolderKanban size={14} /> {isAr ? 'تنظيم القنوات الآن' : 'Organize Now'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={organizing}
              onClick={handleAutoSplitAll}
            >
              <Layers size={14} /> {isAr ? 'نشاط لكل صفحة تلقائياً' : 'Auto-Split per Page'}
            </button>
          </div>
        </div>
      ) : null}

      <div className="grid-3">
        {businesses.map((biz, idx) => {
          const isActive = biz.id === activeBusinessId;
          const matchesBiz = (item: { businessId?: string }) =>
            item.businessId === biz.id || (!item.businessId && idx === 0);

          const bizAccounts = allAccounts.filter(matchesBiz);
          const chCount = bizAccounts.length;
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
                <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 'var(--lh-text)' }}>
                  {biz.description}
                </p>
              ) : null}

              {biz.brandVoice ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--accent)' }}>
                  <Sparkles size={12} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {biz.brandVoice}
                  </span>
                </div>
              ) : null}

              {biz.website ? (
                <div className="mono" style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Globe size={12} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{biz.website}</span>
                </div>
              ) : null}

              {/* Linked channels preview inside this Business */}
              {bizAccounts.length > 0 ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {bizAccounts.slice(0, 5).map((acc) => (
                    <span
                      key={acc.id}
                      className="chip"
                      style={{ fontSize: 11.5, padding: '3px 8px', maxWidth: 180 }}
                      title={`${acc.displayName} (${acc.handle})`}
                    >
                      <PlatformIcon platform={acc.platform} size={12} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {acc.displayName}
                      </span>
                    </span>
                  ))}
                  {bizAccounts.length > 5 ? (
                    <span className="chip" style={{ fontSize: 11.5, padding: '3px 8px' }}>
                      <bdi dir="ltr">+{bizAccounts.length - 5}</bdi>
                    </span>
                  ) : null}
                </div>
              ) : (
                <div style={{ fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic' }}>
                  {isAr ? 'لا توجد قنوات مخصصة لهذا النشاط بعد' : 'No channels assigned yet'}
                </div>
              )}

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
                {mayManage ? (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => openEditModal(biz)}
                    aria-label={isAr ? 'تعديل النشاط' : 'Edit business'}
                    title={isAr ? 'تعديل النشاط' : 'Edit business'}
                  >
                    <Edit3 size={13} />
                  </button>
                ) : null}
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

      {/* Create / Edit Business Modal */}
      {showForm ? (
        <div className="modal-backdrop" onClick={() => setShowForm(false)}>
          <form className="modal-card" onSubmit={handleSubmit} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0 }}>
                {editingBiz
                  ? isAr ? `تعديل النشاط: ${editingBiz.name}` : `Edit Business: ${editingBiz.name}`
                  : t.businesses.addBusiness}
              </h3>
              <button type="button" className="icon-btn" onClick={() => setShowForm(false)} aria-label="Close">
                <X size={16} />
              </button>
            </div>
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
                <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Sparkles size={12} /> {isAr ? 'نبرة البراند (Brand Voice للذكاء الاصطناعي)' : 'Brand Voice (for AI writing)'}
                </span>
                <input
                  className="input"
                  value={brandVoice}
                  onChange={(e) => setBrandVoice(e.target.value)}
                  placeholder={isAr ? 'مثال: مصري شبابي ودود، أو رسمي فخم، أو تسويقي مباشر...' : 'e.g. Friendly Egyptian Arabic, luxury editorial, direct B2B...'}
                  maxLength={200}
                />
              </label>
              <label className="field">
                <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Hash size={12} /> {isAr ? 'الهاشتاجات الافتراضية للبراند' : 'Default Brand Hashtags'}
                </span>
                <input
                  className="input"
                  value={hashtagsInput}
                  onChange={(e) => setHashtagsInput(e.target.value)}
                  placeholder="#NovelSocial #براند_العميل #عروض"
                  maxLength={250}
                />
              </label>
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
                  style={{ minHeight: 72 }}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={400}
                />
              </label>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-subtle" onClick={() => setShowForm(false)}>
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

      {/* Bulk Channel Organizer Modal */}
      {showOrganizer ? (
        <div className="modal-backdrop" onClick={() => setShowOrganizer(false)}>
          <div
            className="modal-card"
            style={{ maxWidth: 680, maxHeight: '88vh', display: 'flex', flexDirection: 'column', gap: 14 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <div>
                <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <FolderKanban size={18} style={{ color: 'var(--accent)' }} />
                  <span>{isAr ? 'تنظيم الصفحات والقنوات على الأنشطة التجارية' : 'Organize Pages & Channels into Businesses'}</span>
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  {isAr
                    ? 'اختار القنوات اللي تخص نفس البراند وانقلهم مع بعض لنشاط تجاري، أو اعمل نشاط تلقائي لكل صفحة.'
                    : 'Select channels belonging to the same brand and group them into a business, or auto-split per page.'}
                </p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setShowOrganizer(false)} aria-label="Close">
                <X size={16} />
              </button>
            </div>

            {/* Filter & Auto-Split bar */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {(['all', 'unassigned', 'facebook', 'instagram'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={`chip chip-btn ${orgFilter === f ? 'selected' : ''}`}
                    onClick={() => setOrgFilter(f)}
                  >
                    {f === 'all'
                      ? isAr ? `الكل (${allAccounts.length})` : `All (${allAccounts.length})`
                      : f === 'unassigned'
                        ? isAr ? 'غير مصنّف' : 'Unassigned'
                        : f === 'facebook'
                          ? isAr ? 'فيسبوك' : 'Facebook'
                          : isAr ? 'إنستجرام' : 'Instagram'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={organizing || allAccounts.length === 0}
                onClick={handleAutoSplitAll}
              >
                <Layers size={14} />
                <span>
                  {selectedIds.length
                    ? isAr ? `نشاط لكل صفحة مختارة (${selectedIds.length})` : `Auto-Split Selected (${selectedIds.length})`
                    : isAr ? 'إنشاء نشاط لكل صفحة تلقائياً' : 'Auto-Create Business per Page'}
                </span>
              </button>
            </div>

            {/* Channel Checklist */}
            <div
              style={{
                flex: 1,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                padding: 2,
                minHeight: 160,
                maxHeight: 310,
              }}
            >
              {filteredAccounts.length === 0 ? (
                <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                  {isAr ? 'لا توجد قنوات في هذا الفلتر.' : 'No channels match this filter.'}
                </div>
              ) : (
                filteredAccounts.map((acc) => {
                  const checked = selectedIds.includes(acc.id);
                  const currentBiz = acc.businessId ? bizMap.get(acc.businessId) : undefined;
                  return (
                    <label
                      key={acc.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '10px 12px',
                        borderRadius: 10,
                        border: `1px solid ${checked ? 'var(--accent)' : 'var(--border-hairline)'}`,
                        background: checked ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelectAccount(acc.id)}
                        />
                        <PlatformBadge platform={acc.platform} lang={lang} compact />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {acc.displayName}
                          </div>
                          <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                            <bdi>{acc.handle}</bdi> • {acc.followersCount.toLocaleString('en-US')} {isAr ? 'متابع' : 'followers'}
                          </div>
                        </div>
                      </div>
                      <span
                        className="chip"
                        style={{
                          fontSize: 11.5,
                          padding: '3px 8px',
                          borderColor: currentBiz ? currentBiz.brandColor : undefined,
                        }}
                      >
                        {currentBiz ? (
                          <>
                            <span
                              style={{
                                width: 8,
                                height: 8,
                                borderRadius: '50%',
                                background: currentBiz.brandColor,
                                display: 'inline-block',
                              }}
                            />
                            <span>{currentBiz.name}</span>
                          </>
                        ) : (
                          <span>{isAr ? 'غير مصنّف' : 'Unassigned'}</span>
                        )}
                      </span>
                    </label>
                  );
                })
              )}
            </div>

            {/* Bulk Assign Footer Form */}
            <form
              onSubmit={handleApplyOrganizer}
              style={{
                borderTop: '1px solid var(--border-hairline)',
                paddingTop: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  className={`btn btn-sm ${orgMode === 'existing' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setOrgMode('existing')}
                  disabled={businesses.length === 0}
                >
                  {isAr ? 'نقل لنشاط موجود' : 'Move to Existing'}
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${orgMode === 'new' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setOrgMode('new')}
                >
                  <Plus size={13} /> {isAr ? 'إنشاء نشاط جديد للمختار' : 'New Business for Selected'}
                </button>
                <span style={{ marginInlineStart: 'auto', fontSize: 12.5, color: 'var(--text-muted)' }}>
                  {isAr ? `تم تحديد ${selectedIds.length} قناة` : `${selectedIds.length} selected`}
                </span>
              </div>

              {orgMode === 'existing' ? (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <select
                    className="select"
                    style={{ flex: 1, minWidth: 180 }}
                    value={targetBizId}
                    onChange={(e) => setTargetBizId(e.target.value)}
                  >
                    {businesses.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.industry})
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={organizing || selectedIds.length === 0 || !targetBizId}
                  >
                    {organizing ? '...' : isAr ? `نقل (${selectedIds.length})` : `Move (${selectedIds.length})`}
                  </button>
                </div>
              ) : (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    className="input"
                    style={{ flex: 2, minWidth: 150 }}
                    placeholder={isAr ? 'اسم النشاط التجاري الجديد...' : 'New business name...'}
                    value={newBizName}
                    onChange={(e) => setNewBizName(e.target.value)}
                    required
                    maxLength={100}
                  />
                  <input
                    className="input"
                    style={{ flex: 1, minWidth: 120 }}
                    placeholder={isAr ? 'المجال (اختياري)' : 'Industry'}
                    value={newBizIndustry}
                    onChange={(e) => setNewBizIndustry(e.target.value)}
                    maxLength={60}
                  />
                  <div style={{ display: 'flex', gap: 4 }}>
                    {BRAND_SWATCHES.slice(0, 4).map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setNewBizColor(hex)}
                        style={{
                          width: 22,
                          height: 22,
                          borderRadius: '50%',
                          background: hex,
                          border: newBizColor === hex ? '2px solid var(--text-primary)' : '1px solid transparent',
                          cursor: 'pointer',
                        }}
                        aria-label={hex}
                      />
                    ))}
                  </div>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={organizing || selectedIds.length === 0 || !newBizName.trim()}
                  >
                    {organizing ? '...' : isAr ? `إنشاء ونقل (${selectedIds.length})` : `Create & Move (${selectedIds.length})`}
                  </button>
                </div>
              )}
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
};
