import React from 'react';
import { CalendarClock, MessageSquare } from 'lucide-react';
import type { Language, SocialPost } from '../types/social';
import { hasUpcomingDate } from '../lib/publishing';

/** What the client or approver wrote, and whether a post waiting for approval still needs a date. */
export const ApprovalNote: React.FC<{ post: SocialPost; lang: Language }> = ({ post, lang }) => {
  const needsDate = post.status === 'pending_approval' && !hasUpcomingDate(post);
  if (!post.approvalNote && !needsDate) return null;
  return (
    <div className="approval-note">
      {post.approvalNote ? (
        <div>
          <MessageSquare size={14} /> <span dir="auto">{post.approvalNote}</span>
        </div>
      ) : null}
      {needsDate ? (
        <div className="needs-date">
          <CalendarClock size={14} />{' '}
          {post.scheduledAt
            ? lang === 'ar' ? 'ميعاد النشر عدّى، اختار ميعاد جديد' : 'The publish date has passed. Pick a new one'
            : lang === 'ar' ? 'محتاج ميعاد نشر' : 'Needs a publish date'}
        </div>
      ) : null}
    </div>
  );
};
