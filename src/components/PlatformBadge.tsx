import React from 'react';
import { PLATFORMS, type Language, type PlatformId } from '../types/social';

interface PlatformBadgeProps {
  platform: PlatformId;
  lang: Language;
  compact?: boolean;
}

export const PlatformIcon: React.FC<{ platform: PlatformId; size?: number }> = ({
  platform,
  size = 14,
}) => {
  const color = PLATFORMS[platform].color;
  switch (platform) {
    case 'facebook':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill={color} aria-hidden="true">
          <path d="M13.5 22v-8.2h2.8l.4-3.2h-3.2V8.5c0-.9.3-1.6 1.6-1.6h1.7V4.1c-.3 0-1.3-.1-2.5-.1-2.5 0-4.1 1.5-4.1 4.2v2.4H7.5v3.2h2.7V22h3.3z" />
        </svg>
      );
    case 'instagram':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.1" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="1" fill={color} stroke="none" />
        </svg>
      );
    case 'tiktok':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill={color} aria-hidden="true">
          <path d="M16.6 5.8A4.8 4.8 0 0 1 15 2.5h-3v12.8a2.6 2.6 0 1 1-1.8-2.5V9.7a5.6 5.6 0 1 0 4.8 5.6V8.8a7.8 7.8 0 0 0 4.5 1.4V7.2a4.8 4.8 0 0 1-2.9-1.4z" />
        </svg>
      );
    case 'x':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M18.2 3h3l-6.6 7.5L22.4 21h-6.1l-4.8-6.3L6 21H3l7.1-8.1L2.6 3h6.2l4.3 5.7L18.2 3zm-1.1 16.2h1.7L7.9 4.7H6.1l11 14.5z" />
        </svg>
      );
    case 'linkedin':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill={color} aria-hidden="true">
          <path d="M6.9 8.5V20H3.2V8.5h3.7zM5.1 3a2.1 2.1 0 1 1 0 4.2 2.1 2.1 0 0 1 0-4.2zM20.8 13.4V20h-3.7v-6.1c0-1.5-.5-2.6-1.9-2.6-1 0-1.6.7-1.9 1.4-.1.2-.1.6-.1.9V20H9.5s.1-10.4 0-11.5h3.7v1.6c.5-.8 1.4-1.9 3.4-1.9 2.5 0 4.2 1.6 4.2 5.2z" />
        </svg>
      );
    case 'youtube':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill={color} aria-hidden="true">
          <path d="M22.5 7.2a2.9 2.9 0 0 0-2-2C18.7 4.7 12 4.7 12 4.7s-6.7 0-8.5.5a2.9 2.9 0 0 0-2 2C1 9 1 12 1 12s0 3 .5 4.8a2.9 2.9 0 0 0 2 2c1.8.5 8.5.5 8.5.5s6.7 0 8.5-.5a2.9 2.9 0 0 0 2-2c.5-1.8.5-4.8.5-4.8s0-3-.5-4.8zM9.8 15.1V8.9l5.7 3.1-5.7 3.1z" />
        </svg>
      );
    case 'snapchat':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill={color} aria-hidden="true">
          <path d="M12.2 2c-3.1 0-5.4 2.1-5.6 5.2-.1 1 .1 2.2.2 2.9-.4.2-.8.1-1.3 0-.5-.1-1 .2-1.1.7-.1.5.2.9.8 1.2.6.2 1.2.4 1.3.7.1.3-.4 1.4-1.6 2.5-.9.8-1.9 1.3-2.6 1.5-.4.1-.6.5-.5.9.1.5.7.9 2.2 1.1.2.1.3.6.4 1 .1.4.4.6.8.6.4 0 .9-.2 1.6-.2.9 0 1.6.4 2.5 1 .8.5 1.7.9 2.9.9s2.1-.4 2.9-.9c.9-.6 1.6-1 2.5-1 .7 0 1.2.2 1.6.2.4 0 .7-.2.8-.6.1-.4.2-.9.4-1 1.5-.2 2.1-.6 2.2-1.1.1-.4-.1-.8-.5-.9-.7-.2-1.7-.7-2.6-1.5-1.2-1.1-1.7-2.2-1.6-2.5.1-.3.7-.5 1.3-.7.6-.3.9-.7.8-1.2-.1-.5-.6-.8-1.1-.7-.5.1-.9.2-1.3 0 .1-.7.3-1.9.2-2.9C17.6 4.1 15.3 2 12.2 2z" />
        </svg>
      );
  }
};

export const PlatformBadge: React.FC<PlatformBadgeProps> = ({
  platform,
  lang,
  compact = false,
}) => {
  const meta = PLATFORMS[platform];
  const color =
    platform === 'x'
      ? 'var(--text-primary)'
      : platform === 'tiktok'
        ? 'var(--emerald)'
        : meta.color;
  const background =
    platform === 'x'
      ? 'var(--bg-subtle)'
      : platform === 'tiktok'
        ? 'var(--emerald-soft)'
        : meta.softBg;

  return (
    <span
      className="chip"
      style={{
        background,
        borderColor: platform === 'x' ? 'var(--border-hairline)' : 'transparent',
        color,
        padding: compact ? '3px 7px' : '4px 10px',
      }}
    >
      <PlatformIcon platform={platform} size={compact ? 12 : 14} />
      <span>{compact ? meta.shortLabel : lang === 'ar' ? meta.nameAr : meta.nameEn}</span>
    </span>
  );
};
