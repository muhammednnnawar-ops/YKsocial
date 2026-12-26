import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  Clock,
  Grid,
  Hash,
  Heart,
  Image as ImageIcon,
  Images,
  Layers,
  Link2,
  MessageCircle,
  Plus,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import type { TranslationBundle } from '../i18n/translations';
import {
  PLATFORM_LIST,
  PLATFORMS,
  type BestTimeSlot,
  type Business,
  type Language,
  type MediaAsset,
  type PlatformId,
  type PlatformOverride,
  type PostFormat,
  type SocialAccount,
  type SocialPost,
} from '../types/social';
import { clearComposerDraft, loadComposerDraft, storeComposerDraft } from '../lib/composerDraft';
import { buildCaption, canDeliver, isUpcoming, parseHashtags, templateNotice, type AiReason } from '../lib/publishing';
import { ApprovalNote } from './ApprovalNote';
import { PlatformBadge, PlatformIcon } from './PlatformBadge';

interface ComposerViewProps {
  t: TranslationBundle;
  lang: Language;
  activeBusiness?: Business | null;
  accounts: SocialAccount[];
  mediaAssets: MediaAsset[];
  existingPosts?: SocialPost[];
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
      mediaUrls?: string[];
      mediaType: SocialPost['mediaType'];
      postFormat?: PostFormat;
      hashtags: string[];
      campaign?: string;
      firstComment?: string;
      channelIds: SocialPost['channelIds'];
      platformOverrides?: Partial<Record<PlatformId, PlatformOverride>>;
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
  onGetNextQueueSlot?: () => Promise<string | null>;
  onLoadBestTimes?: () => Promise<{ source: 'real_data' | 'industry_baseline'; slots: BestTimeSlot[] } | null>;
  onRewriteForPlatform?: (input: { content: string; platform: PlatformId; language: string }) => Promise<string | null>;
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
  existingPosts = [],
  initialMediaUrl,
  initialScheduledDate,
  editingPost,
  mayPublish,
  onClearEditing,
  onSavePost,
  onGenerateAI,
  onGetNextQueueSlot,
  onLoadBestTimes,
  onRewriteForPlatform,
}) => {
  const isAr = lang === 'ar';
  const [draft] = useState(loadComposerDraft);
  const [selectedPlatforms, setSelectedPlatforms] = useState<PlatformId[]>(() => {
    if (draft.selectedPlatforms?.length) return draft.selectedPlatforms;
    const ready = PLATFORM_LIST.map((p) => p.id).filter((id) => accounts.some((a) => a.platform === id && canDeliver(a)));
    return ready.length ? ready : ['instagram', 'facebook', 'tiktok'];
  });
  const [chosenChannels, setChosenChannels] = useState<NonNullable<SocialPost['channelIds']>>(draft.chosenChannels || {});
  const [previewPlatform, setPreviewPlatform] = useState<PlatformId>(selectedPlatforms[0]);
  const [previewTab, setPreviewTab] = useState<'post' | 'ig_grid'>('post');
  const [title, setTitle] = useState(draft.title || '');
  const [content, setContent] = useState(draft.content || '');
  const [captionTab, setCaptionTab] = useState<'default' | PlatformId>('default');
  const [platformOverrides, setPlatformOverrides] = useState<Partial<Record<PlatformId, PlatformOverride>>>(
    draft.platformOverrides || {}
  );
  const [hashtagsText, setHashtagsText] = useState(draft.hashtagsText ?? DEFAULT_HASHTAGS);
  const [campaign, setCampaign] = useState(draft.campaign || '');
  const [moreOpen, setMoreOpen] = useState(Boolean(campaign));
  const [firstComment, setFirstComment] = useState(draft.firstComment || '');
  const [mediaUrl, setMediaUrl] = useState(draft.mediaUrl || '');
  const [mediaUrls, setMediaUrls] = useState<string[]>(draft.mediaUrls || (draft.mediaUrl ? [draft.mediaUrl] : []));
  const [carouselInput, setCarouselInput] = useState('');
  const [mediaType, setMediaType] = useState<SocialPost['mediaType']>(draft.mediaType || 'none');
  const [postFormat, setPostFormat] = useState<PostFormat>(draft.postFormat || 'post');
  const [scheduleInput, setScheduleInput] = useState(draft.scheduleInput || toLocalDateTimeInput());
  const [saving, setSaving] = useState(false);
  const [rewritingPlatform, setRewritingPlatform] = useState(false);
  const [bestTimes, setBestTimes] = useState<{ source: 'real_data' | 'industry_baseline'; slots: BestTimeSlot[] } | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Automatic UTM Link Builder state
  const [utmOpen, setUtmOpen] = useState(false);
  const [utmBaseUrl, setUtmBaseUrl] = useState(activeBusiness?.website || '');
  const [utmSource, setUtmSource] = useState('social');
  const [utmMedium, setUtmMedium] = useState('organic');
  const [utmCampaign, setUtmCampaign] = useState('');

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
      setPlatformOverrides(previous.platformOverrides || {});
      setCaptionTab('default');
      setHashtagsText(previous.hashtagsText ?? DEFAULT_HASHTAGS);
      setCampaign(previous.campaign || '');
      setFirstComment(previous.firstComment || '');
      setMediaUrl(previous.mediaUrl || '');
      setMediaUrls(previous.mediaUrls || (previous.mediaUrl ? [previous.mediaUrl] : []));
      setMediaType(previous.mediaType || 'none');
      setPostFormat(previous.postFormat || 'post');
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
      setPlatformOverrides(editingPost.platformOverrides || {});
      setCaptionTab('default');
      setSelectedPlatforms(editingPost.platforms.length ? editingPost.platforms : ['instagram']);
      setPreviewPlatform(editingPost.platforms[0] || 'instagram');
      setChosenChannels(editingPost.channelIds || {});
      setHashtagsText((editingPost.hashtags || []).join(' '));
      setCampaign(editingPost.campaign || '');
      setFirstComment(editingPost.firstComment || '');
      setMediaUrl(editingPost.mediaUrl || '');
      setMediaUrls(editingPost.mediaUrls?.length ? editingPost.mediaUrls : editingPost.mediaUrl ? [editingPost.mediaUrl] : []);
      setMediaType(editingPost.mediaType || 'none');
      setPostFormat(editingPost.postFormat || (editingPost.mediaType === 'carousel' ? 'carousel' : 'post'));
      if (editingPost.scheduledAt) {
        setScheduleInput(toLocalDateTimeInput(editingPost.scheduledAt));
      }
    }
  }, [editingPost]);

  useEffect(() => {
    if (initialMediaUrl) {
      setMediaUrl(initialMediaUrl);
      setMediaUrls((prev) => (prev.includes(initialMediaUrl) ? prev : [initialMediaUrl, ...prev].slice(0, 10)));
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
    storeComposerDraft({
      title,
      content,
      hashtagsText,
      campaign,
      firstComment,
      mediaUrl,
      mediaUrls,
      mediaType,
      postFormat,
      scheduleInput,
      selectedPlatforms,
      chosenChannels,
      platformOverrides,
    });
  }, [
    editingPost,
    title,
    content,
    hashtagsText,
    campaign,
    firstComment,
    mediaUrl,
    mediaUrls,
    mediaType,
    postFormat,
    scheduleInput,
    selectedPlatforms,
    chosenChannels,
    platformOverrides,
  ]);

  const togglePlatform = (pid: PlatformId) => {
    setSelectedPlatforms((prev) => {
      const next = prev.includes(pid) ? prev.filter((p) => p !== pid) : [...prev, pid];
      if (next.length && !next.includes(previewPlatform)) {
        setPreviewPlatform(next[0]);
      }
      if (captionTab === pid && !next.includes(pid)) {
        setCaptionTab('default');
      }
      return next;
    });
  };

  const hashtags = parseHashtags(hashtagsText);
  const effectiveContentFor = (pid: PlatformId) =>
    platformOverrides[pid]?.content?.trim() ? platformOverrides[pid]!.content! : content;
  const captionFor = (pid: PlatformId) => buildCaption(effectiveContentFor(pid), hashtags);
  const fullCaptionPreview = captionFor(previewPlatform);

  const violations = selectedPlatforms.filter(
    (pid) => captionFor(pid).length > PLATFORMS[pid].charLimit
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

  const addCarouselUrl = (url: string) => {
    const clean = url.trim();
    if (!clean) return;
    setMediaUrls((prev) => {
      if (prev.includes(clean) || prev.length >= 10) return prev;
      const next = [...prev, clean];
      if (!mediaUrl) setMediaUrl(clean);
      return next;
    });
    setMediaType('carousel');
    setPostFormat('carousel');
    setCarouselInput('');
  };

  const removeCarouselUrl = (url: string) => {
    setMediaUrls((prev) => {
      const next = prev.filter((u) => u !== url);
      setMediaUrl(next[0] || '');
      if (next.length === 0) setMediaType('none');
      return next;
    });
  };

  const handleInsertUtmLink = () => {
    const raw = utmBaseUrl.trim();
    if (!raw) return;
    try {
      const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      const u = new URL(normalized);
      const src = captionTab !== 'default' ? captionTab : utmSource.trim() || 'social';
      u.searchParams.set('utm_source', src);
      u.searchParams.set('utm_medium', utmMedium.trim() || 'organic');
      const cmp = (utmCampaign.trim() || campaign.trim() || title.trim() || 'campaign')
        .toLowerCase()
        .replace(/\s+/g, '_')
        .slice(0, 60);
      u.searchParams.set('utm_campaign', cmp);
      const tracked = u.toString();
      if (captionTab === 'default') {
        setContent((prev) => [prev.trim(), tracked].filter(Boolean).join('\n'));
      } else {
        setPlatformOverrides((prev) => ({
          ...prev,
          [captionTab]: {
            ...prev[captionTab],
            content: [prev[captionTab]?.content?.trim() || content.trim(), tracked].filter(Boolean).join('\n'),
          },
        }));
      }
      setUtmOpen(false);
    } catch {
      // Invalid URL
    }
  };

  useEffect(() => {
    if (!onLoadBestTimes) return;
    let active = true;
    onLoadBestTimes()
      .then((res) => {
        if (active && res?.slots?.length) setBestTimes(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeBusiness?.id, onLoadBestTimes]);

  const handleRewriteCurrentPlatform = async () => {
    if (captionTab === 'default' || !onRewriteForPlatform || !content.trim()) return;
    setRewritingPlatform(true);
    try {
      const adapted = await onRewriteForPlatform({
        content: content.trim(),
        platform: captionTab,
        language: aiLang,
      });
      if (adapted) {
        setPlatformOverrides((prev) => ({
          ...prev,
          [captionTab]: { ...prev[captionTab], content: adapted },
        }));
      }
    } finally {
      setRewritingPlatform(false);
    }
  };

  const handleSubmit = async (
    targetStatus: SocialPost['status'],
    publishImmediately = false,
    overrideScheduledAt?: string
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

    if (targetStatus === 'scheduled' && !overrideScheduledAt && !isUpcoming(scheduleInput)) {
      setValidationError(
        lang === 'ar' ? 'اختار ميعاد نشر لسه ما جاش.' : 'Choose a publish date that has not passed yet.'
      );
      return;
    }

    const finalMediaUrls =
      postFormat === 'carousel' || mediaType === 'carousel'
        ? mediaUrls.filter(Boolean)
        : mediaUrl.trim()
          ? [mediaUrl.trim()]
          : [];
    const primaryUrl = finalMediaUrls[0] || mediaUrl.trim();
    const resolvedMediaType: SocialPost['mediaType'] =
      finalMediaUrls.length > 1
        ? 'carousel'
        : primaryUrl
          ? postFormat === 'reel'
            ? 'video'
            : mediaType === 'none' || mediaType === 'carousel'
              ? 'image'
              : mediaType
          : 'none';

    const resolvedSchedule =
      overrideScheduledAt ||
      ((targetStatus === 'scheduled' || targetStatus === 'pending_approval') && scheduleInput
        ? new Date(scheduleInput).toISOString()
        : undefined);

    setSaving(true);
    try {
      const saved = await onSavePost(
        {
          id: editingPost?.id,
          title: title.trim().slice(0, 160),
          content: content.trim().slice(0, 5000),
          platforms: selectedPlatforms,
          status: targetStatus,
          scheduledAt: resolvedSchedule,
          mediaUrl: primaryUrl,
          mediaUrls: finalMediaUrls,
          mediaType: resolvedMediaType,
          postFormat,
          hashtags,
          campaign: campaign.trim().slice(0, 100),
          firstComment: firstComment.trim().slice(0, 1000),
          channelIds: Object.fromEntries(selectedPlatforms.map((pid) => [pid, chosenFor(pid)])),
          platformOverrides,
        },
        publishImmediately
      );
      if (!saved) return;
      if (!editingPost) {
        clearComposerDraft();
        setTitle('');
        setContent('');
        setPlatformOverrides({});
        setCaptionTab('default');
        setFirstComment('');
        setCampaign('');
        setMediaUrl('');
        setMediaUrls([]);
        setMediaType('none');
        setPostFormat('post');
      }
      onClearEditing();
    } finally {
      setSaving(false);
    }
  };

  const handleAddToQueue = async () => {
    if (!onGetNextQueueSlot) return;
    setSaving(true);
    let slotIso: string | null = null;
    try {
      slotIso = await onGetNextQueueSlot();
    } finally {
      setSaving(false);
    }
    if (!slotIso) return;
    setScheduleInput(toLocalDateTimeInput(slotIso));
    await handleSubmit('scheduled', false, slotIso);
  };

  const applyPresetOffset = (hoursFromNow: number) => {
    setScheduleInput(toLocalDateTimeInput(new Date(Date.now() + hoursFromNow * 3600 * 1000).toISOString()));
  };

  const activeAccount = accounts.find((a) => a.id === chosenFor(previewPlatform)[0]) || accounts.find((a) => a.platform === previewPlatform);

  // With several channels on a platform the picker below shows which of them can be used
  const notReady = selectedPlatforms.filter((pid) => {
    const channels = accounts.filter((a) => a.platform === pid);
    return channels.length < 2 && !channels.some(canDeliver);
  });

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

      {/* Brand Guard: which business and pages this goes to */}
      {activeBusiness ? (
        <div className="welcome-row" style={{ alignItems: 'center', fontSize: 14 }}>
          <span className="biz-switcher-dot" style={{ background: activeBusiness.brandColor || 'var(--accent)' }} />
          <span>
            {isAr ? 'بتنشر باسم' : 'Posting as'} <strong>{activeBusiness.name}</strong>
          </span>
          {targetChannelNames.length ? (
            <span style={{ color: 'var(--text-secondary)' }}>
              {isAr ? 'على ' : 'on '}
              {targetChannelNames.join(isAr ? '، ' : ', ')}
            </span>
          ) : null}
          {activeBusiness.brandVoice ? (
            <span style={{ color: 'var(--text-secondary)' }}>
              {isAr ? 'بنبرة: ' : 'Voice: '}
              {activeBusiness.brandVoice}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="grid-composer">
        {/* Left: Composer Controls */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* AI Copy Studio Card */}
          <details id="composer-ai-fold" className="fold card">
            <summary>
              <Sparkles size={17} style={{ color: 'var(--accent)' }} />
              {t.composer.aiStudio}
              <ChevronDown size={16} className="chevron" />
            </summary>
            <div className="fold-body">
              <input
                id="ai-topic-input"
                className="input"
                value={aiTopic}
                onChange={(e) => setAiTopic(e.target.value)}
                placeholder={t.composer.aiTopicPlaceholder}
                maxLength={240}
              />
              <div className="ai-controls-row">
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
          </details>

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
                      {active ? <Check size={12} className="tick" /> : null}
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
                            {picked ? <Check size={12} className="tick" /> : null}
                          </button>
                        );
                      })}
                    </div>
                  );
                }
                return null;
              })}
              {[
                { ids: notReady.filter((pid) => accounts.some((a) => a.platform === pid)), ar: 'القناة مش جاهزة للنشر، راجعها في صفحة القنوات.', en: 'the channel is not ready. Check the Channels page.' },
                { ids: notReady.filter((pid) => !accounts.some((a) => a.platform === pid)), ar: 'مفيش قناة مربوطة، المنشور مش هيتنشر هناك.', en: 'no channel is linked, so the post will not go there.' },
              ].map((group) =>
                group.ids.length ? (
                  <div key={group.en} style={{ fontSize: 13.5, color: 'var(--amber)', marginTop: 4 }}>
                    {group.ids.map((pid) => (isAr ? PLATFORMS[pid].nameAr : PLATFORMS[pid].nameEn)).join(isAr ? '، ' : ', ')}:{' '}
                    {isAr ? group.ar : group.en}
                  </div>
                ) : null
              )}
            </div>

            {/* Post Format Selector */}
            <div className="field">
              <span className="field-label">{isAr ? 'نوعه' : 'Format'}</span>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {(
                  [
                    { id: 'post', ar: 'منشور', en: 'Post' },
                    { id: 'carousel', ar: 'ألبوم صور', en: 'Carousel' },
                    { id: 'reel', ar: 'ريلز / فيديو', en: 'Reel / Video' },
                    { id: 'story', ar: 'ستوري', en: 'Story' },
                  ] as const
                ).map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    className={`chip chip-btn ${postFormat === fmt.id ? 'selected' : ''}`}
                    onClick={() => {
                      setPostFormat(fmt.id);
                      if (fmt.id === 'carousel') setMediaType('carousel');
                      else if (fmt.id === 'reel') setMediaType('video');
                      else if (mediaType === 'carousel') setMediaType(mediaUrl ? 'image' : 'none');
                    }}
                  >
                    {fmt.id === 'carousel' ? <Images size={13} /> : null}
                    <span>{isAr ? fmt.ar : fmt.en}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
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
            </div>

            {/* Per-Platform Caption Tabs + UTM Link Builder */}
            <div className="field">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <span className="field-label">{t.composer.caption}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <button
                    type="button"
                    id="composer-utm-toggle-btn"
                    className="text-link-btn"
                    style={{ fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    onClick={() => setUtmOpen((v) => !v)}
                  >
                    <Link2 size={12} /> {isAr ? 'تتبع روابط UTM' : 'UTM Link Builder'}
                  </button>
                  <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {(captionTab === 'default' ? content : platformOverrides[captionTab]?.content || '').length} {isAr ? 'حرف' : 'characters'}
                  </span>
                </div>
              </div>

              {selectedPlatforms.length > 1 ? (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                  <button
                    type="button"
                    className={`chip chip-btn ${captionTab === 'default' ? 'selected' : ''}`}
                    onClick={() => setCaptionTab('default')}
                  >
                    {isAr ? 'النص الأساسي (الكل)' : 'Master Copy (All)'}
                  </button>
                  {selectedPlatforms.map((pid) => {
                    const hasCustom = Boolean(platformOverrides[pid]?.content?.trim());
                    return (
                      <button
                        key={pid}
                        type="button"
                        className={`chip chip-btn ${captionTab === pid ? 'selected' : ''}`}
                        onClick={() => {
                          setCaptionTab(pid);
                          setPreviewPlatform(pid);
                        }}
                      >
                        <PlatformIcon platform={pid} size={12} />
                        <span>{PLATFORMS[pid].shortLabel}</span>
                        {hasCustom ? <span style={{ color: 'var(--emerald)' }}>●</span> : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {captionTab === 'default' ? (
                <textarea
                  id="composer-caption-textarea"
                  className="textarea"
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder={t.composer.captionPlaceholder}
                  maxLength={5000}
                />
              ) : (
                <>
                  <textarea
                    id={`composer-caption-override-${captionTab}`}
                    className="textarea"
                    value={platformOverrides[captionTab]?.content || ''}
                    onChange={(e) =>
                      setPlatformOverrides((prev) => ({
                        ...prev,
                        [captionTab]: { ...prev[captionTab], content: e.target.value },
                      }))
                    }
                    placeholder={
                      isAr
                        ? `اكتب نصاً مخصصاً لمنصة ${PLATFORMS[captionTab].nameAr} (اتركه فارغاً لاستخدام النص الأساسي)...`
                        : `Custom caption for ${PLATFORMS[captionTab].nameEn} (leave blank to inherit master copy)...`
                    }
                    maxLength={5000}
                  />
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: 11.5, color: 'var(--text-muted)' }}>
                    <span>
                      {isAr
                        ? `هذا النص سيُنشر فقط على ${PLATFORMS[captionTab].nameAr}.`
                        : `Only used when publishing to ${PLATFORMS[captionTab].nameEn}.`}
                    </span>
                    <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                      {onRewriteForPlatform && content.trim() ? (
                        <button
                          type="button"
                          id={`composer-ai-rewrite-${captionTab}`}
                          className="text-link-btn"
                          style={{ fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          disabled={rewritingPlatform}
                          onClick={handleRewriteCurrentPlatform}
                        >
                          <Sparkles size={11} />
                          {rewritingPlatform
                            ? '...'
                            : isAr
                              ? `تكييف ذكي لـ ${PLATFORMS[captionTab].shortLabel}`
                              : `AI Adapt for ${PLATFORMS[captionTab].shortLabel}`}
                        </button>
                      ) : null}
                      {platformOverrides[captionTab]?.content ? (
                        <button
                          type="button"
                          className="text-link-btn"
                          style={{ fontSize: 11.5 }}
                          onClick={() =>
                            setPlatformOverrides((prev) => {
                              const next = { ...prev };
                              delete next[captionTab];
                              return next;
                            })
                          }
                        >
                          {isAr ? 'الرجوع للنص الأساسي' : 'Reset to master'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </>
              )}

              {utmOpen ? (
                <div
                  style={{
                    marginTop: 6,
                    padding: 12,
                    borderRadius: 10,
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-hairline)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 700 }}>
                    {isAr ? 'إضافة رابط بتتبع Google Analytics (UTM)' : 'Build Tracked UTM Link'}
                  </div>
                  <div className="grid-2">
                    <input
                      className="input"
                      style={{ fontSize: 12.5, padding: '7px 10px' }}
                      value={utmBaseUrl}
                      onChange={(e) => setUtmBaseUrl(e.target.value)}
                      placeholder="https://example.com/offer"
                    />
                    <input
                      className="input"
                      style={{ fontSize: 12.5, padding: '7px 10px' }}
                      value={utmCampaign}
                      onChange={(e) => setUtmCampaign(e.target.value)}
                      placeholder={isAr ? 'اسم الحملة (utm_campaign)' : 'Campaign name (utm_campaign)'}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <input
                      className="input"
                      style={{ width: 130, fontSize: 12, padding: '6px 9px' }}
                      value={utmSource}
                      onChange={(e) => setUtmSource(e.target.value)}
                      placeholder="utm_source"
                    />
                    <input
                      className="input"
                      style={{ width: 130, fontSize: 12, padding: '6px 9px' }}
                      value={utmMedium}
                      onChange={(e) => setUtmMedium(e.target.value)}
                      placeholder="utm_medium"
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={!utmBaseUrl.trim()}
                      onClick={handleInsertUtmLink}
                    >
                      <Link2 size={13} /> {isAr ? 'إدراج الرابط في النص' : 'Insert Tracked URL'}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Per-platform Character Limit Validators */}
            {selectedPlatforms.length > 0 ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {selectedPlatforms.map((pid) => {
                  const limit = PLATFORMS[pid].charLimit;
                  const len = captionFor(pid).length;
                  const exceeded = len > limit;
                  if (len < limit * 0.8) return null;
                  return (
                    <span
                      key={pid}
                      className={`status-pill ${exceeded ? 'status-failed' : 'status-scheduled'}`}
                    >
                      {PLATFORMS[pid].shortLabel}: {len}/{limit}
                    </span>
                  );
                })}
              </div>
            ) : null}

            <div>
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
            </div>

            {/* Media Picker (Single or Carousel Multi-Slide) */}
            <div className="field">
              <span className="field-label">
                {postFormat === 'carousel'
                  ? isAr ? `صور الألبوم (${mediaUrls.length}/10)` : `Carousel Slides (${mediaUrls.length}/10)`
                  : t.composer.mediaSection}
              </span>

              {postFormat === 'carousel' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      id="composer-carousel-url"
                      className="input"
                      value={carouselInput}
                      onChange={(e) => setCarouselInput(e.target.value)}
                      placeholder={isAr ? 'أضف رابط صورة للألبوم (حتى 10 صور)...' : 'Add slide image URL (up to 10)...'}
                      maxLength={500}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={!carouselInput.trim() || mediaUrls.length >= 10}
                      onClick={() => addCarouselUrl(carouselInput)}
                    >
                      <Plus size={14} /> {isAr ? 'إضافة' : 'Add'}
                    </button>
                  </div>
                  {mediaUrls.length > 0 ? (
                    <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
                      {mediaUrls.map((url, idx) => (
                        <div
                          key={`${url}-${idx}`}
                          style={{
                            position: 'relative',
                            width: 82,
                            height: 82,
                            borderRadius: 10,
                            overflow: 'hidden',
                            border: '1px solid var(--border-strong)',
                            flexShrink: 0,
                          }}
                        >
                          <img src={url} alt={`Slide ${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          <span
                            style={{
                              position: 'absolute',
                              top: 4,
                              insetInlineStart: 4,
                              background: 'rgba(0,0,0,0.72)',
                              color: '#fff',
                              fontSize: 10,
                              fontWeight: 700,
                              padding: '1px 5px',
                              borderRadius: 6,
                            }}
                          >
                            {idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeCarouselUrl(url)}
                            aria-label="Remove slide"
                            style={{
                              position: 'absolute',
                              top: 4,
                              insetInlineEnd: 4,
                              width: 20,
                              height: 20,
                              borderRadius: '50%',
                              border: 'none',
                              background: 'rgba(220,38,38,0.88)',
                              color: '#fff',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                            }}
                          >
                            <X size={11} />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : (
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
                    onChange={(e) => {
                      const next = e.target.value as SocialPost['mediaType'];
                      setMediaType(next);
                      if (next === 'carousel') setPostFormat('carousel');
                    }}
                  >
                    <option value="none">{isAr ? 'من غير' : 'None'}</option>
                    <option value="image">{t.media.image}</option>
                    <option value="video">{t.media.video}</option>
                    <option value="carousel">Carousel</option>
                  </select>
                </div>
              )}

              {mediaAssets.length > 0 ? (
                <div style={{ marginTop: 6 }}>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>
                    {postFormat === 'carousel'
                      ? isAr ? 'اضغط على أي صورة من المكتبة لإضافتها للألبوم:' : 'Click library assets to add slides to the carousel:'
                      : t.composer.pickFromLibrary}
                  </div>
                  <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
                    {mediaAssets.map((asset) => {
                      const active = postFormat === 'carousel' ? mediaUrls.includes(asset.url) : mediaUrl === asset.url;
                      return (
                        <button
                          key={asset.id}
                          type="button"
                          onClick={() => {
                            if (postFormat === 'carousel') {
                              if (mediaUrls.includes(asset.url)) removeCarouselUrl(asset.url);
                              else addCarouselUrl(asset.url);
                            } else {
                              setMediaUrl(asset.url);
                              setMediaType(asset.type);
                            }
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

            {/* Schedule, Optimal Send Times & Smart Queue */}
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
                    <Clock size={13} /> {isAr ? 'بعد 3 أيام' : 'In 3 days'}
                  </button>
                </div>
              </div>

              {bestTimes?.slots?.length ? (
                <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Sparkles size={12} style={{ color: 'var(--emerald)' }} />
                    <span>
                      {bestTimes.source === 'real_data'
                        ? isAr ? 'أفضل أوقات النشر من بيانات تفاعلك الفعلية:' : 'Optimal Send Times from your real engagement:'
                        : isAr ? 'أوقات الذروة المقترحة (تتخصص تلقائياً بعد نشر 3 منشورات):' : 'Suggested peak slots (personalizes after 3 published posts):'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {bestTimes.slots.slice(0, 4).map((slot, idx) => {
                      const dayNamesAr = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
                      const dayNamesEn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
                      return (
                        <button
                          key={`${slot.dayOfWeek}-${slot.hour}-${idx}`}
                          type="button"
                          className="chip chip-btn"
                          style={{ fontSize: 11.5, padding: '4px 9px' }}
                          onClick={() => setScheduleInput(toLocalDateTimeInput(slot.nextIso))}
                        >
                          <Clock size={11} />
                          <span>
                            {(isAr ? dayNamesAr : dayNamesEn)[slot.dayOfWeek]} {slot.timeHhmm}
                          </span>
                          <span style={{ color: 'var(--emerald)', fontWeight: 700 }}>{slot.score}%</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>

            <details className="fold" open={moreOpen} onToggle={(e) => setMoreOpen(e.currentTarget.open)}>
              <summary>
                {isAr ? 'خيارات إضافية: أول تعليق واسم الحملة' : 'More options: first comment and campaign'}
                <ChevronDown size={16} className="chevron" />
              </summary>
              <div className="fold-body">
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
            </details>

            {editingPost ? <ApprovalNote post={editingPost} lang={lang} /> : null}

            {validationError ? (
              <div role="alert" className="banner banner-warning">
                <strong style={{ fontSize: 13.5 }}>{validationError}</strong>
              </div>
            ) : null}

            {/* Action Bar */}
            <div className="action-bar">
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
                disabled={saving}
                onClick={() => handleSubmit('scheduled', false)}
              >
                <Calendar size={15} />
                {awaitingApproval ? t.actions.approve : t.actions.schedulePost}
              </button>
              {onGetNextQueueSlot ? (
                <button
                  id="composer-queue-btn"
                  type="button"
                  className="btn btn-secondary"
                  disabled={saving || awaitingApproval}
                  title={isAr ? 'جدولة تلقائية في أقرب خانة فاضية في الـ Queue' : 'Auto-schedule into the next open Queue slot'}
                  onClick={handleAddToQueue}
                >
                  <Layers size={15} />
                  {isAr ? 'أقرب ميعاد فاضي' : 'Next free slot'}
                </button>
              ) : null}
              </>) : null}
              <button
                id="composer-approval-btn"
                className="btn btn-quiet"
                disabled={saving}
                onClick={() => handleSubmit('pending_approval', false)}
              >
                <ShieldCheck size={15} />
                {t.actions.submitApproval}
              </button>
              <button
                id="composer-draft-btn"
                className="btn btn-quiet"
                disabled={saving}
                onClick={() => handleSubmit('draft', false)}
              >
                {t.actions.saveDraft}
              </button>
            </div>
          </section>
        </div>

        {/* Right: Live Interactive Platform Preview & Instagram Grid */}
        <aside className="card card-pad" style={{ position: 'sticky', top: 82 }}>
          <div className="card-header" style={{ marginBottom: 10 }}>
            <h2 className="card-title">{t.composer.livePreview}</h2>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className={`chip chip-btn ${previewTab === 'post' ? 'selected' : ''}`}
                style={{ padding: '4px 9px', fontSize: 11.5 }}
                onClick={() => setPreviewTab('post')}
              >
                {isAr ? 'معاينة المنشور' : 'Post'}
              </button>
              <button
                type="button"
                id="composer-ig-grid-tab"
                className={`chip chip-btn ${previewTab === 'ig_grid' ? 'selected' : ''}`}
                style={{ padding: '4px 9px', fontSize: 11.5 }}
                onClick={() => setPreviewTab('ig_grid')}
              >
                <Grid size={12} /> {isAr ? 'شبكة إنستجرام' : 'IG Grid'}
              </button>
            </div>
          </div>

          {previewTab === 'ig_grid' ? (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, fontSize: 12, color: 'var(--text-secondary)' }}>
                <strong>
                  {accounts.find((a) => a.platform === 'instagram')?.handle || activeBusiness?.name || '@instagram'}
                </strong>
                <span>{isAr ? 'معاينة البروفايل 3×3' : '3×3 Feed Aesthetic'}</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4, borderRadius: 12, overflow: 'hidden' }}>
                {(() => {
                  const draftVisual = postFormat === 'carousel' ? mediaUrls[0] || mediaUrl : mediaUrl;
                  const igHistory = existingPosts
                    .filter((p) => p.platforms.includes('instagram') && p.id !== editingPost?.id)
                    .slice(0, 8);
                  const tiles: { key: string; url?: string; label: string; isDraft?: boolean; isCarousel?: boolean }[] = [
                    {
                      key: 'current-draft',
                      url: draftVisual || undefined,
                      label: title || (isAr ? 'منشورك الجديد' : 'New Post'),
                      isDraft: true,
                      isCarousel: postFormat === 'carousel' && mediaUrls.length > 1,
                    },
                    ...igHistory.map((p) => ({
                      key: p.id,
                      url: p.mediaUrls?.[0] || p.mediaUrl,
                      label: p.title,
                      isCarousel: p.postFormat === 'carousel' || (p.mediaUrls?.length || 0) > 1,
                    })),
                  ];
                  while (tiles.length < 9) {
                    tiles.push({ key: `empty-${tiles.length}`, label: '' });
                  }
                  return tiles.slice(0, 9).map((tile) => (
                    <div
                      key={tile.key}
                      style={{
                        aspectRatio: '1 / 1',
                        position: 'relative',
                        background: tile.isDraft ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                        border: tile.isDraft ? '2px solid var(--accent)' : '1px solid var(--border-hairline)',
                        overflow: 'hidden',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {tile.url ? (
                        <img
                          src={tile.url}
                          alt={tile.label}
                          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                        />
                      ) : tile.label ? (
                        <span style={{ fontSize: 10.5, padding: 6, textAlign: 'center', color: 'var(--text-secondary)', lineHeight: 'var(--lh-text)' }}>
                          {tile.label.slice(0, 28)}
                        </span>
                      ) : null}
                      {tile.isDraft ? (
                        <span
                          style={{
                            position: 'absolute',
                            bottom: 4,
                            insetInlineStart: 4,
                            background: 'var(--accent-fill)',
                            color: '#fff',
                            fontSize: 9.5,
                            fontWeight: 700,
                            padding: '1px 5px',
                            borderRadius: 4,
                          }}
                        >
                          {isAr ? 'جديد' : 'NEW'}
                        </span>
                      ) : null}
                      {tile.isCarousel ? (
                        <span
                          style={{
                            position: 'absolute',
                            top: 4,
                            insetInlineEnd: 4,
                            background: 'rgba(0,0,0,0.65)',
                            color: '#fff',
                            padding: 3,
                            borderRadius: 4,
                            display: 'inline-flex',
                          }}
                        >
                          <Images size={10} />
                        </span>
                      ) : null}
                    </div>
                  ));
                })()}
              </div>
              <p style={{ margin: '10px 0 0', fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 'var(--lh-text)' }}>
                {isAr
                  ? 'أول مربع يوضح كيف سيظهر منشورك الجديد بجانب منشورات إنستجرام السابقة والمجدولة.'
                  : 'The first square previews how your new post fits alongside your recent and scheduled Instagram grid.'}
              </p>
            </div>
          ) : (
            <>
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
                <div style={{ padding: '12px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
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
                        {activeAccount?.displayName || activeBusiness?.name || 'Novel Social'}
                      </div>
                      <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {activeAccount?.handle || `@novel_${previewPlatform}`} ·{' '}
                        {lang === 'ar' ? 'الآن' : 'Just now'}
                      </div>
                    </div>
                  </div>
                  <PlatformBadge platform={previewPlatform} lang={lang} compact />
                </div>

                {(() => {
                  const previewImg = postFormat === 'carousel' ? mediaUrls[0] || mediaUrl : mediaUrl;
                  return previewImg ? (
                    <div style={{ position: 'relative', background: '#0f1115' }}>
                      <img
                        src={previewImg}
                        alt={title || 'Preview'}
                        style={{
                          width: '100%',
                          maxHeight: postFormat === 'story' ? 360 : 280,
                          objectFit: 'cover',
                          display: 'block',
                        }}
                      />
                      {postFormat === 'carousel' && mediaUrls.length > 1 ? (
                        <span
                          className="status-pill"
                          style={{
                            position: 'absolute',
                            top: 10,
                            insetInlineEnd: 10,
                            background: 'rgba(0,0,0,0.75)',
                            color: '#fff',
                          }}
                        >
                          <Images size={11} /> <bdi dir="ltr">1 / {mediaUrls.length}</bdi>
                        </span>
                      ) : null}
                      {mediaType === 'video' || postFormat === 'reel' || postFormat === 'story' ? (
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
                          {postFormat === 'story' ? 'STORY 9:16' : 'VIDEO / REEL'}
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
                  );
                })()}

                <div style={{ padding: '14px' }}>
                  <div
                    style={{
                      fontSize: 13.5,
                      lineHeight: 'var(--lh-text)',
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
            </>
          )}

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
