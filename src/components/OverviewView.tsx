import React from 'react';
import { CalendarClock, CheckCircle2, Plus, Send } from 'lucide-react';
import type { TranslationBundle } from '../i18n/translations';
import {
  PLATFORMS,
  type ActivityLog,
  type InboxItem,
  type Language,
  type NavSection,
  type SocialAccount,
  type SocialPost,
} from '../types/social';
import { CountUp } from './CountUp';
import { LogoMark } from './Logo';
import { ApprovalNote } from './ApprovalNote';
import { PlatformBadge, PlatformIcon } from './PlatformBadge';

interface OverviewViewProps {
  t: TranslationBundle;
  lang: Language;
  accounts: SocialAccount[];
  posts: SocialPost[];
  inbox: InboxItem[];
  logs: ActivityLog[];
  userName?: string;
  onNavigate: (section: NavSection) => void;
  onApprovePost: (post: SocialPost) => void;
  mayEdit: boolean;
  mayPublish: boolean;
  mayManageChannels: boolean;
  onPublishPost: (post: SocialPost) => void;
  publishingId: string | null;
}

function fmtCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

function timeUntil(iso: string, lang: Language): string {
  const minutes = Math.round((new Date(iso).getTime() - Date.now()) / 60_000);
  const rtf = new Intl.RelativeTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en', { numeric: 'auto' });
  if (minutes < 60) return rtf.format(minutes, 'minute');
  if (minutes < 48 * 60) return rtf.format(Math.round(minutes / 60), 'hour');
  return rtf.format(Math.round(minutes / 1440), 'day');
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  t,
  lang,
  accounts,
  posts,
  inbox,
  logs,
  userName,
  onNavigate,
  onApprovePost,
  mayEdit,
  mayPublish,
  mayManageChannels,
  onPublishPost,
  publishingId,
}) => {
  const totalFollowers = accounts.reduce((acc, a) => acc + (a.followersCount || 0), 0);
  const totalReach = accounts.reduce((acc, a) => acc + (a.monthlyReach || 0), 0);
  const connectedCount = accounts.filter((a) => a.status === 'connected').length;
  const publishedPosts = posts.filter((p) => p.status === 'published');
  const totalImpressions = posts.reduce((acc, p) => acc + (p.metrics?.impressions || 0), 0);
  const totalInteractions = posts.reduce(
    (acc, p) =>
      acc +
      (p.metrics?.likes || 0) +
      (p.metrics?.comments || 0) +
      (p.metrics?.shares || 0),
    0
  );
  const avgEngagement =
    totalImpressions > 0
      ? (totalInteractions / totalImpressions) * 100
      : accounts.length
        ? accounts.reduce((acc, a) => acc + (a.engagementRate || 0), 0) / accounts.length
        : 0;
  const scheduledPosts = posts
    .filter((p) => p.status === 'scheduled')
    .sort((a, b) => (a.scheduledAt || '~').localeCompare(b.scheduledAt || '~'));
  const pendingPosts = posts.filter((p) => p.status === 'pending_approval');
  const unreadInboxCount = inbox.filter((i) => i.status === 'unread').length;

  const isAr = lang === 'ar';
  const reconnectCount = accounts.filter((a) => a.status === 'reconnect_needed').length;
  const nextPost = scheduledPosts.find((p) => p.scheduledAt && new Date(p.scheduledAt).getTime() > Date.now());
  const hour = new Date().getHours();
  const greeting = isAr
    ? hour < 12 ? 'صباح الخير' : 'مساء الخير'
    : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const firstName = (userName || '').trim().split(/\s+/)[0];
  const attention: { count: number; label: string; section: NavSection }[] = [
    { count: pendingPosts.length, label: isAr ? 'مستني موافقة' : 'waiting for approval', section: mayPublish ? 'team' : 'calendar' },
    { count: unreadInboxCount, label: isAr ? 'رسايل ما اتقرتش' : 'unread messages', section: 'inbox' },
    ...(mayManageChannels
      ? [{ count: reconnectCount, label: isAr ? 'قنوات محتاجة ربط من جديد' : 'channels to link again', section: 'channels' as const }]
      : []),
  ];

  const formatDate = (iso?: string) => {
    if (!iso) return '';
    try {
      return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  };

  return (
    <>
      <section className="welcome on-indigo">
        <LogoMark />
        <div>
          <h1 className="page-title">
            {greeting}
            {firstName ? (isAr ? `، ${firstName}` : `, ${firstName}`) : ''}
          </h1>
          <p className="page-subtitle">
            {nextPost?.scheduledAt ? (
              <>
                {isAr ? 'المنشور الجاي' : 'Next post'} <strong>{nextPost.title}</strong>{' '}
                {timeUntil(nextPost.scheduledAt, lang)}
              </>
            ) : isAr ? (
              'مفيش حاجة مجدولة دلوقتي. ابدأ بفكرة واحدة.'
            ) : (
              'Nothing is scheduled right now. Start with one idea.'
            )}
          </p>
        </div>
        <div className="welcome-row">
          {mayEdit ? (
            <button id="overview-new-post-btn" className="btn btn-emerald" onClick={() => onNavigate('composer')}>
              <Plus size={17} />
              {t.actions.newPost}
            </button>
          ) : null}
          <button id="overview-open-calendar-btn" className="btn btn-subtle" onClick={() => onNavigate('calendar')}>
            <CalendarClock size={16} />
            {t.nav.calendar}
          </button>
          {attention
            .filter((item) => item.count)
            .map((item) => (
              <button key={item.section} type="button" className="btn btn-subtle attention" onClick={() => onNavigate(item.section)}>
                <b className="tabular">{item.count}</b>
                {item.label}
              </button>
            ))}
        </div>
      </section>

      <section className="card stats" aria-label={isAr ? 'أرقامك' : 'Your numbers'}>
        <div className="stat">
          <div className="stat-label">{t.overview.totalFollowers}</div>
          <div className="kpi-value tabular">
            <CountUp value={totalFollowers} format={fmtCompact} />
          </div>
          <div className="stat-note">
            {isAr ? `${connectedCount} من ${accounts.length} قناة متصلة` : `${connectedCount} of ${accounts.length} channels on`}
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">{t.overview.monthlyReach}</div>
          <div className="kpi-value tabular">
            <CountUp value={totalReach} format={fmtCompact} />
          </div>
          <div className="stat-note">
            {isAr ? `${publishedPosts.length} منشور اتنشر` : `${publishedPosts.length} published`}
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">{t.overview.avgEngagement}</div>
          <div className="kpi-value tabular">
            <CountUp value={avgEngagement} format={(n) => `${n.toFixed(1)}%`} />
          </div>
          <div className="stat-note">
            {totalInteractions > 0
              ? `${fmtCompact(totalInteractions)} ${isAr ? 'تفاعل' : 'interactions'}`
              : isAr ? 'بحسب قنواتك' : 'From your channels'}
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">{t.overview.scheduledQueue}</div>
          <div className="kpi-value tabular">
            <CountUp value={scheduledPosts.length} />
          </div>
          <div className="stat-note">
            {isAr ? `${pendingPosts.length} مستني موافقة` : `${pendingPosts.length} waiting for approval`}
          </div>
        </div>
      </section>

      {/* Queue + Approvals & Activity */}
      <div className="grid-2">
        <section className="card card-pad">
          <div className="card-header">
            <h2 className="card-title">{t.overview.upcomingQueue}</h2>
            <button className="btn btn-subtle btn-sm" onClick={() => onNavigate('calendar')}>
              {t.nav.calendar}
            </button>
          </div>
          {scheduledPosts.length === 0 ? (
            <div className="empty-state-box">
              <p style={{ color: 'var(--text-secondary)', fontSize: 13.5, margin: 0 }}>{t.overview.noUpcoming}</p>
              {mayEdit ? (
                <button className="btn btn-secondary btn-sm" onClick={() => onNavigate('composer')}>
                  <Plus size={14} /> {t.actions.newPost}
                </button>
              ) : null}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {scheduledPosts.slice(0, 4).map((post) => (
                <div key={post.id} className="list-row-card">
                  {post.mediaUrl ? (
                    <img
                      src={post.mediaUrl}
                      alt={post.title}
                      style={{ width: 54, height: 54, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }}
                    />
                  ) : null}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 5 }}>{post.title}</div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      {post.platforms.map((pl) => (
                        <PlatformBadge key={pl} platform={pl} lang={lang} compact />
                      ))}
                      <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {formatDate(post.scheduledAt)}
                      </span>
                    </div>
                  </div>
                  {mayPublish ? <button
                    className="btn btn-secondary btn-sm"
                    disabled={publishingId === post.id}
                    onClick={() => onPublishPost(post)}
                  >
                    <Send size={13} />
                    {t.actions.publishNow}
                  </button> : null}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card card-pad">
          <div className="card-header">
            <h2 className="card-title">{t.overview.pendingApprovals}</h2>
            {mayPublish ? <button className="btn btn-subtle btn-sm" onClick={() => onNavigate('team')}>
              {t.nav.team}
            </button> : null}
          </div>
          {pendingPosts.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', fontSize: 13.5, margin: '0 0 18px' }}>
              {t.overview.noApprovals}
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 18 }}>
              {pendingPosts.slice(0, 3).map((post) => (
                <div
                  key={post.id}
                  className="list-row-card"
                  style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                    <strong style={{ fontSize: 14 }}>{post.title}</strong>
                    {mayPublish ? <button
                      className="btn btn-emerald btn-sm"
                      onClick={() => onApprovePost(post)}
                    >
                      <CheckCircle2 size={14} />
                      {t.actions.approve}
                    </button> : null}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {post.platforms.map((pl) => (
                      <PlatformBadge key={pl} platform={pl} lang={lang} compact />
                    ))}
                  </div>
                  <ApprovalNote post={post} lang={lang} />
                </div>
              ))}
            </div>
          )}

          <div
            style={{
              paddingTop: 14,
              borderTop: '1px solid var(--border-hairline)',
            }}
          >
            <h3 style={{ margin: '0 0 10px', fontSize: 13.5, fontWeight: 700, color: 'var(--text-secondary)' }}>
              {t.overview.recentActivity}
            </h3>
            {logs.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', fontSize: 13, margin: 0 }}>{t.overview.noActivity}</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {logs.slice(0, 4).map((log) => (
                  <div
                    key={log.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 10,
                      fontSize: 12.5,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {log.summary}
                    </span>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', flexShrink: 0 }}>
                      {formatDate(log.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      <section className="card card-pad">
        <div className="card-header">
          <h2 className="card-title">{t.overview.connectedChannels}</h2>
          {mayManageChannels && accounts.length ? (
            <button className="btn btn-subtle btn-sm" onClick={() => onNavigate('channels')}>
              {t.actions.addChannel}
            </button>
          ) : null}
        </div>
        {accounts.length === 0 ? (
          <div className="empty-state-box">
            <p style={{ margin: 0, fontSize: 14.5, color: 'var(--text-secondary)' }}>
              {isAr ? 'لسه ما ربطتش أي قناة. اربط أول صفحة عشان تبدأ تنشر.' : 'No channels yet. Link your first page to start publishing.'}
            </p>
            {mayManageChannels ? (
              <button className="btn btn-primary btn-sm" onClick={() => onNavigate('channels')}>
                <Plus size={14} /> {t.actions.addChannel}
              </button>
            ) : null}
          </div>
        ) : (
          <div className="channel-grid">
            {accounts.map((acc) => (
              <div key={acc.id} className="channel-tile">
                <span className="platform-tile" style={{ background: ['x', 'tiktok'].includes(acc.platform) ? 'var(--bg-subtle)' : PLATFORMS[acc.platform].softBg }}>
                  <PlatformIcon platform={acc.platform} size={20} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="ellipsis" style={{ fontWeight: 600, fontSize: 14.5 }}>{acc.displayName}</div>
                  {acc.status === 'connected' ? (
                    <div className="tabular" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                      {fmtCompact(acc.followersCount)} {t.overview.followers}
                    </div>
                  ) : (
                    <span className={`status-pill status-${acc.status}`}>{t.channels[acc.status]}</span>
                  )}
                </div>
                <div style={{ textAlign: 'end' }}>
                  <div className="tabular" style={{ fontWeight: 600, fontSize: 14.5 }}>{acc.engagementRate.toFixed(1)}%</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{t.overview.engagement}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
};
