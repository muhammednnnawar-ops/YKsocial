import React from 'react';
import { Download } from 'lucide-react';
import type { TranslationBundle } from '../i18n/translations';
import {
  PLATFORMS,
  type Language,
  type SocialAccount,
  type SocialPost,
} from '../types/social';
import { PlatformBadge } from './PlatformBadge';

interface AnalyticsViewProps {
  t: TranslationBundle;
  lang: Language;
  accounts: SocialAccount[];
  posts: SocialPost[];
}

function fmtCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

const HEATMAP_HOURS = ['09:00', '12:00', '15:00', '18:00', '20:00', '22:00'];
const HEATMAP_SCORES = [
  [35, 58, 62, 81, 92, 74],
  [44, 65, 70, 88, 95, 78],
  [52, 72, 68, 84, 91, 80],
  [49, 75, 73, 90, 98, 85],
  [60, 78, 82, 94, 99, 89],
  [42, 61, 76, 86, 93, 88],
];

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  t,
  lang,
  accounts,
  posts,
}) => {
  const totalImpressions = posts.reduce((acc, p) => acc + (p.metrics?.impressions || 0), 0);
  const totalInteractions = posts.reduce(
    (acc, p) =>
      acc +
      (p.metrics?.likes || 0) +
      (p.metrics?.comments || 0) +
      (p.metrics?.shares || 0),
    0
  );
  const totalClicks = posts.reduce((acc, p) => acc + (p.metrics?.clicks || 0), 0);
  const avgEng = accounts.length
    ? accounts.reduce((acc, a) => acc + a.engagementRate, 0) / accounts.length
    : 0;

  const maxReach = Math.max(...accounts.map((a) => a.monthlyReach || 0), 1);

  const trendSeries = [310, 355, 342, 418, 465, 520, 584];
  const trendMax = Math.max(...trendSeries);
  const trendPoints = trendSeries
    .map((val, idx) => {
      const x = 18 + (idx / (trendSeries.length - 1)) * 464;
      const y = 148 - (val / trendMax) * 116;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const trendArea = `18,156 ${trendPoints} 482,156`;

  const topPosts = [...posts]
    .sort((a, b) => (b.metrics?.impressions || 0) - (a.metrics?.impressions || 0))
    .slice(0, 5);

  const exportCsv = () => {
    const header = ['Title', 'Status', 'Platforms', 'Impressions', 'Likes', 'Comments', 'Shares', 'Clicks'];
    const rows = posts.map((p) => [
      `"${(p.title || '').replace(/"/g, '""')}"`,
      p.status,
      `"${p.platforms.join(';')}"`,
      p.metrics?.impressions || 0,
      p.metrics?.likes || 0,
      p.metrics?.comments || 0,
      p.metrics?.shares || 0,
      p.metrics?.clicks || 0,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `yksocial-analytics-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const dayLabels = lang === 'ar'
    ? ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة']
    : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t.analytics.title}</h1>
          <p className="page-subtitle">{t.analytics.subtitle}</p>
        </div>
        <button id="analytics-export-csv-btn" className="btn btn-secondary" onClick={exportCsv}>
          <Download size={15} /> {t.actions.exportCsv}
        </button>
      </div>

      {/* Summary KPIs */}
      <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
        <div className="kpi-card">
          <div className="kpi-label">{t.analytics.impressions}</div>
          <div className="kpi-value tabular">{fmtCompact(totalImpressions)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{t.analytics.interactions}</div>
          <div className="kpi-value tabular">{fmtCompact(totalInteractions)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{t.analytics.clicks}</div>
          <div className="kpi-value tabular">{fmtCompact(totalClicks)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{t.analytics.avgRate}</div>
          <div className="kpi-value tabular">{avgEng.toFixed(1)}%</div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid-2">
        <section className="card card-pad">
          <div className="card-header">
            <h2 className="card-title">{t.analytics.growthTrend}</h2>
            <span className="status-pill status-published">+24.6%</span>
          </div>
          <svg
            viewBox="0 0 500 180"
            style={{ width: '100%', height: 'auto', display: 'block' }}
            role="img"
            aria-label={t.analytics.growthTrend}
          >
            <defs>
              <linearGradient id="ykArea" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
                <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            <polygon points={trendArea} fill="url(#ykArea)" />
            <polyline
              points={trendPoints}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {trendSeries.map((val, idx) => {
              const x = 18 + (idx / (trendSeries.length - 1)) * 464;
              const y = 148 - (val / trendMax) * 116;
              return (
                <g key={idx}>
                  <circle cx={x} cy={y} r="4.5" fill="var(--bg-surface)" stroke="var(--accent)" strokeWidth="2.5" />
                  <text
                    x={x}
                    y={173}
                    textAnchor="middle"
                    fontSize="11"
                    fill="var(--text-muted)"
                  >
                    D{idx + 1}
                  </text>
                </g>
              );
            })}
          </svg>
        </section>

        <section className="card card-pad">
          <div className="card-header">
            <h2 className="card-title">{t.analytics.platformComparison}</h2>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {accounts.map((acc) => {
              const pct = Math.max(8, Math.round((acc.monthlyReach / maxReach) * 100));
              const color = PLATFORMS[acc.platform].color;
              return (
                <div key={acc.id} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 }}>
                    <PlatformBadge platform={acc.platform} lang={lang} />
                    <span className="mono" style={{ fontWeight: 600 }}>
                      {fmtCompact(acc.monthlyReach)} · {acc.engagementRate.toFixed(1)}%
                    </span>
                  </div>
                  <div
                    style={{
                      height: 8,
                      borderRadius: 999,
                      background: 'var(--bg-subtle)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${pct}%`,
                        height: '100%',
                        borderRadius: 999,
                        background: color === '#1E293B' ? 'var(--text-primary)' : color,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Heatmap + Top Posts */}
      <div className="grid-2">
        <section className="card card-pad">
          <div className="card-header">
            <h2 className="card-title">{t.analytics.bestTimeHeatmap}</h2>
          </div>
          <div className="heatmap-grid">
            <div />
            {HEATMAP_HOURS.map((hr) => (
              <div key={hr} className="mono" style={{ textAlign: 'center', fontSize: 11, color: 'var(--text-muted)' }}>
                {hr}
              </div>
            ))}
            {dayLabels.map((day, rIdx) => (
              <React.Fragment key={day}>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{day}</div>
                {HEATMAP_SCORES[rIdx].map((score, cIdx) => {
                  const alpha = (score / 100) * 0.85;
                  return (
                    <div
                      key={`${rIdx}-${cIdx}`}
                      className="heatmap-cell mono"
                      style={{
                        background: `rgba(217, 78, 42, ${alpha.toFixed(2)})`,
                        color: score >= 75 ? '#ffffff' : 'var(--text-primary)',
                      }}
                    >
                      {score}
                    </div>
                  );
                })}
              </React.Fragment>
            ))}
          </div>
        </section>

        <section className="card card-pad">
          <div className="card-header">
            <h2 className="card-title">{t.analytics.topPosts}</h2>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {topPosts.map((post) => {
              const imp = post.metrics?.impressions || 0;
              const eng =
                (post.metrics?.likes || 0) +
                (post.metrics?.comments || 0) +
                (post.metrics?.shares || 0);
              const rate = imp > 0 ? ((eng / imp) * 100).toFixed(1) : '0.0';
              return (
                <div
                  key={post.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    padding: 10,
                    borderRadius: 10,
                    border: '1px solid var(--border-hairline)',
                    background: 'var(--bg-canvas)',
                  }}
                >
                  {post.mediaUrl ? (
                    <img
                      src={post.mediaUrl}
                      alt={post.title}
                      style={{ width: 46, height: 46, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }}
                    />
                  ) : null}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: 13.5,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {post.title}
                    </div>
                    <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      {fmtCompact(imp)} imp · {fmtCompact(eng)} eng
                    </div>
                  </div>
                  <span className="status-pill status-published">{rate}%</span>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </>
  );
};
