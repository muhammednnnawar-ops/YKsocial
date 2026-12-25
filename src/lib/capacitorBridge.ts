import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { ThemeMode } from '../types/social';

export interface InstalledAppVersion {
  versionName: string;
  versionCode: number;
  packageName: string;
}

export interface AppVersionManifest {
  version: string;
  versionCode: number;
  apkUrl: string;
  releaseNotesAr?: string;
  releaseNotesEn?: string;
  forceUpdate?: boolean;
}

interface AppUpdaterPlugin {
  getAppVersion(): Promise<InstalledAppVersion>;
  downloadAndInstall(options: { url: string }): Promise<{ status: 'installing' | 'permission_required' }>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (data: { progress: number; downloadedBytes: number; totalBytes: number }) => void
  ): Promise<PluginListenerHandle>;
}

const AppUpdater = registerPlugin<AppUpdaterPlugin>('AppUpdater');

const CUSTOM_SERVER_KEY = 'novel_social_api_base_url';
const DEFAULT_NATIVE_API_URL = 'https://social.novelallin.com';

export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function getRuntimePlatform(): 'android' | 'ios' | 'web' {
  try {
    const p = Capacitor.getPlatform();
    if (p === 'android' || p === 'ios') return p;
    return 'web';
  } catch {
    return 'web';
  }
}

export function getCustomServerUrl(): string {
  try {
    return localStorage.getItem(CUSTOM_SERVER_KEY) || '';
  } catch {
    return '';
  }
}

export function setCustomServerUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/$/, '');
    if (!clean) {
      localStorage.removeItem(CUSTOM_SERVER_KEY);
    } else {
      localStorage.setItem(CUSTOM_SERVER_KEY, clean);
    }
  } catch {
    // Ignore storage restrictions
  }
}

export function getApiBaseUrl(): string {
  const custom = getCustomServerUrl();
  if (custom) return custom;
  const envBase = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/$/, '');
  if (envBase) return envBase;
  if (Capacitor.isNativePlatform()) {
    return DEFAULT_NATIVE_API_URL;
  }
  return '';
}

export async function getInstalledAppVersion(): Promise<InstalledAppVersion | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await AppUpdater.getAppVersion();
  } catch {
    return null;
  }
}

export async function fetchLatestAppVersion(): Promise<AppVersionManifest | null> {
  try {
    const base = getApiBaseUrl();
    const res = await fetch(`${base}/api/app/version?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as AppVersionManifest;
    if (!data || typeof data.versionCode !== 'number') return null;
    return data;
  } catch {
    return null;
  }
}

export async function downloadAndInstallUpdate(
  url: string,
  onProgress?: (progress: number) => void
): Promise<'installing' | 'permission_required'> {
  if (!isNativeAndroid()) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return 'installing';
  }
  let listener: PluginListenerHandle | null = null;
  try {
    if (onProgress) {
      listener = await AppUpdater.addListener('downloadProgress', (data) => {
        if (typeof data?.progress === 'number') {
          onProgress(data.progress);
        }
      });
    }
    const res = await AppUpdater.downloadAndInstall({ url });
    return res?.status || 'installing';
  } finally {
    if (listener) {
      await listener.remove().catch(() => {});
    }
  }
}

export async function openInAppAuth(url: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      const isLight =
        typeof document !== 'undefined' &&
        document.documentElement.getAttribute('data-theme') === 'light';
      await Browser.open({
        url,
        presentationStyle: 'popover',
        toolbarColor: isLight ? '#F6F3ED' : '#181B22',
      });
      return;
    } catch {
      // Fallback to window redirect
    }
  }
  window.location.href = url;
}

export async function closeInAppBrowser(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await Browser.close();
  } catch {
    // Browser may already be closed
  }
}

export function registerDeepLinkHandler(onUrl: (url: string) => void): () => void {
  if (!Capacitor.isNativePlatform()) return () => {};
  let removed = false;
  let handle: { remove: () => Promise<void> } | null = null;
  CapacitorApp.addListener('appUrlOpen', (event) => {
    if (event?.url) onUrl(event.url);
  })
    .then((h) => {
      if (removed) h.remove();
      else handle = h;
    })
    .catch(() => {});
  return () => {
    removed = true;
    handle?.remove();
  };
}

export async function syncNativeStatusBar(theme: ThemeMode): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await StatusBar.setStyle({
      style: theme === 'dark' ? Style.Dark : Style.Light,
    });
    if (Capacitor.getPlatform() === 'android') {
      await StatusBar.setBackgroundColor({
        color: theme === 'dark' ? '#111317' : '#F6F3ED',
      });
    }
  } catch {
    // Non-fatal in webviews without StatusBar plugin
  }
}

export async function triggerHaptic(light = true): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await Haptics.impact({
      style: light ? ImpactStyle.Light : ImpactStyle.Medium,
    });
  } catch {
    // Non-fatal
  }
}

export function registerAndroidBackHandler(onBack: () => boolean): () => void {
  if (!isNativeAndroid()) return () => {};
  let removed = false;
  let listenerHandle: { remove: () => Promise<void> } | null = null;
  CapacitorApp.addListener('backButton', () => {
    const handled = onBack();
    if (!handled) {
      CapacitorApp.exitApp();
    }
  })
    .then((handle) => {
      if (removed) {
        handle.remove();
      } else {
        listenerHandle = handle;
      }
    })
    .catch(() => {});

  return () => {
    removed = true;
    listenerHandle?.remove();
  };
}
