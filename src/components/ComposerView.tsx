import React, { useEffect, useRef, useState } from 'react';
import {
  Building2,
  Calendar,
  Check,
  Clock,
  Hash,
  Heart,
  Image as ImageIcon,
  MessageCircle,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type { TranslationBundle } from '../i18n/translations';
import {
  PLATFORM_LIST,
  PLATFORMS,
  type Business,
  type Language,
  type MediaAsset,
  type PlatformId,
  type SocialAccount,
  type SocialPost,
} from '../types/social';
import { clearComposerDraft, loadComposerDraft, storeComposerDraft } from '../lib/composerDraft';
import { buildCaption, canDeliver, parseHashtags, templateNotice, type AiReason } from '../lib/publishing';
import { PlatformBadge, PlatformIcon } from './PlatformBadge';

interface ComposerViewProps {
  t: TranslationBundle;
  lang: Language;
  activeBusiness?: Business | null;
  accounts: SocialAccount[];
  mediaAssets: MediaAsset[];
  initialMediaUrl?: string;
  initialScheduledDate?: string;
  editingPost?: SocialPost | null;
  mayPublish: boolean;
  onClearEditing: () => void;
  onSavePost: (
    payload: {
      id?: string;
      title: string;
      content: string;
      platforms: PlatformId[];
      status: SocialPost['status'];
      scheduledAt?: string;
      mediaUrl?: string;
      mediaType: SocialPost['mediaType'];
      hashtags: string[];
      campaign?: string;
      firstComment?: string;
      channelIds: SocialPost['channelIds'];
    },
    publishImmediately: boolean
  ) => Promise<boolean>;
  onGenerateAI: (input: {
    topic: string;
    tone: string;
    language: string;
    platforms: PlatformId[];
  }) => Promise<{
    title: string;
    content: string;
    firstComment: string;
    hashtags: string[];
    templateReason?: AiReason;
  } | null>;
}

const DEFAULT_HASHTAGS = '#NovelSocial #تسويق_رقمي';

function toLocalDateTimeInput(iso?: string): string {
  const date = iso ? new Date(iso) : new Date(Date.now() + 2 * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export const ComposerView: React.FC<ComposerViewProps> = ({
  t,
  lang,
  activeBusiness,
  accounts,
  mediaAssets,
  initialMediaUrl,
  initialScheduledDate,
  editingPost,
  mayPublish,
  onClearEditing,
  onSavePost,
  onGenerateAI,
}) => {
  const [draft] = useState(loadComposerDraft);
  const [selectedPlatforms, setSelectedPlatforms] = useState<PlatformId[]>(() => {
    if (draft.selectedPlatforms?.length) return draft.selectedPlatforms;
    const ready = PLATFORM_LIST.map((p) => p.id).filter((id) => accounts.some((a) => a.platform === id && canDeliver(a)));
    return ready.length ? ready : ['instagram', 'facebook', 'tiktok'];
  });
  const [chosenChannels, setChosenChannels] = useState<NonNullable<SocialPost['channelIds']>>(draft.chosenChannels || {});
  const [previewPlatform, setPreviewPlatform] = useState<PlatformId>(selectedPlatforms[0]);
  const [title, setTitle] = useState(draft.title || '');
  const [content, setContent] = useState(draft.content || '');
  const [hashtagsText, setHashtagsText] = useState(draft.hashtagsText ?? DEFAULT_HASHTAGS);
  const [campaign, setCampaign] = useState(draft.campaign || '');
  const [firstComment, setFirstComment] = useState(draft.firstComment || '');
  const [mediaUrl, setMediaUrl] = useState(draft.mediaUrl || '');
  const [mediaType, setMediaType] = useState<SocialPost['mediaType']>(draft.mediaType || 'none');
  const [scheduleInput, setScheduleInput] = useState(draft.scheduleInput || toLocalDateTimeInput());
  const [saving, setSaving] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  // AI Studio State
  const [aiTopic, setAiTopic] = useState('');
  const [aiTone, setAiTone] = useState<'engaging' | 'professional' | 'promotional' | 'educational' | 'viral'>('engaging');
  const [templateReason, setTemplateReason] = useState<AiReason | null>(null);
  const [aiLang, setAiLang] = useState<'ar' | 'en' | 'bilingual'>(lang === 'ar' ? 'ar' : 'en');
  const [aiBusy, setAiBusy] = useState(false);

  const wasEditing = useRef(false);
  useEffect(() => {
    if (!editingPost && wasEditing.current) {
      // Done with the edited post: bring back whatever was being written before it
      const previous = loadComposerDraft();
      setTitle(previous.title || '');
      setContent(previous.content || '');
      setHashtagsText(previous.hashtagsText ?? DEFAULT_HASHTAGS);
      setCampaign(previous.campaign || '');
      setFirstComment(previous.firstComment || '');
      setMediaUrl(previous.mediaUrl || '');
      setMediaType(previous.mediaType || 'none');
      setScheduleInput(previous.scheduleInput || toLocalDateTimeInput());
      setChosenChannels(previous.chosenChannels || {});
      if (previous.selectedPlatforms?.length) {
        setSelectedPlatforms(previous.selectedPlatforms);
        setPreviewPlatform(previous.selectedPlatforms[0]);
      }
    }
    wasEditing.current = Boolean(editingPost);
    if (editingPost) {
      setTitle(editingPost.title);
      setContent(editingPost.content);
      setSelectedPlatforms(editingPost.platforms.length ? editingPost.platforms : ['instagram']);
      setPreviewPlatform(editingPost.platforms[0] || 'instagram');
      setChosenChannels(editingPost.channelIds || {});
      setHashtagsText((editingPost.hashtags || []).join(' '));
      setCampaign(editingPost.campaign || '');
      setFirstComment(editingPost.firstComment || '');
      setMediaUrl(editingPost.mediaUrl || '');
      setMediaType(editingPost.mediaType || 'none');
      if (editingPost.scheduledAt) {
        setScheduleInput(toLocalDateTimeInput(editingPost.scheduledAt));
      }
    }
  }, [editingPost]);

  useEffect(() => {
    if (initialMediaUrl) {
      setMediaUrl(initialMediaUrl);
      setMediaType('image');
    }
  }, [initialMediaUrl]);

  useEffect(() => {
    if (initialScheduledDate) {
      setScheduleInput(`${initialScheduledDate}T19:30`);
    }
  }, [initialScheduledDate]);

  // Saved posts are safe on the server; only new writing needs keeping
  useEffect(() => {
    if (editingPost) return;
    storeComposerDraft({ title, content, hashtagsText, campaign, firstComment, mediaUrl, mediaType, scheduleInput, selectedPlatforms, chosenChannels });
  }, [editingPost, title, content, hashtagsText, campaign, firstComment, mediaUrl, mediaType, scheduleInput, selectedPlatforms, chosenChannels]);

  const togglePlatform = (pid: PlatformId) => {
    setSelectedPlatforms((prev) => {
      const next = prev.includes(pid) ? prev.filter((p) => p !== pid) : [...prev, pid];
      if (next.length && !next.includes(previewPlatform)) {
        setPreviewPlatform(next[0]);
      }
      return next;
    });
  };

  const hashtags = parseHashtags(hashtagsText);
  const fullCaptionPreview = buildCaption(content, hashtags);

  const violations = selectedPlatforms.filter(
    (pid) => fullCaptionPreview.length > PLATFORMS[pid].charLimit
  );

  // Channels the user ticked and that still exist
  const chosenFor = (pid: PlatformId) =>
    (chosenChannels[pid] || []).filter((id) => accounts.some((a) => a.id === id && a.platform === pid));

  const needsChoice = selectedPlatforms.filter(
    (pid) => !chosenFor(pid).length && accounts.filter((a) => a.platform === pid && canDeliver(a)).length > 1
  );

  const toggleChannel = (pid: PlatformId, id: string) => {
    const current = chosenFor(pid);
    setChosenChannels({
      ...chosenChannels,
      [pid]: current.includes(id) ? current.filter((c) => c !== id) : [...current, id],
    });
  };

  const awaitingApproval = editingPost?.status === 'pending_approval';

  const handleGenerate = async () => {
    if (!aiTopic.trim()) return;
    setTemplateReason(null);
    setAiBusy(true);
    try {
      const result = await onGenerateAI({
        topic: aiTopic.trim(),
        tone: aiTone,
        language: aiLang,
        platforms: selectedPlatforms.length ? selectedPlatforms : ['instagram', 'facebook'],
      });
      if (result) {
        setTitle(result.title);
        setContent(result.content);
        setFirstComment(result.firstComment);
        setHashtagsText(result.hashtags.join(' '));
        setTemplateReason(result.templateReason || null);
      }
    } finally {
      setAiBusy(false);
    }
  };

  const handleSubmit = async (
    targetStatus: SocialPost['status'],
    publishImmediately = false
  ) => {
    setValidationError(null);
    if (selectedPlatforms.length === 0) {
      setValidationError(t.composer.validationNeedPlatform);
      return;
    }
    if (!title.trim() || !content.trim()) {
      setValidationError(t.composer.validationNeedContent);
      return;
    }
    if (needsChoice.length > 0 && targetStatus !== 'draft') {
      const names = needsChoice.map((p) => PLATFORMS[p].shortLabel).join(', ');
      setValidationError(lang === 'ar' ? `اختار القناة اللي هتنشر عليها: ${names}` : `Choose which channel to publish to: ${names}`);
      return;
    }
    if (violations.length > 0 && targetStatus !== 'draft') {
      setValidationError(
        `${t.composer.charLimitExceeded} (${violations.map((v) => PLATFORMS[v].nameEn).join(', ')})`
      );
      return;
    }

    setSaving(true);
    try {
      const saved = await onSavePost(
        {
          id: editingPost?.id,
          title: title.trim().slice(0, 160),
          content: content.trim().slice(0, 5000),
          platforms: selectedPlatforms,
          status: targetStatus,
          scheduledAt:
            (targetStatus === 'scheduled' || targetStatus === 'pending_approval') && scheduleInput
              ? new Date(scheduleInput).toISOString()
              : undefined,
          mediaUrl: mediaUrl.trim(),
          mediaType: mediaUrl.trim() ? (mediaType === 'none' ? 'image' : mediaType) : 'none',
          hashtags,
          campaign: campaign.trim().slice(0, 100),
          firstComment: firstComment.trim().slice(0, 1000),
          channelIds: Object.fromEntries(selectedPlatforms.map((pid) => [pid, chosenFor(pid)])),
        },
        publishImmediately
      );
      if (!saved) return;
      if (!editingPost) {
        clearComposerDraft();
        setTitle('');
        setContent('');
        setFirstComment('');
        setCampaign('');
        setMediaUrl('');
        setMediaType('none');
      }
      onClearEditing();
    } finally {
      setSaving(false);
    }
  };

  const applyPresetOffset = (hoursFromNow: number) => {
    setScheduleInput(toLocalDateTimeInput(new Date(Date.now() + hoursFromNow * 3600 * 1000).toISOString()));
  };

  const activeAccount = accounts.find((a) => a.id === chosenFor(previewPlatform)[0]) || accounts.find((a) => a.platform === previewPlatform);

  const targetChannelNames = selectedPlatforms.flatMap((pid) => {
    const picked = chosenFor(pid);
    if (picked.length) {
      return picked
        .map((id) => accounts.find((a) => a.id === id)?.displayName)
        .filter(Boolean) as string[];
    }
    const matching = accounts.filter((a) => a.platform === pid && canDeliver(a));
    if (matching.length === 1) return [matching[0].displayName];
    return [];
  });

  const handleInsertBrandHashtags = () => {
    const brandTags = activeBusiness?.defaultHashtags || [];
    if (!brandTags.length) return;
    const existing = new Set(parseHashtags(hashtagsText).map((h) => h.toLowerCase()));
    const toAdd = brandTags.filter((h) => !existing.has(h.toLowerCase()));
    if (!toAdd.length) return;
    setHashtagsText((prev) => [prev.trim(), ...toAdd].filter(Boolean).join(' '));
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t.composer.title}</h1>
          <p className="page-subtitle">{t.composer.subtitle}</p>
        </div>
        {editingPost ? (
          <button className="btn btn-secondary btn-sm" onClick={onClearEditing}>
            {t.actions.cancel}
          </button>
        ) : null}
      </div>

      {/* Brand Guard Banner */}
      {activeBusiness ? (
        <div
          className="card"
          style={{
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            borderInlineStart: `4px solid ${activeBusiness.brandColor || 'var(--accent)'}`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                background: activeBusiness.brandColor || 'var(--accent)',
                color: '#fff',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Building2 size={14} />
            </span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                {lang === 'ar' ? `أنت تنشر باسم النشاط: ${activeBusiness.name}` : `Publishing for Business: ${activeBusiness.name}`}
              </div>
              {activeBusiness.brandVoice ? (
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {lang === 'ar' ? 'نبرة البراند:' : 'Brand voice:'} {activeBusiness.brandVoice}
                </div>
              ) : null}
            </div>
          </div>
          {targetChannelNames.length > 0 ? (
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {lang === 'ar' ? 'القنوات المستهدفة: ' : 'Target pages: '}
              <strong style={{ color: 'var(--text-primary)' }}>{targetChannelNames.join('، ')}</strong>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="grid-composer">
        {/* Left: Composer Controls */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* AI Copy Studio Card */}
          <section className="card card-pad" style={{ background: 'var(--bg-surface)' }}>
            <div className="card-header" style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Sparkles size={17} style={{ color: 'var(--accent)' }} />
                <h2 className="card-title">{t.composer.aiStudio}</h2>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input
                id="ai-topic-input"
                className="input"
                value={aiTopic}
                onChange={(e) => setAiTopic(e.target.value)}
                placeholder={t.composer.aiTopicPlaceholder}
                maxLength={240}
              />
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                <select
                  id="ai-tone-select"
                  className="select"
                  value={aiTone}
                  onChange={(e) => setAiTone(e.target.value as typeof aiTone)}
                  aria-label={t.composer.aiTone}
                >
                  <option value="engaging">{t.composer.tones.engaging}</option>
                  <option value="professional">{t.composer.tones.professional}</option>
                  <option value="promotional">{t.composer.tones.promotional}</option>
                  <option value="educational">{t.composer.tones.educational}</option>
                  <option value="viral">{t.composer.tones.viral}</option>
                </select>
                <select
                  id="ai-lang-select"
                  className="select"
                  value={aiLang}
                  onChange={(e) => setAiLang(e.target.value as typeof aiLang)}
                  aria-label={t.composer.aiLang}
                >
                  <option value="ar">{t.composer.langs.ar}</option>
                  <option value="en">{t.composer.langs.en}</option>
                  <option value="bilingual">{t.composer.langs.bilingual}</option>
                </select>
                <button
                  id="ai-generate-btn"
                  className="btn btn-primary"
                  disabled={aiBusy || aiTopic.trim().length < 2}
                  onClick={handleGenerate}
                >
                  <Wand2 size={15} />
                  {aiBusy ? '...' : t.actions.generateAI}
                </button>
              </div>
              {templateReason ? (
                <p id="ai-template-notice" role="status" className="ai-notice">
                  {templateNotice(templateReason, lang)}
                </p>
              ) : null}
            </div>
          </section>

          {/* Main Post Editor */}
          <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="field">
              <span className="field-label">{t.composer.selectPlatforms}</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {PLATFORM_LIST.map((pl) => {
                  const active = selectedPlatforms.includes(pl.id);
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      id={`composer-platform-${pl.id}`}
                      className={`chip chip-btn ${active ? 'selected' : ''}`}
                      onClick={() => togglePlatform(pl.id)}
                    >
                      <PlatformIcon platform={pl.id} size={14} />
                      <span>{lang === 'ar' ? pl.nameAr : pl.nameEn}</span>
                      {active ? <Check size={12} /> : null}
                    </button>
                  );
                })}
              </div>
              {selectedPlatforms.map((pid) => {
                const channels = accounts.filter((a) => a.platform === pid);
                if (channels.length > 1) {
                  return (
                    <div key={pid} style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginTop: 8 }}>
                      <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                        {lang === 'ar' ? `قنوات ${PLATFORMS[pid].nameAr}:` : `${PLATFORMS[pid].nameEn} channels:`}
                      </span>
                      {channels.map((acc) => {
                        const picked = chosenFor(pid).includes(acc.id);
                        return (
                          <button
                            key={acc.id}
                            type="button"
                            className={`chip chip-btn ${picked ? 'selected' : ''}`}
                            aria-pressed={picked}
                            disabled={!picked && !canDeliver(acc)}
                            onClick={() => toggleChannel(pid, acc.id)}
                          >
                            <span>{acc.displayName}</span>
                            {picked ? <Check size={12} /> : null}
                          </button>
                        );
                      })}
                    </div>
                  );
                }
                if (channels.some(canDeliver)) return null;
                return (
                  <div key={pid} style={{ fontSize: 12.5, color: 'var(--amber)', marginTop: 6 }}>
                    {PLATFORMS[pid].shortLabel}:{' '}
                    {channels.length
                      ? lang === 'ar' ? 'القناة مش جاهزة للنشر، راجعها في صفحة القنوات' : 'the channel is not ready to publish. Check the Channels page'
                      : lang === 'ar' ? 'مفيش قناة مربوطة، المنشور مش هيتنشر هنا' : 'no channel is linked, so the post will not be published here'}
                  </div>
                );
              })}
            </div>

            <div className="grid-2">
              <label className="field">
                <span className="field-label">{t.composer.postTitle}</span>
                <input
                  id="composer-title-input"
                  className="input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t.composer.postTitlePlaceholder}
                  maxLength={160}
                />
              </label>
              <label className="field">
                <span className="field-label">{t.composer.campaign}</span>
                <input
                  id="composer-campaign-input"
                  className="input"
                  value={campaign}
                  onChange={(e) => setCampaign(e.target.value)}
                  placeholder={t.composer.campaignPlaceholder}
                  maxLength={100}
                />
              </label>
            </div>

            <label className="field">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="field-label">{t.composer.caption}</span>
                <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {content.length} chars
                </span>
              </div>
              <textarea
                id="composer-caption-textarea"
                className="textarea"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={t.composer.captionPlaceholder}
                maxLength={5000}
              />
            </label>

            {/* Per-platform Character Limit Validators */}
            {selectedPlatforms.length > 0 ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {selectedPlatforms.map((pid) => {
                  const limit = PLATFORMS[pid].charLimit;
                  const exceeded = fullCaptionPreview.length > limit;
                  return (
                    <span
                      key={pid}
                      className={`status-pill ${exceeded ? 'status-failed' : 'status-connected'}`}
                    >
                      {PLATFORMS[pid].shortLabel}: {fullCaptionPreview.length}/{limit}
                    </span>
                  );
                })}
              </div>
            ) : null}

            <div className="grid-2">
              <label className="field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <span className="field-label">{t.composer.hashtags}</span>
                  {activeBusiness?.defaultHashtags?.length ? (
                    <button
                      type="button"
                      className="text-link-btn"
                      style={{ fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      onClick={handleInsertBrandHashtags}
                    >
                      <Hash size={11} /> {lang === 'ar' ? 'هاشتاجات البراند' : 'Brand tags'}
                    </button>
                  ) : null}
                </div>
                <input
                  id="composer-hashtags-input"
                  className="input"
                  value={hashtagsText}
                  onChange={(e) => setHashtagsText(e.target.value)}
                />
              </label>
              <label className="field">
                <span className="field-label">{t.composer.firstComment}</span>
                <input
                  id="composer-first-comment-input"
                  className="input"
                  value={firstComment}
                  onChange={(e) => setFirstComment(e.target.value)}
                  placeholder={t.composer.firstCommentPlaceholder}
                  maxLength={1000}
                />
              </label>
            </div>

            {/* Media Picker */}
            <div className="field">
              <span className="field-label">{t.composer.mediaSection}</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  id="composer-media-url"
                  className="input"
                  value={mediaUrl}
                  onChange={(e) => {
                    setMediaUrl(e.target.value);
                    if (e.target.value && mediaType === 'none') setMediaType('image');
                  }}
                  placeholder={t.composer.mediaUrlPlaceholder}
                  maxLength={500}
                />
                <select
                  className="select"
                  style={{ width: 130, flexShrink: 0 }}
                  value={mediaType}
                  onChange={(e) => setMediaType(e.target.value as SocialPost['mediaType'])}
                >
                  <option value="none">—</option>
                  <option value="image">{t.media.image}</option>
                  <option value="video">{t.media.video}</option>
                  <option value="carousel">Carousel</option>
                </select>
              </div>
              {mediaAssets.length > 0 ? (
                <div style={{ marginTop: 6 }}>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>
                    {t.composer.pickFromLibrary}
                  </div>
                  <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
                    {mediaAssets.map((asset) => {
                      const active = mediaUrl === asset.url;
                      return (
                        <button
                          key={asset.id}
                          type="button"
                          onClick={() => {
                            setMediaUrl(asset.url);
                            setMediaType(asset.type);
                          }}
                          style={{
                            border: active ? '2px solid var(--accent)' : '1px solid var(--border-hairline)',
                            borderRadius: 8,
                            padding: 0,
                            overflow: 'hidden',
                            width: 82,
                            height: 54,
                            flexShrink: 0,
                            cursor: 'pointer',
                            background: 'var(--bg-subtle)',
                          }}
                          title={asset.title}
                        >
                          <img
                            src={asset.url}
                            alt={asset.title}
                            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>

            {/* Schedule & Best Time Presets */}
            <div className="field">
              <span className="field-label">{t.composer.scheduleTime}</span>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  id="composer-schedule-input"
                  type="datetime-local"
                  className="input"
                  style={{ maxWidth: 250 }}
                  value={scheduleInput}
                  onChange={(e) => setScheduleInput(e.target.value)}
                />
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-subtle btn-sm"
                    onClick={() => applyPresetOffset(4)}
                  >
                    <Clock size={13} /> {lang === 'ar' ? 'اليوم مساءً' : 'Tonight Peak'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-subtle btn-sm"
                    onClick={() => applyPresetOffset(24)}
                  >
                    <Clock size={13} /> {lang === 'ar' ? 'غداً' : 'Tomorrow'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-subtle btn-sm"
                    onClick={() => applyPresetOffset(72)}
                  >
                    <Clock size={13} /> +3d
                  </button>
                </div>
              </div>
            </div>

            {validationError ? (
              <div role="alert" className="banner banner-warning">
                <strong style={{ fontSize: 13.5 }}>{validationError}</strong>
              </div>
            ) : null}

            {/* Action Bar */}
            <div
              style={{
                display: 'flex',
                gap: 8,
                flexWrap: 'wrap',
                paddingTop: 12,
                borderTop: '1px solid var(--border-hairline)',
              }}
            >
              {mayPublish ? (<>
              <button
                id="composer-publish-now-btn"
                className="btn btn-primary"
                disabled={saving || awaitingApproval}
                title={awaitingApproval ? (lang === 'ar' ? 'المنشور بانتظار الموافقة' : 'This post is waiting for approval') : undefined}
                onClick={() => handleSubmit('published', true)}
              >
                <Send size={15} />
                {t.actions.publishNow}
              </button>
              <button
                id="composer-schedule-btn"
                className="btn btn-emerald"
                disabled={saving || awaitingApproval}
                title={awaitingApproval ? (lang === 'ar' ? 'المنشور بانتظار الموافقة' : 'This post is waiting for approval') : undefined}
                onClick={() => handleSubmit('scheduled', false)}
              >
                <Calendar size={15} />
                {t.actions.schedulePost}
              </button>
              </>) : null}
              <button
                id="composer-approval-btn"
                className="btn btn-secondary"
                disabled={saving}
                onClick={() => handleSubmit('pending_approval', false)}
              >
                <ShieldCheck size={15} />
                {t.actions.submitApproval}
              </button>
              <button
                id="composer-draft-btn"
                className="btn btn-subtle"
                disabled={saving}
                onClick={() => handleSubmit('draft', false)}
              >
                {t.actions.saveDraft}
              </button>
            </div>
          </section>
        </div>

        {/* Right: Live Interactive Platform Preview */}
        <aside className="card card-pad" style={{ position: 'sticky', top: 82 }}>
          <div className="card-header" style={{ marginBottom: 12 }}>
            <h2 className="card-title">{t.composer.livePreview}</h2>
            <PlatformBadge platform={previewPlatform} lang={lang} />
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
            {(selectedPlatforms.length ? selectedPlatforms : PLATFORM_LIST.map((p) => p.id)).map((pid) => (
              <button
                key={pid}
                type="button"
                className={`chip chip-btn ${previewPlatform === pid ? 'selected' : ''}`}
                onClick={() => setPreviewPlatform(pid)}
              >
                <PlatformIcon platform={pid} size={13} />
                <span>{PLATFORMS[pid].shortLabel}</span>
              </button>
            ))}
          </div>

          {/* Realistic Social Card */}
          <div
            style={{
              border: '1px solid var(--border-strong)',
              borderRadius: 14,
              overflow: 'hidden',
              background: 'var(--bg-canvas)',
            }}
          >
            <div style={{ padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: '50%',
                  background: PLATFORMS[previewPlatform].softBg,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <PlatformIcon platform={previewPlatform} size={18} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                  {activeAccount?.displayName || 'Novel Social'}
                </div>
                <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  {activeAccount?.handle || `@novel_${previewPlatform}`} ·{' '}
                  {lang === 'ar' ? 'الآن' : 'Just now'}
                </div>
              </div>
            </div>

            {mediaUrl ? (
              <div style={{ position: 'relative', background: '#0f1115' }}>
                <img
                  src={mediaUrl}
                  alt={title || 'Preview'}
                  style={{ width: '100%', maxHeight: 280, objectFit: 'cover', display: 'block' }}
                />
                {mediaType === 'video' ? (
                  <span
                    className="status-pill"
                    style={{
                      position: 'absolute',
                      bottom: 10,
                      insetInlineStart: 10,
                      background: 'rgba(0,0,0,0.72)',
                      color: '#fff',
                    }}
                  >
                    VIDEO / REEL
                  </span>
                ) : null}
              </div>
            ) : (
              <div
                style={{
                  height: 150,
                  background: 'var(--bg-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  color: 'var(--text-muted)',
                  fontSize: 12.5,
                }}
              >
                <ImageIcon size={24} />
                <span>{t.composer.mediaSection}</span>
              </div>
            )}

            <div style={{ padding: '14px' }}>
              <div
                style={{
                  fontSize: 13.5,
                  lineHeight: 1.6,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {fullCaptionPreview ||
                  (lang === 'ar'
                    ? 'سيظهر نص المنشور والهاشتاجات هنا مباشرة أثناء الكتابة...'
                    : 'Your post caption and hashtags preview live as you type...')}
              </div>

              {firstComment.trim() ? (
                <div
                  style={{
                    marginTop: 12,
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-hairline)',
                    fontSize: 12,
                    color: 'var(--text-secondary)',
                  }}
                >
                  <strong style={{ color: 'var(--text-primary)' }}>
                    {lang === 'ar' ? 'أول تعليق:' : 'First comment:'}
                  </strong>{' '}
                  {firstComment}
                </div>
              ) : null}

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginTop: 14,
                  paddingTop: 10,
                  borderTop: '1px solid var(--border-hairline)',
                  color: 'var(--text-muted)',
                  fontSize: 12,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Heart size={14} /> {lang === 'ar' ? 'إعجاب' : 'Like'}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <MessageCircle size={14} /> {lang === 'ar' ? 'تعليق' : 'Comment'}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Share2 size={14} /> {lang === 'ar' ? 'مشاركة' : 'Share'}
                </span>
              </div>
            </div>
          </div>

          <div
            style={{
              marginTop: 12,
              padding: '10px 12px',
              borderRadius: 10,
              background: 'var(--bg-subtle)',
              fontSize: 12,
              color: 'var(--text-secondary)',
              display: 'flex',
              justifyContent: 'space-between',
            }}
          >
            <span>{t.composer.bestTimes}</span>
            <strong>
              {lang === 'ar'
                ? PLATFORMS[previewPlatform].bestTimeAr
                : PLATFORMS[previewPlatform].bestTimeEn}
            </strong>
          </div>
        </aside>
      </div>
    </>
  );
};
