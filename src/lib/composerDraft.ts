import type { PlatformId, PlatformOverride, PostFormat, SocialPost } from '../types/social';

const DRAFT_KEY = 'novel_social_composer_draft';

/** What is typed in the composer and not saved yet. Survives switching sections and signing in. */
export interface ComposerDraft {
  title: string;
  content: string;
  hashtagsText: string;
  campaign: string;
  firstComment: string;
  mediaUrl: string;
  mediaUrls?: string[];
  mediaType: SocialPost['mediaType'];
  postFormat?: PostFormat;
  scheduleInput: string;
  selectedPlatforms: PlatformId[];
  chosenChannels: NonNullable<SocialPost['channelIds']>;
  platformOverrides?: Partial<Record<PlatformId, PlatformOverride>>;
}

export function loadComposerDraft(): Partial<ComposerDraft> {
  try {
    const draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || '{}') as Partial<ComposerDraft>;
    if (draft.scheduleInput && new Date(draft.scheduleInput).getTime() < Date.now()) delete draft.scheduleInput;
    return draft;
  } catch {
    return {};
  }
}

export function storeComposerDraft(draft: ComposerDraft): void {
  const hasContent = [draft.title, draft.content, draft.campaign, draft.firstComment, draft.mediaUrl].some((v) => v.trim());
  try {
    if (hasContent) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore storage restrictions
  }
}

export function clearComposerDraft(): void {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore storage restrictions
  }
}
