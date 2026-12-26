import React, { useState } from 'react';
import { CheckCircle2, Copy, Link2, RotateCcw, Trash2, UserPlus } from 'lucide-react';
import type { TranslationBundle } from '../i18n/translations';
import {
  PLATFORM_LIST,
  type Language,
  type PlatformId,
  type SocialPost,
  type TeamMember,
} from '../types/social';
import { ApprovalNote } from './ApprovalNote';
import { PlatformBadge, PlatformIcon } from './PlatformBadge';

interface TeamViewProps {
  t: TranslationBundle;
  lang: Language;
  members: TeamMember[];
  posts: SocialPost[];
  onInviteMember: (payload: {
    name: string;
    email: string;
    role: TeamMember['role'];
    assignedPlatforms: PlatformId[];
  }) => Promise<string | null>;
  /** Replaces the invitation link of a member who has not joined yet. */
  onRenewInvite: (id: string) => Promise<string | null>;
  mayManage: boolean;
  mayPublish: boolean;
  onDeleteMember: (id: string) => Promise<void>;
  onApprovePost: (post: SocialPost) => Promise<void>;
  onRejectPost: (post: SocialPost) => Promise<void>;
}

const ROLE_HINTS: Record<TeamMember['role'], [string, string]> = {
  admin: ['كل حاجة في البيزنس ده، ما عدا ربط الحسابات بـ OAuth وإدارة الفريق والأنشطة', 'Everything in this business except OAuth linking, the team and businesses'],
  approver: ['يكتب ويوافق ويجدول وينشر', 'Writes, approves, schedules and publishes'],
  editor: ['يكتب ويبعت للموافقة ويرد على الرسايل، من غير نشر أو جدولة', 'Writes, sends for approval and answers messages. Cannot publish or schedule'],
  analyst: ['يتفرج بس، من غير أي تعديل', 'Can only look, not change anything'],
};

export const TeamView: React.FC<TeamViewProps> = ({
  t,
  lang,
  members,
  posts,
  onInviteMember,
  onRenewInvite,
  mayManage,
  mayPublish,
  onDeleteMember,
  onApprovePost,
  onRejectPost,
}) => {
  const [showInvite, setShowInvite] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<TeamMember['role']>('editor');
  const [assigned, setAssigned] = useState<PlatformId[]>(['instagram', 'facebook']);

  const [invite, setInvite] = useState<{ email: string; url: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const isAr = lang === 'ar';

  const showLink = (memberEmail: string, url: string | null) => {
    setCopied(false);
    if (url) setInvite({ email: memberEmail, url });
  };

  const copyLink = async () => {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(invite.url);
      setCopied(true);
    } catch {
      (document.getElementById('team-invite-link') as HTMLInputElement | null)?.select();
    }
  };

  const pendingPosts = posts.filter((p) => p.status === 'pending_approval');

  const toggleAssigned = (pid: PlatformId) => {
    setAssigned((prev) =>
      prev.includes(pid) ? prev.filter((p) => p !== pid) : [...prev, pid]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;
    const url = await onInviteMember({
      name: name.trim().slice(0, 100),
      email: email.trim().slice(0, 160),
      role,
      assignedPlatforms: assigned.length ? assigned : ['instagram'],
    });
    if (!url) return;
    showLink(email.trim(), url);
    setName('');
    setEmail('');
    setShowInvite(false);
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t.team.title}</h1>
          <p className="page-subtitle">{t.team.subtitle}</p>
        </div>
        {mayManage ? <button id="team-invite-btn" className="btn btn-primary" onClick={() => setShowInvite(true)}>
          <UserPlus size={15} /> {t.actions.inviteMember}
        </button> : null}
      </div>

      <div className="grid-2">
        {/* Approval Queue */}
        <section className="card card-pad">
          <div className="card-header">
            <h2 className="card-title">{t.team.approvalQueue}</h2>
            <span className="status-pill status-pending_approval">{pendingPosts.length}</span>
          </div>
          {pendingPosts.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', fontSize: 13.5, margin: 0 }}>
              {t.overview.noApprovals}
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {pendingPosts.map((post) => (
                <div
                  key={post.id}
                  style={{
                    padding: 14,
                    borderRadius: 12,
                    border: '1px solid var(--border-hairline)',
                    background: 'var(--bg-canvas)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                    {post.mediaUrl ? (
                      <img
                        src={post.mediaUrl}
                        alt={post.title}
                        style={{ width: 52, height: 52, borderRadius: 8, objectFit: 'cover' }}
                      />
                    ) : null}
                    <div>
                      <strong style={{ fontSize: 14.5 }}>{post.title}</strong>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 4 }}>
                        {post.platforms.map((pl) => (
                          <PlatformBadge key={pl} platform={pl} lang={lang} compact />
                        ))}
                      </div>
                    </div>
                  </div>
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 'var(--lh-text)' }}>
                    {post.content}
                  </p>
                  <ApprovalNote post={post} lang={lang} />
                  {mayPublish ? <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      className="btn btn-emerald btn-sm"
                      onClick={() => onApprovePost(post)}
                    >
                      <CheckCircle2 size={14} /> {t.actions.approve}
                    </button>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => onRejectPost(post)}
                    >
                      <RotateCcw size={14} /> {t.actions.reject}
                    </button>
                  </div> : null}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Team Members */}
        {mayManage ? <section className="card card-pad">
          <div className="card-header">
            <h2 className="card-title">{t.team.membersList}</h2>
            <span className="chip">{members.length}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {members.map((m) => (
              <div
                key={m.id}
                style={{
                  padding: 14,
                  borderRadius: 12,
                  border: '1px solid var(--border-hairline)',
                  background: 'var(--bg-canvas)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div>
                    <strong style={{ fontSize: 14.5 }}>{m.name}</strong>
                    <div className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {m.email}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className={`status-pill status-${m.status}`}>{t.team[m.status]}</span>
                    <button
                      className="btn btn-danger-soft btn-sm"
                      onClick={() => onDeleteMember(m.id)}
                      aria-label={t.actions.delete}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <span className="chip">{t.team.roles[m.role]}</span>
                  {m.status === 'invited' ? (
                    <button type="button" className="text-link-btn" style={{ fontSize: 12 }} onClick={async () => showLink(m.email, await onRenewInvite(m.id))}>
                      <Link2 size={12} /> {isAr ? 'رابط دعوة جديد' : 'New invitation link'}
                    </button>
                  ) : null}
                  <div style={{ display: 'flex', gap: 4 }}>
                    {(m.assignedPlatforms || []).map((pl) => (
                      <PlatformIcon key={pl} platform={pl} size={14} />
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section> : null}
      </div>

      {invite ? (
        <div className="modal-backdrop" onClick={() => setInvite(null)}>
          <div className="modal-card" role="dialog" aria-labelledby="team-invite-title" onClick={(e) => e.stopPropagation()}>
            <h3 id="team-invite-title" style={{ margin: '0 0 10px' }}>{isAr ? 'رابط الدعوة جاهز' : 'The invitation link is ready'}</h3>
            <p style={{ margin: '0 0 12px', fontSize: 14, lineHeight: 'var(--lh-text)', color: 'var(--text-secondary)' }}>
              {isAr ? (
                <>التطبيق مش بيبعت إيميلات، فانسخ الرابط وابعته بنفسك. الرابط بيشتغل مرة واحدة، لمدة 7 أيام، ولازم الدخول بالبريد <bdi>{invite.email}</bdi>.</>
              ) : (
                <>The app does not send emails, so copy the link and send it yourself. It works once, for 7 days, and only when signed in as {invite.email}.</>
              )}
            </p>
            <input id="team-invite-link" className="input mono" dir="ltr" readOnly value={invite.url} onFocus={(e) => e.target.select()} aria-label={isAr ? 'رابط الدعوة' : 'Invitation link'} />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
              <button type="button" className="btn btn-subtle" onClick={() => setInvite(null)}>{isAr ? 'إغلاق' : 'Close'}</button>
              <button type="button" className="btn btn-primary" onClick={copyLink}>
                <Copy size={14} /> {copied ? (isAr ? 'اتنسخ' : 'Copied') : isAr ? 'نسخ الرابط' : 'Copy link'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {showInvite ? (
        <div className="modal-backdrop" onClick={() => setShowInvite(false)}>
          <form className="modal-card" onSubmit={handleSubmit} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 14px' }}>{t.actions.inviteMember}</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label className="field">
                <span className="field-label">{t.team.name}</span>
                <input
                  className="input"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={100}
                />
              </label>
              <label className="field">
                <span className="field-label">{t.team.email}</span>
                <input
                  className="input"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  maxLength={160}
                />
              </label>
              <label className="field">
                <span className="field-label">{t.team.role}</span>
                <select
                  className="select"
                  value={role}
                  onChange={(e) => setRole(e.target.value as TeamMember['role'])}
                >
                  <option value="admin">{t.team.roles.admin}</option>
                  <option value="editor">{t.team.roles.editor}</option>
                  <option value="approver">{t.team.roles.approver}</option>
                  <option value="analyst">{t.team.roles.analyst}</option>
                </select>
                <span style={{ fontSize: 12.5, lineHeight: 'var(--lh-text)', color: 'var(--text-muted)' }}>
                  {ROLE_HINTS[role][isAr ? 0 : 1]}
                </span>
              </label>
              <div className="field">
                <span className="field-label">{t.composer.selectPlatforms}</span>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {PLATFORM_LIST.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      className={`chip chip-btn ${assigned.includes(pl.id) ? 'selected' : ''}`}
                      onClick={() => toggleAssigned(pl.id)}
                    >
                      <PlatformIcon platform={pl.id} size={13} />
                      <span>{pl.shortLabel}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-subtle" onClick={() => setShowInvite(false)}>
                  {t.actions.cancel}
                </button>
                <button type="submit" className="btn btn-primary">
                  {t.actions.inviteMember}
                </button>
              </div>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
};
