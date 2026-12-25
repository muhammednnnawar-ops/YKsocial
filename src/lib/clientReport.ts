import { PLATFORMS, type Business, type Language, type SocialAccount, type SocialPost } from '../types/social';

function esc(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function exportAnalyticsCsv(posts: SocialPost[], businessName = 'Novel Social'): void {
  const header = [
    'Title',
    'Status',
    'Format',
    'Platforms',
    'Date',
    'Impressions',
    'Likes',
    'Comments',
    'Shares',
    'Clicks',
    'Engagement Rate (%)',
  ];
  const rows = posts.map((p) => {
    const imp = p.metrics?.impressions || 0;
    const eng = (p.metrics?.likes || 0) + (p.metrics?.comments || 0) + (p.metrics?.shares || 0);
    const rate = imp > 0 ? ((eng / imp) * 100).toFixed(2) : '0.00';
    return [
      `"${(p.title || '').replace(/"/g, '""')}"`,
      p.status,
      p.postFormat || 'post',
      `"${p.platforms.join(';')}"`,
      `"${(p.publishedAt || p.scheduledAt || p.createdAt || '').slice(0, 10)}"`,
      imp,
      p.metrics?.likes || 0,
      p.metrics?.comments || 0,
      p.metrics?.shares || 0,
      p.metrics?.clicks || 0,
      rate,
    ];
  });
  // UTF-8 BOM ensures Arabic text opens cleanly in Microsoft Excel
  const csv = '\uFEFF' + [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const slug = businessName.toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'novel-social';
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug}-report-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function openBrandedPdfReport(params: {
  lang: Language;
  business: Business | null;
  accounts: SocialAccount[];
  posts: SocialPost[];
  rangeLabel: string;
  aiSummary?: string;
  recommendations?: string[];
}): boolean {
  const { lang, business, accounts, posts, rangeLabel, aiSummary = '', recommendations = [] } = params;
  const isAr = lang === 'ar';
  const brandColor = business?.brandColor || '#D94E2A';
  const brandName = business?.name || 'Novel Social';
  const totalFollowers = accounts.reduce((acc, a) => acc + (a.followersCount || 0), 0);
  const totalImpressions = posts.reduce((acc, p) => acc + (p.metrics?.impressions || 0), 0);
  const totalEngagements = posts.reduce(
    (acc, p) => acc + (p.metrics?.likes || 0) + (p.metrics?.comments || 0) + (p.metrics?.shares || 0),
    0
  );
  const totalClicks = posts.reduce((acc, p) => acc + (p.metrics?.clicks || 0), 0);
  const engRate = totalImpressions > 0 ? ((totalEngagements / totalImpressions) * 100).toFixed(2) : '0.00';
  const publishedPosts = posts.filter((p) => p.status === 'published' || p.status === 'partial');
  const topPosts = [...posts]
    .sort((a, b) => {
      const engA = (a.metrics?.likes || 0) + (a.metrics?.comments || 0) + (a.metrics?.shares || 0) + (a.metrics?.impressions || 0);
      const engB = (b.metrics?.likes || 0) + (b.metrics?.comments || 0) + (b.metrics?.shares || 0) + (b.metrics?.impressions || 0);
      return engB - engA;
    })
    .slice(0, 8);

  const reportDate = new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-US', { dateStyle: 'long' });

  const html = `<!DOCTYPE html>
<html lang="${lang}" dir="${isAr ? 'rtl' : 'ltr'}">
<head>
  <meta charset="UTF-8" />
  <title>${esc(brandName)} — ${isAr ? 'تقرير أداء السوشيال ميديا' : 'Social Media Performance Report'}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px;
      background: #ffffff;
      color: #111318;
      font-family: ${isAr ? "'IBM Plex Sans Arabic', sans-serif" : "'Plus Jakarta Sans', sans-serif"};
      line-height: 1.6;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 3px solid ${esc(brandColor)};
      padding-bottom: 18px;
      margin-bottom: 24px;
    }
    .brand-row { display: flex; align-items: center; gap: 14px; }
    .badge {
      width: 48px; height: 48px; border-radius: 12px;
      background: ${esc(brandColor)}; color: #fff;
      display: flex; align-items: center; justify-content: center;
      font-weight: 800; font-size: 22px;
    }
    h1 { margin: 0; font-size: 22px; }
    .sub { color: #585f6f; font-size: 13px; margin: 2px 0 0; }
    .meta { text-align: ${isAr ? 'left' : 'right'}; font-size: 12.5px; color: #585f6f; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 24px; }
    .kpi { border: 1px solid #e5e7eb; border-radius: 12px; padding: 14px; background: #fafaf9; }
    .kpi-label { font-size: 12px; color: #585f6f; }
    .kpi-val { font-size: 24px; font-weight: 800; color: #111318; margin-top: 4px; }
    .section { margin-bottom: 24px; }
    .section h2 { font-size: 16px; margin: 0 0 10px; color: #111318; border-inline-start: 4px solid ${esc(brandColor)}; padding-inline-start: 10px; }
    .summary-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; font-size: 13.5px; }
    .recs { margin: 12px 0 0; padding-inline-start: 20px; }
    .recs li { margin-bottom: 6px; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td { text-align: start; padding: 10px 8px; border-bottom: 1px solid #e5e7eb; }
    th { background: #f3f4f6; font-weight: 700; color: #374151; }
    .footer { margin-top: 32px; padding-top: 12px; border-top: 1px solid #e5e7eb; display: flex; justify-content: space-between; font-size: 11.5px; color: #6b7280; }
    @media print {
      body { padding: 12px; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="no-print" style="display:flex;justify-content:flex-end;margin-bottom:14px;gap:8px;">
    <button onclick="window.print()" style="background:${esc(brandColor)};color:#fff;border:none;padding:10px 18px;border-radius:8px;font-weight:700;cursor:pointer;">
      ${isAr ? 'حفظ / طباعة PDF' : 'Save / Print PDF'}
    </button>
  </div>

  <div class="header">
    <div class="brand-row">
      <div class="badge">${esc(brandName.slice(0, 1).toUpperCase())}</div>
      <div>
        <h1>${esc(brandName)}</h1>
        <p class="sub">${esc(business?.industry || (isAr ? 'تقرير أداء السوشيال ميديا' : 'Social Media Performance Report'))}</p>
      </div>
    </div>
    <div class="meta">
      <div><strong>${isAr ? 'فترة التقرير:' : 'Reporting Period:'}</strong> ${esc(rangeLabel)}</div>
      <div><strong>${isAr ? 'تاريخ الإصدار:' : 'Generated:'}</strong> ${esc(reportDate)}</div>
      ${business?.website ? `<div>${esc(business.website)}</div>` : ''}
    </div>
  </div>

  <div class="kpis">
    <div class="kpi">
      <div class="kpi-label">${isAr ? 'إجمالي المتابعين' : 'Total Followers'}</div>
      <div class="kpi-val">${totalFollowers.toLocaleString('en-US')}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">${isAr ? 'إجمالي الوصول والظهور' : 'Impressions'}</div>
      <div class="kpi-val">${totalImpressions.toLocaleString('en-US')}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">${isAr ? 'إجمالي التفاعلات' : 'Total Engagements'}</div>
      <div class="kpi-val">${totalEngagements.toLocaleString('en-US')}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">${isAr ? 'معدل التفاعل / المنشورات' : 'Eng. Rate / Published'}</div>
      <div class="kpi-val">${engRate}% <span style="font-size:13px;font-weight:600;color:#585f6f;">(${publishedPosts.length})</span></div>
    </div>
  </div>

  ${aiSummary ? `
  <div class="section">
    <h2>${isAr ? 'الملخص التنفيذي والتوصيات' : 'Executive Summary & Recommendations'}</h2>
    <div class="summary-box">
      <p style="margin:0;">${esc(aiSummary)}</p>
      ${recommendations.length ? `<ul class="recs">${recommendations.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
    </div>
  </div>` : ''}

  <div class="section">
    <h2>${isAr ? 'ملخص القنوات المرتبطة' : 'Connected Channels Summary'}</h2>
    <table>
      <thead>
        <tr>
          <th>${isAr ? 'القناة' : 'Channel'}</th>
          <th>${isAr ? 'المنصة' : 'Platform'}</th>
          <th>${isAr ? 'المتابعون' : 'Followers'}</th>
          <th>${isAr ? 'الحالة' : 'Status'}</th>
        </tr>
      </thead>
      <tbody>
        ${accounts.length ? accounts.map((acc) => `
        <tr>
          <td><strong>${esc(acc.displayName)}</strong> <span style="color:#6b7280;">${esc(acc.handle)}</span></td>
          <td>${esc(isAr ? PLATFORMS[acc.platform].nameAr : PLATFORMS[acc.platform].nameEn)}</td>
          <td>${(acc.followersCount || 0).toLocaleString('en-US')}</td>
          <td>${esc(acc.status)}</td>
        </tr>`).join('') : `<tr><td colspan="4" style="color:#6b7280;">${isAr ? 'لا توجد قنوات مرتبطة' : 'No connected channels'}</td></tr>`}
      </tbody>
    </table>
  </div>

  <div class="section">
    <h2>${isAr ? 'أفضل المنشورات أداءً' : 'Top Performing Posts'}</h2>
    <table>
      <thead>
        <tr>
          <th>${isAr ? 'المنشور' : 'Post'}</th>
          <th>${isAr ? 'المنصات' : 'Platforms'}</th>
          <th>${isAr ? 'الظهور' : 'Impressions'}</th>
          <th>${isAr ? 'إعجابات' : 'Likes'}</th>
          <th>${isAr ? 'تعليقات' : 'Comments'}</th>
          <th>${isAr ? 'مشاركات' : 'Shares'}</th>
        </tr>
      </thead>
      <tbody>
        ${topPosts.length ? topPosts.map((p) => `
        <tr>
          <td><strong>${esc(p.title || p.content.slice(0, 60))}</strong></td>
          <td>${esc(p.platforms.map((pl) => PLATFORMS[pl].shortLabel).join(', '))}</td>
          <td>${(p.metrics?.impressions || 0).toLocaleString('en-US')}</td>
          <td>${(p.metrics?.likes || 0).toLocaleString('en-US')}</td>
          <td>${(p.metrics?.comments || 0).toLocaleString('en-US')}</td>
          <td>${(p.metrics?.shares || 0).toLocaleString('en-US')}</td>
        </tr>`).join('') : `<tr><td colspan="6" style="color:#6b7280;">${isAr ? 'لا توجد منشورات في هذه الفترة' : 'No posts in this period'}</td></tr>`}
      </tbody>
    </table>
  </div>

  <div class="footer">
    <span>${esc(brandName)} • ${isAr ? 'إجمالي النقرات:' : 'Total Clicks:'} ${totalClicks.toLocaleString('en-US')}</span>
    <span>Prepared with Novel Social</span>
  </div>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=980,height=800');
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  setTimeout(() => {
    try {
      win.focus();
      win.print();
    } catch {
      // User can click the Print/Save button manually
    }
  }, 450);
  return true;
}
