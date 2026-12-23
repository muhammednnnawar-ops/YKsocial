import React, { useState } from 'react';
import { CheckCircle2, RotateCcw, Trash2, UserPlus } from 'lucide-react';
import type { TranslationBundle } from '../i18n/translations';
import {
  PLATFORM_LIST,
  type Language,
  type PlatformId,
  type SocialPost,
  type TeamMember,
} from '../types/social';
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
  }) => Promise<void>;
  onDeleteMember: (id: string) => Promise<void>;
  onApprovePost: (post: SocialPost) => Promise<void>;
  onRejectPost: (post: SocialPost) => Promise<void>;
}

export const TeamView: React.FC<TeamViewProps> = ({
  t,
  lang,
  members,
  posts,
  onInviteMember,
  onDeleteMember,
  onApprovePost,
  onRejectPost,
}) => {
  const [showInvite, setShowInvite] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<TeamMember['role']>('editor');
  const [assigned, setAssigned] = useState<PlatformId[]>(['instagram', 'facebook']);

  const pendingPosts = posts.filter((p) => p.status === 'pending_approval');

  const toggleAssigned = (pid: PlatformId) => {
    setAssigned((prev) =>
      prev.includes(pid) ? prev.filter((p) => p !== pid) : [...prev, pid]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;
    await onInviteMember({
      name: name.trim().slice(0, 100),
      email: email.trim().slice(0, 160),
      role,
      assignedPlatforms: assigned.length ? assigned : ['instagram'],
    });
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
        <button id="team-invite-btn" className="btn btn-primary" onClick={() => setShowInvite(true)}>
          <UserPlus size={15} /> {t.actions.inviteMember}
        </button>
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
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                    {post.content}
                  </p>
                  <div style={{ display: 'flex', gap: 8 }}>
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
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Team Members */}
        <section className="card card-pad">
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
                  <div style={{ display: 'flex', gap: 4 }}>
                    {(m.assignedPlatforms || []).map((pl) => (
                      <PlatformIcon key={pl} platform={pl} size={14} />
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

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
