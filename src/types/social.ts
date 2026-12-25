export type PlatformId = 'facebook' | 'instagram' | 'tiktok' | 'x' | 'linkedin' | 'youtube' | 'snapchat';

export type Language = 'ar' | 'en';
export type ThemeMode = 'light' | 'dark';

export type NavSection =
  | 'overview'
  | 'composer'
  | 'calendar'
  | 'inbox'
  | 'analytics'
  | 'media'
  | 'channels'
  | 'team'
  | 'businesses'
  | 'admin';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: 'admin' | 'user';
  status: 'active' | 'suspended';
  plan: 'free' | 'pro' | 'agency';
  createdAt: string;
  lastSeenAt: string;
  /** Signed up but has not confirmed the email yet. */
  emailPending?: boolean;
}

export interface AppSettings {
  appName: string;
  announcement: string;
  registrationOpen: boolean;
  maintenanceMode: boolean;
  geminiModel?: string;
  updatedAt?: string;
}

export interface Business {
  id: string;
  ownerId: string;
  name: string;
  industry: string;
  brandColor: string;
  timezone: string;
  website?: string;
  description?: string;
  brandVoice?: string;
  defaultHashtags?: string[];
  publishingPaused?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SocialAccount {
  id: string;
  ownerId: string;
  businessId?: string;
  platform: PlatformId;
  handle: string;
  displayName: string;
  status: 'connected' | 'reconnect_needed' | 'paused';
  followersCount: number;
  engagementRate: number;
  monthlyReach: number;
  autoPublish: boolean;
  webhookUrl?: string;
  oauthConnected?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PostMetrics {
  impressions: number;
  likes: number;
  comments: number;
  shares: number;
  clicks: number;
  syncedAt?: string;
}

export interface PublishResult {
  channel: string;
  platform: PlatformId;
  name?: string;
  ok: boolean;
  code?: string;
  detail?: string;
  warning?: string;
  mode?:
    | 'meta-graph-live'
    | 'x-api-live'
    | 'linkedin-api-live'
    | 'tiktok-api-live'
    | 'youtube-api-live'
    | 'webhook-live';
  externalPostId?: string;
  at?: string;
}

export interface QueueSlot {
  id?: string;
  dayOfWeek: number; // 0=Sun..6=Sat
  timeHhmm: string; // "20:00"
  enabled: boolean;
}

export interface BestTimeSlot {
  dayOfWeek: number;
  hour: number;
  timeHhmm: string;
  score: number;
  nextIso: string;
  source: 'real_data' | 'industry_baseline';
}

export type PostFormat = 'post' | 'carousel' | 'reel' | 'story';

export interface PlatformOverride {
  content?: string;
  firstComment?: string;
}

export interface SocialPost {
  id: string;
  ownerId: string;
  businessId?: string;
  title: string;
  content: string;
  platforms: PlatformId[];
  status: 'draft' | 'pending_approval' | 'scheduled' | 'publishing' | 'published' | 'partial' | 'failed';
  scheduledAt?: string;
  publishedAt?: string;
  mediaUrl?: string;
  mediaUrls?: string[];
  mediaType: 'none' | 'image' | 'video' | 'carousel';
  postFormat?: PostFormat;
  hashtags: string[];
  campaign?: string;
  firstComment?: string;
  approvalNote?: string;
  channelIds?: Partial<Record<PlatformId, string[]>>;
  platformOverrides?: Partial<Record<PlatformId, PlatformOverride>>;
  publishResults?: PublishResult[];
  metrics: PostMetrics;
  createdAt: string;
  updatedAt: string;
}

export type InboxCategory = 'general' | 'inquiry' | 'complaint' | 'lead' | 'praise';

export interface InboxItem {
  id: string;
  ownerId: string;
  businessId?: string;
  channelId?: string;
  platform: PlatformId;
  type: 'comment' | 'dm' | 'mention' | 'review';
  sourceType?: 'manual' | 'webhook' | 'meta_comment' | 'meta_dm';
  category?: InboxCategory;
  assignedTo?: string;
  senderName: string;
  senderHandle: string;
  message: string;
  sentiment: 'positive' | 'neutral' | 'urgent';
  status: 'unread' | 'replied' | 'archived';
  replyText?: string;
  repliedAt?: string;
  /** Missing on replies written before the app could send them: those were only saved. */
  replyStatus?: 'sent' | 'saved' | 'failed';
  canReply?: boolean;
  createdAt: string;
}

export interface ApprovalLink {
  id: string;
  businessId?: string;
  title: string;
  expiresAt: string;
  createdAt: string;
  url?: string;
}

export interface MediaAsset {
  id: string;
  ownerId: string;
  businessId?: string;
  title: string;
  url: string;
  type: 'image' | 'video';
  folder: string;
  aspectRatio: string;
  tags: string[];
  createdAt: string;
}

export interface TeamMember {
  id: string;
  ownerId: string;
  businessId?: string;
  name: string;
  email: string;
  role: 'admin' | 'editor' | 'approver' | 'analyst';
  status: 'active' | 'invited';
  inviteExpiresAt?: string;
  assignedPlatforms: PlatformId[];
  createdAt: string;
}

export type Permission = 'content' | 'publish' | 'channels' | 'owner';

/** The workspace on screen. An empty id is the user's own. */
export interface WorkspaceInfo {
  id: string;
  role: 'owner' | TeamMember['role'];
  permissions: Permission[];
  platforms: PlatformId[] | null;
}

/** A workspace of someone else that the user joined through an invitation. */
export interface Membership {
  id: string;
  role: TeamMember['role'];
  ownerName: string;
  businessName?: string;
}

export interface ActivityLog {
  id: string;
  ownerId: string;
  businessId?: string;
  action: string;
  summary: string;
  platforms: PlatformId[];
  createdAt: string;
}

export interface PlatformMeta {
  id: PlatformId;
  nameEn: string;
  nameAr: string;
  shortLabel: string;
  charLimit: number;
  color: string;
  softBg: string;
  bestTimeAr: string;
  bestTimeEn: string;
}

export const PLATFORMS: Record<PlatformId, PlatformMeta> = {
  facebook: {
    id: 'facebook',
    nameEn: 'Facebook',
    nameAr: 'فيسبوك',
    shortLabel: 'FB',
    charLimit: 63206,
    color: '#1877F2',
    softBg: 'rgba(24, 119, 242, 0.12)',
    bestTimeAr: '1:00 م – 4:00 م',
    bestTimeEn: '1:00 PM – 4:00 PM',
  },
  instagram: {
    id: 'instagram',
    nameEn: 'Instagram',
    nameAr: 'إنستجرام',
    shortLabel: 'IG',
    charLimit: 2200,
    color: '#E1306C',
    softBg: 'rgba(225, 48, 108, 0.12)',
    bestTimeAr: '7:00 م – 10:00 م',
    bestTimeEn: '7:00 PM – 10:00 PM',
  },
  tiktok: {
    id: 'tiktok',
    nameEn: 'TikTok',
    nameAr: 'تيك توك',
    shortLabel: 'TT',
    charLimit: 2200,
    color: '#0F766E',
    softBg: 'rgba(15, 118, 110, 0.12)',
    bestTimeAr: '8:00 م – 11:30 م',
    bestTimeEn: '8:00 PM – 11:30 PM',
  },
  x: {
    id: 'x',
    nameEn: 'X (Twitter)',
    nameAr: 'إكس (تويتر)',
    shortLabel: 'X',
    charLimit: 280,
    color: '#1E293B',
    softBg: 'rgba(30, 41, 59, 0.12)',
    bestTimeAr: '9:00 ص – 12:00 م',
    bestTimeEn: '9:00 AM – 12:00 PM',
  },
  linkedin: {
    id: 'linkedin',
    nameEn: 'LinkedIn',
    nameAr: 'لينكدإن',
    shortLabel: 'IN',
    charLimit: 3000,
    color: '#0A66C2',
    softBg: 'rgba(10, 102, 194, 0.12)',
    bestTimeAr: '10:00 ص – 1:00 م',
    bestTimeEn: '10:00 AM – 1:00 PM',
  },
  youtube: {
    id: 'youtube',
    nameEn: 'YouTube',
    nameAr: 'يوتيوب',
    shortLabel: 'YT',
    charLimit: 5000,
    color: '#DC2626',
    softBg: 'rgba(220, 38, 38, 0.12)',
    bestTimeAr: '6:00 م – 9:00 م',
    bestTimeEn: '6:00 PM – 9:00 PM',
  },
  snapchat: {
    id: 'snapchat',
    nameEn: 'Snapchat',
    nameAr: 'سناب شات',
    shortLabel: 'SC',
    charLimit: 250,
    color: '#CA8A04',
    softBg: 'rgba(234, 179, 8, 0.16)',
    bestTimeAr: '8:00 م – 11:00 م',
    bestTimeEn: '8:00 PM – 11:00 PM',
  },
};

export const PLATFORM_LIST: PlatformMeta[] = Object.values(PLATFORMS);
