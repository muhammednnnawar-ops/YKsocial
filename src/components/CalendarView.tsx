import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  Layers,
  List,
  PauseCircle,
  PlayCircle,
  Plus,
  Send,
  Share2,
  Trash2,
} from 'lucide-react';
import type { TranslationBundle } from '../i18n/translations';
import {
  PLATFORM_LIST,
  type ApprovalLink,
  type Business,
  type Language,
  type PlatformId,
  type QueueSlot,
  type SocialPost,
} from '../types/social';
import { canEdit, canPublish } from '../lib/publishing';
import { ApprovalNote } from './ApprovalNote';
import { PlatformBadge, PlatformIcon } from './PlatformBadge';
import { PublishResults } from './PublishResults';

interface CalendarViewProps {
  t: TranslationBundle;
  lang: Language;
  activeBusiness?: Business | null;
  posts: SocialPost[];
  onScheduleOnDate: (dateStr: string) => void;
  onEditPost: (post: SocialPost) => void;
  onDuplicatePost?: (post: SocialPost) => void;
  onPublishPost: (post: SocialPost) => void;
  onDeletePost: (postId: string) => void;
  onToggleBusinessPause?: (biz: Business) => Promise<void>;
  onListApprovalLinks?: () => Promise<ApprovalLink[]>;
  onCreateApprovalLink?: (payload: { businessId?: string; title: string; expiresInDays: number }) => Promise<ApprovalLink | null>;
  onRevokeApprovalLink?: (id: string) => Promise<void>;
  onLoadQueueSlots?: () => Promise<{ slots: QueueSlot[]; nextSlots: string[] } | null>;
  onSaveQueueSlots?: (slots: QueueSlot[]) => Promise<{ slots: QueueSlot[]; nextSlots: string[] } | null>;
  mayEdit: boolean;
  mayPublish: boolean;
  publishingId: string | null;
}

export const CalendarView: React.FC<CalendarViewProps> = ({
  t,
  lang,
  activeBusiness,
  posts,
  onScheduleOnDate,
  onEditPost,
  onDuplicatePost,
  onPublishPost,
  onDeletePost,
  onToggleBusinessPause,
  onListApprovalLinks,
  onCreateApprovalLink,
  onRevokeApprovalLink,
  onLoadQueueSlots,
  onSaveQueueSlots,
  mayEdit,
  mayPublish,
  publishingId,
}) => {
  const isAr = lang === 'ar';
  // Same rules as the server: without "publish", only drafts and posts awaiting approval can be removed
  const editable = (post: SocialPost) => mayEdit && canEdit(post) && (mayPublish || post.status !== 'scheduled');
  const deletable = (post: SocialPost) => mayPublish || (mayEdit && ['draft', 'pending_approval'].includes(post.status));
  const [viewMode, setViewMode] = useState<'month' | 'list'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'list' : 'month'
  );
  const [platformFilter, setPlatformFilter] = useState<PlatformId | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<SocialPost['status'] | 'all'>('all');
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selectedPost, setSelectedPost] = useState<SocialPost | null>(null);
  const [pausing, setPausing] = useState(false);

  // External client approval modal state
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [approvalLinks, setApprovalLinks] = useState<ApprovalLink[]>([]);
  const [newLinkTitle, setNewLinkTitle] = useState('');
  const [newLinkDays, setNewLinkDays] = useState(14);
  const [creatingLink, setCreatingLink] = useState(false);
  const [freshUrl, setFreshUrl] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Smart Content Queue modal state
  const [queueModalOpen, setQueueModalOpen] = useState(false);
  const [queueSlots, setQueueSlots] = useState<QueueSlot[]>([]);
  const [upcomingQueueIso, setUpcomingQueueIso] = useState<string[]>([]);
  const [newSlotDay, setNewSlotDay] = useState(0);
  const [newSlotTime, setNewSlotTime] = useState('20:00');
  const [savingQueue, setSavingQueue] = useState(false);

  const openQueueModal = async () => {
    setQueueModalOpen(true);
    if (onLoadQueueSlots) {
      const res = await onLoadQueueSlots();
      if (res) {
        setQueueSlots(res.slots || []);
        setUpcomingQueueIso(res.nextSlots || []);
      }
    }
  };

  const addQueueSlot = () => {
    if (queueSlots.some((s) => s.dayOfWeek === newSlotDay && s.timeHhmm === newSlotTime)) return;
    setQueueSlots((prev) =>
      [...prev, { dayOfWeek: newSlotDay, timeHhmm: newSlotTime, enabled: true }].sort(
        (a, b) => a.dayOfWeek - b.dayOfWeek || a.timeHhmm.localeCompare(b.timeHhmm)
      )
    );
  };

  const applyQueuePreset = (preset: 'peak3' | 'daily' | 'weekdays') => {
    if (preset === 'peak3') {
      setQueueSlots([
        { dayOfWeek: 0, timeHhmm: '20:00', enabled: true },
        { dayOfWeek: 2, timeHhmm: '20:00', enabled: true },
        { dayOfWeek: 4, timeHhmm: '20:00', enabled: true },
      ]);
    } else if (preset === 'daily') {
      setQueueSlots([0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, timeHhmm: '20:00', enabled: true })));
    } else {
      setQueueSlots([0, 1, 2, 3, 4].map((d) => ({ dayOfWeek: d, timeHhmm: '13:00', enabled: true })));
    }
  };

  const handleSaveQueue = async () => {
    if (!onSaveQueueSlots) return;
    setSavingQueue(true);
    try {
      const res = await onSaveQueueSlots(queueSlots);
      if (res) {
        setQueueSlots(res.slots || []);
        setUpcomingQueueIso(res.nextSlots || []);
      }
    } finally {
      setSavingQueue(false);
    }
  };

  const openReviewModal = async () => {
    setReviewModalOpen(true);
    setFreshUrl('');
    setNewLinkTitle(
      activeBusiness
        ? isAr ? `خطة محتوى ${activeBusiness.name}` : `${activeBusiness.name} Content Plan`
        : isAr ? 'خطة المحتوى للمراجعة' : 'Content Plan for Review'
    );
    if (onListApprovalLinks) {
      const links = await onListApprovalLinks();
      setApprovalLinks(links);
    }
  };

  const handleCreateReviewLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateApprovalLink) return;
    setCreatingLink(true);
    try {
      const created = await onCreateApprovalLink({
        businessId: activeBusiness?.id,
        title: newLinkTitle.trim() || activeBusiness?.name || 'Content Plan',
        expiresInDays: newLinkDays,
      });
      if (created?.url) {
        setFreshUrl(created.url);
        setApprovalLinks((prev) => [created, ...prev]);
      }
    } finally {
      setCreatingLink(false);
    }
  };

  const handleCopyFreshUrl = async () => {
    if (!freshUrl) return;
    try {
      await navigator.clipboard.writeText(freshUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // ignore
    }
  };

  const filteredPosts = useMemo(() => {
    return posts.filter((p) => {
      if (platformFilter !== 'all' && !p.platforms.includes(platformFilter)) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      return true;
    });
  }, [posts, platformFilter, statusFilter]);

  const calendarDays = useMemo(() => {
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: { date: Date; outside: boolean; key: string }[] = [];

    for (let i = firstDay - 1; i >= 0; i--) {
      const d = new Date(year, month, -i);
      cells.push({
        date: d,
        outside: true,
        key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
          d.getDate()
        ).padStart(2, '0')}`,
      });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(year, month, day);
      cells.push({
        date: d,
        outside: false,
        key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
          d.getDate()
        ).padStart(2, '0')}`,
      });
    }
    while (cells.length % 7 !== 0) {
      const idx = cells.length - (firstDay + daysInMonth) + 1;
      const d = new Date(year, month + 1, idx);
      cells.push({
        date: d,
        outside: true,
        key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
          d.getDate()
        ).padStart(2, '0')}`,
      });
    }
    return cells;
  }, [cursor]);

  const postsByDay = useMemo(() => {
    const map = new Map<string, SocialPost[]>();
    for (const p of filteredPosts) {
      const iso = p.scheduledAt || p.publishedAt || p.createdAt;
      if (!iso) continue;
      const d = new Date(iso);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      const list = map.get(key) || [];
      list.push(p);
      map.set(key, list);
    }
    return map;
  }, [filteredPosts]);

  const todayKey = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
  })();

  const monthTitle = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', {
    month: 'long',
    year: 'numeric',
  }).format(cursor);

  const shiftMonth = (delta: number) => {
    setCursor((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t.calendar.title}</h1>
          <p className="page-subtitle">{t.calendar.subtitle}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {mayPublish && onSaveQueueSlots ? (
            <button id="calendar-queue-settings-btn" className="btn btn-secondary btn-sm" onClick={openQueueModal}>
              <Layers size={14} /> {isAr ? 'إعدادات الـ Queue' : 'Queue Schedule'}
            </button>
          ) : null}
          {mayPublish && onCreateApprovalLink ? (
            <button id="calendar-client-review-btn" className="btn btn-secondary btn-sm" onClick={openReviewModal}>
              <Share2 size={14} /> {isAr ? 'رابط موافقة للعميل' : 'Client Approval Link'}
            </button>
          ) : null}
          {mayPublish && activeBusiness && onToggleBusinessPause ? (
            <button
              id="calendar-crisis-pause-btn"
              className={`btn btn-sm ${activeBusiness.publishingPaused ? 'btn-primary' : 'btn-danger-soft'}`}
              disabled={pausing}
              onClick={async () => {
                setPausing(true);
                await onToggleBusinessPause(activeBusiness).finally(() => setPausing(false));
              }}
            >
              {activeBusiness.publishingPaused ? <PlayCircle size={14} /> : <PauseCircle size={14} />}
              {activeBusiness.publishingPaused
                ? isAr ? 'استئناف الجدولة' : 'Resume Schedule'
                : isAr ? 'إيقاف طوارئ (Pause All)' : 'Pause All'}
            </button>
          ) : null}
          <button
            className={`btn btn-sm ${viewMode === 'month' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setViewMode('month')}
          >
            <CalendarIcon size={14} /> {t.calendar.monthView}
          </button>
          <button
            className={`btn btn-sm ${viewMode === 'list' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setViewMode('list')}
          >
            <List size={14} /> {t.calendar.listView}
          </button>
        </div>
      </div>

      {activeBusiness?.publishingPaused ? (
        <div role="status" className="banner banner-warning" style={{ padding: '12px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1 }}>
            <AlertTriangle size={18} style={{ color: 'var(--amber)', flexShrink: 0 }} />
            <div style={{ fontSize: 13 }}>
              <strong style={{ display: 'block' }}>
                {isAr
                  ? `وضع إيقاف الطوارئ مفعّل على "${activeBusiness.name}"`
                  : `Crisis Pause is active for "${activeBusiness.name}"`}
              </strong>
              <span style={{ color: 'var(--text-secondary)' }}>
                {isAr
                  ? 'كل المنشورات المجدولة لهذا النشاط موقوفة مؤقتاً ولن تُنشر تلقائياً حتى تضغط "استئناف الجدولة".'
                  : 'All scheduled posts for this business are held until you click Resume Schedule.'}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {/* Filter Bar */}
      <div className="card card-pad" style={{ padding: '12px 16px' }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              className={`chip chip-btn ${platformFilter === 'all' ? 'selected' : ''}`}
              onClick={() => setPlatformFilter('all')}
            >
              {t.calendar.allPlatforms}
            </button>
            {PLATFORM_LIST.map((pl) => (
              <button
                key={pl.id}
                className={`chip chip-btn ${platformFilter === pl.id ? 'selected' : ''}`}
                onClick={() => setPlatformFilter(pl.id)}
              >
                <PlatformIcon platform={pl.id} size={13} />
                <span>{pl.shortLabel}</span>
              </button>
            ))}
          </div>

          <select
            className="select"
            style={{ width: 170 }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          >
            <option value="all">{t.calendar.allStatuses}</option>
            <option value="scheduled">{t.statuses.scheduled}</option>
            <option value="published">{t.statuses.published}</option>
            <option value="failed">{t.statuses.failed}</option>
            <option value="partial">{t.statuses.partial}</option>
            <option value="pending_approval">{t.statuses.pending_approval}</option>
            <option value="draft">{t.statuses.draft}</option>
          </select>
        </div>
      </div>

      {viewMode === 'month' ? (
        <div className="card" style={{ overflow: 'hidden' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '14px 18px',
              borderBottom: '1px solid var(--border-hairline)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button className="icon-btn" onClick={() => shiftMonth(-1)} aria-label="Previous month">
                {lang === 'ar' ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
              </button>
              <strong style={{ fontSize: 16, minWidth: 150, textAlign: 'center' }}>{monthTitle}</strong>
              <button className="icon-btn" onClick={() => shiftMonth(1)} aria-label="Next month">
                {lang === 'ar' ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
              </button>
            </div>
            <button
              className="btn btn-subtle btn-sm"
              onClick={() => {
                const now = new Date();
                setCursor(new Date(now.getFullYear(), now.getMonth(), 1));
              }}
            >
              {t.calendar.today}
            </button>
          </div>

          <div className="calendar-scroll-wrap">
            <div className="calendar-weekdays">
              {t.calendar.daysShort.map((d) => (
                <div key={d} className="calendar-weekday">
                  {d}
                </div>
              ))}
            </div>

            <div className="calendar-grid">
            {calendarDays.map((cell) => {
              const items = postsByDay.get(cell.key) || [];
              const isToday = cell.key === todayKey;
              return (
                <div
                  key={cell.key}
                  className={`calendar-cell ${cell.outside ? 'outside' : ''} ${
                    isToday ? 'today' : ''
                  }`}
                  onClick={() => onScheduleOnDate(cell.key)}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <span
                      className="mono"
                      style={{
                        fontSize: 12,
                        fontWeight: isToday ? 800 : 600,
                        color: isToday ? 'var(--accent)' : 'var(--text-secondary)',
                      }}
                    >
                      {cell.date.getDate()}
                    </span>
                    <Plus size={12} style={{ color: 'var(--text-muted)' }} />
                  </div>
                  {items.slice(0, 3).map((post) => (
                    <div
                      key={post.id}
                      className="calendar-post-pill"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedPost(post);
                      }}
                    >
                      {post.platforms[0] ? <PlatformIcon platform={post.platforms[0]} size={11} /> : null}
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {post.title}
                      </span>
                    </div>
                  ))}
                  {items.length > 3 ? (
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      <bdi dir="ltr">+{items.length - 3}</bdi>
                    </span>
                  ) : null}
                </div>
              );
            })}
            </div>
          </div>
        </div>
      ) : (
        <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {filteredPosts.map((post) => (
            <div
              key={post.id}
              style={{
                display: 'flex',
                gap: 14,
                alignItems: 'center',
                flexWrap: 'wrap',
                padding: 14,
                borderRadius: 12,
                border: '1px solid var(--border-hairline)',
                background: 'var(--bg-canvas)',
              }}
            >
              {post.mediaUrl ? (
                <img
                  src={post.mediaUrl}
                  alt={post.title}
                  style={{ width: 64, height: 64, borderRadius: 10, objectFit: 'cover' }}
                />
              ) : null}
              <div style={{ flex: 1, minWidth: 220 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 15 }}>{post.title}</strong>
                  <span className={`status-pill status-${post.status}`}>
                    {t.statuses[post.status]}
                  </span>
                </div>
                <p
                  style={{
                    margin: '0 0 8px',
                    fontSize: 13,
                    color: 'var(--text-secondary)',
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {post.content}
                </p>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  {post.platforms.map((pl) => (
                    <PlatformBadge key={pl} platform={pl} lang={lang} compact />
                  ))}
                  <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    {new Date(post.scheduledAt || post.publishedAt || post.createdAt).toLocaleString(
                      lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US'
                    )}
                  </span>
                </div>
                <ApprovalNote post={post} lang={lang} />
                <PublishResults post={post} lang={lang} />
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {editable(post) ? (
                  <button className="btn btn-secondary btn-sm" onClick={() => onEditPost(post)}>
                    <Edit3 size={13} /> {t.actions.edit}
                  </button>
                ) : null}
                {mayEdit && onDuplicatePost ? (
                  <button
                    className="btn btn-subtle btn-sm"
                    onClick={() => onDuplicatePost(post)}
                    title={lang === 'ar' ? 'نسخ المنشور' : 'Duplicate post'}
                  >
                    <Copy size={13} /> {lang === 'ar' ? 'نسخ' : 'Duplicate'}
                  </button>
                ) : null}
                {mayPublish && canPublish(post) ? (
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={publishingId === post.id}
                    onClick={() => onPublishPost(post)}
                  >
                    <Send size={13} /> {t.actions.publishNow}
                  </button>
                ) : null}
                {deletable(post) ? (
                  <button
                    className="btn btn-danger-soft btn-sm"
                    onClick={() => onDeletePost(post.id)}
                    aria-label={t.actions.delete}
                  >
                    <Trash2 size={13} />
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Post Detail Modal */}
      {selectedPost ? (
        <div className="modal-backdrop" onClick={() => setSelectedPost(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <span className={`status-pill status-${selectedPost.status}`}>
                {t.statuses[selectedPost.status]}
              </span>
              <button className="btn btn-subtle btn-sm" onClick={() => setSelectedPost(null)}>
                {t.actions.cancel}
              </button>
            </div>
            <h3 style={{ margin: '0 0 10px', fontSize: 18 }}>{selectedPost.title}</h3>
            {selectedPost.mediaUrl ? (
              <img
                src={selectedPost.mediaUrl}
                alt={selectedPost.title}
                style={{ width: '100%', maxHeight: 220, objectFit: 'cover', borderRadius: 10, marginBottom: 12 }}
              />
            ) : null}
            <p style={{ fontSize: 14, lineHeight: 'var(--lh-text)', whiteSpace: 'pre-wrap', margin: '0 0 12px' }}>
              {selectedPost.content}
            </p>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 16 }}>
              {selectedPost.platforms.map((pl) => (
                <PlatformBadge key={pl} platform={pl} lang={lang} />
              ))}
            </div>
            <div style={{ marginBottom: 16 }}>
              <PublishResults post={selectedPost} lang={lang} />
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {editable(selectedPost) ? (
                <button
                  className="btn btn-secondary"
                  onClick={() => {
                    const target = selectedPost;
                    setSelectedPost(null);
                    onEditPost(target);
                  }}
                >
                  <Edit3 size={14} /> {t.actions.edit}
                </button>
              ) : null}
              {mayEdit && onDuplicatePost ? (
                <button
                  className="btn btn-subtle"
                  onClick={() => {
                    const target = selectedPost;
                    setSelectedPost(null);
                    onDuplicatePost(target);
                  }}
                >
                  <Copy size={14} /> {lang === 'ar' ? 'نسخ المنشور' : 'Duplicate'}
                </button>
              ) : null}
              {mayPublish && canPublish(selectedPost) ? (
                <button
                  className="btn btn-primary"
                  disabled={publishingId === selectedPost.id}
                  onClick={() => {
                    const target = selectedPost;
                    setSelectedPost(null);
                    onPublishPost(target);
                  }}
                >
                  <Send size={14} /> {t.actions.publishNow}
                </button>
              ) : null}
              {deletable(selectedPost) ? (
                <button
                  className="btn btn-danger-soft"
                  onClick={() => {
                    const id = selectedPost.id;
                    setSelectedPost(null);
                    onDeletePost(id);
                  }}
                >
                  <Trash2 size={14} /> {t.actions.delete}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {reviewModalOpen ? (
        <div className="modal-backdrop" onClick={() => setReviewModalOpen(false)}>
          <div className="modal-card" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 17 }}>
                  {isAr ? 'رابط موافقة خارجي للعميل' : 'External Client Approval Link'}
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  {isAr
                    ? 'شارك رابطاً آمناً مع العميل لمراجعة واعتماد المنشورات المعلقة والمجدولة بدون تسجيل دخول.'
                    : 'Share a secure link so your client can review & approve upcoming posts with no login.'}
                </p>
              </div>
            </div>

            <form onSubmit={handleCreateReviewLink} style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
              <label className="field">
                <span className="field-label">{isAr ? 'عنوان خطة المراجعة' : 'Review Plan Title'}</span>
                <input
                  id="approval-link-title-input"
                  className="input"
                  value={newLinkTitle}
                  onChange={(e) => setNewLinkTitle(e.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">{isAr ? 'مدة صلاحية الرابط' : 'Link Validity'}</span>
                <select
                  className="select"
                  value={newLinkDays}
                  onChange={(e) => setNewLinkDays(Number(e.target.value))}
                >
                  <option value={7}>{isAr ? '7 أيام' : '7 days'}</option>
                  <option value={14}>{isAr ? '14 يوم (موصى به)' : '14 days (Recommended)'}</option>
                  <option value={30}>{isAr ? '30 يوم' : '30 days'}</option>
                </select>
              </label>
              <button
                id="create-approval-link-submit"
                type="submit"
                className="btn btn-primary"
                disabled={creatingLink}
              >
                <Share2 size={14} />{' '}
                {creatingLink
                  ? '...'
                  : isAr ? 'إنشاء رابط مراجعة جديد' : 'Generate New Approval Link'}
              </button>
            </form>

            {freshUrl ? (
              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: 'var(--emerald-soft)',
                  border: '1px solid rgba(45, 212, 191, 0.25)',
                  marginBottom: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--emerald)' }}>
                  {isAr ? 'تم إنشاء الرابط بنجاح، انسخه الآن (يظهر مرة واحدة للأمان):' : 'Link created. Copy it now (shown once for security):'}
                </div>
                <input className="input mono" readOnly value={freshUrl} style={{ fontSize: 11.5 }} />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-primary btn-sm" onClick={handleCopyFreshUrl}>
                    {copiedUrl ? <Check size={13} /> : <Copy size={13} />}
                    {copiedUrl ? (isAr ? 'تم النسخ!' : 'Copied!') : isAr ? 'نسخ الرابط' : 'Copy Link'}
                  </button>
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(
                      `${isAr ? 'مرحباً! يمكنك مراجعة واعتماد خطة المحتوى من هنا:' : 'Hi! Please review and approve our upcoming content plan here:'} ${freshUrl}`
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary btn-sm"
                  >
                    <ExternalLink size={13} /> {isAr ? 'مشاركة عبر واتساب' : 'Share on WhatsApp'}
                  </a>
                </div>
              </div>
            ) : null}

            {approvalLinks.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
                  {isAr ? 'الروابط النشطة حالياً' : 'Active Links'} ({approvalLinks.length})
                </div>
                {approvalLinks.map((lnk) => (
                  <div
                    key={lnk.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '8px 10px',
                      borderRadius: 8,
                      background: 'var(--bg-subtle)',
                      fontSize: 12.5,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {lnk.title}
                      </strong>
                      <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {isAr ? 'ينتهي:' : 'Expires:'} {new Date(lnk.expiresAt).toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-US')}
                      </span>
                    </div>
                    {onRevokeApprovalLink ? (
                      <button
                        type="button"
                        className="btn btn-danger-soft btn-sm"
                        onClick={async () => {
                          await onRevokeApprovalLink(lnk.id);
                          setApprovalLinks((prev) => prev.filter((item) => item.id !== lnk.id));
                        }}
                      >
                        <Trash2 size={12} /> {isAr ? 'إلغاء' : 'Revoke'}
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setReviewModalOpen(false)}>
                {isAr ? 'إغلاق' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {queueModalOpen ? (
        <div className="modal-backdrop" onClick={() => setQueueModalOpen(false)}>
          <div className="modal-card" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 17, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Layers size={17} style={{ color: 'var(--accent)' }} />
                {isAr ? 'مواعيد قائمة النشر الذكية (Smart Queue)' : 'Smart Content Queue Schedule'}
              </h3>
              <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
                {isAr
                  ? 'حدد أوقات النشر الثابتة للبيزنس، وفي المحرر اضغط «أضف للـ Queue» لجدولة المنشور تلقائياً في أقرب خانة فاضية بدون تعارض.'
                  : 'Define recurring weekly slots for this business. Clicking "Add to Queue" in the Composer automatically picks the next open slot without collisions.'}
              </p>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
              <button type="button" className="btn btn-subtle btn-sm" onClick={() => applyQueuePreset('peak3')}>
                {isAr ? 'ذروة 3 مرات/أسبوع (8 م)' : '3x/wk Peak (20:00)'}
              </button>
              <button type="button" className="btn btn-subtle btn-sm" onClick={() => applyQueuePreset('daily')}>
                {isAr ? 'يومياً 8:00 مساءً' : 'Daily 20:00'}
              </button>
              <button type="button" className="btn btn-subtle btn-sm" onClick={() => applyQueuePreset('weekdays')}>
                {isAr ? 'أيام العمل 1:00 ظهراً' : 'Weekdays 13:00'}
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 14 }}>
              <label className="field" style={{ flex: 1, minWidth: 140 }}>
                <span className="field-label">{isAr ? 'اليوم' : 'Day'}</span>
                <select
                  className="select"
                  value={newSlotDay}
                  onChange={(e) => setNewSlotDay(Number(e.target.value))}
                >
                  {(isAr
                    ? ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
                    : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
                  ).map((label, idx) => (
                    <option key={idx} value={idx}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field" style={{ width: 130 }}>
                <span className="field-label">{isAr ? 'الوقت' : 'Time'}</span>
                <input
                  type="time"
                  className="input mono"
                  value={newSlotTime}
                  onChange={(e) => setNewSlotTime(e.target.value)}
                />
              </label>
              <button type="button" className="btn btn-secondary" onClick={addQueueSlot}>
                <Plus size={14} /> {isAr ? 'إضافة خانة' : 'Add Slot'}
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200, overflowY: 'auto', marginBottom: 14 }}>
              {queueSlots.length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)', padding: '10px 12px', background: 'var(--bg-subtle)', borderRadius: 8 }}>
                  {isAr ? 'لا توجد مواعيد محددة بعد. اختر أحد القوالب السريعة أو أضف خانة.' : 'No slots configured yet. Pick a preset or add a slot.'}
                </div>
              ) : (
                queueSlots.map((slot, idx) => {
                  const dayLabels = isAr
                    ? ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
                    : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
                  return (
                    <div
                      key={`${slot.dayOfWeek}-${slot.timeHhmm}-${idx}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '7px 10px',
                        borderRadius: 8,
                        background: 'var(--bg-subtle)',
                        fontSize: 13,
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Clock size={13} style={{ color: 'var(--accent)' }} />
                        <strong>{dayLabels[slot.dayOfWeek] || slot.dayOfWeek}</strong>
                        <span className="mono">{slot.timeHhmm}</span>
                      </span>
                      <button
                        type="button"
                        className="btn btn-danger-soft btn-sm"
                        onClick={() => setQueueSlots((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {upcomingQueueIso.length > 0 ? (
              <div style={{ marginBottom: 14, padding: '10px 12px', borderRadius: 10, background: 'var(--accent-soft)' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent)', marginBottom: 6 }}>
                  {isAr ? 'أقرب المواعيد الفاضية القادمة:' : 'Next Open Queue Slots:'}
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {upcomingQueueIso.slice(0, 4).map((iso) => (
                    <span
                      key={iso}
                      className="mono"
                      style={{
                        fontSize: 11.5,
                        padding: '3px 8px',
                        borderRadius: 6,
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      {new Date(iso).toLocaleString(isAr ? 'ar-EG-u-nu-latn' : 'en-US', {
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setQueueModalOpen(false)}>
                {isAr ? 'إغلاق' : 'Close'}
              </button>
              <button
                id="save-queue-slots-btn"
                type="button"
                className="btn btn-primary btn-sm"
                disabled={savingQueue}
                onClick={handleSaveQueue}
              >
                <Check size={14} />
                {savingQueue ? '...' : isAr ? 'حفظ جدول الـ Queue' : 'Save Queue Schedule'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
};
