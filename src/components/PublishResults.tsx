import React from 'react';
import { describeResult } from '../lib/publishing';
import type { Language, SocialPost } from '../types/social';
import { PlatformIcon } from './PlatformBadge';

/** What happened on each channel the last time the post was published. */
export const PublishResults: React.FC<{ post: SocialPost; lang: Language }> = ({ post, lang }) => {
  if (!post.publishResults?.length) return null;
  return (
    <ul className="publish-results">
      {post.publishResults.map((r) => (
        <li key={r.channel} className={r.ok ? (r.warning ? 'warn' : 'ok') : 'bad'}>
          <PlatformIcon platform={r.platform} size={12} />
          <span>
            {r.name ? (
              <>
                <bdi>{r.name}</bdi>:{' '}
              </>
            ) : null}
            {describeResult(r, lang)}
          </span>
        </li>
      ))}
    </ul>
  );
};
