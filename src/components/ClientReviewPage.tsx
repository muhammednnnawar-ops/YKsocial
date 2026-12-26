import React, { useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Edit3,
  Globe,
  Images,
  MessageSquare,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { getApiBaseUrl } from '../lib/capacitorBridge';
import type { Language, PlatformId, PlatformOverride, PostFormat, ThemeMode } from '../types/social';
import { LogoMark } from './Logo';
import { PlatformBadge } from './PlatformBadge';

interface ReviewPost {
  id: string;
  title: string;
  content: string;
  platforms: PlatformId[];
  status: string;
  scheduledAt?: string;
  mediaUrl?: string;
  mediaUrls?: string[];
  mediaType: string;
  postFormat?: PostFormat;
  hashtags: string[];
  campaign?: string;
  firstComment?: string;
  approvalNote?: string;
  clientApproved?: boolean;
  platformOverrides?: Partial<Record<PlatformId, PlatformOverride>>;
}

interface ReviewBundle {
  title: string;
  expiresAt: string;
  business: {
    name: string;
    industry: string;
    brandColor: string;
    website?: string;
  };
  posts: ReviewPost[];
}

interface ClientReviewPageProps {
  token: string;
  lang: Language;
  theme: ThemeMode;
  onToggleLang: () => void;
  onToggleTheme: () => void;
}

export const ClientReviewPage: React.FC<ClientReviewPageProps> = ({
  token,
  lang,
  theme,
  onToggleLang,
  onToggleTheme,
}) => {
  const isAr = lang === 'ar';
  const [bundle, setBundle] = useState<ReviewBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [clientName, setClientName] = useState(() => {
    try {
      return localStorage.getItem('novel_review_client_name') || '';
    } catch {
      return '';
    }
  });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState('');

  useEffect(() => {
    let active = true;
    const base = getApiBaseUrl();
    fetch(`${base}/api/public/review/${encodeURIComponent(token)}`)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error || 'Invalid link');
        return json as ReviewBundle;
      })
      .then((data) => {
        if (active) setBundle(data);
      })
      .catch(() => {
        if (active) {
          setError(
            isAr
              ? 'رابط المراجعة غير صالح أو انتهت صلاحيته. اطلب رابطاً جديداً من فريق التسويق.'
              : 'This review link is invalid or expired. Please request a fresh link from your marketing team.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, isAr]);

  const handleDecision = async (postId: string, decision: 'approve' | 'request_changes') => {
    const cleanName = clientName.trim() || (isAr ? 'العميل' : 'Client');
    try {
      localStorage.setItem('novel_review_client_name', cleanName);
    } catch {
      // ignore
    }
    const note = (notes[postId] || '').trim();
    if (decision === 'request_changes' && !note) {
      setFeedbackBanner(isAr ? 'اكتب ملاحظة التعديل المطلوب أولاً قبل إرسال الطلب.' : 'Please write what needs to be changed first.');
      return;
    }
    setSubmittingId(postId);
    setFeedbackBanner('');
    try {
      const base = getApiBaseUrl();
      const res = await fetch(`${base}/api/public/review/${encodeURIComponent(token)}/posts/${encodeURIComponent(postId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, clientName: cleanName, note }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Failed');
      setBundle((prev) =>
        prev
          ? {
              ...prev,
              posts: prev.posts.map((p) =>
                p.id === postId ? { ...p, status: json.status, approvalNote: json.approvalNote, clientApproved: json.clientApproved } : p
              ),
            }
          : prev
      );
      setNotes((prev) => ({ ...prev, [postId]: '' }));
      setFeedbackBanner(
        decision === 'approve'
          ? isAr
            ? json.status === 'scheduled' ? 'تمت الموافقة على المنشور وجدولته بنجاح!' : 'موافقتك وصلت. الفريق هيحدد ميعاد النشر.'
            : json.status === 'scheduled' ? 'Post approved and scheduled!' : 'Your approval is recorded. The team will set the publish date.'
          : isAr
            ? 'تم إرسال طلب التعديل لفريق المحتوى بنجاح.'
            : 'Change request sent to the content team.'
      );
    } catch {
      setFeedbackBanner(isAr ? 'تعذر إرسال القرار. حاول مرة أخرى.' : 'Could not submit your decision. Please try again.');
    } finally {
      setSubmittingId(null);
    }
  };

  const brandColor = bundle?.business?.brandColor || 'var(--accent)';

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-canvas)', color: 'var(--text-primary)', paddingBottom: 48 }}>
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 20,
          background: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border-hairline)',
          padding: '12px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {bundle?.business?.name ? (
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: brandColor,
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: 16,
              }}
            >
              {bundle.business.name.slice(0, 1).toUpperCase()}
            </div>
          ) : (
            <LogoMark size={36} />
          )}
          <div>
            <div style={{ fontWeight: 800, fontSize: 15 }}>
              {bundle?.business?.name || 'Novel Social'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {isAr ? 'بوابة مراجعة واعتماد المحتوى للعملاء' : 'Client Content Review & Approval Portal'}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onToggleLang}>
            <Globe size={14} /> {isAr ? 'EN' : 'عربي'}
          </button>
          <button type="button" className="icon-btn" onClick={onToggleTheme} aria-label="Toggle theme">
            {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
          </button>
        </div>
      </header>

      <main style={{ maxWidth: 960, margin: '0 auto', padding: '24px 16px', display: 'flex', flexDirection: 'column', gap: 18 }}>
        {loading ? (
          <div className="card card-pad" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
            {isAr ? 'جاري تحميل خطة المحتوى...' : 'Loading content plan...'}
          </div>
        ) : error ? (
          <div className="card card-pad" style={{ textAlign: 'center', padding: 36 }}>
            <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>{isAr ? 'رابط المراجعة غير متاح' : 'Review Link Unavailable'}</h2>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: 14 }}>{error}</p>
          </div>
        ) : bundle ? (
          <>
            <div
              className="card card-pad"
              style={{ borderInlineStart: `4px solid ${brandColor}`, display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>{bundle.title}</h1>
                  <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
                    {isAr
                      ? `راجع المنشورات بالأسفل واضغط "موافقة وجدولة" أو اكتب ملاحظة تعديل. لا تحتاج لتسجيل دخول.`
                      : 'Review the posts below and tap Approve or Request Changes. No login required.'}
                  </p>
                </div>
                <span className="chip" style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)', borderColor: 'transparent' }}>
                  <ShieldCheck size={13} /> {bundle.posts.length} {isAr ? 'منشور للمراجعة' : 'posts'}
                </span>
              </div>

              <div className="field" style={{ maxWidth: 320 }}>
                <label className="field-label">{isAr ? 'اسمك (يظهر مع قرار الموافقة)' : 'Your Name (recorded with approval)'}</label>
                <input
                  id="client-review-name-input"
                  className="input"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder={isAr ? 'مثال: أ. محمد، مدير التسويق' : 'e.g. Sarah, Marketing Lead'}
                />
              </div>
            </div>

            {feedbackBanner ? (
              <div role="status" className="banner banner-accent" style={{ fontWeight: 700, fontSize: 13.5 }}>
                {feedbackBanner}
              </div>
            ) : null}

            {bundle.posts.length === 0 ? (
              <div className="card card-pad" style={{ textAlign: 'center', padding: 36, color: 'var(--text-muted)' }}>
                {isAr ? 'لا توجد منشورات معلقة للمراجعة حالياً.' : 'No pending posts to review right now.'}
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 16 }}>
                {bundle.posts.map((post) => {
                  const gallery = post.mediaUrls?.length ? post.mediaUrls : post.mediaUrl ? [post.mediaUrl] : [];
                  const isApproved = post.status === 'scheduled';
                  return (
                    <article
                      key={post.id}
                      className="card card-pad"
                      style={{ display: 'flex', flexDirection: 'column', gap: 12, justifyContent: 'space-between' }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span className={`status-pill status-${post.status}`}>
                            {isApproved
                              ? isAr ? 'معتمد ومجدول' : 'Approved & Scheduled'
                              : post.status === 'pending_approval' && post.clientApproved
                                ? isAr ? 'وافقت عليه، مستني ميعاد' : 'Approved, waiting for a date'
                              : post.status === 'pending_approval'
                                ? isAr ? 'بانتظار موافقتك' : 'Awaiting Approval'
                                : isAr ? 'مسودة / قيد التعديل' : 'Draft / Revisions'}
                          </span>
                          {post.scheduledAt ? (
                            <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <Calendar size={12} /> {new Date(post.scheduledAt).toLocaleString(isAr ? 'ar-EG-u-nu-latn' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' })}
                            </span>
                          ) : null}
                        </div>

                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {post.platforms.map((pl) => (
                            <PlatformBadge key={pl} platform={pl} lang={lang} compact />
                          ))}
                          {gallery.length > 1 ? (
                            <span className="chip" style={{ fontSize: 11 }}>
                              <Images size={12} /> Carousel ({gallery.length})
                            </span>
                          ) : null}
                          {post.postFormat === 'story' ? <span className="chip" style={{ fontSize: 11 }}>Story</span> : null}
                          {post.postFormat === 'reel' ? <span className="chip" style={{ fontSize: 11 }}>Reel</span> : null}
                        </div>

                        {post.title ? <strong style={{ fontSize: 15 }}>{post.title}</strong> : null}

                        {gallery.length > 0 ? (
                          <div style={{ display: 'flex', gap: 6, overflowX: 'auto' }}>
                            {gallery.map((url, idx) => (
                              <img
                                key={`${post.id}-m-${idx}`}
                                src={url}
                                alt={post.title || 'Post visual'}
                                style={{
                                  width: gallery.length > 1 ? 190 : '100%',
                                  height: 180,
                                  objectFit: 'cover',
                                  borderRadius: 10,
                                  flexShrink: 0,
                                  background: 'var(--bg-subtle)',
                                }}
                              />
                            ))}
                          </div>
                        ) : null}

                        <div style={{ fontSize: 13.5, lineHeight: 'var(--lh-text)', whiteSpace: 'pre-wrap' }}>
                          {post.content}
                        </div>

                        {post.hashtags.length > 0 ? (
                          <div style={{ fontSize: 12.5, color: 'var(--accent)', fontWeight: 600 }}>
                            {post.hashtags.join(' ')}
                          </div>
                        ) : null}

                        {post.firstComment ? (
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)', background: 'var(--bg-subtle)', padding: '8px 10px', borderRadius: 8 }}>
                            <MessageSquare size={12} style={{ marginInlineEnd: 4, verticalAlign: 'middle' }} />
                            {isAr ? 'أول تعليق:' : 'First comment:'} {post.firstComment}
                          </div>
                        ) : null}

                        {post.approvalNote ? (
                          <div style={{ fontSize: 12, color: 'var(--emerald)', background: 'var(--emerald-soft)', padding: '8px 10px', borderRadius: 8, fontWeight: 600 }}>
                            {post.approvalNote}
                          </div>
                        ) : null}
                      </div>

                      {post.status !== 'draft' ? <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 10, borderTop: '1px solid var(--border-hairline)' }}>
                        <input
                          className="input"
                          style={{ fontSize: 12.5, padding: '8px 10px' }}
                          value={notes[post.id] || ''}
                          onChange={(e) => setNotes((prev) => ({ ...prev, [post.id]: e.target.value }))}
                          placeholder={isAr ? 'اكتب ملاحظة أو تعديل (اختياري عند الموافقة)...' : 'Add a comment or edit note...'}
                        />
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            style={{ flex: 1 }}
                            disabled={submittingId === post.id}
                            onClick={() => handleDecision(post.id, 'approve')}
                          >
                            <CheckCircle2 size={14} /> {isAr ? 'موافقة وجدولة' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            style={{ flex: 1 }}
                            disabled={submittingId === post.id}
                            onClick={() => handleDecision(post.id, 'request_changes')}
                          >
                            <Edit3 size={14} /> {isAr ? 'طلب تعديل' : 'Request Edits'}
                          </button>
                        </div>
                      </div> : null}
                    </article>
                  );
                })}
              </div>
            )}

            <footer style={{ textAlign: 'center', fontSize: 12, color: 'var(--text-muted)', marginTop: 12 }}>
              Powered by <strong>Novel Social</strong> | {isAr ? 'حضور رقمي له اتجاه واضح' : 'Digital presence with clear direction'}
            </footer>
          </>
        ) : null}
      </main>
    </div>
  );
};
