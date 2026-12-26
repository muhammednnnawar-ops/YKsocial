import React, { useMemo, useState } from 'react';
import { Download, FileText, RefreshCw } from 'lucide-react';
import type { TranslationBundle } from '../i18n/translations';
import { exportAnalyticsCsv, openBrandedPdfReport } from '../lib/clientReport';
import {
  PLATFORMS,
  type Business,
  type Language,
  type SocialAccount,
  type SocialPost,
} from '../types/social';
import { PlatformBadge } from './PlatformBadge';

interface AnalyticsViewProps {
  t: TranslationBundle;
  lang: Language;
  activeBusiness?: Business | null;
  accounts: SocialAccount[];
  posts: SocialPost[];
  onSync?: () => Promise<void>;
  onBuildReportSummary?: (payload: {
    rangeLabel: string;
    metrics: { impressions: number; engagements: number; engagementRate: number; publishedCount: number; followers: number };
    topPosts: { title: string; engagements: number }[];
  }) => Promise<{ summary: string; recommendations: string[] } | null>;
}

function fmtCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

const HEATMAP_HOURS = [9, 12, 15, 18, 20, 22];

type DateRangeKey = '7d' | '30d' | '90d' | 'all';

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  t,
  lang,
  activeBusiness,
  accounts,
  posts,
  onSync,
  onBuildReportSummary,
}) => {
  const isAr = lang === 'ar';
  const [syncing, setSyncing] = useState(false);
  const [buildingPdf, setBuildingPdf] = useState(false);
  const [range, setRange] = useState<DateRangeKey>('30d');

  const filteredPosts = useMemo(() => {
    if (range === 'all') return posts;
    const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
    const cutoff = Date.now() - days * 24 * 3600_000;
    return posts.filter((p) => {
      const iso = p.publishedAt || p.scheduledAt || p.createdAt;
      if (!iso) return true;
      return new Date(iso).getTime() >= cutoff;
    });
  }, [posts, range]);

  const rangeLabel = {
    '7d': isAr ? 'آخر 7 أيام' : 'Last 7 Days',
    '30d': isAr ? 'آخر 30 يوم' : 'Last 30 Days',
    '90d': isAr ? 'آخر 90 يوم' : 'Last 90 Days',
    all: isAr ? 'كل الفترات' : 'All Time',
  }[range];

  const lastSync = posts.reduce((latest, p) => ((p.metrics?.syncedAt || '') > latest ? p.metrics.syncedAt! : latest), '');
  const totalImpressions = filteredPosts.reduce((acc, p) => acc + (p.metrics?.impressions || 0), 0);
  const totalInteractions = filteredPosts.reduce(
    (acc, p) =>
      acc +
      (p.metrics?.likes || 0) +
      (p.metrics?.comments || 0) +
      (p.metrics?.shares || 0),
    0
  );
  const totalClicks = filteredPosts.reduce((acc, p) => acc + (p.metrics?.clicks || 0), 0);
  const avgEng =
    totalImpressions > 0
      ? (totalInteractions / totalImpressions) * 100
      : accounts.length
        ? accounts.reduce((acc, a) => acc + (a.engagementRate || 0), 0) / accounts.length
        : 0;

  const maxReach = Math.max(...accounts.map((a) => a.monthlyReach || 0), 1);

  // Build real 7-day activity & impressions trend from actual posts
  const today = new Date();
  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today);
    d.setDate(today.getDate() - (6 - i));
    const key = d.toISOString().slice(0, 10);
    const label = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', {
      day: 'numeric',
      month: 'short',
    }).format(d);
    return { key, label, value: 0 };
  });

  for (const post of filteredPosts) {
    const iso = post.publishedAt || post.scheduledAt || post.createdAt;
    if (!iso) continue;
    const dayKey = iso.slice(0, 10);
    const bucket = last7Days.find((b) => b.key === dayKey);
    if (bucket) {
      const score =
        (post.metrics?.impressions || 0) +
        (post.metrics?.likes || 0) +
        (post.metrics?.comments || 0) +
        (post.metrics?.shares || 0);
      bucket.value += score > 0 ? score : 1;
    }
  }

  const trendSeries = last7Days.map((d) => d.value);
  const hasTrendData = trendSeries.some((v) => v > 0);
  const trendMax = Math.max(...trendSeries, 1);
  const firstHalf = trendSeries.slice(0, 3).reduce((a, b) => a + b, 0);
  const secondHalf = trendSeries.slice(4).reduce((a, b) => a + b, 0);
  const trendDeltaPct =
    firstHalf > 0 ? Math.round(((secondHalf - firstHalf) / firstHalf) * 100) : null;

  const trendPoints = trendSeries
    .map((val, idx) => {
      const x = 18 + (idx / (trendSeries.length - 1)) * 464;
      const y = 148 - (val / trendMax) * 116;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const trendArea = `18,156 ${trendPoints} 482,156`;

  // Build real heatmap from actual posts' timestamps
  const heatmapMatrix: number[][] = Array.from({ length: 7 }, () => Array(HEATMAP_HOURS.length).fill(0));
  for (const post of filteredPosts) {
    const iso = post.publishedAt || post.scheduledAt || post.createdAt;
    if (!iso) continue;
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) continue;
    const dayIdx = dt.getDay(); // 0=Sun..6=Sat
    const hr = dt.getHours();
    let bestCol = 0;
    let bestDiff = 24;
    HEATMAP_HOURS.forEach((h, idx) => {
      const diff = Math.abs(hr - h);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestCol = idx;
      }
    });
    const weight =
      (post.metrics?.likes || 0) +
      (post.metrics?.comments || 0) +
      (post.metrics?.shares || 0);
    heatmapMatrix[dayIdx][bestCol] += weight > 0 ? weight : 1;
  }
  const heatmapMax = Math.max(...heatmapMatrix.flat(), 0);

  const topPosts = [...filteredPosts]
    .sort((a, b) => (b.metrics?.impressions || 0) - (a.metrics?.impressions || 0))
    .slice(0, 5);

  const exportCsv = () => exportAnalyticsCsv(filteredPosts, activeBusiness?.name || 'Novel Social');

  const handleExportPdf = async () => {
    setBuildingPdf(true);
    try {
      const totalFollowers = accounts.reduce((acc, a) => acc + (a.followersCount || 0), 0);
      const publishedCount = filteredPosts.filter((p) => p.status === 'published' || p.status === 'partial').length;
      const aiRes = onBuildReportSummary
        ? await onBuildReportSummary({
            rangeLabel,
            metrics: {
              impressions: totalImpressions,
              engagements: totalInteractions,
              engagementRate: Number(avgEng.toFixed(2)),
              publishedCount,
              followers: totalFollowers,
            },
            topPosts: topPosts.slice(0, 3).map((p) => ({
              title: p.title,
              engagements: (p.metrics?.likes || 0) + (p.metrics?.comments || 0) + (p.metrics?.shares || 0),
            })),
          })
        : null;
      openBrandedPdfReport({
        lang,
        business: activeBusiness || null,
        accounts,
        posts: filteredPosts,
        rangeLabel,
        aiSummary: aiRes?.summary,
        recommendations: aiRes?.recommendations,
      });
    } finally {
      setBuildingPdf(false);
    }
  };

  const dayLabels = lang === 'ar'
    ? ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
    : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t.analytics.title}</h1>
          <p className="page-subtitle">{t.analytics.subtitle}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            className="select"
            style={{ width: 140 }}
            value={range}
            onChange={(e) => setRange(e.target.value as DateRangeKey)}
            aria-label={isAr ? 'فترة التقرير' : 'Date range'}
          >
            <option value="7d">{isAr ? 'آخر 7 أيام' : 'Last 7 Days'}</option>
            <option value="30d">{isAr ? 'آخر 30 يوم' : 'Last 30 Days'}</option>
            <option value="90d">{isAr ? 'آخر 90 يوم' : 'Last 90 Days'}</option>
            <option value="all">{isAr ? 'كل الفترات' : 'All Time'}</option>
          </select>
          {onSync ? (
            <button
              id="analytics-sync-btn"
              className="btn btn-secondary"
              disabled={syncing}
              onClick={async () => {
                setSyncing(true);
                await onSync().finally(() => setSyncing(false));
              }}
            >
              <RefreshCw size={15} /> {syncing ? '...' : lang === 'ar' ? 'تحديث الأرقام' : 'Refresh numbers'}
            </button>
          ) : null}
          <button
            id="analytics-export-pdf-btn"
            className="btn btn-primary"
            disabled={buildingPdf}
            onClick={handleExportPdf}
          >
            <FileText size={15} />{' '}
            {buildingPdf
              ? isAr ? 'جاري التجهيز...' : 'Preparing...'
              : isAr ? 'تقرير PDF للعميل' : 'Client PDF Report'}
          </button>
          <button id="analytics-export-csv-btn" className="btn btn-secondary" onClick={exportCsv}>
            <Download size={15} /> {t.actions.exportCsv}
          </button>
        </div>
      </div>

      {onSync ? (
        <p style={{ margin: 0, fontSize: 13, lineHeight: 'var(--lh-text)', color: 'var(--text-secondary)' }}>
          {lang === 'ar'
            ? 'الأرقام من فيسبوك وإنستجرام، للمنشورات اللي اتنشرت من هنا في آخر 30 يوم، وبتتحدث كل 6 ساعات. باقي المنصات لسه مش مدعومة.'
            : 'Numbers come from Facebook and Instagram, for posts published from here in the last 30 days, and refresh every 6 hours. Other platforms are not supported yet.'}{' '}
          {lastSync
            ? `${lang === 'ar' ? 'آخر تحديث:' : 'Last update:'} ${new Date(lastSync).toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US')}`
            : lang === 'ar' ? 'لسه مفيش أرقام اتجابت.' : 'No numbers have been fetched yet.'}
        </p>
      ) : null}

      {/* Summary KPIs */}
      <div className="kpi-grid">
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
            {trendDeltaPct !== null ? (
              <span className={`status-pill ${trendDeltaPct >= 0 ? 'status-published' : 'status-failed'}`}>
                <bdi dir="ltr">{trendDeltaPct >= 0 ? `+${trendDeltaPct}%` : `${trendDeltaPct}%`}</bdi>
              </span>
            ) : (
              <span className="status-pill status-draft">
                {lang === 'ar' ? 'آخر 7 أيام' : 'Last 7 days'}
              </span>
            )}
          </div>
          {hasTrendData ? (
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
                      fontSize="10"
                      fill="var(--text-muted)"
                    >
                      {last7Days[idx].label}
                    </text>
                  </g>
                );
              })}
            </svg>
          ) : (
            <p style={{ margin: '24px 0', fontSize: 13.5, color: 'var(--text-muted)', textAlign: 'center' }}>
              {lang === 'ar'
                ? 'لا توجد منشورات في آخر 7 أيام بعد. سيظهر الرسم البياني الفعلي تلقائياً فور نشر أو جدولة المحتوى.'
                : 'No posts in the last 7 days yet. Real trend data will appear automatically as you publish.'}
            </p>
          )}
        </section>

        <section className="card card-pad">
          <div className="card-header">
            <h2 className="card-title">{t.analytics.platformComparison}</h2>
          </div>
          {accounts.length > 0 ? (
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
          ) : (
            <p style={{ margin: '24px 0', fontSize: 13.5, color: 'var(--text-muted)', textAlign: 'center' }}>
              {lang === 'ar'
                ? 'اربط قنوات السوشيال ميديا أولاً لعرض مقارنة الأداء الفعلية.'
                : 'Connect social channels first to compare real platform performance.'}
            </p>
          )}
        </section>
      </div>

      {/* Heatmap + Top Posts */}
      <div className="grid-2">
        <section className="card card-pad">
          <div className="card-header">
            <h2 className="card-title">{t.analytics.bestTimeHeatmap}</h2>
          </div>
          {heatmapMax > 0 ? (
            <div className="heatmap-grid">
              <div />
              {HEATMAP_HOURS.map((hr) => (
                <div key={hr} className="mono" style={{ textAlign: 'center', fontSize: 11, color: 'var(--text-muted)' }}>
                  {String(hr).padStart(2, '0')}:00
                </div>
              ))}
              {dayLabels.map((day, rIdx) => (
                <React.Fragment key={day}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{day}</div>
                  {heatmapMatrix[rIdx].map((val, cIdx) => {
                    const ratio = val / heatmapMax;
                    const alpha = val > 0 ? Math.max(0.16, ratio * 0.85) : 0.04;
                    return (
                      <div
                        key={`${rIdx}-${cIdx}`}
                        className="heatmap-cell mono"
                        style={{
                          background: `rgba(217, 78, 42, ${alpha.toFixed(2)})`,
                          color: ratio >= 0.65 ? '#ffffff' : 'var(--text-primary)',
                        }}
                      >
                        {val > 0 ? fmtCompact(val) : '-'}
                      </div>
                    );
                  })}
                </React.Fragment>
              ))}
            </div>
          ) : (
            <p style={{ margin: '24px 0', fontSize: 13.5, color: 'var(--text-muted)', textAlign: 'center' }}>
              {lang === 'ar'
                ? 'تُحسب خريطة أفضل أوقات النشر تلقائياً من مواعيد وتفاعل منشوراتك الفعلية.'
                : 'Best-time heatmap builds automatically from your real posts and engagement.'}
            </p>
          )}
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
