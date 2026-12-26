import React from 'react';
import { MARK_BUBBLE, MARK_DOT, MARK_VIEWBOX, MARK_WING } from './brandPaths';

/** The symbol. Takes the text colour, and the dot is always the brand gold. */
export const LogoMark: React.FC<{ size?: number; className?: string }> = ({ size = 34, className = '' }) => (
  <svg className={`logo-mark ${className}`} height={size} viewBox={MARK_VIEWBOX} aria-hidden="true">
    <path className="logo-bubble" d={MARK_BUBBLE} />
    <path className="logo-wing" d={MARK_WING} />
    <circle className="logo-dot" {...MARK_DOT} />
  </svg>
);

export const Logo: React.FC<{ size?: number; tagline?: string }> = ({ size = 34, tagline }) => (
  <div className="logo">
    <LogoMark size={size} />
    <div>
      <div className="brand-title">Novel Social</div>
      {tagline ? <div className="brand-sub">{tagline}</div> : null}
    </div>
  </div>
);

/** Shown while the saved sign-in is being checked. */
export const Splash: React.FC<{ label: string }> = ({ label }) => (
  <div className="splash" role="status" aria-label={label}>
    <LogoMark size={92} />
  </div>
);
