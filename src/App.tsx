import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  BarChart3,
  Building2,
  CalendarDays,
  ExternalLink,
  FolderKanban,
  Globe,
  Inbox,
  LayoutDashboard,
  Link2,
  LogIn,
  LogOut,
  Menu,
  Moon,
  PenSquare,
  Shield,
  Sparkles,
  Sun,
  Users2,
  X,
} from 'lucide-react';
import { AdminView } from './components/AdminView';
import { AnalyticsView } from './components/AnalyticsView';
import { AuthModal, type AuthMode } from './components/AuthModal';
import { BusinessesView } from './components/BusinessesView';
import { CalendarView } from './components/CalendarView';
import { ChannelsView, type PlatformIntegrationStatus } from './components/ChannelsView';
import { ComposerView } from './components/ComposerView';
import { InboxView } from './components/InboxView';
import { LandingPage } from './components/LandingPage';
import { MediaLibraryView } from './components/MediaLibraryView';
import { OverviewView } from './components/OverviewView';
import { TeamView } from './components/TeamView';
import { TRANSLATIONS } from './i18n/translations';
import {
  getApiBaseUrl,
  getRuntimePlatform,
  registerAndroidBackHandler,
  syncNativeStatusBar,
  triggerHaptic,
} from './lib/capacitorBridge';
import {
  PREVIEW_ACCOUNTS,
  PREVIEW_BUSINESSES,
  PREVIEW_INBOX,
  PREVIEW_LOGS,
  PREVIEW_MEDIA,
  PREVIEW_POSTS,
  PREVIEW_TEAM,
} from './lib/demoData';
import {
  auth,
  db,
  getAuthHeaders,
  getStandaloneBrowserUrl,
  handleFirestoreError,
  isEmbeddedPreview,
  OperationType,
  signOutUser,
} from './lib/firebase';
import type {
  ActivityLog,
  Business,
  InboxItem,
  Language,
  MediaAsset,
  NavSection,
  PlatformId,
  SocialAccount,
  SocialPost,
  TeamMember,
  ThemeMode,
} from './types/social';

interface ToastItem {
  id: number;
  text: string;
}

export const App: React.FC = () => {
  const [lang, setLang] = useState<Language>('ar');
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [section, setSection] = useState<NavSection>('overview');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [needsExternalSignIn, setNeedsExternalSignIn] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthMode | null>(null);
  const [previewMode, setPreviewMode] = useState(false);
  const [globalAnnouncement, setGlobalAnnouncement] = useState('');

  // Live Firestore collections (only populated while authenticated)
  const [liveBusinesses, setLiveBusinesses] = useState<Business[]>([]);
  const [liveAccounts, setLiveAccounts] = useState<SocialAccount[]>([]);
  const [livePosts, setLivePosts] = useState<SocialPost[]>([]);
  const [liveInbox, setLiveInbox] = useState<InboxItem[]>([]);
  const [liveMedia, setLiveMedia] = useState<MediaAsset[]>([]);
  const [liveTeam, setLiveTeam] = useState<TeamMember[]>([]);
  const [liveLogs, setLiveLogs] = useState<ActivityLog[]>([]);
  const [integrations, setIntegrations] = useState<PlatformIntegrationStatus[]>([]);

  const [selectedBusinessId, setSelectedBusinessId] = useState<string>('');
  const [seeding, setSeeding] = useState(false);
  const [publishingId, setPublishingId] = useState<string | null>(null);

  const [composerMediaUrl, setComposerMediaUrl] = useState<string | undefined>();
  const [composerDate, setComposerDate] = useState<string | undefined>();
  const [editingPost, setEditingPost] = useState<SocialPost | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const t = TRANSLATIONS[lang];
  const runtime = getRuntimePlatform();

  const pushToast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-2), { id, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3800);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    syncNativeStatusBar(theme);
  }, [theme]);

  useEffect(() => {
    return registerAndroidBackHandler(() => {
      if (mobileDrawerOpen) {
        setMobileDrawerOpen(false);
        return true;
      }
      if (section !== 'overview') {
        setSection('overview');
        return true;
      }
      return false;
    });
  }, [mobileDrawerOpen, section]);

  // Scoped real-time Firestore listeners (zero unauthenticated reads)
  useEffect(() => {
    let unsubs: Unsubscribe[] = [];
    const clearListeners = () => {
      unsubs.forEach((u) => u());
      unsubs = [];
    };

    const unsubAuth = onAuthStateChanged(auth, (nextUser) => {
      clearListeners();
      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        setLiveBusinesses([]);
        setLiveAccounts([]);
        setLivePosts([]);
        setLiveInbox([]);
        setLiveMedia([]);
        setLiveTeam([]);
        setLiveLogs([]);
        setIntegrations([]);
        return;
      }

      setNeedsExternalSignIn(false);
      const uid = nextUser.uid;
      const nowIso = new Date().toISOString();
      const userIsAdmin = (nextUser.email || '').toLowerCase() === 'muhammednnnawar@gmail.com';

      // Upsert user profile for Super Admin directory
      const userRef = doc(db, 'users', uid);
      getDoc(userRef)
        .then((snap) => {
          if (snap.exists()) {
            return updateDoc(userRef, {
              email: nextUser.email || '',
              displayName: nextUser.displayName || nextUser.email || 'User',
              lastSeenAt: nowIso,
            });
          }
          return setDoc(userRef, {
            email: nextUser.email || '',
            displayName: nextUser.displayName || nextUser.email || 'User',
            role: userIsAdmin ? 'admin' : 'user',
            status: 'active',
            plan: 'free',
            createdAt: nowIso,
            lastSeenAt: nowIso,
          });
        })
        .catch(() => {});

      unsubs.push(
        onSnapshot(
          doc(db, 'appSettings', 'global'),
          (snap) => {
            if (snap.exists()) {
              const data = snap.data() as { announcement?: string };
              setGlobalAnnouncement(data.announcement || '');
            } else {
              setGlobalAnnouncement('');
            }
          },
          () => {}
        )
      );

      // Load server integration status
      getAuthHeaders()
        .then((headers) => fetch(`${getApiBaseUrl()}/api/integrations/status`, { headers }))
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.platforms) setIntegrations(data.platforms);
        })
        .catch(() => {});

      unsubs.push(
        onSnapshot(
          query(collection(db, 'businesses'), where('ownerId', '==', uid)),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Business, 'id'>) }))
              .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
            setLiveBusinesses(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'businesses')
        ),
        onSnapshot(
          query(collection(db, 'socialAccounts'), where('ownerId', '==', uid)),
          (snap) => {
            setLiveAccounts(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialAccount, 'id'>) }))
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'socialAccounts')
        ),
        onSnapshot(
          query(collection(db, 'posts'), where('ownerId', '==', uid)),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) }))
              .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
            setLivePosts(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'posts')
        ),
        onSnapshot(
          query(collection(db, 'inboxItems'), where('ownerId', '==', uid)),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<InboxItem, 'id'>) }))
              .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
            setLiveInbox(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'inboxItems')
        ),
        onSnapshot(
          query(collection(db, 'mediaAssets'), where('ownerId', '==', uid)),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<MediaAsset, 'id'>) }))
              .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
            setLiveMedia(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'mediaAssets')
        ),
        onSnapshot(
          query(collection(db, 'teamMembers'), where('ownerId', '==', uid)),
          (snap) => {
            setLiveTeam(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TeamMember, 'id'>) }))
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'teamMembers')
        ),
        onSnapshot(
          query(collection(db, 'activityLogs'), where('ownerId', '==', uid)),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityLog, 'id'>) }))
              .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
            setLiveLogs(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'activityLogs')
        )
      );
    });

    return () => {
      clearListeners();
      unsubAuth();
    };
  }, []);

  // Multi-Business resolution & filtering
  const allBusinesses = user ? liveBusinesses : PREVIEW_BUSINESSES;
  const allAccounts = user ? liveAccounts : PREVIEW_ACCOUNTS;
  const allPosts = user ? livePosts : PREVIEW_POSTS;
  const allInbox = user ? liveInbox : PREVIEW_INBOX;
  const allMedia = user ? liveMedia : PREVIEW_MEDIA;
  const allTeam = user ? liveTeam : PREVIEW_TEAM;
  const allLogs = user ? liveLogs : PREVIEW_LOGS;

  const activeBusiness = useMemo(() => {
    if (!allBusinesses.length) return null;
    return allBusinesses.find((b) => b.id === selectedBusinessId) || allBusinesses[0];
  }, [allBusinesses, selectedBusinessId]);

  const activeBusinessId = activeBusiness?.id || '';
  const isFirstBusiness = Boolean(allBusinesses[0] && allBusinesses[0].id === activeBusinessId);

  const belongsToActive = useCallback(
    (item: { businessId?: string }) => {
      if (!activeBusinessId) return true;
      if (item.businessId) return item.businessId === activeBusinessId;
      return isFirstBusiness;
    },
    [activeBusinessId, isFirstBusiness]
  );

  const accounts = useMemo(() => allAccounts.filter(belongsToActive), [allAccounts, belongsToActive]);
  const posts = useMemo(() => allPosts.filter(belongsToActive), [allPosts, belongsToActive]);
  const inbox = useMemo(() => allInbox.filter(belongsToActive), [allInbox, belongsToActive]);
  const mediaAssets = useMemo(() => allMedia.filter(belongsToActive), [allMedia, belongsToActive]);
  const teamMembers = useMemo(() => allTeam.filter(belongsToActive), [allTeam, belongsToActive]);
  const activityLogs = useMemo(() => allLogs.filter(belongsToActive), [allLogs, belongsToActive]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const oauthStatus = params.get('oauth');
    const oauthPlatform = params.get('platform');
    if (oauthStatus) {
      setSection('channels');
      if (oauthStatus === 'success') {
        pushToast(
          lang === 'ar'
            ? `تم ربط قناة ${oauthPlatform || ''} بنجاح عبر OAuth 2.0!`
            : `Connected ${oauthPlatform || 'channel'} via OAuth 2.0!`
        );
      } else {
        pushToast(
          lang === 'ar'
            ? `تعذر إتمام ربط ${oauthPlatform || ''}. تأكد من إعدادات OAuth.`
            : `OAuth connection failed for ${oauthPlatform || 'platform'}.`
        );
      }
      params.delete('oauth');
      params.delete('platform');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, [lang, pushToast]);

  const ensureSignedIn = useCallback(async (): Promise<User | null> => {
    if (auth.currentUser) return auth.currentUser;
    setAuthModalMode('signin');
    return null;
  }, []);

  const handleLoadStarter = async () => {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return;
    setSeeding(true);
    try {
      let seededViaServer = false;
      try {
        const headers = await getAuthHeaders();
        const resp = await fetch(`${getApiBaseUrl()}/api/seed`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ force: false }),
        });
        if (resp.ok) seededViaServer = true;
      } catch {
        // Fallback to direct Firestore client seeding below
      }

      if (!seededViaServer) {
        const now = new Date().toISOString();
        const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
        const uid = activeUser.uid;

        const biz1 = await addDoc(collection(db, 'businesses'), {
          ownerId: uid,
          name: 'YK Tech Studio',
          industry: lang === 'ar' ? 'التقنية والبرمجيات' : 'Technology & SaaS',
          brandColor: '#D94E2A',
          timezone: 'Africa/Cairo',
          website: 'https://social.novelallin.com',
          description:
            lang === 'ar'
              ? 'البراند الرئيسي لإدارة الحملات الرقمية والمنتجات التقنية.'
              : 'Primary digital brand for product launches and social campaigns.',
          createdAt: now,
          updatedAt: now,
        });

        const biz2 = await addDoc(collection(db, 'businesses'), {
          ownerId: uid,
          name: lang === 'ar' ? 'نوار كافيه ومخبز' : 'Nawar Coffee & Roastery',
          industry: lang === 'ar' ? 'مطاعم وكافيهات' : 'Food & Beverage',
          brandColor: '#0F766E',
          timezone: 'Africa/Cairo',
          website: 'https://novelallin.com',
          description:
            lang === 'ar'
              ? 'براند متخصص في القهوة المختصة والعروض اليومية.'
              : 'Specialty coffee brand with daily stories and reels.',
          createdAt: now,
          updatedAt: now,
        });

        const starterChannels: Array<{
          businessId: string;
          platform: PlatformId;
          handle: string;
          displayName: string;
          followersCount: number;
          engagementRate: number;
          monthlyReach: number;
        }> = [
          { businessId: biz1.id, platform: 'facebook', handle: '@yktechstudio', displayName: 'YK Tech Studio Page', followersCount: 42500, engagementRate: 4.8, monthlyReach: 165000 },
          { businessId: biz1.id, platform: 'instagram', handle: '@yk.tech', displayName: 'YK Tech Official', followersCount: 68200, engagementRate: 6.1, monthlyReach: 290000 },
          { businessId: biz1.id, platform: 'tiktok', handle: '@yktech', displayName: 'YK Tech Reels', followersCount: 94000, engagementRate: 8.4, monthlyReach: 510000 },
          { businessId: biz1.id, platform: 'x', handle: '@yk_tech', displayName: 'YK Tech Updates', followersCount: 18400, engagementRate: 3.2, monthlyReach: 72000 },
          { businessId: biz1.id, platform: 'linkedin', handle: 'yk-tech-studio', displayName: 'YK Tech Studio', followersCount: 12900, engagementRate: 5.0, monthlyReach: 54000 },
          { businessId: biz1.id, platform: 'youtube', handle: '@yktechchannel', displayName: 'YK Tech TV', followersCount: 31000, engagementRate: 6.7, monthlyReach: 188000 },
          { businessId: biz2.id, platform: 'instagram', handle: '@nawar.coffee', displayName: 'Nawar Coffee', followersCount: 28600, engagementRate: 7.3, monthlyReach: 145000 },
          { businessId: biz2.id, platform: 'facebook', handle: '@nawarcoffee', displayName: 'Nawar Roastery', followersCount: 19200, engagementRate: 4.5, monthlyReach: 88000 },
        ];

        for (const ch of starterChannels) {
          await addDoc(collection(db, 'socialAccounts'), {
            ownerId: uid,
            ...ch,
            status: 'connected',
            autoPublish: true,
            oauthConnected: false,
            createdAt: now,
            updatedAt: now,
          });
        }

        await addDoc(collection(db, 'posts'), {
          ownerId: uid,
          businessId: biz1.id,
          title: lang === 'ar' ? 'إطلاق الحملة الجديدة على كل المنصات' : 'Multi-Platform Product Launch',
          content:
            lang === 'ar'
              ? 'جاهزون لإطلاق النسخة الجديدة من خدماتنا! شاركونا رأيكم في التعليقات.'
              : 'Excited to unveil our new release across all social channels! Tell us what you think.',
          platforms: ['facebook', 'instagram', 'tiktok'],
          status: 'scheduled',
          scheduledAt: tomorrow,
          mediaType: 'none',
          hashtags: ['#NovelSocial', '#Marketing', '#Launch'],
          campaign: 'Q4 Launch',
          metrics: { impressions: 0, likes: 0, comments: 0, shares: 0, clicks: 0 },
          createdAt: now,
          updatedAt: now,
        });

        await addDoc(collection(db, 'inboxItems'), {
          ownerId: uid,
          businessId: biz1.id,
          platform: 'instagram',
          type: 'comment',
          senderName: lang === 'ar' ? 'سارة أحمد' : 'Sara Ahmed',
          senderHandle: '@sara.a',
          message:
            lang === 'ar'
              ? 'هل الباقات متاحة للشركات الصغيرة؟ وممكن تفاصيل الاشتراك؟'
              : 'Are plans available for small businesses? Could you share pricing details?',
          sentiment: 'positive',
          status: 'unread',
          createdAt: now,
        });

        setSelectedBusinessId(biz1.id);
      }

      triggerHaptic(false);
      pushToast(lang === 'ar' ? 'تمت تهيئة 2 بيزنس بجميع القنوات بنجاح!' : 'Starter businesses synced!');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Error');
    } finally {
      setSeeding(false);
    }
  };

  const handleCreateBusiness = async (payload: {
    name: string;
    industry: string;
    brandColor: string;
    timezone: string;
    website?: string;
    description?: string;
  }) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return;
    const now = new Date().toISOString();
    try {
      let cleanWebsite = (payload.website || '').trim().slice(0, 250);
      if (cleanWebsite && !/^https?:\/\//i.test(cleanWebsite)) {
        cleanWebsite = `https://${cleanWebsite}`;
      }
      const docData: Record<string, unknown> = {
        ownerId: activeUser.uid,
        name: payload.name.trim().slice(0, 100),
        industry: payload.industry.trim().slice(0, 60),
        brandColor: payload.brandColor,
        timezone: payload.timezone.trim().slice(0, 60) || 'Africa/Cairo',
        createdAt: now,
        updatedAt: now,
      };
      if (cleanWebsite) docData.website = cleanWebsite;
      if (payload.description?.trim()) docData.description = payload.description.trim().slice(0, 400);
      const created = await addDoc(collection(db, 'businesses'), docData);
      setSelectedBusinessId(created.id);
      triggerHaptic(false);
      pushToast(
        lang === 'ar'
          ? `تم إنشاء البيزنس "${payload.name}" والتبديل إليه`
          : `Created & switched to "${payload.name}"`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      pushToast(
        lang === 'ar'
          ? `تعذر حفظ البيزنس: ${msg}`
          : `Could not create business: ${msg}`
      );
      throw err;
    }
  };

  const handleDeleteBusiness = async (id: string) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser || id.startsWith('preview-')) return;
    try {
      await deleteDoc(doc(db, 'businesses', id));
      if (selectedBusinessId === id) setSelectedBusinessId('');
      pushToast(lang === 'ar' ? 'تم حذف البيزنس' : 'Business removed');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `businesses/${id}`);
    }
  };

  const handleSavePost = async (
    payload: {
      id?: string;
      title: string;
      content: string;
      platforms: PlatformId[];
      status: SocialPost['status'];
      scheduledAt?: string;
      mediaUrl?: string;
      mediaType: SocialPost['mediaType'];
      hashtags: string[];
      campaign?: string;
      firstComment?: string;
    },
    publishImmediately: boolean
  ) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return;

    const now = new Date().toISOString();
    let targetPostId = payload.id;

    try {
      if (targetPostId && !targetPostId.startsWith('preview-')) {
        const updateData: Record<string, unknown> = {
          title: payload.title,
          content: payload.content,
          platforms: payload.platforms,
          status: publishImmediately ? 'scheduled' : payload.status,
          mediaType: payload.mediaType,
          hashtags: payload.hashtags,
          updatedAt: now,
        };
        if (payload.scheduledAt) updateData.scheduledAt = payload.scheduledAt;
        if (payload.mediaUrl) updateData.mediaUrl = payload.mediaUrl;
        if (payload.campaign) updateData.campaign = payload.campaign;
        if (payload.firstComment) updateData.firstComment = payload.firstComment;
        await updateDoc(doc(db, 'posts', targetPostId), updateData);
      } else {
        const newDoc: Record<string, unknown> = {
          ownerId: activeUser.uid,
          title: payload.title,
          content: payload.content,
          platforms: payload.platforms,
          status: publishImmediately ? 'scheduled' : payload.status,
          mediaType: payload.mediaType,
          hashtags: payload.hashtags,
          metrics: { impressions: 0, likes: 0, comments: 0, shares: 0, clicks: 0 },
          createdAt: now,
          updatedAt: now,
        };
        if (activeBusinessId && !activeBusinessId.startsWith('preview-')) {
          newDoc.businessId = activeBusinessId;
        }
        if (payload.scheduledAt) newDoc.scheduledAt = payload.scheduledAt;
        if (payload.mediaUrl) newDoc.mediaUrl = payload.mediaUrl;
        if (payload.campaign) newDoc.campaign = payload.campaign;
        if (payload.firstComment) newDoc.firstComment = payload.firstComment;

        const created = await addDoc(collection(db, 'posts'), newDoc);
        targetPostId = created.id;
      }

      if (publishImmediately && targetPostId) {
        setPublishingId(targetPostId);
        const headers = await getAuthHeaders();
        const resp = await fetch(`${getApiBaseUrl()}/api/posts/${targetPostId}/publish`, {
          method: 'POST',
          headers,
        });
        const data = await resp.json().catch(() => ({}));
        setPublishingId(null);
        if (!resp.ok) {
          throw new Error(data.error || 'Publish failed');
        }
        triggerHaptic(false);
        pushToast(
          lang === 'ar'
            ? `تم نشر "${payload.title}" على ${payload.platforms.length} منصات بنجاح`
            : `Published "${payload.title}" to ${payload.platforms.length} channels`
        );
      } else {
        triggerHaptic(true);
        pushToast(
          lang === 'ar' ? 'تم حفظ المنشور في مساحة البيزنس' : 'Post saved to business workspace'
        );
      }
    } catch (err) {
      setPublishingId(null);
      if (err instanceof Error && err.message.includes('permission')) {
        handleFirestoreError(err, OperationType.WRITE, 'posts');
      }
      pushToast(err instanceof Error ? err.message : 'Save failed');
    }
  };

  const handlePublishExistingPost = async (post: SocialPost) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return;
    if (post.id.startsWith('preview-')) {
      pushToast(
        lang === 'ar'
          ? 'اضغط "تهيئة بيانات تجريبية" أولاً للعمل على بياناتك الحقيقية'
          : 'Click "Load Starter Pack" first to publish your own live posts'
      );
      return;
    }
    setPublishingId(post.id);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(`${getApiBaseUrl()}/api/posts/${post.id}/publish`, {
        method: 'POST',
        headers,
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || 'Publish failed');
      triggerHaptic(false);
      pushToast(lang === 'ar' ? 'تم النشر الفوري بنجاح!' : 'Published live!');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Publish failed');
    } finally {
      setPublishingId(null);
    }
  };

  const handleGenerateAI = async (input: {
    topic: string;
    tone: string;
    language: string;
    platforms: PlatformId[];
  }) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return null;
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(`${getApiBaseUrl()}/api/ai/generate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...input,
          businessId: activeBusinessId.startsWith('preview-') ? '' : activeBusinessId,
          businessName: activeBusiness?.name || '',
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || 'AI Studio error');
      triggerHaptic(true);
      pushToast(lang === 'ar' ? 'تم توليد المحتوى الذكي بنجاح' : 'Smart copy generated');
      return data;
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'AI generation failed');
      return null;
    }
  };

  const handleSuggestReplies = async (item: InboxItem): Promise<string[]> => {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return [];
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(`${getApiBaseUrl()}/api/ai/reply-suggest`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: item.message,
          platform: item.platform,
          businessName: activeBusiness?.name || '',
          language: lang,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || 'AI error');
      return Array.isArray(data.suggestions) ? data.suggestions : [];
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Suggestion error');
      return [];
    }
  };

  const handleStartOAuth = async (platform: PlatformId) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return;
    try {
      const headers = await getAuthHeaders();
      const bizParam = activeBusinessId && !activeBusinessId.startsWith('preview-') ? activeBusinessId : '';
      const resp = await fetch(
        `${getApiBaseUrl()}/api/oauth/${platform}/start?businessId=${encodeURIComponent(bizParam)}`,
        { headers }
      );
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        pushToast(data.error || 'Configure OAuth credentials on your server .env first');
        return;
      }
      if (data.authorizationUrl) {
        window.open(data.authorizationUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'OAuth error');
    }
  };

  const handleRunScheduler = async () => {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return;
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(`${getApiBaseUrl()}/api/cron/publish-due`, {
        method: 'POST',
        headers,
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || 'Scheduler error');
      pushToast(
        lang === 'ar'
          ? `تم فحص الجدولة: تم نشر ${data.count || 0} منشورات مستحقة`
          : `Scheduler checked: ${data.count || 0} due posts published`
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Scheduler error');
    }
  };

  const handleUploadMediaFile = async (payload: {
    dataUrl: string;
    title: string;
    folder: string;
    aspectRatio: string;
    tags: string[];
  }) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return;
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(`${getApiBaseUrl()}/api/media/upload`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...payload,
          businessId: activeBusinessId.startsWith('preview-') ? '' : activeBusinessId,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || 'Upload failed');
      triggerHaptic(false);
      pushToast(lang === 'ar' ? 'تم رفع الصورة وحفظها في المكتبة!' : 'Image uploaded to library!');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Upload failed');
    }
  };

  const handleApprovePost = async (post: SocialPost) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser || post.id.startsWith('preview-')) return;
    try {
      await updateDoc(doc(db, 'posts', post.id), {
        status: 'scheduled',
        approvalNote: 'Approved',
        updatedAt: new Date().toISOString(),
      });
      pushToast(lang === 'ar' ? 'تم اعتماد المنشور وجدولته' : 'Post approved and scheduled');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
    }
  };

  const handleRejectPost = async (post: SocialPost) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser || post.id.startsWith('preview-')) return;
    try {
      await updateDoc(doc(db, 'posts', post.id), {
        status: 'draft',
        approvalNote: 'Returned for revision',
        updatedAt: new Date().toISOString(),
      });
      pushToast(lang === 'ar' ? 'تم إرجاع المنشور للمسودات' : 'Returned post to drafts');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
    }
  };

  const handleDeletePost = async (postId: string) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser || postId.startsWith('preview-')) return;
    try {
      await deleteDoc(doc(db, 'posts', postId));
      pushToast(lang === 'ar' ? 'تم حذف المنشور' : 'Post deleted');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `posts/${postId}`);
    }
  };

  const handleReplyInbox = async (item: InboxItem, replyText: string) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser || item.id.startsWith('preview-')) return;
    try {
      await updateDoc(doc(db, 'inboxItems', item.id), {
        status: 'replied',
        replyText: replyText.slice(0, 2000),
        repliedAt: new Date().toISOString(),
      });
      pushToast(lang === 'ar' ? 'تم إرسال الرد بنجاح' : 'Reply sent');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `inboxItems/${item.id}`);
    }
  };

  const handleArchiveInbox = async (item: InboxItem) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser || item.id.startsWith('preview-')) return;
    try {
      await updateDoc(doc(db, 'inboxItems', item.id), { status: 'archived' });
      pushToast(lang === 'ar' ? 'تمت أرشفة المحادثة' : 'Conversation archived');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `inboxItems/${item.id}`);
    }
  };

  const handleCreateInboxItem = async (payload: {
    platform: PlatformId;
    type: InboxItem['type'];
    senderName: string;
    senderHandle: string;
    message: string;
    sentiment: InboxItem['sentiment'];
  }) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return;
    try {
      const docData: Record<string, unknown> = {
        ...payload,
        ownerId: activeUser.uid,
        status: 'unread',
        createdAt: new Date().toISOString(),
      };
      if (activeBusinessId && !activeBusinessId.startsWith('preview-')) {
        docData.businessId = activeBusinessId;
      }
      await addDoc(collection(db, 'inboxItems'), docData);
      pushToast(lang === 'ar' ? 'تم تسجيل الرسالة في الصندوق الموحد' : 'Message added to inbox');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'inboxItems');
    }
  };

  const handleAddMedia = async (payload: {
    title: string;
    url: string;
    type: MediaAsset['type'];
    folder: string;
    aspectRatio: string;
    tags: string[];
  }) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return;
    try {
      const docData: Record<string, unknown> = {
        ...payload,
        ownerId: activeUser.uid,
        createdAt: new Date().toISOString(),
      };
      if (activeBusinessId && !activeBusinessId.startsWith('preview-')) {
        docData.businessId = activeBusinessId;
      }
      await addDoc(collection(db, 'mediaAssets'), docData);
      pushToast(lang === 'ar' ? 'تمت إضافة الملف إلى المكتبة' : 'Media asset saved');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'mediaAssets');
    }
  };

  const handleDeleteMedia = async (assetId: string) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser || assetId.startsWith('preview-')) return;
    try {
      await deleteDoc(doc(db, 'mediaAssets', assetId));
      pushToast(lang === 'ar' ? 'تم حذف الملف' : 'Asset removed');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `mediaAssets/${assetId}`);
    }
  };

  const handleAddChannel = async (payload: {
    platform: PlatformId;
    displayName: string;
    handle: string;
    followersCount: number;
    autoPublish: boolean;
    webhookUrl: string;
  }) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return;
    const now = new Date().toISOString();
    try {
      const docData: Record<string, unknown> = {
        ownerId: activeUser.uid,
        platform: payload.platform,
        displayName: payload.displayName,
        handle: payload.handle,
        status: 'connected',
        followersCount: payload.followersCount,
        engagementRate: 5.4,
        monthlyReach: Math.max(payload.followersCount * 3, 25000),
        autoPublish: payload.autoPublish,
        webhookUrl: payload.webhookUrl,
        oauthConnected: false,
        createdAt: now,
        updatedAt: now,
      };
      if (activeBusinessId && !activeBusinessId.startsWith('preview-')) {
        docData.businessId = activeBusinessId;
      }
      await addDoc(collection(db, 'socialAccounts'), docData);
      pushToast(lang === 'ar' ? 'تم ربط القناة بالبيزنس النشط بنجاح' : 'Channel connected to active business');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'socialAccounts');
    }
  };

  const handleToggleChannelStatus = async (acc: SocialAccount) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser || acc.id.startsWith('preview-')) return;
    try {
      await updateDoc(doc(db, 'socialAccounts', acc.id), {
        status: acc.status === 'connected' ? 'paused' : 'connected',
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `socialAccounts/${acc.id}`);
    }
  };

  const handleToggleAutoPublish = async (acc: SocialAccount) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser || acc.id.startsWith('preview-')) return;
    try {
      await updateDoc(doc(db, 'socialAccounts', acc.id), {
        autoPublish: !acc.autoPublish,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `socialAccounts/${acc.id}`);
    }
  };

  const handleDeleteChannel = async (id: string) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser || id.startsWith('preview-')) return;
    try {
      await deleteDoc(doc(db, 'socialAccounts', id));
      pushToast(lang === 'ar' ? 'تم فصل القناة' : 'Channel disconnected');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `socialAccounts/${id}`);
    }
  };

  const handleInviteMember = async (payload: {
    name: string;
    email: string;
    role: TeamMember['role'];
    assignedPlatforms: PlatformId[];
  }) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return;
    try {
      const docData: Record<string, unknown> = {
        ...payload,
        ownerId: activeUser.uid,
        status: 'invited',
        createdAt: new Date().toISOString(),
      };
      if (activeBusinessId && !activeBusinessId.startsWith('preview-')) {
        docData.businessId = activeBusinessId;
      }
      await addDoc(collection(db, 'teamMembers'), docData);
      pushToast(lang === 'ar' ? 'تم إرسال دعوة العضو الجديد' : 'Team member invited');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'teamMembers');
    }
  };

  const handleDeleteMember = async (id: string) => {
    const activeUser = await ensureSignedIn();
    if (!activeUser || id.startsWith('preview-')) return;
    try {
      await deleteDoc(doc(db, 'teamMembers', id));
      pushToast(lang === 'ar' ? 'تمت إزالة العضو' : 'Member removed');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `teamMembers/${id}`);
    }
  };

  const unreadCount = inbox.filter((i) => i.status === 'unread').length;
  const pendingApprovalCount = posts.filter((p) => p.status === 'pending_approval').length;
  const isAdmin = Boolean(user?.email && user.email.toLowerCase() === 'muhammednnnawar@gmail.com');
  const isWorkspaceEmpty = Boolean(
    user && liveBusinesses.length === 0 && liveAccounts.length === 0 && livePosts.length === 0
  );

  const navItems: { id: NavSection; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'overview', label: t.nav.overview, icon: <LayoutDashboard size={18} /> },
    { id: 'businesses', label: t.nav.businesses, icon: <Building2 size={18} />, badge: allBusinesses.length || undefined },
    { id: 'composer', label: t.nav.composer, icon: <PenSquare size={18} /> },
    { id: 'calendar', label: t.nav.calendar, icon: <CalendarDays size={18} /> },
    { id: 'inbox', label: t.nav.inbox, icon: <Inbox size={18} />, badge: unreadCount || undefined },
    { id: 'analytics', label: t.nav.analytics, icon: <BarChart3 size={18} /> },
    { id: 'media', label: t.nav.media, icon: <FolderKanban size={18} /> },
    { id: 'channels', label: t.nav.channels, icon: <Link2 size={18} /> },
    {
      id: 'team',
      label: t.nav.team,
      icon: <Users2 size={18} />,
      badge: pendingApprovalCount || undefined,
    },
    ...(isAdmin
      ? [
          {
            id: 'admin' as NavSection,
            label: lang === 'ar' ? 'لوحة الإدارة (Admin)' : 'Super Admin',
            icon: <Shield size={18} />,
          },
        ]
      : []),
  ];

  const navigate = (next: NavSection) => {
    triggerHaptic(true);
    setSection(next);
    setMobileDrawerOpen(false);
  };

  const renderBusinessSwitcher = () => {
    if (!allBusinesses.length) return null;
    return (
      <div className="biz-switcher">
        <span
          className="biz-switcher-dot"
          style={{
            background: activeBusiness?.brandColor || 'var(--accent)',
          }}
        />
        <select
          id="business-switcher-select"
          className="select biz-switcher-select"
          value={activeBusinessId}
          aria-label={t.businesses.activeLabel}
          onChange={(e) => {
            triggerHaptic(true);
            setSelectedBusinessId(e.target.value);
          }}
        >
          {allBusinesses.map((biz) => (
            <option key={biz.id} value={biz.id}>
              {biz.name}
            </option>
          ))}
        </select>
      </div>
    );
  };

  const renderSidebarNav = () => (
    <>
      <div className="sidebar-brand">
        <div className="brand-mark">
          N
          <span className="brand-mark-dot" />
        </div>
        <div>
          <div className="brand-title">Novel Social</div>
          <div className="brand-sub">{t.brandSubtitle}</div>
        </div>
      </div>

      <nav className="sidebar-nav" aria-label="Main navigation">
        {navItems.map((item) => (
          <button
            key={item.id}
            id={`nav-${item.id}`}
            type="button"
            className={`nav-btn ${section === item.id ? 'active' : ''}`}
            onClick={() => navigate(item.id)}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.badge ? <span className="nav-badge">{item.badge}</span> : null}
          </button>
        ))}
      </nav>

      <div className="sidebar-footer">
        <div className="runtime-pill">
          <span className="runtime-dot" />
          <span>{runtime === 'android' ? t.banners.androidReady : t.banners.webMode}</span>
        </div>
        {user ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 700,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {user.displayName || user.email}
              </div>
              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--text-muted)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {user.email}
              </div>
            </div>
            <button
              id="signout-btn"
              className="icon-btn"
              title={t.actions.signOut}
              onClick={() => {
                setPreviewMode(false);
                signOutUser();
              }}
            >
              <LogOut size={15} />
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <button
              id="sidebar-signin-btn"
              className="btn btn-primary"
              style={{ width: '100%' }}
              onClick={() => {
                setMobileDrawerOpen(false);
                setAuthModalMode('signin');
              }}
            >
              <LogIn size={15} /> {t.actions.signIn}
            </button>
            <button
              id="sidebar-signup-btn"
              className="btn btn-secondary btn-sm"
              style={{ width: '100%' }}
              onClick={() => {
                setMobileDrawerOpen(false);
                setAuthModalMode('signup');
              }}
            >
              {lang === 'ar' ? 'إنشاء حساب جديد' : 'Create Account'}
            </button>
          </div>
        )}
      </div>
    </>
  );

  // Unauthenticated Landing Page (Web) or Native Auth Screen (Android)
  if (authReady && !user && !previewMode) {
    if (runtime === 'android') {
      return (
        <>
          <AuthModal
            lang={lang}
            theme={theme}
            initialMode="signin"
            standalone
            onToggleLang={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
            onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
            onSuccess={(msg) => {
              pushToast(msg);
              setAuthModalMode(null);
            }}
          />
          {toasts.length > 0 ? (
            <div className="toast-stack" role="status" aria-live="polite">
              {toasts.map((toast) => (
                <div key={toast.id} className="toast">
                  {toast.text}
                </div>
              ))}
            </div>
          ) : null}
        </>
      );
    }

    return (
      <>
        <LandingPage
          lang={lang}
          theme={theme}
          onToggleLang={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
          onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
          onOpenSignIn={() => setAuthModalMode('signin')}
          onOpenSignUp={() => setAuthModalMode('signup')}
          onTryPreview={() => setPreviewMode(true)}
        />
        {authModalMode ? (
          <AuthModal
            lang={lang}
            theme={theme}
            initialMode={authModalMode}
            onClose={() => setAuthModalMode(null)}
            onGooglePopupBlocked={() => setNeedsExternalSignIn(true)}
            onSuccess={(msg) => {
              pushToast(msg);
              setAuthModalMode(null);
            }}
          />
        ) : null}
        {toasts.length > 0 ? (
          <div className="toast-stack" role="status" aria-live="polite">
            {toasts.map((toast) => (
              <div key={toast.id} className="toast">
                {toast.text}
              </div>
            ))}
          </div>
        ) : null}
      </>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">{renderSidebarNav()}</aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <div className="mobile-brand">
              <button
                className="icon-btn"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label="Open menu"
              >
                <Menu size={18} />
              </button>
            </div>
            {renderBusinessSwitcher()}
          </div>

          <div className="topbar-actions">
            <button
              id="lang-toggle-btn"
              className="btn btn-secondary btn-sm topbar-lang-btn"
              onClick={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
            >
              <Globe size={14} />
              <span>{lang === 'ar' ? 'EN' : 'عربي'}</span>
            </button>

            <button
              id="theme-toggle-btn"
              className="icon-btn"
              onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
              title={theme === 'light' ? t.actions.darkMode : t.actions.lightMode}
              aria-label={theme === 'light' ? t.actions.darkMode : t.actions.lightMode}
            >
              {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>

            {!user && authReady ? (
              <button
                id="topbar-signin-btn"
                className="btn btn-primary btn-sm"
                onClick={() => setAuthModalMode('signin')}
              >
                <LogIn size={14} />
                <span className="topbar-signin-label">{t.actions.signIn}</span>
              </button>
            ) : null}
          </div>
        </header>

        <main className="page-container">
          {globalAnnouncement ? (
            <div role="status" className="banner banner-accent" style={{ padding: '10px 14px' }}>
              <span style={{ fontSize: 13.5, fontWeight: 600 }}>{globalAnnouncement}</span>
            </div>
          ) : null}

          {needsExternalSignIn || (!user && isEmbeddedPreview()) ? (
            <div role="alert" className="banner banner-warning">
              <span style={{ fontSize: 13.5 }}>{t.banners.signInPopupBlocked}</span>
              <a
                href={getStandaloneBrowserUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary btn-sm"
                style={{ textDecoration: 'none' }}
              >
                <ExternalLink size={14} />
                {t.actions.openInBrowser}
              </a>
            </div>
          ) : null}

          {!user && authReady ? (
            <div className="banner banner-accent">
              <div style={{ flex: 1, minWidth: 200 }}>
                <strong style={{ display: 'block', fontSize: 14, marginBottom: 3 }}>
                  {t.banners.previewTitle}
                </strong>
                <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  {t.banners.previewDesc}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn btn-primary btn-sm" onClick={() => setAuthModalMode('signup')}>
                  {lang === 'ar' ? 'إنشاء حساب' : 'Sign Up'}
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => setAuthModalMode('signin')}>
                  <LogIn size={14} /> {t.actions.signIn}
                </button>
              </div>
            </div>
          ) : null}

          {isWorkspaceEmpty ? (
            <div className="banner banner-accent">
              <div style={{ flex: 1, minWidth: 200 }}>
                <strong style={{ display: 'block', fontSize: 14.5, marginBottom: 3 }}>
                  {t.banners.emptyWorkspaceTitle}
                </strong>
                <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  {t.banners.emptyWorkspaceDesc}
                </span>
              </div>
              <button
                id="seed-workspace-btn"
                className="btn btn-primary"
                disabled={seeding}
                onClick={handleLoadStarter}
              >
                <Sparkles size={15} />
                {seeding ? '...' : t.actions.loadStarter}
              </button>
            </div>
          ) : null}

          {section === 'overview' && (
            <OverviewView
              t={t}
              lang={lang}
              accounts={accounts}
              posts={posts}
              inbox={inbox}
              logs={activityLogs}
              onNavigate={navigate}
              onApprovePost={handleApprovePost}
              onPublishPost={handlePublishExistingPost}
              publishingId={publishingId}
            />
          )}

          {section === 'businesses' && (
            <BusinessesView
              t={t}
              businesses={allBusinesses}
              activeBusinessId={activeBusinessId}
              allAccounts={allAccounts}
              allPosts={allPosts}
              allInbox={allInbox}
              onSelectBusiness={(id) => {
                setSelectedBusinessId(id);
                pushToast(lang === 'ar' ? 'تم التبديل للبيزنس بنجاح' : 'Switched active business');
              }}
              onCreateBusiness={handleCreateBusiness}
              onDeleteBusiness={handleDeleteBusiness}
            />
          )}

          {section === 'composer' && (
            <ComposerView
              t={t}
              lang={lang}
              accounts={accounts}
              mediaAssets={mediaAssets}
              initialMediaUrl={composerMediaUrl}
              initialScheduledDate={composerDate}
              editingPost={editingPost}
              onClearEditing={() => {
                setEditingPost(null);
                setComposerMediaUrl(undefined);
                setComposerDate(undefined);
              }}
              onSavePost={handleSavePost}
              onGenerateAI={handleGenerateAI}
            />
          )}

          {section === 'calendar' && (
            <CalendarView
              t={t}
              lang={lang}
              posts={posts}
              onScheduleOnDate={(dateStr) => {
                setEditingPost(null);
                setComposerDate(dateStr);
                navigate('composer');
              }}
              onEditPost={(post) => {
                setEditingPost(post);
                navigate('composer');
              }}
              onPublishPost={handlePublishExistingPost}
              onDeletePost={handleDeletePost}
              publishingId={publishingId}
            />
          )}

          {section === 'inbox' && (
            <InboxView
              t={t}
              lang={lang}
              items={inbox}
              onReply={handleReplyInbox}
              onArchive={handleArchiveInbox}
              onSuggestReplies={handleSuggestReplies}
              onCreateMessage={handleCreateInboxItem}
            />
          )}

          {section === 'analytics' && (
            <AnalyticsView t={t} lang={lang} accounts={accounts} posts={posts} />
          )}

          {section === 'media' && (
            <MediaLibraryView
              t={t}
              assets={mediaAssets}
              onUseAsset={(asset) => {
                setComposerMediaUrl(asset.url);
                navigate('composer');
              }}
              onAddAsset={handleAddMedia}
              onUploadFile={handleUploadMediaFile}
              onDeleteAsset={handleDeleteMedia}
            />
          )}

          {section === 'channels' && (
            <ChannelsView
              t={t}
              lang={lang}
              accounts={accounts}
              integrations={integrations}
              onAddChannel={handleAddChannel}
              onStartOAuth={handleStartOAuth}
              onRunScheduler={handleRunScheduler}
              onToggleStatus={handleToggleChannelStatus}
              onToggleAutoPublish={handleToggleAutoPublish}
              onDeleteChannel={handleDeleteChannel}
              onSaveServerUrl={(url) =>
                pushToast(
                  url
                    ? lang === 'ar'
                      ? `تم حفظ رابط السيرفر: ${url}`
                      : `Server URL saved: ${url}`
                    : lang === 'ar'
                      ? 'تم الرجوع للسيرفر الافتراضي'
                      : 'Reset to default server'
                )
              }
            />
          )}

          {section === 'team' && (
            <TeamView
              t={t}
              lang={lang}
              members={teamMembers}
              posts={posts}
              onInviteMember={handleInviteMember}
              onDeleteMember={handleDeleteMember}
              onApprovePost={handleApprovePost}
              onRejectPost={handleRejectPost}
            />
          )}

          {section === 'admin' && isAdmin && (
            <AdminView
              lang={lang}
              integrations={integrations}
              onRunScheduler={handleRunScheduler}
              onToast={pushToast}
            />
          )}
        </main>
      </div>

      {/* Mobile / Capacitor Android Bottom Tab Bar */}
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        <button
          className={`mobile-tab ${section === 'overview' ? 'active' : ''}`}
          onClick={() => navigate('overview')}
        >
          <LayoutDashboard size={20} />
          <span>{t.nav.overview}</span>
        </button>
        <button
          className={`mobile-tab ${section === 'composer' ? 'active' : ''}`}
          onClick={() => navigate('composer')}
        >
          <PenSquare size={20} />
          <span>{t.nav.composer}</span>
        </button>
        <button
          className={`mobile-tab ${section === 'channels' ? 'active' : ''}`}
          onClick={() => navigate('channels')}
        >
          <Link2 size={20} />
          <span>{t.nav.channels}</span>
        </button>
        <button
          className={`mobile-tab ${section === 'inbox' ? 'active' : ''}`}
          onClick={() => navigate('inbox')}
        >
          <span style={{ position: 'relative', display: 'inline-flex' }}>
            <Inbox size={20} />
            {unreadCount > 0 ? <span className="mobile-tab-dot" /> : null}
          </span>
          <span>{t.nav.inbox}</span>
        </button>
        <button
          className={`mobile-tab ${
            ['businesses', 'calendar', 'analytics', 'media', 'team'].includes(section) ? 'active' : ''
          }`}
          onClick={() => setMobileDrawerOpen(true)}
        >
          <Menu size={20} />
          <span>{lang === 'ar' ? 'المزيد' : 'More'}</span>
        </button>
      </nav>

      {mobileDrawerOpen ? (
        <div className="mobile-drawer-backdrop" onClick={() => setMobileDrawerOpen(false)}>
          <div className="mobile-drawer" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '10px 12px 0' }}>
              <button
                className="icon-btn"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close menu"
              >
                <X size={18} />
              </button>
            </div>
            {renderSidebarNav()}
          </div>
        </div>
      ) : null}

      {authModalMode ? (
        <AuthModal
          lang={lang}
          theme={theme}
          initialMode={authModalMode}
          onClose={() => setAuthModalMode(null)}
          onGooglePopupBlocked={() => setNeedsExternalSignIn(true)}
          onSuccess={(msg) => {
            pushToast(msg);
            setAuthModalMode(null);
          }}
        />
      ) : null}

      {toasts.length > 0 ? (
        <div className="toast-stack" role="status" aria-live="polite">
          {toasts.map((toast) => (
            <div key={toast.id} className="toast">
              {toast.text}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
};

export default App;
