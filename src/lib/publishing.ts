import { ApiError } from './api';
import type { Language, PlatformId, PublishResult, SocialAccount, SocialPost } from '../types/social';
import { PLATFORMS } from '../types/social';

/** Platforms the server posts to directly via OAuth APIs. Snapchat publishes via webhook. */
export const DIRECT_PUBLISH_PLATFORMS: PlatformId[] = ['facebook', 'instagram', 'x', 'linkedin', 'tiktok', 'youtube'];

export interface PublishResponse {
  ok: boolean;
  status: SocialPost['status'];
  results: PublishResult[];
}

export const canPublish = (post: SocialPost) => ['draft', 'scheduled', 'failed', 'partial'].includes(post.status);
/** True for a date that has not passed. */
export const isUpcoming = (date?: string) => Boolean(date) && new Date(date as string).getTime() > Date.now();
export const hasUpcomingDate = (post: SocialPost) => isUpcoming(post.scheduledAt);
export const canEdit = (post: SocialPost) => post.status !== 'published' && post.status !== 'publishing';

/** True when the channel has a working way to publish. */
export const canDeliver = (acc: SocialAccount) =>
  acc.status === 'connected' &&
  Boolean(acc.webhookUrl || (acc.oauthConnected && DIRECT_PUBLISH_PLATFORMS.includes(acc.platform)));

/** The text that is actually published: caption plus hashtags. Must match the server. */
export const buildCaption = (content: string, hashtags: string[]) =>
  [content.trim(), hashtags.join(' ')].filter(Boolean).join('\n\n');

export const parseHashtags = (text: string) =>
  text
    .split(/[\s,]+/)
    .filter(Boolean)
    .slice(0, 30)
    .map((h) => (h.startsWith('#') ? h : `#${h}`));

const RESULT_TEXT: Record<string, [string, string]> = {
  no_channel: ['مفيش قناة مربوطة للمنصة دي', 'No channel is linked for this platform'],
  no_active_channel: ['مفيش قناة شغالة للمنصة دي', 'No active channel for this platform'],
  choose_channel: ['فيه أكتر من قناة، اختار القناة من تعديل المنشور', 'Several channels are linked. Edit the post and choose one'],
  channel_missing: ['القناة المختارة اتحذفت، اختار قناة تانية', 'The chosen channel was removed. Choose another one'],
  channel_paused: ['القناة متوقفة مؤقتاً', 'The channel is paused'],
  auto_publish_off: ['النشر التلقائي مقفول للقناة دي', 'Auto-publish is off for this channel'],
  reconnect_needed: ['القناة محتاجة إعادة ربط', 'The channel must be connected again'],
  not_linked: ['القناة مش مربوطة بحساب حقيقي ولا Webhook', 'The channel has no linked account or webhook'],
  webhook_required: ['المنصة دي بتنشر عن طريق Webhook، ضيف الرابط في إعدادات القناة', 'This platform publishes through a webhook. Add its URL to the channel'],
  webhook_failed: ['رابط الـ Webhook رفض الطلب أو مش شغال', 'The webhook refused the request or is not reachable'],
  too_long: ['النص مع الهاشتاجات أطول من المسموح', 'Text plus hashtags is over the limit'],
  media_required: ['إنستجرام محتاج صورة أو فيديو', 'Instagram needs an image or a video'],
  video_required: ['المنصة دي بتحتاج رابط فيديو عام (MP4/MOV)', 'This platform requires a public video URL'],
  media_not_public: ['رابط الصورة أو الفيديو لازم يكون HTTPS ومتاح للكل', 'The media link must be a public HTTPS address'],
  media_rejected: ['المنصة رفضت الصورة أو الفيديو', 'The platform rejected the media'],
  media_timeout: ['المنصة اتأخرت في تجهيز الفيديو، جرّب تاني', 'The platform took too long to process the media. Try again'],
  platform_unreachable: ['تعذر الوصول للمنصة، جرّب تاني', 'Could not reach the platform. Try again'],
  platform_error: ['المنصة رفضت النشر', 'The platform rejected the post'],
  no_confirmation: ['ما وصلش تأكيد، راجع القناة قبل ما تعيد النشر', 'No confirmation received. Check the channel before retrying'],
  interrupted: ['النشر اتقطع، راجع القناة قبل ما تعيد النشر', 'Publishing was interrupted. Check the channel before retrying'],
  first_comment_failed: ['اتنشر، لكن التعليق الأول ما اتضافش', 'Published, but the first comment was not added'],
};

export function describeResult(result: PublishResult, lang: Language): string {
  const i = lang === 'ar' ? 0 : 1;
  const code = result.ok ? result.warning : result.code || 'internal_error';
  if (!code) {
    return result.mode === 'webhook-live'
      ? ['اتسلّم للـ Webhook', 'Delivered to the webhook'][i]
      : ['تم النشر', 'Published'][i];
  }
  const text = RESULT_TEXT[code]?.[i] || ['حصل خطأ أثناء النشر', 'Publishing failed'][i];
  return result.detail ? `${text} (${result.detail})` : text;
}

/** The previous attempt may have reached the channel, so publishing again could duplicate the post. */
export const mayDuplicate = (post: SocialPost) =>
  (post.publishResults || []).some((r) => !r.ok && (r.code === 'no_confirmation' || r.code === 'interrupted'));

export function summarizePublish(res: PublishResponse, lang: Language): string {
  const ar = lang === 'ar';
  if (res.status === 'publishing') {
    return ar ? 'النشر لسه شغال، الحالة هتتحدث لوحدها' : 'Still publishing. The status will update on its own';
  }
  const problem = res.results.find((r) => !r.ok) || res.results.find((r) => r.warning);
  const reason = problem ? `${PLATFORMS[problem.platform].shortLabel}: ${describeResult(problem, lang)}` : '';
  if (res.status === 'published') return reason || (ar ? 'تم نشر المنشور بنجاح!' : 'Post published!');
  if (res.status === 'partial') return `${ar ? 'اتنشر على جزء من القنوات' : 'Published to some channels'}. ${reason}`;
  return `${ar ? 'المنشور ما اتنشرش' : 'The post was not published'}. ${reason}`;
}

const ERROR_TEXT: Record<string, string> = {
  'auth/too-many-requests': 'محاولات كتير. استنى شوية وجرّب تاني',
  'admin/no-reset': 'رابط كلمة المرور مش متاح لحسابات الأدمن',
  'workspace/forbidden': 'صلاحيتك في الفريق مش بتسمح بكده',
  'workspace/needs-approver': 'صلاحيتك بتسمح تجهز المنشور وتبعته للموافقة بس',
  'workspace/platform': 'المنصة دي مش من المنصات المخصصة ليك',
  'workspace/denied': 'مبقاش ليك صلاحية على مساحة العمل دي',
  'invite/invalid': 'الدعوة مش صالحة أو انتهت. اطلب رابط جديد',
  'invite/other-email': 'الدعوة دي لبريد تاني. ادخل بالبريد اللي اتبعتله الدعوة',
  'invite/own': 'دي مساحة العمل بتاعتك أصلاً',
  'analytics/too-soon': 'الأرقام لسه متحدثة. جرّب كمان كام دقيقة',
  maintenance: 'التطبيق في صيانة دلوقتي. جرّب تاني بعد شوية',
  'post/needs-approval': 'المنشور لازم يتوافق عليه قبل النشر',
  'post/publishing': 'المنشور بيتنشر دلوقتي',
  'post/needs-date': 'المنشور محتاج ميعاد نشر الأول',
  'post/published': 'المنشور اتنشر قبل كده',
  'post/locked': 'المنشور اتنشر أو بيتنشر دلوقتي، مينفعش يتعدل',
};

/** Arabic for server messages that carry no code. */
const MESSAGE_TEXT: Record<string, string> = {
  'Invalid or expired session token': 'انتهت الجلسة. سجّل دخولك تاني',
  'Authentication required': 'سجّل دخولك الأول',
  'Account is suspended': 'الحساب ده موقوف من الإدارة',
  'Admin access required': 'الصفحة دي للأدمن بس',
  'Account not found': 'الحساب مش موجود',
  'Business not found': 'البيزنس مش موجود',
  'Channel not found': 'القناة مش موجودة',
  'Message not found': 'الرسالة مش موجودة',
  'Post not found': 'المنشور مش موجود',
  'No pending invitation for this member': 'مفيش دعوة مستنية للعضو ده',
  'A name and a valid email are required': 'اكتب الاسم وبريد إلكتروني صحيح',
  'Name and industry are required': 'اكتب اسم البيزنس ومجاله',
  'Select at least one platform': 'اختار منصة واحدة على الأقل',
  'Webhook URL must be a public HTTPS address': 'رابط الـ Webhook لازم يبدأ بـ https ويكون متاح للكل',
  'Unsupported image format': 'نوع الصورة مش مدعوم. استخدم JPG أو PNG أو WebP أو GIF',
  'Image exceeds 6MB limit': 'الصورة أكبر من المسموح',
  'Upload failed': 'رفع الصورة فشل. جرّب تاني',
  'Unsupported platform': 'المنصة دي مش مدعومة',
  'Database unavailable': 'قاعدة البيانات مش متاحة دلوقتي. جرّب تاني بعد شوية',
};

/** What to tell the user when a request fails. */
export function publishErrorText(err: unknown, lang: Language, fallback: string): string {
  const ar = lang === 'ar';
  // fetch() throws a TypeError when the server cannot be reached
  if (err instanceof TypeError) return ar ? 'مش قادرين نوصل للسيرفر. اتأكد من الإنترنت وجرّب تاني' : 'Could not reach the server. Check your connection and try again';
  if (!(err instanceof Error)) return fallback;
  if (!ar) return err.message || fallback;
  return (err instanceof ApiError && err.code && ERROR_TEXT[err.code]) || MESSAGE_TEXT[err.message] || err.message || fallback;
}

export type AiReason = 'not-configured' | 'failed';

/** Told next to ready-made text, so nobody takes it for an AI answer. */
export function templateNotice(reason: AiReason | undefined, lang: Language): string {
  const ar = lang === 'ar';
  if (reason === 'failed') {
    return ar ? 'ده نص جاهز مش من الذكاء الاصطناعي، لأن الخدمة ما ردتش. جرّب تاني بعد شوية.' : 'This is ready-made text, not AI: the service did not answer. Try again later.';
  }
  return ar ? 'ده نص جاهز مش من الذكاء الاصطناعي، لأن الخدمة لسه مش متفعّلة في التطبيق.' : 'This is ready-made text, not AI: the AI service is not enabled in this app yet.';
}
