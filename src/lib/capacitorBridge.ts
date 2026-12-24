import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { ThemeMode } from '../types/social';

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

export async function openInAppAuth(url: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await Browser.open({
        url,
        presentationStyle: 'popover',
        toolbarColor: '#F6F3ED',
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
