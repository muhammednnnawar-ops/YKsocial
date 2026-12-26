import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Building2,
  CalendarDays,
  Download,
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
  RefreshCw,
  Shield,
  Sparkles,
  Sun,
  Users2,
  Wrench,
  X,
} from 'lucide-react';
import { AdminView } from './components/AdminView';
import { AnalyticsView } from './components/AnalyticsView';
import { AuthModal, type AuthMode } from './components/AuthModal';
import { BusinessesView } from './components/BusinessesView';
import { CalendarView } from './components/CalendarView';
import { ChannelsView, type PlatformIntegrationStatus } from './components/ChannelsView';
import { ClientReviewPage } from './components/ClientReviewPage';
import { ComposerView } from './components/ComposerView';
import { InboxView } from './components/InboxView';
import { LandingPage } from './components/LandingPage';
import { Logo, Splash } from './components/Logo';
import { MediaLibraryView } from './components/MediaLibraryView';
import { OverviewView } from './components/OverviewView';
import { TeamView } from './components/TeamView';
import { TRANSLATIONS } from './i18n/translations';
import {
  ApiError,
  apiRequest,
  consumeLoginRedirect,
  exchangeLoginCode,
  fetchSession,
  getWorkspaceId,
  loadPreference,
  logoutAccount,
  MAINTENANCE_EVENT,
  savePreference,
  setWorkspaceId,
  WORKSPACE_DENIED_EVENT,
} from './lib/api';
import { clearComposerDraft, storeComposerDraft } from './lib/composerDraft';
import { hasUpcomingDate, mayDuplicate, publishErrorText, summarizePublish, type AiReason, type PublishResponse } from './lib/publishing';
import {
  closeInAppBrowser,
  downloadAndInstallUpdate,
  fetchLatestAppVersion,
  getInstalledAppVersion,
  getRuntimePlatform,
  isNativeAndroid,
  openInAppAuth,
  registerAndroidBackHandler,
  registerDeepLinkHandler,
  syncNativeStatusBar,
  triggerHaptic,
  type AppVersionManifest,
  type InstalledAppVersion,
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
import type {
  ActivityLog,
  AppSettings,
  ApprovalLink,
  BestTimeSlot,
  Business,
  InboxCategory,
  InboxItem,
  Language,
  MediaAsset,
  Membership,
  NavSection,
  Permission,
  PlatformId,
  PlatformOverride,
  PostFormat,
  QueueSlot,
  SocialAccount,
  SocialPost,
  TeamMember,
  ThemeMode,
  UserProfile,
  WorkspaceInfo,
} from './types/social';

interface ToastItem {
  id: number;
  text: string;
}

const INVITE_KEY = 'novel_social_invite';
const ALL_BUSINESSES_ID = '__all__';

interface WorkspacePayload {
  workspace?: WorkspaceInfo;
  memberships?: Membership[];
  businesses: Business[];
  accounts: SocialAccount[];
  posts: SocialPost[];
  inbox: InboxItem[];
  media: MediaAsset[];
  team: TeamMember[];
  logs: ActivityLog[];
  appSettings?: AppSettings;
}

export const App: React.FC = () => {
  const [reviewToken] = useState<string>(() =>
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('review') || '' : ''
  );
  const [lang, setLang] = useState<Language>(() => loadPreference('lang', ['ar', 'en']));
  const [theme, setTheme] = useState<ThemeMode>(() => loadPreference('theme', ['dark', 'light']));
  const [section, setSection] = useState<NavSection>('overview');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [user, setUser] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthMode | null>(null);
  const [linkToken, setLinkToken] = useState('');
  const [previewMode, setPreviewMode] = useState(false);
  const [globalAnnouncement, setGlobalAnnouncement] = useState('');

  // In-app Android updater state
  const [installedVersion, setInstalledVersion] = useState<InstalledAppVersion | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<AppVersionManifest | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updatingApp, setUpdatingApp] = useState(false);
  const [updateProgress, setUpdateProgress] = useState(0);
  const [updatePermissionHint, setUpdatePermissionHint] = useState(false);

  // Live MySQL collections (loaded via /api/workspace when authenticated)
  const [liveBusinesses, setLiveBusinesses] = useState<Business[]>([]);
  const [liveAccounts, setLiveAccounts] = useState<SocialAccount[]>([]);
  const [livePosts, setLivePosts] = useState<SocialPost[]>([]);
  const [liveInbox, setLiveInbox] = useState<InboxItem[]>([]);
  const [liveMedia, setLiveMedia] = useState<MediaAsset[]>([]);
  const [liveTeam, setLiveTeam] = useState<TeamMember[]>([]);
  const [liveLogs, setLiveLogs] = useState<ActivityLog[]>([]);
  const [workspace, setWorkspace] = useState<WorkspaceInfo | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [maintenance, setMaintenance] = useState(false);
  const [integrations, setIntegrations] = useState<PlatformIntegrationStatus[]>([]);

  const [selectedBusinessId, setSelectedBusinessId] = useState<string>('');
  const [seeding, setSeeding] = useState(false);
  const [publishingId, setPublishingId] = useState<string | null>(null);

  const [composerMediaUrl, setComposerMediaUrl] = useState<string | undefined>();
  const [composerDate, setComposerDate] = useState<string | undefined>();
  const [composerKey, setComposerKey] = useState(0);
  const [editingPost, setEditingPost] = useState<SocialPost | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const t = TRANSLATIONS[lang];
  const runtime = getRuntimePlatform();

  const pushToast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-2), { id, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 5200);
  }, []);

  const checkForUpdates = useCallback(
    async (silent = true) => {
      if (!isNativeAndroid()) return;
      setCheckingUpdate(true);
      try {
        const [installed, latest] = await Promise.all([
          getInstalledAppVersion(),
          fetchLatestAppVersion(),
        ]);
        if (installed) setInstalledVersion(installed);
        if (installed && latest && latest.versionCode > installed.versionCode) {
          setAvailableUpdate(latest);
          if (!silent || latest.forceUpdate) {
            setUpdateModalOpen(true);
          }
        } else {
          setAvailableUpdate(null);
          if (!silent) {
            pushToast(
              lang === 'ar'
                ? `التطبيق على أحدث إصدار (v${installed?.versionName || latest?.version || '2.7.0'})`
                : `You are on the latest version (v${installed?.versionName || latest?.version || '2.7.0'})`
            );
          }
        }
      } finally {
        setCheckingUpdate(false);
      }
    },
    [lang, pushToast]
  );

  useEffect(() => {
    if (isNativeAndroid()) {
      checkForUpdates(true);
    }
  }, [checkForUpdates]);

  const handleInstallUpdate = async () => {
    if (!availableUpdate?.apkUrl || updatingApp) return;
    setUpdatingApp(true);
    setUpdateProgress(0);
    setUpdatePermissionHint(false);
    try {
      const status = await downloadAndInstallUpdate(availableUpdate.apkUrl, (pct) => {
        setUpdateProgress(pct);
      });
      if (status === 'permission_required') {
        setUpdatePermissionHint(true);
        pushToast(
          lang === 'ar'
            ? 'فعّل خيار "السماح بتثبيت التطبيقات من هذا المصدر" ثم اضغط تحميل وتثبيت مرة أخرى.'
            : 'Enable "Allow from this source" in Android settings, then tap Download & Install again.'
        );
      } else {
        setUpdateProgress(100);
        pushToast(
          lang === 'ar'
            ? 'اكتمل التحميل! اضغط "تثبيت / تحديث" في نافذة الأندرويد.'
            : 'Download complete! Tap Install / Update on the Android prompt.'
        );
      }
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'تعذر تحميل التحديث. تأكد من الاتصال بالإنترنت.'
            : 'Update download failed.'
      );
    } finally {
      setUpdatingApp(false);
    }
  };

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    savePreference('lang', lang);
  }, [lang]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', theme === 'dark' ? '#10141f' : '#eef1f7');
    syncNativeStatusBar(theme);
    savePreference('theme', theme);
  }, [theme]);

  useEffect(() => {
    return registerAndroidBackHandler(() => {
      if (updateModalOpen && !availableUpdate?.forceUpdate) {
        setUpdateModalOpen(false);
        return true;
      }
      if (mobileDrawerOpen) {
        setMobileDrawerOpen(false);
        return true;
      }
      if (section !== 'overview') {
        setSection('overview');
        return true;
      }
      if (!user && previewMode) {
        leavePreview();
        return true;
      }
      return false;
    });
  }, [availableUpdate?.forceUpdate, mobileDrawerOpen, previewMode, section, updateModalOpen, user]);

  const refreshFailed = useRef(false);
  const refreshWorkspace = useCallback(async () => {
    const requested = getWorkspaceId();
    try {
      const [ws, intRes] = await Promise.all([
        apiRequest<WorkspacePayload>('/api/workspace'),
        apiRequest<{ platforms: PlatformIntegrationStatus[] }>('/api/integrations/status').catch(() => null),
      ]);
      // The user switched to another workspace while this was loading
      if (getWorkspaceId() !== requested) return;
      setWorkspace(ws.workspace || null);
      setMemberships(ws.memberships || []);
      setLiveBusinesses(ws.businesses || []);
      setLiveAccounts(ws.accounts || []);
      setLivePosts(ws.posts || []);
      setLiveInbox(ws.inbox || []);
      setLiveMedia(ws.media || []);
      setLiveTeam(ws.team || []);
      setLiveLogs(ws.logs || []);
      setGlobalAnnouncement(ws.appSettings?.announcement || '');
      if (intRes?.platforms) setIntegrations(intRes.platforms);
      refreshFailed.current = false;
    } catch (err) {
      console.error('Workspace refresh failed:', err);
      // These two have their own screen or message. Told once, because this also runs on a timer
      const handled = err instanceof ApiError && ['maintenance', 'workspace/denied'].includes(err.code || '');
      if (!handled && !refreshFailed.current) pushToast(publishErrorText(err, document.documentElement.lang as Language, 'Could not load your data'));
      refreshFailed.current = !handled;
    }
  }, [pushToast]);

  useEffect(() => {
    const onMaintenance = () => setMaintenance(true);
    const onDenied = () => {
      pushToast(lang === 'ar' ? 'مبقاش ليك صلاحية على مساحة العمل دي، رجعناك لمساحتك' : 'You no longer have access to that workspace. Back to your own');
      setSelectedBusinessId('');
      setSection('overview');
      refreshWorkspace();
    };
    window.addEventListener(MAINTENANCE_EVENT, onMaintenance);
    window.addEventListener(WORKSPACE_DENIED_EVENT, onDenied);
    return () => {
      window.removeEventListener(MAINTENANCE_EVENT, onMaintenance);
      window.removeEventListener(WORKSPACE_DENIED_EVENT, onDenied);
    };
  }, [lang, pushToast, refreshWorkspace]);

  // The links from the password and confirmation emails. hashchange covers opening it in a tab that already shows the app
  useEffect(() => {
    const readEmailLink = () => {
      const [, kind, token] = /^#(reset|verify)=([\w-]+)$/.exec(window.location.hash) || [];
      if (!token) return;
      window.history.replaceState({}, '', window.location.pathname + window.location.search);
      setLinkToken(token);
      setAuthModalMode(kind as AuthMode);
    };
    readEmailLink();
    window.addEventListener('hashchange', readEmailLink);
    return () => window.removeEventListener('hashchange', readEmailLink);
  }, []);

  // Keep the invitation until the invited person is signed in. localStorage, because the link that confirms
  // a new account opens in another tab
  const openedInvite = useRef(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('invite');
    if (!token) return;
    localStorage.setItem(INVITE_KEY, token);
    openedInvite.current = true;
    params.delete('invite');
    const query = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  }, []);

  const userId = user?.uid;
  useEffect(() => {
    const token = localStorage.getItem(INVITE_KEY);
    if (!token || !authReady) return;
    if (!userId) {
      if (openedInvite.current) setAuthModalMode('signup');
      return;
    }
    localStorage.removeItem(INVITE_KEY);
    apiRequest<{ workspaceId: string }>('/api/team/accept', { method: 'POST', body: { token } })
      .then((res) => {
        setWorkspaceId(res.workspaceId);
        setSelectedBusinessId('');
        pushToast(lang === 'ar' ? 'انضميت للفريق! دي مساحة العمل بتاعتهم' : 'You joined the team! This is their workspace');
        return refreshWorkspace();
      })
      .catch((err) => pushToast(publishErrorText(err, lang, 'Could not accept the invitation')));
    // Runs once per sign-in, not when the language changes
  }, [authReady, userId]);

  // Long uploads finish in the background: follow them until they reach a final status
  const publishingInBackground = livePosts.some((p) => p.status === 'publishing');
  useEffect(() => {
    if (!publishingInBackground) return;
    const timer = setInterval(refreshWorkspace, 8000);
    return () => clearInterval(timer);
  }, [publishingInBackground, refreshWorkspace]);

  const handleOAuthOutcome = useCallback(
    (oauthStatus: string, oauthPlatform: string, importedStr: string | null, reason: string | null) => {
      setSection('channels');
      if (oauthStatus === 'success') {
        const importedCount = importedStr ? Number(importedStr) : 1;
        if (importedCount === 0 && (oauthPlatform === 'facebook' || oauthPlatform === 'instagram')) {
          pushToast(
            lang === 'ar'
              ? `تمت المصادقة مع ${oauthPlatform} لكن لم يتم العثور على صفحات مرتبطة بحسابك أو حساب إنستجرام Business مرتبط بصفحة فيسبوك.`
              : `Authorized ${oauthPlatform}, but no linked Facebook Pages or Instagram Business accounts were returned.`
          );
        } else if (importedCount === 0) {
          pushToast(
            lang === 'ar'
              ? `تمت المصادقة مع ${oauthPlatform} لكن مفيش قناة على الحساب ده.`
              : `Authorized ${oauthPlatform}, but this account has no channel.`
          );
        } else {
          pushToast(
            lang === 'ar'
              ? `تم ربط قناة ${oauthPlatform || ''} بنجاح (${importedCount || 1} حساب)!`
              : `Connected ${oauthPlatform || 'channel'} (${importedCount || 1} account)!`
          );
        }
        refreshWorkspace();
      } else {
        const detail = reason ? ` (${reason})` : '';
        pushToast(
          lang === 'ar'
            ? `تعذر إتمام ربط ${oauthPlatform || ''}${detail}`
            : `OAuth connection failed for ${oauthPlatform || 'platform'}${detail}`
        );
      }
    },
    [lang, pushToast, refreshWorkspace]
  );

  // The provider sent the user back: finish linking the channel with the signed-in session
  const finishChannelOAuth = useCallback(
    async (platform: string, ticket: string) => {
      try {
        const res = await apiRequest<{ imported: number }>('/api/oauth/complete', {
          method: 'POST',
          body: { ticket },
        });
        handleOAuthOutcome('success', platform, String(res.imported), null);
      } catch (err) {
        handleOAuthOutcome('error', platform, null, err instanceof Error ? err.message : null);
      }
    },
    [handleOAuthOutcome]
  );

  // Bootstrap JWT session (including the social sign-in return) on app start
  useEffect(() => {
    let mounted = true;
    consumeLoginRedirect()
      .then((redirect) => {
        if (mounted && !redirect.announced) {
          redirect.announced = true;
          if (redirect.status === 'success') {
            pushToast(
              lang === 'ar'
                ? `تم تسجيل الدخول عبر ${redirect.provider} بنجاح!`
                : `Signed in with ${redirect.provider}!`
            );
          } else {
            pushToast(
              lang === 'ar'
                ? `تعذر تسجيل الدخول عبر ${redirect.provider}. حاول مرة أخرى.`
                : `Sign-in with ${redirect.provider} failed. Please try again.`
            );
          }
        }
        return fetchSession();
      })
      .then(({ user: sessionUser, appSettings }) => {
        if (!mounted) return;
        setUser(sessionUser);
        if (appSettings?.announcement) setGlobalAnnouncement(appSettings.announcement);
        setAuthReady(true);
        if (sessionUser) {
          refreshWorkspace();
        }
      })
      .catch(() => {
        if (mounted) setAuthReady(true);
      });
    return () => {
      mounted = false;
    };
  }, [lang, pushToast, refreshWorkspace]);

  // Handle Android in-app Custom Tab deep-link return (novelsocial://auth?... and novelsocial://oauth?...)
  useEffect(() => {
    return registerDeepLinkHandler((rawUrl) => {
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'novelsocial:') return;
        closeInAppBrowser();

        // Channel OAuth return (novelsocial://oauth?oauth=pending&platform=facebook&ticket=...)
        const oauthStatus = parsed.searchParams.get('oauth');
        const ticket = parsed.searchParams.get('ticket');
        if (oauthStatus === 'pending' && ticket) {
          finishChannelOAuth(parsed.searchParams.get('platform') || '', ticket);
          return;
        }
        if (oauthStatus) {
          handleOAuthOutcome(
            oauthStatus,
            parsed.searchParams.get('platform') || '',
            parsed.searchParams.get('imported'),
            parsed.searchParams.get('reason')
          );
          return;
        }

        // Social Sign-In return (novelsocial://auth?auth_code=...)
        const authCode = parsed.searchParams.get('auth_code');
        const authProvider = parsed.searchParams.get('auth_provider');
        const authError = parsed.searchParams.get('auth_error');
        if (authCode) {
          setAuthModalMode(null);
          exchangeLoginCode(authCode)
            .then(fetchSession)
            .then(({ user: sessionUser, appSettings }) => {
              if (sessionUser) {
                setUser(sessionUser);
                if (appSettings?.announcement) setGlobalAnnouncement(appSettings.announcement);
                refreshWorkspace();
                pushToast(
                  lang === 'ar'
                    ? `تم تسجيل الدخول عبر ${authProvider || 'OAuth'} بنجاح!`
                    : `Signed in with ${authProvider || 'OAuth'}!`
                );
              }
            })
            .catch(() => {
              pushToast(
                lang === 'ar'
                  ? `تعذر تسجيل الدخول عبر ${authProvider || 'OAuth'}.`
                  : `Sign-in with ${authProvider || 'OAuth'} failed.`
              );
            });
        } else if (authError) {
          pushToast(
            lang === 'ar'
              ? `تعذر تسجيل الدخول عبر ${authError}.`
              : `Sign-in with ${authError} failed.`
          );
        }
      } catch {
        // ignore malformed deep links
      }
    });
  }, [finishChannelOAuth, handleOAuthOutcome, lang, pushToast, refreshWorkspace]);

  // Handle Web OAuth 2.0 callback return query params
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const oauthStatus = params.get('oauth');
    const oauthPlatform = params.get('platform') || '';
    const importedStr = params.get('imported');
    const reason = params.get('reason');
    const ticket = params.get('ticket');
    if (oauthStatus) {
      if (oauthStatus === 'pending' && ticket) finishChannelOAuth(oauthPlatform, ticket);
      else handleOAuthOutcome(oauthStatus, oauthPlatform, importedStr, reason);
      params.delete('ticket');
      params.delete('oauth');
      params.delete('platform');
      params.delete('imported');
      params.delete('reason');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, [finishChannelOAuth, handleOAuthOutcome]);

  // Multi-Business resolution & filtering
  const allBusinesses = user ? liveBusinesses : PREVIEW_BUSINESSES;
  const allAccounts = user ? liveAccounts : PREVIEW_ACCOUNTS;
  const allPosts = user ? livePosts : PREVIEW_POSTS;
  const allInbox = user ? liveInbox : PREVIEW_INBOX;
  const allMedia = user ? liveMedia : PREVIEW_MEDIA;
  const allTeam = user ? liveTeam : PREVIEW_TEAM;
  const allLogs = user ? liveLogs : PREVIEW_LOGS;

  const isAllBusinessesMode = selectedBusinessId === ALL_BUSINESSES_ID && allBusinesses.length > 1;

  const activeBusiness = useMemo(() => {
    if (!allBusinesses.length) return null;
    if (isAllBusinessesMode) return allBusinesses[0];
    return allBusinesses.find((b) => b.id === selectedBusinessId) || allBusinesses[0];
  }, [allBusinesses, isAllBusinessesMode, selectedBusinessId]);

  const activeBusinessId = activeBusiness?.id || '';
  const switcherBusinessValue = isAllBusinessesMode ? ALL_BUSINESSES_ID : activeBusinessId;
  const isFirstBusiness = Boolean(allBusinesses[0] && allBusinesses[0].id === activeBusinessId);

  const belongsToActive = useCallback(
    (item: { businessId?: string }) => {
      if (isAllBusinessesMode || !activeBusinessId) return true;
      if (item.businessId) return item.businessId === activeBusinessId;
      return isFirstBusiness;
    },
    [activeBusinessId, isAllBusinessesMode, isFirstBusiness]
  );

  const accounts = useMemo(() => allAccounts.filter(belongsToActive), [allAccounts, belongsToActive]);
  const posts = useMemo(() => allPosts.filter(belongsToActive), [allPosts, belongsToActive]);
  const inbox = useMemo(() => allInbox.filter(belongsToActive), [allInbox, belongsToActive]);
  const mediaAssets = useMemo(() => allMedia.filter(belongsToActive), [allMedia, belongsToActive]);
  const teamMembers = useMemo(() => allTeam.filter(belongsToActive), [allTeam, belongsToActive]);
  const activityLogs = useMemo(() => allLogs.filter(belongsToActive), [allLogs, belongsToActive]);

  // The preview is a step in the browser history, so the back button returns to the home page
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      setPreviewMode(Boolean(e.state?.preview));
      setMobileDrawerOpen(false);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const openPreview = () => {
    window.history.pushState({ preview: true }, '');
    setPreviewMode(true);
    window.scrollTo({ top: 0 });
  };

  const leavePreview = () => {
    if (window.history.state?.preview) window.history.back();
    else setPreviewMode(false);
    setMobileDrawerOpen(false);
    window.scrollTo({ top: 0 });
  };

  const ensureSignedIn = useCallback((): UserProfile | null => {
    if (user) return user;
    setAuthModalMode('signin');
    return null;
  }, [user]);

  const handleAuthSuccess = (signedInUser: UserProfile, msg: string) => {
    setUser(signedInUser);
    setAuthModalMode(null);
    setPreviewMode(false);
    pushToast(msg);
    refreshWorkspace();
  };

  const handleSignOut = () => {
    logoutAccount();
    clearComposerDraft();
    setEditingPost(null);
    setWorkspace(null);
    setMemberships([]);
    setMaintenance(false);
    setUser(null);
    setPreviewMode(false);
    setLiveBusinesses([]);
    setLiveAccounts([]);
    setLivePosts([]);
    setLiveInbox([]);
    setLiveMedia([]);
    setLiveTeam([]);
    setLiveLogs([]);
    setIntegrations([]);
    setSection('overview');
  };

  const handlePasswordReset = () => {
    // Every earlier session has ended, this one included
    handleSignOut();
    setLinkToken('');
    setAuthModalMode('signin');
    pushToast(lang === 'ar' ? 'كلمة المرور اتغيرت. ادخل بيها دلوقتي' : 'Password changed. Sign in with it now');
  };

  const may = (permission: Permission) => !user || !workspace || workspace.permissions.includes(permission);

  const switchWorkspace = (id: string) => {
    setWorkspaceId(id);
    setSelectedBusinessId('');
    setEditingPost(null);
    setSection('overview');
    refreshWorkspace();
  };

  const retryAfterMaintenance = async () => {
    setMaintenance(false);
    const session = await fetchSession();
    if (!session.user) return;
    setUser(session.user);
    refreshWorkspace();
  };

  /** Runs an action, tells the user when it fails, and says whether it worked. */
  const attempt = async (action: () => Promise<unknown>): Promise<boolean> => {
    try {
      await action();
      return true;
    } catch (err) {
      pushToast(publishErrorText(err, lang, 'Something went wrong'));
      return false;
    }
  };

  const confirmDelete = (ar: string, en: string) => window.confirm(lang === 'ar' ? ar : en);

  // ================= WORKSPACE ACTIONS =================
  const handleLoadStarter = async () => {
    if (!ensureSignedIn()) return;
    setSeeding(true);
    try {
      await apiRequest('/api/seed', { method: 'POST', body: { force: false } });
      await refreshWorkspace();
      triggerHaptic(false);
      pushToast(lang === 'ar' ? 'تمت تهيئة 2 بيزنس بجميع القنوات بنجاح!' : 'Starter businesses synced!');
    } catch (err) {
      pushToast(publishErrorText(err, lang, 'Error'));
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
    brandVoice?: string;
    defaultHashtags?: string[];
  }) => {
    if (!ensureSignedIn()) return;
    try {
      const res = await apiRequest<{ id: string }>('/api/businesses', {
        method: 'POST',
        body: payload,
      });
      await refreshWorkspace();
      setSelectedBusinessId(res.id);
      triggerHaptic(false);
      pushToast(
        lang === 'ar'
          ? `تم إنشاء البيزنس "${payload.name}" والتبديل إليه`
          : `Created & switched to "${payload.name}"`
      );
    } catch (err) {
      const msg = publishErrorText(err, lang, 'Error');
      pushToast(lang === 'ar' ? `تعذر حفظ البيزنس: ${msg}` : `Could not create business: ${msg}`);
      throw err;
    }
  };

  const handleUpdateBusiness = async (
    id: string,
    payload: {
      name: string;
      industry: string;
      brandColor: string;
      timezone: string;
      website?: string;
      description?: string;
      brandVoice?: string;
      defaultHashtags?: string[];
    }
  ) => {
    if (!ensureSignedIn() || id.startsWith('preview-')) return;
    try {
      await apiRequest(`/api/businesses/${id}`, {
        method: 'PATCH',
        body: payload,
      });
      await refreshWorkspace();
      triggerHaptic(false);
      pushToast(
        lang === 'ar'
          ? `تم تحديث بيانات "${payload.name}"`
          : `Updated "${payload.name}"`
      );
    } catch (err) {
      const msg = publishErrorText(err, lang, 'Error');
      pushToast(lang === 'ar' ? `تعذر تحديث البيزنس: ${msg}` : `Could not update business: ${msg}`);
      throw err;
    }
  };

  const handleBulkAssignChannels = async (payload: {
    accountIds: string[];
    businessId?: string;
    newBusiness?: { name: string; industry: string; brandColor: string };
  }) => {
    if (!ensureSignedIn()) return;
    try {
      const res = await apiRequest<{ updatedCount: number; businessId: string; businessName?: string }>(
        '/api/accounts/bulk-assign',
        { method: 'POST', body: payload }
      );
      await refreshWorkspace();
      if (res.businessId) setSelectedBusinessId(res.businessId);
      triggerHaptic(false);
      pushToast(
        lang === 'ar'
          ? `تم نقل ${res.updatedCount} قناة إلى "${res.businessName || 'النشاط التجاري'}" بنجاح`
          : `Moved ${res.updatedCount} channel(s) to "${res.businessName || 'business'}"`
      );
    } catch (err) {
      pushToast(publishErrorText(err, lang, 'Could not organize channels'));
      throw err;
    }
  };

  const handleAutoOrganize = async (accountIds?: string[]) => {
    if (!ensureSignedIn()) return;
    try {
      const res = await apiRequest<{ createdCount: number; assignedCount: number }>(
        '/api/businesses/auto-organize',
        { method: 'POST', body: accountIds?.length ? { accountIds } : {} }
      );
      await refreshWorkspace();
      triggerHaptic(false);
      pushToast(
        res.createdCount > 0
          ? lang === 'ar'
            ? `تم إنشاء ${res.createdCount} نشاط تجاري وتنظيم ${res.assignedCount} قناة تلقائياً!`
            : `Created ${res.createdCount} business(es) and organized ${res.assignedCount} channel(s)!`
          : lang === 'ar'
            ? 'كل الصفحات والقنوات منظمة بالفعل على أنشطة تجارية.'
            : 'All pages and channels are already organized.'
      );
    } catch (err) {
      pushToast(publishErrorText(err, lang, 'Auto-organize failed'));
      throw err;
    }
  };

  const handleMoveChannelBusiness = async (acc: SocialAccount, businessId: string) => {
    if (!ensureSignedIn() || acc.id.startsWith('preview-')) return;
    const done = await attempt(() =>
      apiRequest(`/api/accounts/${acc.id}`, { method: 'PATCH', body: { businessId } })
    );
    if (!done) return;
    await refreshWorkspace();
    const targetName = allBusinesses.find((b) => b.id === businessId)?.name;
    pushToast(
      lang === 'ar'
        ? `تم نقل "${acc.displayName}" إلى "${targetName || 'النشاط المحدد'}"`
        : `Moved "${acc.displayName}" to "${targetName || 'selected business'}"`
    );
  };

  const handleDeleteBusiness = async (id: string) => {
    if (!ensureSignedIn() || id.startsWith('preview-')) return;
    const name = allBusinesses.find((b) => b.id === id)?.name || '';
    const count = (items: { businessId?: string }[]) => items.filter((i) => i.businessId === id).length;
    const [nPosts, nChannels, nMessages, nFiles, nMembers] = [allPosts, allAccounts, allInbox, allMedia, allTeam].map(count);
    if (
      !confirmDelete(
        `تحذف "${name}" وكل اللي جواه؟\n\nمنشورات: ${nPosts}\nقنوات: ${nChannels}\nرسايل: ${nMessages}\nملفات: ${nFiles}\nأعضاء فريق: ${nMembers}\n\nالمنشورات المجدولة مش هتتنشر، ومينفعش ترجع في الحذف.`,
        `Delete "${name}" and everything in it?\n\nPosts: ${nPosts}\nChannels: ${nChannels}\nMessages: ${nMessages}\nFiles: ${nFiles}\nTeam members: ${nMembers}\n\nScheduled posts will not be published. This cannot be undone.`
      )
    ) {
      return;
    }
    try {
      await apiRequest(`/api/businesses/${id}`, { method: 'DELETE' });
      if (selectedBusinessId === id) setSelectedBusinessId('');
      await refreshWorkspace();
      pushToast(lang === 'ar' ? 'تم حذف البيزنس' : 'Business removed');
    } catch (err) {
      pushToast(publishErrorText(err, lang, 'Delete failed'));
    }
  };

  const handleDuplicatePost = (post: SocialPost) => {
    setEditingPost(null);
    setComposerMediaUrl(undefined);
    setComposerDate(undefined);
    const suffix = lang === 'ar' ? ' (نسخة)' : ' (Copy)';
    storeComposerDraft({
      title: post.title ? `${post.title}${suffix}` : '',
      content: post.content || '',
      hashtagsText: (post.hashtags || []).join(' '),
      campaign: post.campaign || '',
      firstComment: post.firstComment || '',
      mediaUrl: post.mediaUrl || '',
      mediaUrls: post.mediaUrls || (post.mediaUrl ? [post.mediaUrl] : []),
      mediaType: post.mediaType || 'none',
      postFormat: post.postFormat || 'post',
      scheduleInput: '',
      selectedPlatforms: post.platforms?.length ? post.platforms : ['facebook', 'instagram'],
      chosenChannels: post.channelIds || {},
      platformOverrides: post.platformOverrides || {},
    });
    setComposerKey((k) => k + 1);
    navigate('composer');
    pushToast(
      lang === 'ar'
        ? 'تم نسخ المنشور إلى الاستوديو، عدّله وانشره أو جدوِله الآن'
        : 'Post copied to Composer. Edit and publish or schedule'
    );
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
      mediaUrls?: string[];
      mediaType: SocialPost['mediaType'];
      postFormat?: PostFormat;
      hashtags: string[];
      campaign?: string;
      firstComment?: string;
      channelIds: SocialPost['channelIds'];
      platformOverrides?: Partial<Record<PlatformId, PlatformOverride>>;
    },
    publishImmediately: boolean
  ): Promise<boolean> => {
    if (!ensureSignedIn()) return false;
    try {
      let targetPostId = payload.id;
      let resolvedBusinessId =
        activeBusinessId && !activeBusinessId.startsWith('preview-') ? activeBusinessId : '';
      if (isAllBusinessesMode && payload.channelIds) {
        const pickedIds = Object.values(payload.channelIds).flat().filter(Boolean) as string[];
        const matchedAccount = allAccounts.find((a) => pickedIds.includes(a.id) && a.businessId);
        if (matchedAccount?.businessId) resolvedBusinessId = matchedAccount.businessId;
      }
      const body = {
        ...payload,
        // Saved as a draft first, so the scheduler cannot pick it up while it is being published
        status: publishImmediately ? 'draft' : payload.status,
        businessId: resolvedBusinessId,
      };

      if (targetPostId && !targetPostId.startsWith('preview-')) {
        await apiRequest(`/api/posts/${targetPostId}`, { method: 'PATCH', body });
      } else {
        const created = await apiRequest<{ id: string }>('/api/posts', { method: 'POST', body });
        targetPostId = created.id;
      }

      if (publishImmediately && targetPostId) {
        setPublishingId(targetPostId);
        try {
          const res = await apiRequest<PublishResponse>(`/api/posts/${targetPostId}/publish`, { method: 'POST' });
          pushToast(summarizePublish(res, lang));
        } catch (err) {
          // The post itself is saved. Keeping it in the composer would create a second copy on the next try
          const reason = publishErrorText(err, lang, 'Publish failed');
          pushToast(lang === 'ar' ? `المنشور اتحفظ في التقويم، لكن النشر ما كملش: ${reason}` : `Saved in the calendar, but publishing did not finish: ${reason}`);
        } finally {
          setPublishingId(null);
        }
      } else {
        pushToast(
          payload.status === 'scheduled'
            ? lang === 'ar'
              ? 'تمت جدولة المنشور بنجاح'
              : 'Post scheduled'
            : lang === 'ar'
              ? 'تم حفظ المنشور'
              : 'Post saved'
        );
      }

      setEditingPost(null);
      setComposerMediaUrl(undefined);
      setComposerDate(undefined);
      await refreshWorkspace();
      triggerHaptic(false);
      return true;
    } catch (err) {
      pushToast(publishErrorText(err, lang, 'Failed to save post'));
      return false;
    }
  };

  const handlePublishExistingPost = async (post: SocialPost) => {
    if (!ensureSignedIn() || post.id.startsWith('preview-')) return;
    if (
      mayDuplicate(post) &&
      !window.confirm(
        lang === 'ar'
          ? 'المحاولة اللي فاتت ممكن تكون وصلت للقناة. راجع القناة الأول. تنشر تاني؟'
          : 'The last attempt may have reached the channel. Check it first. Publish again?'
      )
    ) {
      return;
    }
    setPublishingId(post.id);
    try {
      const res = await apiRequest<PublishResponse>(`/api/posts/${post.id}/publish`, { method: 'POST' });
      triggerHaptic(false);
      pushToast(summarizePublish(res, lang));
    } catch (err) {
      pushToast(publishErrorText(err, lang, 'Publish failed'));
    } finally {
      await refreshWorkspace();
      setPublishingId(null);
    }
  };

  const handleApprovePost = async (post: SocialPost) => {
    if (!ensureSignedIn() || post.id.startsWith('preview-')) return;
    if (!hasUpcomingDate(post)) {
      // Approving now would publish at once, or never: the approver picks the date first
      setEditingPost(post);
      setSection('composer');
      pushToast(lang === 'ar' ? 'حدد ميعاد النشر الأول، وبعدين وافق' : 'Set a publish date first, then approve');
      return;
    }
    if (!(await attempt(() => apiRequest(`/api/posts/${post.id}`, { method: 'PATCH', body: { status: 'scheduled' } })))) return;
    await refreshWorkspace();
    pushToast(lang === 'ar' ? 'تمت الموافقة وجدولة المنشور' : 'Post approved & scheduled');
  };

  const handleRejectPost = async (post: SocialPost, note = '') => {
    if (!ensureSignedIn() || post.id.startsWith('preview-')) return;
    const body = { status: 'draft', approvalNote: note };
    if (!(await attempt(() => apiRequest(`/api/posts/${post.id}`, { method: 'PATCH', body })))) return;
    await refreshWorkspace();
    pushToast(lang === 'ar' ? 'تمت إعادة المنشور للمسودة' : 'Returned to draft');
  };

  const handleDeletePost = async (postId: string) => {
    if (!ensureSignedIn() || postId.startsWith('preview-')) return;
    const post = allPosts.find((p) => p.id === postId);
    const live = post?.status === 'published' || post?.status === 'partial';
    if (
      !confirmDelete(
        `تحذف المنشور "${post?.title || ''}"؟${live ? '\n\nهيتحذف من هنا بس، وهيفضل موجود على المنصات.' : ''}\n\nمينفعش ترجع في الحذف.`,
        `Delete the post "${post?.title || ''}"?${live ? '\n\nIt is only removed from here and stays on the platforms.' : ''}\n\nThis cannot be undone.`
      )
    ) {
      return;
    }
    if (!(await attempt(() => apiRequest(`/api/posts/${postId}`, { method: 'DELETE' })))) return;
    await refreshWorkspace();
    pushToast(lang === 'ar' ? 'تم حذف المنشور' : 'Post deleted');
  };

  const handleGenerateAI = async (params: {
    topic: string;
    tone: string;
    language?: string;
    platforms: PlatformId[];
  }) => {
    if (!ensureSignedIn()) {
      return null;
    }
    try {
      const res = await apiRequest<{
        title: string;
        content: string;
        hashtags: string[];
        firstComment?: string;
        reason?: AiReason;
      }>('/api/ai/generate', {
        method: 'POST',
        body: {
          ...params,
          language: params.language || lang,
          businessName: activeBusiness?.name || 'Novel Social',
          brandVoice: activeBusiness?.brandVoice || '',
          defaultHashtags: activeBusiness?.defaultHashtags || [],
        },
      });
      return {
        title: res.title || '',
        content: res.content || '',
        firstComment: res.firstComment || '',
        hashtags: Array.isArray(res.hashtags) ? res.hashtags : [],
        templateReason: res.reason,
      };
    } catch (err) {
      pushToast(publishErrorText(err, lang, 'Could not write the post'));
      return null;
    }
  };

  const handleReplyInbox = async (item: InboxItem, replyText: string): Promise<boolean> => {
    if (!ensureSignedIn() || item.id.startsWith('preview-')) return false;
    let replyStatus: InboxItem['replyStatus'];
    const stored = await attempt(async () => {
      ({ replyStatus } = await apiRequest<{ replyStatus: InboxItem['replyStatus'] }>(`/api/inbox/${item.id}`, {
        method: 'PATCH',
        body: { replyText },
      }));
    });
    if (!stored) return false;
    await refreshWorkspace();
    const messages = {
      sent: ['تم إرسال الرد', 'Reply sent'],
      failed: ['الرد اتحفظ، لكن الإرسال فشل', 'Reply saved, but sending it failed'],
      saved: ['الرد اتحفظ هنا بس، ما اتبعتش للعميل', 'Reply saved here only. It was not sent to the customer'],
    };
    pushToast(messages[replyStatus || 'saved'][lang === 'ar' ? 0 : 1]);
    return true;
  };

  const handleArchiveInbox = async (item: InboxItem) => {
    if (!ensureSignedIn() || item.id.startsWith('preview-')) return;
    await attempt(() => apiRequest(`/api/inbox/${item.id}`, { method: 'PATCH', body: { status: 'archived' } }));
    await refreshWorkspace();
  };

  const handleSyncMetaInbox = async () => {
    if (!ensureSignedIn()) return;
    await attempt(async () => {
      const res = await apiRequest<{
        imported: number;
        skipped: number;
        channelsScanned: number;
        failedChannels: number;
        dmPermissionMissing: boolean;
      }>('/api/inbox/sync', {
        method: 'POST',
        body: { businessId: isAllBusinessesMode ? '' : activeBusinessId },
      });
      await refreshWorkspace();
      const ar = lang === 'ar';
      if (res.channelsScanned === 0) {
        pushToast(
          ar
            ? 'لا توجد صفحات فيسبوك أو إنستجرام مربوطة بـ OAuth لهذا النشاط.'
            : 'No OAuth-connected Facebook or Instagram channels found for this business.'
        );
        return;
      }
      const parts = [
        res.imported > 0
          ? ar ? `تم سحب ${res.imported} تعليق/رسالة جديدة من Meta!` : `Imported ${res.imported} new comment(s)/DM(s) from Meta!`
          : ar ? `تم فحص ${res.channelsScanned} قناة، لا توجد تعليقات جديدة حالياً.` : `Scanned ${res.channelsScanned} channel(s), no new comments right now.`,
      ];
      if (res.dmPermissionMissing) {
        parts.push(ar ? 'الرسائل الخاصة تحتاج صلاحية pages_messaging في تطبيق Meta' : 'DMs require pages_messaging permission on Meta');
      }
      pushToast(parts.join(' • '));
    });
  };

  const handleUpdateInboxMeta = async (item: InboxItem, patch: { assignedTo?: string; category?: InboxCategory }) => {
    if (!ensureSignedIn() || item.id.startsWith('preview-')) return;
    await attempt(() => apiRequest(`/api/inbox/${item.id}`, { method: 'PATCH', body: patch }));
    await refreshWorkspace();
  };

  const handleToggleBusinessPause = async (biz: Business) => {
    if (!ensureSignedIn() || biz.id.startsWith('preview-')) return;
    const nextPaused = !biz.publishingPaused;
    const ok = await attempt(() =>
      apiRequest(`/api/businesses/${biz.id}`, { method: 'PATCH', body: { publishingPaused: nextPaused } })
    );
    if (!ok) return;
    await refreshWorkspace();
    pushToast(
      nextPaused
        ? lang === 'ar'
          ? `تم إيقاف النشر المجدول مؤقتاً لـ "${biz.name}" (وضع الطوارئ)`
          : `Crisis Pause enabled for "${biz.name}"`
        : lang === 'ar'
          ? `تم استئناف الجدولة التلقائية لـ "${biz.name}"`
          : `Scheduled publishing resumed for "${biz.name}"`
    );
  };

  const handleListApprovalLinks = async (): Promise<ApprovalLink[]> => {
    if (!user) return [];
    try {
      const res = await apiRequest<{ links: ApprovalLink[] }>('/api/approvals/links');
      return res.links || [];
    } catch {
      return [];
    }
  };

  const handleCreateApprovalLink = async (payload: {
    businessId?: string;
    title: string;
    expiresInDays: number;
  }): Promise<ApprovalLink | null> => {
    if (!ensureSignedIn()) return null;
    try {
      const res = await apiRequest<ApprovalLink>('/api/approvals/links', { method: 'POST', body: payload });
      pushToast(lang === 'ar' ? 'تم إنشاء رابط موافقة العميل بنجاح!' : 'Client approval link created!');
      return res;
    } catch (err) {
      pushToast(publishErrorText(err, lang, 'Could not create approval link'));
      return null;
    }
  };

  const handleRevokeApprovalLink = async (id: string) => {
    if (!ensureSignedIn()) return;
    await attempt(() => apiRequest(`/api/approvals/links/${id}`, { method: 'DELETE' }));
    pushToast(lang === 'ar' ? 'تم إلغاء رابط المراجعة' : 'Review link revoked');
  };

  const handleBuildReportSummary = async (payload: {
    rangeLabel: string;
    metrics: { impressions: number; engagements: number; engagementRate: number; publishedCount: number; followers: number };
    topPosts: { title: string; engagements: number }[];
  }) => {
    if (!user) return null;
    try {
      const res = await apiRequest<{ summary: string; recommendations: string[] }>('/api/ai/report-summary', {
        method: 'POST',
        body: {
          ...payload,
          businessName: activeBusiness?.name || 'Novel Social',
          brandVoice: activeBusiness?.brandVoice || '',
          language: lang,
        },
      });
      return { summary: res.summary || '', recommendations: res.recommendations || [] };
    } catch {
      return null;
    }
  };

  const resolvedQueueBusinessId =
    !isAllBusinessesMode && activeBusinessId && !activeBusinessId.startsWith('preview-') ? activeBusinessId : '';

  const handleLoadQueueSlots = useCallback(async (): Promise<{ slots: QueueSlot[]; nextSlots: string[] } | null> => {
    if (!user) return null;
    try {
      const qs = resolvedQueueBusinessId ? `?businessId=${encodeURIComponent(resolvedQueueBusinessId)}` : '';
      return await apiRequest<{ slots: QueueSlot[]; nextSlots: string[] }>(`/api/queue/slots${qs}`);
    } catch {
      return null;
    }
  }, [user, resolvedQueueBusinessId]);

  const handleSaveQueueSlots = async (
    slots: QueueSlot[]
  ): Promise<{ slots: QueueSlot[]; nextSlots: string[] } | null> => {
    if (!ensureSignedIn()) return null;
    try {
      const res = await apiRequest<{ slots: QueueSlot[]; nextSlots: string[] }>('/api/queue/slots', {
        method: 'PUT',
        body: { businessId: resolvedQueueBusinessId, slots },
      });
      pushToast(lang === 'ar' ? 'تم حفظ مواعيد قائمة النشر الذكية!' : 'Smart Queue schedule saved!');
      return res;
    } catch (err) {
      pushToast(publishErrorText(err, lang, 'Could not save queue schedule'));
      return null;
    }
  };

  const handleGetNextQueueSlot = async (): Promise<string | null> => {
    if (!ensureSignedIn()) return null;
    try {
      const res = await apiRequest<{ nextSlotIso: string | null }>('/api/queue/next-slot', {
        method: 'POST',
        body: { businessId: resolvedQueueBusinessId },
      });
      if (!res.nextSlotIso) {
        pushToast(
          lang === 'ar'
            ? 'لم يتم العثور على خانة فاضية. اضبط مواعيد الـ Queue من التقويم'
            : 'No open queue slot found. Configure queue slots in Calendar'
        );
      }
      return res.nextSlotIso || null;
    } catch (err) {
      pushToast(publishErrorText(err, lang, 'Could not find next queue slot'));
      return null;
    }
  };

  const handleLoadBestTimes = useCallback(async (): Promise<{
    source: 'real_data' | 'industry_baseline';
    slots: BestTimeSlot[];
  } | null> => {
    if (!user) return null;
    try {
      const qs = resolvedQueueBusinessId ? `?businessId=${encodeURIComponent(resolvedQueueBusinessId)}` : '';
      return await apiRequest<{ source: 'real_data' | 'industry_baseline'; slots: BestTimeSlot[] }>(
        `/api/queue/best-times${qs}`
      );
    } catch {
      return null;
    }
  }, [user, resolvedQueueBusinessId]);

  const handleRewriteForPlatform = async (input: {
    content: string;
    platform: PlatformId;
    language: string;
  }): Promise<string | null> => {
    if (!ensureSignedIn()) return null;
    try {
      const res = await apiRequest<{ content: string }>('/api/ai/rewrite-platform', {
        method: 'POST',
        body: {
          ...input,
          businessName: activeBusiness?.name || 'Novel Social',
          brandVoice: activeBusiness?.brandVoice || '',
        },
      });
      return res.content || null;
    } catch (err) {
      pushToast(publishErrorText(err, lang, 'Could not rewrite caption'));
      return null;
    }
  };

  const handleSuggestReplies = async (item: InboxItem): Promise<{ suggestions: string[]; templateReason?: AiReason }> => {
    if (!ensureSignedIn()) return { suggestions: [] };
    try {
      const res = await apiRequest<{ suggestions: string[]; reason?: AiReason }>('/api/ai/reply-suggest', {
        method: 'POST',
        body: {
          message: item.message,
          platform: item.platform,
          language: lang,
          businessName: activeBusiness?.name || 'Novel Social',
          brandVoice: activeBusiness?.brandVoice || '',
        },
      });
      return { suggestions: res.suggestions || [], templateReason: res.reason };
    } catch (err) {
      pushToast(publishErrorText(err, lang, 'Could not suggest replies'));
      return { suggestions: [] };
    }
  };

  const handleCreateInboxItem = async (payload: {
    platform: PlatformId;
    type: InboxItem['type'];
    senderName: string;
    senderHandle: string;
    message: string;
    sentiment: InboxItem['sentiment'];
  }): Promise<boolean> => {
    if (!ensureSignedIn()) return false;
    const done = await attempt(() => apiRequest('/api/inbox', {
      method: 'POST',
      body: {
        ...payload,
        businessId: activeBusinessId && !activeBusinessId.startsWith('preview-') ? activeBusinessId : '',
      },
    }));
    if (!done) return false;
    await refreshWorkspace();
    pushToast(lang === 'ar' ? 'تمت إضافة الرسالة لصندوق الوارد' : 'Message added');
    return true;
  };

  const handleAddMedia = async (payload: {
    title: string;
    url: string;
    type: 'image' | 'video';
    folder: string;
    aspectRatio: string;
    tags: string[];
  }): Promise<boolean> => {
    if (!ensureSignedIn()) return false;
    const done = await attempt(() => apiRequest('/api/media', {
      method: 'POST',
      body: {
        ...payload,
        businessId: activeBusinessId && !activeBusinessId.startsWith('preview-') ? activeBusinessId : '',
      },
    }));
    if (!done) return false;
    await refreshWorkspace();
    pushToast(lang === 'ar' ? 'تمت إضافة الملف للمكتبة' : 'Media added');
    return true;
  };

  const handleUploadMediaFile = async (payload: {
    dataUrl: string;
    title: string;
    folder: string;
    aspectRatio: string;
    tags: string[];
  }): Promise<boolean> => {
    if (!ensureSignedIn()) return false;
    const done = await attempt(() => apiRequest('/api/media/upload', {
      method: 'POST',
      body: {
        ...payload,
        businessId: activeBusinessId && !activeBusinessId.startsWith('preview-') ? activeBusinessId : '',
      },
    }));
    if (!done) return false;
    await refreshWorkspace();
    pushToast(lang === 'ar' ? 'تم رفع الصورة بنجاح' : 'Image uploaded');
    return true;
  };

  const handleDeleteMedia = async (id: string) => {
    if (!ensureSignedIn() || id.startsWith('preview-')) return;
    const asset = allMedia.find((m) => m.id === id);
    const used = allPosts.filter((p) => p.mediaUrl && p.mediaUrl === asset?.url).length;
    if (
      !confirmDelete(
        `تحذف "${asset?.title || ''}" من المكتبة؟${used ? `\n\nالملف مستخدم في ${used} منشور، وهيفضل شغال فيهم.` : '\n\nمينفعش ترجع في الحذف.'}`,
        `Delete "${asset?.title || ''}" from the library?${used ? `\n\n${used} post(s) use this file and will keep it.` : '\n\nThis cannot be undone.'}`
      )
    ) {
      return;
    }
    await attempt(() => apiRequest(`/api/media/${id}`, { method: 'DELETE' }));
    await refreshWorkspace();
  };

  const handleAddChannel = async (payload: {
    platform: PlatformId;
    displayName: string;
    handle: string;
    followersCount: number;
    autoPublish: boolean;
    webhookUrl: string;
  }): Promise<boolean> => {
    if (!ensureSignedIn()) return false;
    const done = await attempt(() => apiRequest('/api/accounts', {
      method: 'POST',
      body: {
        ...payload,
        businessId: activeBusinessId && !activeBusinessId.startsWith('preview-') ? activeBusinessId : '',
      },
    }));
    if (!done) return false;
    await refreshWorkspace();
    pushToast(lang === 'ar' ? 'تم ربط القناة بنجاح' : 'Channel connected');
    return true;
  };

  const handleStartOAuth = async (platform: PlatformId) => {
    if (!ensureSignedIn()) return;
    try {
      const qsParams = new URLSearchParams();
      if (activeBusinessId && !activeBusinessId.startsWith('preview-')) {
        qsParams.set('businessId', activeBusinessId);
      }
      if (isNativeAndroid()) {
        qsParams.set('client', 'android');
      }
      const qs = qsParams.toString() ? `?${qsParams.toString()}` : '';
      const res = await apiRequest<{ authorizationUrl: string }>(`/api/oauth/${platform}/start${qs}`);
      if (res.authorizationUrl) {
        await openInAppAuth(res.authorizationUrl);
      }
    } catch (err) {
      pushToast(publishErrorText(err, lang, 'OAuth not configured'));
    }
  };

  const handleRunScheduler = async () => {
    if (!ensureSignedIn()) return;
    try {
      const res = await apiRequest<{ publishedCount: number }>('/api/cron/publish-due', { method: 'POST' });
      await refreshWorkspace();
      pushToast(
        lang === 'ar'
          ? `تم فحص الجدولة، نُشر ${res.publishedCount} منشور مستحق`
          : `Scheduler ran, published ${res.publishedCount} due posts`
      );
    } catch (err) {
      pushToast(publishErrorText(err, lang, 'Scheduler error'));
    }
  };

  const handleToggleChannelStatus = async (acc: SocialAccount) => {
    if (!ensureSignedIn() || acc.id.startsWith('preview-')) return;
    const nextStatus = acc.status === 'connected' ? 'paused' : 'connected';
    await attempt(() => apiRequest(`/api/accounts/${acc.id}`, { method: 'PATCH', body: { status: nextStatus } }));
    await refreshWorkspace();
  };

  const handleToggleAutoPublish = async (acc: SocialAccount) => {
    if (!ensureSignedIn() || acc.id.startsWith('preview-')) return;
    await attempt(() => apiRequest(`/api/accounts/${acc.id}`, { method: 'PATCH', body: { autoPublish: !acc.autoPublish } }));
    await refreshWorkspace();
  };

  const handleSaveWebhook = async (acc: SocialAccount, webhookUrl: string) => {
    if (!ensureSignedIn() || acc.id.startsWith('preview-')) return;
    try {
      await apiRequest(`/api/accounts/${acc.id}`, { method: 'PATCH', body: { webhookUrl } });
      await refreshWorkspace();
      pushToast(lang === 'ar' ? 'تم حفظ رابط الـ Webhook' : 'Webhook saved');
    } catch (err) {
      pushToast(publishErrorText(err, lang, 'Failed to save webhook'));
    }
  };

  const handleDeleteChannel = async (id: string) => {
    if (!ensureSignedIn() || id.startsWith('preview-')) return;
    const channel = allAccounts.find((a) => a.id === id);
    const waiting = allPosts.filter(
      (p) => ['scheduled', 'pending_approval'].includes(p.status) && channel && p.platforms.includes(channel.platform)
    ).length;
    if (
      !confirmDelete(
        `تحذف قناة "${channel?.displayName || ''}"؟${waiting ? `\n\nفيه ${waiting} منشور مستني على المنصة دي وممكن ما يتنشرش.` : ''}\n\nعشان ترجّعها هتحتاج تربطها من جديد.`,
        `Delete the channel "${channel?.displayName || ''}"?${waiting ? `\n\n${waiting} waiting post(s) target this platform and may not be published.` : ''}\n\nTo use it again you will have to link it again.`
      )
    ) {
      return;
    }
    await attempt(() => apiRequest(`/api/accounts/${id}`, { method: 'DELETE' }));
    await refreshWorkspace();
  };

  const handleInviteMember = async (payload: {
    name: string;
    email: string;
    role: TeamMember['role'];
    assignedPlatforms: PlatformId[];
  }): Promise<string | null> => {
    if (!ensureSignedIn()) return null;
    const body = { ...payload, businessId: activeBusinessId && !activeBusinessId.startsWith('preview-') ? activeBusinessId : '' };
    return requestInviteLink('/api/team', body);
  };

  const requestInviteLink = async (path: string, body?: unknown): Promise<string | null> => {
    let url: string | null = null;
    await attempt(async () => {
      url = (await apiRequest<{ inviteUrl: string }>(path, { method: 'POST', body })).inviteUrl;
      await refreshWorkspace();
    });
    return url;
  };

  const handleRenewInvite = async (id: string): Promise<string | null> => {
    if (!ensureSignedIn() || id.startsWith('preview-')) return null;
    return requestInviteLink(`/api/team/${id}/invite`);
  };

  const handleSyncMetrics = async () => {
    await attempt(async () => {
      const res = await apiRequest<{ updated: number; failed: number; viewsMissing: boolean }>('/api/analytics/sync', { method: 'POST' });
      await refreshWorkspace();
      const ar = lang === 'ar';
      const parts = [
        res.updated
          ? ar ? `اتحدثت أرقام ${res.updated} منشور` : `Updated ${res.updated} post(s)`
          : ar ? 'مفيش منشورات على فيسبوك أو إنستجرام اتنشرت من هنا في آخر 30 يوم' : 'No Facebook or Instagram posts were published from here in the last 30 days',
      ];
      if (res.failed) parts.push(ar ? `${res.failed} تعذر تحديثها` : `${res.failed} could not be read`);
      if (res.viewsMissing) parts.push(ar ? 'مرات الظهور محتاجة صلاحية إضافية من Meta' : 'Views need an extra permission from Meta');
      pushToast(parts.join('. '));
    });
  };

  const handleDeleteMember = async (id: string) => {
    if (!ensureSignedIn() || id.startsWith('preview-')) return;
    const member = allTeam.find((m) => m.id === id);
    if (
      !confirmDelete(
        `تشيل "${member?.name || ''}" من الفريق؟ مش هيقدر يدخل مساحة العمل دي تاني إلا بدعوة جديدة.`,
        `Remove "${member?.name || ''}" from the team? They will need a new invitation to get back in.`
      )
    ) {
      return;
    }
    await attempt(() => apiRequest(`/api/team/${id}`, { method: 'DELETE' }));
    await refreshWorkspace();
  };

  const unreadCount = inbox.filter((i) => i.status === 'unread').length;
  const pendingApprovalCount = posts.filter((p) => p.status === 'pending_approval').length;
  const isAdmin = Boolean(user?.role === 'admin');
  const isWorkspaceEmpty = Boolean(
    user && may('owner') && liveBusinesses.length === 0 && liveAccounts.length === 0 && livePosts.length === 0
  );

  const allNavItems: { id: NavSection; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'overview', label: t.nav.overview, icon: <LayoutDashboard size={18} /> },
    { id: 'businesses', label: t.nav.businesses, icon: <Building2 size={18} />, },
    { id: 'composer', label: t.nav.composer, icon: <PenSquare size={18} /> },
    { id: 'calendar', label: t.nav.calendar, icon: <CalendarDays size={18} /> },
    { id: 'inbox', label: t.nav.inbox, icon: <Inbox size={18} />, badge: unreadCount || undefined },
    { id: 'analytics', label: t.nav.analytics, icon: <BarChart3 size={18} /> },
    { id: 'media', label: t.nav.media, icon: <FolderKanban size={18} /> },
    { id: 'channels', label: t.nav.channels, icon: <Link2 size={18} /> },
    { id: 'team', label: t.nav.team, icon: <Users2 size={18} />, badge: pendingApprovalCount || undefined },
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

  const hiddenSections: NavSection[] = [
    ...(may('content') ? [] : (['composer'] as const)),
    ...(may('channels') ? [] : (['channels'] as const)),
    ...(may('publish') ? [] : (['team'] as const)),
  ];
  const navItems = allNavItems.filter((item) => !hiddenSections.includes(item.id));

  const renderWorkspaceSwitcher = () => {
    if (!user || !memberships.length) return null;
    return (
      <select
        id="workspace-switcher-select"
        className="select"
        style={{ width: 'auto', margin: '12px 12px 0', flexShrink: 0 }}
        value={workspace?.id || ''}
        aria-label={lang === 'ar' ? 'مساحة العمل' : 'Workspace'}
        onChange={(e) => {
          setMobileDrawerOpen(false);
          switchWorkspace(e.target.value);
        }}
      >
        <option value="">{lang === 'ar' ? 'مساحتي' : 'My workspace'}</option>
        {memberships.map((m) => (
          <option key={m.id} value={m.id}>
            {[m.ownerName, m.businessName].filter(Boolean).join(' / ')} ({t.team.roles[m.role]})
          </option>
        ))}
      </select>
    );
  };

  const navigate = (next: NavSection) => {
    triggerHaptic(true);
    setSection(next);
    setMobileDrawerOpen(false);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
  };

  const renderBusinessSwitcher = () => {
    if (!allBusinesses.length) return null;
    return (
      <div className="biz-switcher">
        <span
          className="biz-switcher-dot"
          style={{
            background: isAllBusinessesMode
              ? 'linear-gradient(135deg, var(--accent), var(--emerald))'
              : activeBusiness?.brandColor || 'var(--accent)',
          }}
        />
        <select
          id="business-switcher-select"
          className="select biz-switcher-select"
          value={switcherBusinessValue}
          aria-label={t.businesses.activeLabel}
          onChange={(e) => {
            triggerHaptic(true);
            setSelectedBusinessId(e.target.value);
          }}
        >
          {allBusinesses.length > 1 ? (
            <option value={ALL_BUSINESSES_ID}>
              {lang === 'ar'
                ? `كل الأنشطة التجارية (${allBusinesses.length})`
                : `All Businesses (${allBusinesses.length})`}
            </option>
          ) : null}
          {allBusinesses.map((biz) => (
            <option key={biz.id} value={biz.id}>
              {biz.name}
            </option>
          ))}
        </select>
      </div>
    );
  };

  const navGroups: { label: string; ids: NavSection[] }[] = [
    { label: lang === 'ar' ? 'النشر والمحتوى' : 'Publishing', ids: ['overview', 'composer', 'calendar', 'media'] },
    { label: lang === 'ar' ? 'التفاعل والتحليل' : 'Engage & Insights', ids: ['inbox', 'analytics'] },
    { label: lang === 'ar' ? 'الإدارة والربط' : 'Workspace', ids: ['businesses', 'channels', 'team', 'admin'] },
  ];

  const userInitials = (user?.displayName || user?.email || 'NS')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const renderSidebarNav = () => (
    <>
      <div className="sidebar-brand">
        {user ? (
          <Logo tagline={t.brandSubtitle} />
        ) : (
          <button
            type="button"
            className="logo-link"
            onClick={leavePreview}
            aria-label={lang === 'ar' ? 'الرجوع للصفحة الرئيسية' : 'Back to the home page'}
          >
            <Logo tagline={t.brandSubtitle} />
          </button>
        )}
      </div>

      {renderWorkspaceSwitcher()}
      <nav className="sidebar-nav" aria-label="Main navigation">
        {navGroups.map((group) => {
          const items = navItems.filter((item) => group.ids.includes(item.id));
          if (!items.length) return null;
          return (
            <div key={group.label} className="nav-group">
              <div className="nav-group-label">{group.label}</div>
              {items.map((item) => (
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
            </div>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        {runtime === 'android' ? (
          <div className="runtime-pill">
            <span className="runtime-dot" />
            <span>
              {t.banners.androidReady}
              {installedVersion ? ` v${installedVersion.versionName}` : ''}
            </span>
          </div>
        ) : null}
        {runtime === 'android' ? (
          <button
            type="button"
            className={`btn btn-sm ${availableUpdate ? 'btn-primary' : 'btn-secondary'}`}
            style={{ width: '100%' }}
            disabled={checkingUpdate}
            onClick={() => {
              setMobileDrawerOpen(false);
              if (availableUpdate) {
                setUpdateModalOpen(true);
              } else {
                checkForUpdates(false);
              }
            }}
          >
            {availableUpdate ? <Download size={14} /> : <RefreshCw size={14} />}
            <span>
              {checkingUpdate
                ? lang === 'ar'
                  ? 'جاري الفحص...'
                  : 'Checking...'
                : availableUpdate
                  ? lang === 'ar'
                    ? `تحديث جديد متاح (v${availableUpdate.version})`
                    : `Update Available (v${availableUpdate.version})`
                  : lang === 'ar'
                    ? 'التحقق من التحديثات'
                    : 'Check for Updates'}
            </span>
          </button>
        ) : null}
        {user ? (
          <div className="sidebar-user-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
              <span className="user-avatar-circle" aria-hidden="true">
                {userInitials || 'NS'}
              </span>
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
                    fontSize: 11,
                    color: 'var(--text-muted)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {user.email}
                </div>
              </div>
            </div>
            <button
              id="signout-btn"
              className="icon-btn"
              style={{ flexShrink: 0, width: 32, height: 32 }}
              title={t.actions.signOut}
              onClick={handleSignOut}
            >
              <LogOut size={14} />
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

  const renderUpdateModal = () => {
    if (!updateModalOpen || !availableUpdate) return null;
    const notes = lang === 'ar' ? availableUpdate.releaseNotesAr : availableUpdate.releaseNotesEn;
    return (
      <div
        className="modal-backdrop"
        role="dialog"
        aria-modal="true"
        onClick={() => {
          if (!availableUpdate.forceUpdate && !updatingApp) setUpdateModalOpen(false);
        }}
      >
        <div
          className="modal-card auth-modal-card"
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  flexShrink: 0,
                  borderRadius: 12,
                  background: 'var(--accent-soft)',
                  color: 'var(--accent)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Download size={20} />
              </div>
              <div style={{ minWidth: 0 }}>
                <h2 style={{ fontSize: 17, fontWeight: 800, margin: 0 }}>
                  {lang === 'ar' ? 'تحديث جديد متاح!' : 'New Update Available!'}
                </h2>
                <div className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {installedVersion ? `v${installedVersion.versionName} → ` : ''}v{availableUpdate.version}
                </div>
              </div>
            </div>
            {!availableUpdate.forceUpdate && !updatingApp ? (
              <button
                type="button"
                className="icon-btn"
                style={{ flexShrink: 0 }}
                onClick={() => setUpdateModalOpen(false)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            ) : null}
          </div>

          {notes ? (
            <p
              style={{
                fontSize: 13.5,
                lineHeight: 'var(--lh-text)',
                color: 'var(--text-secondary)',
                background: 'var(--bg-subtle)',
                padding: '10px 12px',
                borderRadius: 10,
                marginBottom: 14,
              }}
            >
              {notes}
            </p>
          ) : null}

          {updatePermissionHint ? (
            <div
              style={{
                fontSize: 12.5,
                lineHeight: 'var(--lh-text)',
                color: 'var(--amber)',
                background: 'rgba(217, 119, 6, 0.1)',
                border: '1px solid rgba(217, 119, 6, 0.25)',
                padding: '8px 10px',
                borderRadius: 10,
                marginBottom: 12,
              }}
            >
              {lang === 'ar'
                ? 'بعد تفعيل إذن "تثبيت التطبيقات غير المعروفة" لـ Novel Social في إعدادات الأندرويد، ارجع واضغط زر التحديث بالأسفل.'
                : 'After enabling "Install unknown apps" for Novel Social in Android settings, return and tap Update Now below.'}
            </div>
          ) : null}

          {updatingApp ? (
            <div style={{ marginBottom: 14 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: 12.5,
                  fontWeight: 700,
                  marginBottom: 6,
                }}
              >
                <span>{lang === 'ar' ? 'جاري تحميل التحديث داخل التطبيق...' : 'Downloading update...'}</span>
                <span className="tabular">{updateProgress}%</span>
              </div>
              <div
                style={{
                  height: 8,
                  borderRadius: 99,
                  background: 'var(--bg-subtle)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${Math.max(4, updateProgress)}%`,
                    background: 'var(--accent-fill)',
                    transition: 'width 180ms ease',
                  }}
                />
              </div>
            </div>
          ) : null}

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            {!availableUpdate.forceUpdate && !updatingApp ? (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setUpdateModalOpen(false)}
              >
                {lang === 'ar' ? 'لاحقاً' : 'Later'}
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-primary"
              style={{ flex: '1 1 auto' }}
              disabled={updatingApp}
              onClick={handleInstallUpdate}
            >
              <Download size={15} />
              <span>
                {updatingApp
                  ? lang === 'ar'
                    ? `جاري التحميل ${updateProgress}%`
                    : `Downloading ${updateProgress}%`
                  : lang === 'ar'
                    ? 'تحميل وتثبيت التحديث الآن'
                    : 'Download & Install Now'}
              </span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  // Public External Client Review Portal (no login required)
  if (reviewToken) {
    return (
      <ClientReviewPage
        token={reviewToken}
        lang={lang}
        theme={theme}
        onToggleLang={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
        onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
      />
    );
  }

  if (maintenance) {
    return (
      <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 20 }}>
        <div className="card card-pad" style={{ maxWidth: 440, textAlign: 'center', display: 'grid', gap: 14, justifyItems: 'center' }}>
          <Wrench size={34} style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <h1 style={{ margin: 0, fontSize: 21 }}>{lang === 'ar' ? 'التطبيق في صيانة' : 'Under maintenance'}</h1>
          <p style={{ margin: 0, fontSize: 14.5, lineHeight: 'var(--lh-text)', color: 'var(--text-secondary)' }}>
            {lang === 'ar'
              ? 'راجعين بعد شوية. شغلك محفوظ، والمنشورات المجدولة هتتنشر أول ما الصيانة تخلص.'
              : 'Back soon. Your work is safe, and scheduled posts go out as soon as maintenance ends.'}
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button type="button" className="btn btn-primary" onClick={retryAfterMaintenance}>
              <RefreshCw size={15} /> {lang === 'ar' ? 'جرّب تاني' : 'Try again'}
            </button>
            <button type="button" className="btn btn-subtle" onClick={handleSignOut}>{t.actions.signOut}</button>
          </div>
        </div>
      </main>
    );
  }

  if (!authReady) return <Splash label={lang === 'ar' ? 'جاري التحميل' : 'Loading'} />;

  // Unauthenticated Landing Page (Web) or Native Auth Screen (Android)
  if (authReady && !user && !previewMode) {
    if (runtime === 'android') {
      return (
        <>
          {availableUpdate ? (
            <div
              role="status"
              className="banner banner-accent"
              style={{ margin: '10px 12px 0', padding: '10px 14px', borderRadius: 12 }}
            >
              <span style={{ fontSize: 13, fontWeight: 700, flex: 1 }}>
                {lang === 'ar'
                  ? `تحديث جديد متاح لتطبيق Novel Social (v${availableUpdate.version})`
                  : `New Novel Social update available (v${availableUpdate.version})`}
              </span>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setUpdateModalOpen(true)}
              >
                <Download size={13} /> {lang === 'ar' ? 'تحديث الآن' : 'Update'}
              </button>
            </div>
          ) : null}
          <AuthModal
            lang={lang}
            theme={theme}
            initialMode="signin"
            standalone
            onToggleLang={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
            onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
            onSuccess={handleAuthSuccess}
          />
          {renderUpdateModal()}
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
          onTryPreview={openPreview}
        />
        {authModalMode ? (
          <AuthModal
            lang={lang}
            theme={theme}
            key={authModalMode}
            initialMode={authModalMode}
            linkToken={linkToken}
            onPasswordReset={handlePasswordReset}
            onClose={() => setAuthModalMode(null)}
            onSuccess={handleAuthSuccess}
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
      <aside className="sidebar on-indigo">{renderSidebarNav()}</aside>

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
            {may('content') && section !== 'composer' && section !== 'overview' ? (
              <button
                id="topbar-new-post-btn"
                className="btn btn-emerald btn-sm topbar-quick-post"
                onClick={() => navigate('composer')}
              >
                <PenSquare size={14} />
                <span>{t.actions.newPost}</span>
              </button>
            ) : null}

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
          {availableUpdate ? (
            <div role="status" className="banner banner-accent" style={{ padding: '12px 14px' }}>
              <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                <strong style={{ display: 'block', fontSize: 13.5 }}>
                  {lang === 'ar'
                    ? `يتوفر تحديث جديد لتطبيق Novel Social (الإصدار v${availableUpdate.version})`
                    : `New Novel Social update available (v${availableUpdate.version})`}
                </strong>
                <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  {lang === 'ar'
                    ? availableUpdate.releaseNotesAr || 'تحسينات جديدة وإصلاحات للأداء.'
                    : availableUpdate.releaseNotesEn || 'New improvements and bug fixes.'}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setUpdateModalOpen(true)}
              >
                <Download size={14} /> {lang === 'ar' ? 'تحديث من داخل التطبيق' : 'Update Now'}
              </button>
            </div>
          ) : null}

          {globalAnnouncement ? (
            <div role="status" className="banner banner-accent" style={{ padding: '10px 14px' }}>
              <span style={{ fontSize: 13.5, fontWeight: 600 }}>{globalAnnouncement}</span>
            </div>
          ) : null}

          {!user && authReady ? (
            <div className="banner banner-accent">
              <div style={{ flex: 1, minWidth: 200 }}>
                <strong style={{ fontSize: 14 }}>{t.banners.previewTitle}</strong>{' '}
                <span style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>{t.banners.previewDesc}</span>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn btn-primary btn-sm" onClick={() => setAuthModalMode('signup')}>
                  {lang === 'ar' ? 'إنشاء حساب' : 'Sign Up'}
                </button>
                <button id="preview-exit-btn" className="btn btn-secondary btn-sm" onClick={leavePreview}>
                  <ArrowRight size={14} className="back-arrow" /> {lang === 'ar' ? 'الصفحة الرئيسية' : 'Home page'}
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
              userName={user?.displayName}
              onNavigate={navigate}
              onApprovePost={handleApprovePost}
              mayEdit={may('content')}
              mayPublish={may('publish')}
              mayManageChannels={may('channels')}
              onPublishPost={handlePublishExistingPost}
              publishingId={publishingId}
            />
          )}

          {section === 'businesses' && (
            <BusinessesView
              t={t}
              lang={lang}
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
              onUpdateBusiness={handleUpdateBusiness}
              onDeleteBusiness={handleDeleteBusiness}
              onBulkAssignChannels={handleBulkAssignChannels}
              onAutoOrganize={handleAutoOrganize}
              mayManage={may('owner')}
            />
          )}

          {section === 'composer' && (
            <ComposerView
              key={composerKey}
              t={t}
              lang={lang}
              activeBusiness={isAllBusinessesMode ? null : activeBusiness}
              accounts={accounts}
              mediaAssets={mediaAssets}
              existingPosts={posts}
              initialMediaUrl={composerMediaUrl}
              initialScheduledDate={composerDate}
              editingPost={editingPost}
              mayPublish={may('publish')}
              onClearEditing={() => {
                setEditingPost(null);
                setComposerMediaUrl(undefined);
                setComposerDate(undefined);
              }}
              onSavePost={handleSavePost}
              onGenerateAI={handleGenerateAI}
              onGetNextQueueSlot={user ? handleGetNextQueueSlot : undefined}
              onLoadBestTimes={user ? handleLoadBestTimes : undefined}
              onRewriteForPlatform={user ? handleRewriteForPlatform : undefined}
            />
          )}

          {section === 'calendar' && (
            <CalendarView
              t={t}
              lang={lang}
              activeBusiness={isAllBusinessesMode ? null : activeBusiness}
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
              onDuplicatePost={handleDuplicatePost}
              onPublishPost={handlePublishExistingPost}
              onDeletePost={handleDeletePost}
              onToggleBusinessPause={may('owner') ? handleToggleBusinessPause : undefined}
              onListApprovalLinks={user ? handleListApprovalLinks : undefined}
              onCreateApprovalLink={user ? handleCreateApprovalLink : undefined}
              onRevokeApprovalLink={user ? handleRevokeApprovalLink : undefined}
              onLoadQueueSlots={user ? handleLoadQueueSlots : undefined}
              onSaveQueueSlots={user ? handleSaveQueueSlots : undefined}
              mayEdit={may('content')}
              mayPublish={may('publish')}
              publishingId={publishingId}
            />
          )}

          {section === 'inbox' && (
            <InboxView
              t={t}
              lang={lang}
              items={inbox}
              teamMembers={teamMembers}
              mayReply={may('content')}
              onReply={handleReplyInbox}
              onArchive={handleArchiveInbox}
              onSyncInbox={user ? handleSyncMetaInbox : undefined}
              onUpdateMeta={user ? handleUpdateInboxMeta : undefined}
              onSuggestReplies={handleSuggestReplies}
              onCreateMessage={handleCreateInboxItem}
            />
          )}

          {section === 'analytics' && (
            <AnalyticsView
              t={t}
              lang={lang}
              activeBusiness={isAllBusinessesMode ? null : activeBusiness}
              accounts={accounts}
              posts={posts}
              onSync={user ? handleSyncMetrics : undefined}
              onBuildReportSummary={user ? handleBuildReportSummary : undefined}
            />
          )}

          {section === 'media' && (
            <MediaLibraryView
              t={t}
              lang={lang}
              onNotice={pushToast}
              assets={mediaAssets}
              onUseAsset={(asset) => {
                setComposerMediaUrl(asset.url);
                navigate('composer');
              }}
              onAddAsset={handleAddMedia}
              onUploadFile={handleUploadMediaFile}
              onDeleteAsset={handleDeleteMedia}
              mayEdit={may('content')}
            />
          )}

          {section === 'channels' && (
            <ChannelsView
              t={t}
              lang={lang}
              accounts={accounts}
              businesses={allBusinesses}
              integrations={integrations}
              onAddChannel={handleAddChannel}
              onStartOAuth={handleStartOAuth}
              onRunScheduler={handleRunScheduler}
              onToggleStatus={handleToggleChannelStatus}
              onToggleAutoPublish={handleToggleAutoPublish}
              onSaveWebhook={handleSaveWebhook}
              onMoveChannelBusiness={handleMoveChannelBusiness}
              onOpenBusinesses={() => navigate('businesses')}
              onDeleteChannel={handleDeleteChannel}
              mayLink={may('owner')}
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
              onRenewInvite={handleRenewInvite}
              mayManage={may('owner')}
              mayPublish={may('publish')}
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
              onSettingsUpdated={(s) => setGlobalAnnouncement(s.announcement || '')}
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
          <LayoutDashboard size={21} />
          <span>{t.nav.overview}</span>
        </button>
        <button
          className={`mobile-tab ${section === 'inbox' ? 'active' : ''}`}
          onClick={() => navigate('inbox')}
        >
          <span style={{ position: 'relative', display: 'inline-flex' }}>
            <Inbox size={21} />
            {unreadCount > 0 ? <span className="mobile-tab-dot" /> : null}
          </span>
          <span>{t.nav.inbox}</span>
        </button>
        {may('content') ? (
          <button className="mobile-tab mobile-tab-create" onClick={() => navigate('composer')}>
            <span className="mobile-create-icon">
              <PenSquare size={22} />
            </span>
            <span>{t.actions.newPost}</span>
          </button>
        ) : null}
        <button
          className={`mobile-tab ${section === 'calendar' ? 'active' : ''}`}
          onClick={() => navigate('calendar')}
        >
          <CalendarDays size={21} />
          <span>{t.nav.calendar}</span>
        </button>
        <button
          className={`mobile-tab ${
            ['businesses', 'analytics', 'media', 'channels', 'team', 'admin'].includes(section) ? 'active' : ''
          }`}
          onClick={() => setMobileDrawerOpen(true)}
        >
          <Menu size={21} />
          <span>{lang === 'ar' ? 'المزيد' : 'More'}</span>
        </button>
      </nav>

      {mobileDrawerOpen ? (
        <div className="mobile-drawer-backdrop" onClick={() => setMobileDrawerOpen(false)}>
          <div className="mobile-drawer on-indigo" onClick={(e) => e.stopPropagation()}>
            {renderSidebarNav()}
            <button
              className="icon-btn drawer-close"
              onClick={() => setMobileDrawerOpen(false)}
              aria-label="Close menu"
            >
              <X size={18} />
            </button>
          </div>
        </div>
      ) : null}

      {authModalMode ? (
        <AuthModal
          lang={lang}
          theme={theme}
          key={authModalMode}
          initialMode={authModalMode}
          linkToken={linkToken}
          onPasswordReset={handlePasswordReset}
          onClose={() => setAuthModalMode(null)}
          onSuccess={handleAuthSuccess}
        />
      ) : null}

      {renderUpdateModal()}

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
