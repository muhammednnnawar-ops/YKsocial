import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  BarChart3,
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
  Sparkles,
  Sun,
  Users2,
  X,
} from 'lucide-react';
import { AnalyticsView } from './components/AnalyticsView';
import { CalendarView } from './components/CalendarView';
import { ChannelsView } from './components/ChannelsView';
import { ComposerView } from './components/ComposerView';
import { InboxView } from './components/InboxView';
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
  signInWithGoogle,
  signOutUser,
} from './lib/firebase';
import type {
  ActivityLog,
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

  // Live Firestore collections (only populated while authenticated)
  const [liveAccounts, setLiveAccounts] = useState<SocialAccount[]>([]);
  const [livePosts, setLivePosts] = useState<SocialPost[]>([]);
  const [liveInbox, setLiveInbox] = useState<InboxItem[]>([]);
  const [liveMedia, setLiveMedia] = useState<MediaAsset[]>([]);
  const [liveTeam, setLiveTeam] = useState<TeamMember[]>([]);
  const [liveLogs, setLiveLogs] = useState<ActivityLog[]>([]);
  const [seeding, setSeeding] = useState(false);
  const [publishingId, setPublishingId] = useState<string | null>(null);

  // Cross-view handoff state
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
    }, 3600);
  }, []);

  // Sync HTML dir, lang, theme & Capacitor Android status bar
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    syncNativeStatusBar(theme);
  }, [theme]);

  // Register Android hardware back button behavior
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

  // Auth & scoped real-time Firestore listeners (zero unauthenticated reads)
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
        setLiveAccounts([]);
        setLivePosts([]);
        setLiveInbox([]);
        setLiveMedia([]);
        setLiveTeam([]);
        setLiveLogs([]);
        return;
      }

      setNeedsExternalSignIn(false);
      const uid = nextUser.uid;

      unsubs.push(
        onSnapshot(
          query(collection(db, 'socialAccounts'), where('ownerId', '==', uid)),
          (snap) => {
            const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialAccount, 'id'>) }));
            setLiveAccounts(list);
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
            const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TeamMember, 'id'>) }));
            setLiveTeam(list);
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

  const ensureSignedIn = useCallback(async (): Promise<User | null> => {
    if (auth.currentUser) return auth.currentUser;
    try {
      const result = await signInWithGoogle();
      if (result.needsExternalBrowser) {
        setNeedsExternalSignIn(true);
        pushToast(t.banners.signInPopupBlocked);
        return null;
      }
      return result.user;
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Sign-in failed');
      return null;
    }
  }, [pushToast, t.banners.signInPopupBlocked]);

  const handleLoadStarter = async () => {
    const activeUser = await ensureSignedIn();
    if (!activeUser) return;
    setSeeding(true);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(`${getApiBaseUrl()}/api/seed`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ force: false }),
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to initialize workspace');
      }
      triggerHaptic(false);
      pushToast(lang === 'ar' ? 'تمت تهيئة مساحة العمل بنجاح!' : 'Starter workspace synced!');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Error');
    } finally {
      setSeeding(false);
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
          lang === 'ar' ? 'تم حفظ المنشور في مساحة عملك' : 'Post saved to your workspace'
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
          ? 'اضغط "تهيئة بيانات تجريبية شاملة" أولاً للعمل على بياناتك الحقيقية'
          : 'Click "Load Starter Workspace" first to publish your own live posts'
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
        body: JSON.stringify(input),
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
      await addDoc(collection(db, 'inboxItems'), {
        ...payload,
        ownerId: activeUser.uid,
        status: 'unread',
        createdAt: new Date().toISOString(),
      });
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
      await addDoc(collection(db, 'mediaAssets'), {
        ...payload,
        ownerId: activeUser.uid,
        createdAt: new Date().toISOString(),
      });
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
      await addDoc(collection(db, 'socialAccounts'), {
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
        createdAt: now,
        updatedAt: now,
      });
      pushToast(lang === 'ar' ? 'تم ربط القناة بنجاح' : 'Channel connected');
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
      await addDoc(collection(db, 'teamMembers'), {
        ...payload,
        ownerId: activeUser.uid,
        status: 'invited',
        createdAt: new Date().toISOString(),
      });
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

  // Display preview data while unauthenticated; strictly live Firestore data once signed in
  const accounts = user ? liveAccounts : PREVIEW_ACCOUNTS;
  const posts = user ? livePosts : PREVIEW_POSTS;
  const inbox = user ? liveInbox : PREVIEW_INBOX;
  const mediaAssets = user ? liveMedia : PREVIEW_MEDIA;
  const teamMembers = user ? liveTeam : PREVIEW_TEAM;
  const activityLogs = user ? liveLogs : PREVIEW_LOGS;

  const unreadCount = inbox.filter((i) => i.status === 'unread').length;
  const pendingApprovalCount = posts.filter((p) => p.status === 'pending_approval').length;
  const isWorkspaceEmpty = Boolean(
    user && liveAccounts.length === 0 && livePosts.length === 0 && liveInbox.length === 0
  );

  const navItems: { id: NavSection; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'overview', label: t.nav.overview, icon: <LayoutDashboard size={18} /> },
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
  ];

  const navigate = (next: NavSection) => {
    triggerHaptic(true);
    setSection(next);
    setMobileDrawerOpen(false);
  };

  const renderSidebarNav = () => (
    <>
      <div className="sidebar-brand">
        <div className="brand-mark">
          YK
          <span className="brand-mark-dot" />
        </div>
        <div>
          <div className="brand-title">YKsocial</div>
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
              onClick={() => signOutUser()}
            >
              <LogOut size={15} />
            </button>
          </div>
        ) : (
          <button
            id="sidebar-signin-btn"
            className="btn btn-primary"
            style={{ width: '100%' }}
            onClick={() => ensureSignedIn()}
          >
            <LogIn size={15} /> {t.actions.signIn}
          </button>
        )}
      </div>
    </>
  );

  return (
    <div className="app-shell">
      {/* Desktop Sidebar */}
      <aside className="sidebar">{renderSidebarNav()}</aside>

      {/* Main Content */}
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
              <div className="brand-mark" style={{ width: 30, height: 30, fontSize: 13 }}>
                YK
                <span className="brand-mark-dot" />
              </div>
              <strong style={{ fontSize: 15 }}>YKsocial</strong>
            </div>
          </div>

          <div className="topbar-actions">
            <button
              id="lang-toggle-btn"
              className="btn btn-secondary btn-sm"
              onClick={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
            >
              <Globe size={14} />
              <span>{t.actions.switchLang}</span>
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
                onClick={() => ensureSignedIn()}
              >
                <LogIn size={14} />
                <span>{t.actions.signIn}</span>
              </button>
            ) : null}
          </div>
        </header>

        <main className="page-container">
          {/* Embedded preview / popup blocked fallback link */}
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

          {/* Unauthenticated Preview Banner */}
          {!user && authReady ? (
            <div className="banner banner-accent">
              <div style={{ flex: 1, minWidth: 220 }}>
                <strong style={{ display: 'block', fontSize: 14, marginBottom: 3 }}>
                  {t.banners.previewTitle}
                </strong>
                <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  {t.banners.previewDesc}
                </span>
              </div>
              <button className="btn btn-primary btn-sm" onClick={() => ensureSignedIn()}>
                <LogIn size={14} /> {t.actions.signIn}
              </button>
            </div>
          ) : null}

          {/* Authenticated First-Time Empty Workspace Seeder */}
          {isWorkspaceEmpty ? (
            <div className="banner banner-accent">
              <div style={{ flex: 1, minWidth: 220 }}>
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

          {/* Active Workspace Module */}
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
              onDeleteAsset={handleDeleteMedia}
            />
          )}

          {section === 'channels' && (
            <ChannelsView
              t={t}
              lang={lang}
              accounts={accounts}
              onAddChannel={handleAddChannel}
              onToggleStatus={handleToggleChannelStatus}
              onToggleAutoPublish={handleToggleAutoPublish}
              onDeleteChannel={handleDeleteChannel}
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
          className={`mobile-tab ${section === 'calendar' ? 'active' : ''}`}
          onClick={() => navigate('calendar')}
        >
          <CalendarDays size={20} />
          <span>{t.nav.calendar}</span>
        </button>
        <button
          className={`mobile-tab ${section === 'inbox' ? 'active' : ''}`}
          onClick={() => navigate('inbox')}
        >
          <Inbox size={20} />
          <span>{t.nav.inbox}</span>
        </button>
        <button
          className={`mobile-tab ${
            ['analytics', 'media', 'channels', 'team'].includes(section) ? 'active' : ''
          }`}
          onClick={() => setMobileDrawerOpen(true)}
        >
          <Menu size={20} />
          <span>{lang === 'ar' ? 'المزيد' : 'More'}</span>
        </button>
      </nav>

      {/* Mobile Drawer */}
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

      {/* Toasts */}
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
