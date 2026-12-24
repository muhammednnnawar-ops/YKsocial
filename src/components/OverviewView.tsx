import React from 'react';
import {
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Inbox,
  Plus,
  Send,
  Sparkles,
  Users,
} from 'lucide-react';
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
import { PlatformBadge } from './PlatformBadge';

interface OverviewViewProps {
  t: TranslationBundle;
  lang: Language;
  accounts: SocialAccount[];
  posts: SocialPost[];
  inbox: InboxItem[];
  logs: ActivityLog[];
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
  return String(n);
}

const MiniSparkline: React.FC<{ points: number[]; color: string }> = ({ points, color }) => {
  const max = Math.max(...points, 1);
  const min = Math.min(...points, 0);
  const range = max - min || 1;
  const coords = points
    .map((p, i) => {
      const x = (i / Math.max(points.length - 1, 1)) * 68;
      const y = 20 - ((p - min) / range) * 16;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width="70" height="22" viewBox="0 0 70 22" fill="none" aria-hidden="true">
      <polyline
        points={coords}
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

export const OverviewView: React.FC<OverviewViewProps> = ({
  t,
  lang,
  accounts,
  posts,
  inbox,
  logs,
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
  const scheduledPosts = posts.filter((p) => p.status === 'scheduled');
  const pendingPosts = posts.filter((p) => p.status === 'pending_approval');
  const unreadInboxCount = inbox.filter((i) => i.status === 'unread').length;

  const followerSeries = accounts.map((a) => a.followersCount || 0);
  const reachSeries = accounts.map((a) => a.monthlyReach || 0);
  const engSeries = accounts.map((a) => a.engagementRate || 0);

  const formatDate = (iso?: string) => {
    if (!iso) return '—';
    try {
      return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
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
      <div className="page-header">
        <div>
          <h1 className="page-title">{t.overview.title}</h1>
          <p className="page-subtitle">{t.overview.subtitle}</p>
        </div>
        <div className="page-header-actions">
          {mayEdit ? <button
            id="overview-new-post-btn"
            className="btn btn-primary"
            onClick={() => onNavigate('composer')}
          >
            <Plus size={16} />
            {t.actions.newPost}
          </button> : null}
          <button
            id="overview-open-calendar-btn"
            className="btn btn-secondary"
            onClick={() => onNavigate('calendar')}
          >
            <CalendarClock size={16} />
            {t.nav.calendar}
          </button>
        </div>
      </div>

      {/* KPI Strip — 100% Real Data */}
      <section className="kpi-grid" aria-label="KPIs">
        <div className="kpi-card">
          <div className="kpi-label">
            <span>{t.overview.totalFollowers}</span>
            <Users size={15} />
          </div>
          <div className="kpi-value tabular">{fmtCompact(totalFollowers)}</div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {lang === 'ar'
                ? `${connectedCount} من ${accounts.length} قناة متصلة`
                : `${connectedCount} of ${accounts.length} active`}
            </span>
            {followerSeries.length >= 2 && totalFollowers > 0 ? (
              <MiniSparkline points={followerSeries} color="var(--emerald)" />
            ) : null}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>{t.overview.monthlyReach}</span>
            <ArrowUpRight size={15} />
          </div>
          <div className="kpi-value tabular">{fmtCompact(totalReach)}</div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {lang === 'ar'
                ? `${publishedPosts.length} منشور منشور`
                : `${publishedPosts.length} published`}
            </span>
            {reachSeries.length >= 2 && totalReach > 0 ? (
              <MiniSparkline points={reachSeries} color="var(--accent)" />
            ) : null}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>{t.overview.avgEngagement}</span>
            <Sparkles size={15} />
          </div>
          <div className="kpi-value tabular">{avgEngagement.toFixed(1)}%</div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {totalInteractions > 0
                ? `${fmtCompact(totalInteractions)} ${lang === 'ar' ? 'تفاعل فعلي' : 'interactions'}`
                : lang === 'ar'
                  ? 'بحسب القنوات المربوطة'
                  : 'From linked channels'}
            </span>
            {engSeries.length >= 2 && avgEngagement > 0 ? (
              <MiniSparkline points={engSeries} color="var(--emerald)" />
            ) : null}
          </div>
        </div>

        <div className="kpi-card" style={{ cursor: 'pointer' }} onClick={() => onNavigate('calendar')}>
          <div className="kpi-label">
            <span>{t.overview.scheduledQueue}</span>
            <CalendarClock size={15} />
          </div>
          <div className="kpi-value tabular">{scheduledPosts.length}</div>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {pendingPosts.length} {t.overview.pendingApprovals}
          </span>
        </div>

        <div className="kpi-card" style={{ cursor: 'pointer' }} onClick={() => onNavigate('inbox')}>
          <div className="kpi-label">
            <span>{t.overview.unreadInbox}</span>
            <Inbox size={15} />
          </div>
          <div className="kpi-value tabular">{unreadInboxCount}</div>
          <span
            style={{
              fontSize: 12,
              color: unreadInboxCount > 0 ? 'var(--accent)' : 'var(--emerald)',
              fontWeight: 600,
            }}
          >
            {inbox.length} {t.inbox.all}
          </span>
        </div>
      </section>

      {/* Channel Health Grid */}
      <section className="card card-pad">
        <div className="card-header">
          <h2 className="card-title">{t.overview.connectedChannels}</h2>
          {mayManageChannels ? <button className="btn btn-subtle btn-sm" onClick={() => onNavigate('channels')}>
            {t.actions.addChannel}
          </button> : null}
        </div>
        <div className="grid-3">
          {accounts.map((acc) => {
            const meta = PLATFORMS[acc.platform];
            return (
              <div
                key={acc.id}
                style={{
                  border: '1px solid var(--border-hairline)',
                  borderRadius: 12,
                  padding: '14px 16px',
                  background: 'var(--bg-canvas)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <PlatformBadge platform={acc.platform} lang={lang} />
                  <span className={`status-pill status-${acc.status}`}>
                    {t.channels[acc.status]}
                  </span>
                </div>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14.5 }}>{acc.displayName}</div>
                  <div className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {acc.handle}
                  </div>
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                    gap: 8,
                    paddingTop: 8,
                    borderTop: '1px solid var(--border-hairline)',
                  }}
                >
                  <div>
                    <div className="tabular" style={{ fontWeight: 700, fontSize: 14 }}>
                      {fmtCompact(acc.followersCount)}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t.overview.followers}</div>
                  </div>
                  <div>
                    <div className="tabular" style={{ fontWeight: 700, fontSize: 14 }}>
                      {fmtCompact(acc.monthlyReach)}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t.overview.reach}</div>
                  </div>
                  <div>
                    <div
                      className="tabular"
                      style={{ fontWeight: 700, fontSize: 14, color: meta.color === '#1E293B' ? 'var(--text-primary)' : meta.color }}
                    >
                      {acc.engagementRate.toFixed(1)}%
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t.overview.engagement}</div>
                  </div>
                </div>
              </div>
            );
          })}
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
            <p style={{ color: 'var(--text-muted)', fontSize: 13.5, margin: 0 }}>{t.overview.noUpcoming}</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {scheduledPosts.slice(0, 4).map((post) => (
                <div
                  key={post.id}
                  style={{
                    display: 'flex',
                    gap: 12,
                    alignItems: 'center',
                    padding: 12,
                    borderRadius: 10,
                    border: '1px solid var(--border-hairline)',
                    background: 'var(--bg-canvas)',
                  }}
                >
                  {post.mediaUrl ? (
                    <img
                      src={post.mediaUrl}
                      alt={post.title}
                      style={{ width: 56, height: 56, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }}
                    />
                  ) : null}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>{post.title}</div>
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
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    border: '1px solid var(--border-hairline)',
                    background: 'var(--bg-canvas)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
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
    </>
  );
};
