import React, { useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  List,
  Plus,
  Send,
  Trash2,
} from 'lucide-react';
import type { TranslationBundle } from '../i18n/translations';
import {
  PLATFORM_LIST,
  type Language,
  type PlatformId,
  type SocialPost,
} from '../types/social';
import { canEdit, canPublish } from '../lib/publishing';
import { PlatformBadge, PlatformIcon } from './PlatformBadge';
import { PublishResults } from './PublishResults';

interface CalendarViewProps {
  t: TranslationBundle;
  lang: Language;
  posts: SocialPost[];
  onScheduleOnDate: (dateStr: string) => void;
  onEditPost: (post: SocialPost) => void;
  onDuplicatePost?: (post: SocialPost) => void;
  onPublishPost: (post: SocialPost) => void;
  onDeletePost: (postId: string) => void;
  mayEdit: boolean;
  mayPublish: boolean;
  publishingId: string | null;
}

export const CalendarView: React.FC<CalendarViewProps> = ({
  t,
  lang,
  posts,
  onScheduleOnDate,
  onEditPost,
  onDuplicatePost,
  onPublishPost,
  onDeletePost,
  mayEdit,
  mayPublish,
  publishingId,
}) => {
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

  const monthTitle = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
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
                      +{items.length - 3}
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
                      lang === 'ar' ? 'ar-EG' : 'en-US'
                    )}
                  </span>
                </div>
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
            <p style={{ fontSize: 14, lineHeight: 1.65, whiteSpace: 'pre-wrap', margin: '0 0 12px' }}>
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
    </>
  );
};
