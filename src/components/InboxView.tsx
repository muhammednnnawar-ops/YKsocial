import React, { useMemo, useState } from 'react';
import { Archive, MessageSquarePlus, RefreshCw, Search, Send, Sparkles, Tag, UserCheck } from 'lucide-react';
import type { TranslationBundle } from '../i18n/translations';
import {
  PLATFORM_LIST,
  type InboxCategory,
  type InboxItem,
  type Language,
  type PlatformId,
  type TeamMember,
} from '../types/social';
import { PlatformBadge } from './PlatformBadge';
import { templateNotice, type AiReason } from '../lib/publishing';

const CATEGORY_LABELS: Record<InboxCategory, { ar: string; en: string }> = {
  general: { ar: 'عام', en: 'General' },
  inquiry: { ar: 'استفسار', en: 'Inquiry' },
  lead: { ar: 'طلب شراء', en: 'Sales Lead' },
  complaint: { ar: 'شكوى', en: 'Complaint' },
  praise: { ar: 'إشادة', en: 'Praise' },
};

interface InboxViewProps {
  t: TranslationBundle;
  lang: Language;
  items: InboxItem[];
  teamMembers?: TeamMember[];
  mayReply: boolean;
  /** Resolves to true once the reply is stored, whether or not it could be sent. */
  onReply: (item: InboxItem, replyText: string) => Promise<boolean>;
  onArchive: (item: InboxItem) => Promise<void>;
  onSyncInbox?: () => Promise<void>;
  onUpdateMeta?: (item: InboxItem, patch: { assignedTo?: string; category?: InboxCategory }) => Promise<void>;
  onSuggestReplies: (item: InboxItem) => Promise<{ suggestions: string[]; templateReason?: AiReason }>;
  onCreateMessage: (payload: {
    platform: PlatformId;
    type: InboxItem['type'];
    senderName: string;
    senderHandle: string;
    message: string;
    sentiment: InboxItem['sentiment'];
  }) => Promise<boolean>;
}

export const InboxView: React.FC<InboxViewProps> = ({
  t,
  lang,
  items,
  teamMembers = [],
  mayReply,
  onReply,
  onArchive,
  onSyncInbox,
  onUpdateMeta,
  onSuggestReplies,
  onCreateMessage,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | 'unread' | 'replied' | 'archived'>('all');
  const [platformFilter, setPlatformFilter] = useState<PlatformId | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<InboxCategory | 'all'>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(items[0]?.id || null);
  const [replyDraft, setReplyDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [aiSuggestions, setAiSuggestions] = useState<string[]>([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [templateReason, setTemplateReason] = useState<AiReason | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [newPlatform, setNewPlatform] = useState<PlatformId>('instagram');
  const [newType, setNewType] = useState<InboxItem['type']>('dm');
  const [newSender, setNewSender] = useState('');
  const [newHandle, setNewHandle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newSentiment, setNewSentiment] = useState<InboxItem['sentiment']>('urgent');

  const filtered = useMemo(() => {
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (platformFilter !== 'all' && item.platform !== platformFilter) return false;
      if (categoryFilter !== 'all' && (item.category || 'general') !== categoryFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `${item.senderName} ${item.senderHandle} ${item.message} ${item.assignedTo || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, statusFilter, platformFilter, categoryFilter, search]);

  const isAr = lang === 'ar';
  const activeItem = filtered.find((i) => i.id === selectedId) || filtered[0] || null;

  const handleSendReply = async () => {
    if (!activeItem || !replyDraft.trim()) return;
    setSending(true);
    try {
      if (!(await onReply(activeItem, replyDraft.trim()))) return;
      setReplyDraft('');
      setAiSuggestions([]);
      setTemplateReason(null);
    } finally {
      setSending(false);
    }
  };

  const handleAiSuggest = async () => {
    if (!activeItem) return;
    setAiLoading(true);
    try {
      const { suggestions, templateReason: reason } = await onSuggestReplies(activeItem);
      if (!suggestions.length) return;
      setAiSuggestions(suggestions);
      setTemplateReason(reason || null);
    } finally {
      setAiLoading(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSender.trim() || !newBody.trim()) return;
    const added = await onCreateMessage({
      platform: newPlatform,
      type: newType,
      senderName: newSender.trim().slice(0, 100),
      senderHandle: (newHandle.trim() || `@${newSender.trim().toLowerCase().replace(/\s+/g, '')}`).slice(0, 80),
      message: newBody.trim().slice(0, 2000),
      sentiment: newSentiment,
    });
    if (!added) return;
    setNewSender('');
    setNewHandle('');
    setNewBody('');
    setShowAdd(false);
  };

  const replyOptions = aiSuggestions.length ? aiSuggestions : [...t.inbox.cannedReplies];

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t.inbox.title}</h1>
          <p className="page-subtitle">{t.inbox.subtitle}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {mayReply && onSyncInbox ? (
            <button
              id="inbox-sync-meta-btn"
              className="btn btn-primary"
              disabled={syncing}
              onClick={async () => {
                setSyncing(true);
                await onSyncInbox().finally(() => setSyncing(false));
              }}
            >
              <RefreshCw size={15} />{' '}
              {syncing
                ? isAr ? 'جاري السحب...' : 'Syncing...'
                : isAr ? 'مزامنة تعليقات ورسائل Meta' : 'Sync Meta Comments & DMs'}
            </button>
          ) : null}
          {mayReply ? (
            <button id="inbox-add-btn" className="btn btn-secondary" onClick={() => setShowAdd(true)}>
              <MessageSquarePlus size={15} /> {t.inbox.addMessage}
            </button>
          ) : null}
        </div>
      </div>

      <div className="card card-pad" style={{ padding: '12px 16px' }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(['all', 'unread', 'replied', 'archived'] as const).map((st) => (
              <button
                key={st}
                className={`chip chip-btn ${statusFilter === st ? 'selected' : ''}`}
                onClick={() => setStatusFilter(st)}
              >
                {t.inbox[st]}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              className="select"
              style={{ width: 135 }}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as InboxCategory | 'all')}
              aria-label={isAr ? 'تصفية حسب التصنيف' : 'Filter by category'}
            >
              <option value="all">{isAr ? 'كل التصنيفات' : 'All categories'}</option>
              {(Object.keys(CATEGORY_LABELS) as InboxCategory[]).map((cat) => (
                <option key={cat} value={cat}>
                  {isAr ? CATEGORY_LABELS[cat].ar : CATEGORY_LABELS[cat].en}
                </option>
              ))}
            </select>
            <select
              className="select"
              style={{ width: 145 }}
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value as PlatformId | 'all')}
            >
              <option value="all">{t.calendar.allPlatforms}</option>
              {PLATFORM_LIST.map((p) => (
                <option key={p.id} value={p.id}>
                  {lang === 'ar' ? p.nameAr : p.nameEn}
                </option>
              ))}
            </select>
            <div style={{ position: 'relative', width: 210 }}>
              <Search
                size={14}
                style={{
                  position: 'absolute',
                  top: '50%',
                  insetInlineStart: 10,
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                }}
              />
              <input
                className="input"
                style={{ paddingInlineStart: 32 }}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.inbox.searchPlaceholder}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="card grid-inbox">
        <div className="inbox-list">
          {filtered.length === 0 ? (
            <div style={{ padding: 24, color: 'var(--text-muted)', fontSize: 13.5 }}>
              {t.inbox.selectConversation}
            </div>
          ) : (
            filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`inbox-row ${activeItem?.id === item.id ? 'selected' : ''}`}
                onClick={() => {
                  setSelectedId(item.id);
                  setAiSuggestions([]);
                  setTemplateReason(null);
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <PlatformBadge platform={item.platform} lang={lang} compact />
                  <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                    {item.category && item.category !== 'general' ? (
                      <span className="chip" style={{ fontSize: 10.5, padding: '2px 6px' }}>
                        {isAr ? CATEGORY_LABELS[item.category].ar : CATEGORY_LABELS[item.category].en}
                      </span>
                    ) : null}
                    <span className={`status-pill status-${item.sentiment}`}>
                      {t.inbox.sentiments[item.sentiment]}
                    </span>
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <strong style={{ fontSize: 14 }}>{item.senderName}</strong>
                  <span className={`status-pill status-${item.status}`}>
                    {t.inbox[item.status]}
                  </span>
                </div>
                <div
                  style={{
                    fontSize: 13,
                    color: 'var(--text-secondary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {item.message}
                </div>
                {item.assignedTo ? (
                  <div style={{ fontSize: 11, color: 'var(--accent)', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <UserCheck size={11} /> {item.assignedTo}
                  </div>
                ) : null}
              </button>
            ))
          )}
        </div>

        <div className="inbox-detail">
          {activeItem ? (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 10,
                    paddingBottom: 14,
                    borderBottom: '1px solid var(--border-hairline)',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                      <strong style={{ fontSize: 16 }}>{activeItem.senderName}</strong>
                      <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {activeItem.senderHandle}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      <PlatformBadge platform={activeItem.platform} lang={lang} />
                      <span className="chip">{t.inbox.types[activeItem.type]}</span>
                      {activeItem.sourceType === 'meta_comment' || activeItem.sourceType === 'meta_dm' ? (
                        <span
                          className="chip"
                          style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)', borderColor: 'transparent', fontSize: 11 }}
                        >
                          {isAr ? 'رد مباشر عبر Meta API' : 'Live Meta API Reply'}
                        </span>
                      ) : null}
                      <span className={`status-pill status-${activeItem.sentiment}`}>
                        {t.inbox.sentiments[activeItem.sentiment]}
                      </span>
                    </div>
                  </div>
                  {mayReply ? (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        id="inbox-ai-suggest-btn"
                        className="btn btn-secondary btn-sm"
                        disabled={aiLoading}
                        onClick={handleAiSuggest}
                      >
                        <Sparkles size={14} style={{ color: 'var(--accent)' }} />
                        {aiLoading ? '...' : t.actions.suggestReply}
                      </button>
                      <button className="btn btn-subtle btn-sm" onClick={() => onArchive(activeItem)}>
                        <Archive size={14} /> {t.actions.archive}
                      </button>
                    </div>
                  ) : null}
                </div>

                {mayReply && onUpdateMeta ? (
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
                      <Tag size={13} />
                      <select
                        className="select"
                        style={{ width: 'auto', padding: '5px 28px 5px 10px', fontSize: 12 }}
                        value={activeItem.category || 'general'}
                        onChange={(e) => onUpdateMeta(activeItem, { category: e.target.value as InboxCategory })}
                      >
                        {(Object.keys(CATEGORY_LABELS) as InboxCategory[]).map((cat) => (
                          <option key={cat} value={cat}>
                            {isAr ? CATEGORY_LABELS[cat].ar : CATEGORY_LABELS[cat].en}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
                      <UserCheck size={13} />
                      <select
                        className="select"
                        style={{ width: 'auto', padding: '5px 28px 5px 10px', fontSize: 12 }}
                        value={activeItem.assignedTo || ''}
                        onChange={(e) => onUpdateMeta(activeItem, { assignedTo: e.target.value })}
                      >
                        <option value="">{isAr ? 'غير مُعيّن لأحد' : 'Unassigned'}</option>
                        <option value={isAr ? 'أنا (المالك)' : 'Owner'}>{isAr ? 'أنا (المالك)' : 'Owner'}</option>
                        {teamMembers.map((m) => (
                          <option key={m.id} value={m.name}>
                            {m.name} ({t.team.roles[m.role]})
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                ) : null}

                <div
                  style={{
                    padding: '14px 16px',
                    borderRadius: 12,
                    background: 'var(--bg-canvas)',
                    border: '1px solid var(--border-hairline)',
                    fontSize: 14.5,
                    lineHeight: 'var(--lh-text)',
                  }}
                >
                  {activeItem.message}
                  <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 8 }}>
                    {new Date(activeItem.createdAt).toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US')}
                  </div>
                </div>

                {activeItem.replyText ? (
                  <div
                    style={{
                      padding: '14px 16px',
                      borderRadius: 12,
                      background: activeItem.replyStatus === 'sent' ? 'var(--emerald-soft)' : 'var(--amber-soft)',
                      fontSize: 14,
                      lineHeight: 'var(--lh-text)',
                      alignSelf: 'flex-end',
                      maxWidth: '88%',
                    }}
                  >
                    <strong style={{ display: 'block', fontSize: 11.5, marginBottom: 4 }}>
                      Novel Social
                    </strong>
                    {activeItem.replyText}
                    <div style={{ fontSize: 12, marginTop: 8, color: activeItem.replyStatus === 'sent' ? 'var(--emerald)' : 'var(--amber)' }}>
                      {activeItem.replyStatus === 'sent'
                        ? isAr ? 'اتبعت للعميل' : 'Sent to the customer'
                        : activeItem.replyStatus === 'failed'
                          ? isAr ? 'الإرسال فشل، الرد محفوظ هنا بس' : 'Sending failed. The reply is only saved here'
                          : isAr ? 'محفوظ هنا بس، ما اتبعتش للعميل' : 'Saved here only, not sent to the customer'}
                    </div>
                  </div>
                ) : null}
              </div>

              {mayReply ? <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 6 }}>
                    {t.inbox.quickReplies}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {replyOptions.map((reply, idx) => (
                      <button
                        key={idx}
                        type="button"
                        className="chip chip-btn"
                        style={{ maxWidth: '100%', textAlign: 'start' }}
                        onClick={() => setReplyDraft(reply)}
                      >
                        {reply.slice(0, 62)}...
                      </button>
                    ))}
                  </div>
                  {templateReason ? (
                    <p id="inbox-template-notice" role="status" className="ai-notice" style={{ marginTop: 8 }}>
                      {templateNotice(templateReason, lang)}
                    </p>
                  ) : null}
                </div>

                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    id="inbox-reply-input"
                    className="input"
                    value={replyDraft}
                    onChange={(e) => setReplyDraft(e.target.value)}
                    placeholder={t.inbox.replyPlaceholder}
                    maxLength={2000}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSendReply();
                      }
                    }}
                  />
                  <button
                    id="inbox-send-reply-btn"
                    className="btn btn-primary"
                    disabled={sending || !replyDraft.trim()}
                    onClick={handleSendReply}
                  >
                    <Send size={15} /> {activeItem.canReply ? t.actions.reply : isAr ? 'حفظ الرد' : 'Save reply'}
                  </button>
                </div>
                {!activeItem.canReply ? (
                  <p style={{ margin: 0, fontSize: 12.5, lineHeight: 'var(--lh-text)', color: 'var(--text-muted)' }}>
                    {isAr
                      ? 'الرسالة دي وصلت من غير رابط للرد، فالرد هيتحفظ هنا بس. ابعته للعميل من المنصة نفسها.'
                      : 'This message came without a reply address, so the reply is only saved here. Send it to the customer on the platform itself.'}
                  </p>
                ) : null}
              </div> : null}
            </>
          ) : (
            <div style={{ margin: 'auto', color: 'var(--text-muted)', fontSize: 14 }}>
              {t.inbox.selectConversation}
            </div>
          )}
        </div>
      </div>

      {showAdd ? (
        <div className="modal-backdrop" onClick={() => setShowAdd(false)}>
          <form className="modal-card" onSubmit={handleCreate} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 14px' }}>{t.inbox.addMessage}</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="grid-2">
                <label className="field">
                  <span className="field-label">{t.channels.platform}</span>
                  <select
                    className="select"
                    value={newPlatform}
                    onChange={(e) => setNewPlatform(e.target.value as PlatformId)}
                  >
                    {PLATFORM_LIST.map((p) => (
                      <option key={p.id} value={p.id}>
                        {lang === 'ar' ? p.nameAr : p.nameEn}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">{t.media.type}</span>
                  <select
                    className="select"
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as InboxItem['type'])}
                  >
                    <option value="dm">{t.inbox.types.dm}</option>
                    <option value="comment">{t.inbox.types.comment}</option>
                    <option value="mention">{t.inbox.types.mention}</option>
                    <option value="review">{t.inbox.types.review}</option>
                  </select>
                </label>
              </div>
              <div className="grid-2">
                <label className="field">
                  <span className="field-label">{t.team.name}</span>
                  <input
                    className="input"
                    required
                    value={newSender}
                    onChange={(e) => setNewSender(e.target.value)}
                    maxLength={100}
                  />
                </label>
                <label className="field">
                  <span className="field-label">{t.channels.handle}</span>
                  <input
                    className="input"
                    value={newHandle}
                    onChange={(e) => setNewHandle(e.target.value)}
                    placeholder="@username"
                    maxLength={80}
                  />
                </label>
              </div>
              <label className="field">
                <span className="field-label">{t.inbox.sentiments.urgent}</span>
                <select
                  className="select"
                  value={newSentiment}
                  onChange={(e) => setNewSentiment(e.target.value as InboxItem['sentiment'])}
                >
                  <option value="urgent">{t.inbox.sentiments.urgent}</option>
                  <option value="positive">{t.inbox.sentiments.positive}</option>
                  <option value="neutral">{t.inbox.sentiments.neutral}</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">{t.composer.caption}</span>
                <textarea
                  className="textarea"
                  required
                  style={{ minHeight: 90 }}
                  value={newBody}
                  onChange={(e) => setNewBody(e.target.value)}
                  maxLength={2000}
                />
              </label>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-subtle" onClick={() => setShowAdd(false)}>
                  {t.actions.cancel}
                </button>
                <button type="submit" className="btn btn-primary">
                  {t.actions.save}
                </button>
              </div>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
};
