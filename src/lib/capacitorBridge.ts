import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { ThemeMode } from '../types/social';

const CUSTOM_SERVER_KEY = 'yksocial_api_base_url';
const DEFAULT_NATIVE_API_URL = 'https://yksocial-432698209196.europe-west2.run.app';

export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function getRuntimePlatform(): 'android' | 'web' {
  return isNativeAndroid() ? 'android' : 'web';
}

export function getCustomServerUrl(): string {
  try {
    return window.localStorage.getItem(CUSTOM_SERVER_KEY) || '';
  } catch {
    return '';
  }
}

export function setCustomServerUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/$/, '');
    if (!clean) {
      window.localStorage.removeItem(CUSTOM_SERVER_KEY);
    } else {
      window.localStorage.setItem(CUSTOM_SERVER_KEY, clean);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getApiBaseUrl(): string {
  const custom = getCustomServerUrl();
  if (custom && /^https?:\/\//i.test(custom)) {
    return custom;
  }
  const configured = import.meta.env.VITE_API_BASE_URL;
  if (configured && typeof configured === 'string') {
    return configured.replace(/\/$/, '');
  }
  if (isNativeAndroid()) {
    return DEFAULT_NATIVE_API_URL;
  }
  return '';
}

export async function syncNativeStatusBar(theme: ThemeMode): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await StatusBar.setStyle({
      style: theme === 'dark' ? Style.Dark : Style.Light,
    });
    await StatusBar.setBackgroundColor({
      color: theme === 'dark' ? '#111317' : '#F7F6F2',
    });
  } catch {
    // Non-fatal outside native runtime
  }
}

export async function triggerHaptic(light = true): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await Haptics.impact({
      style: light ? ImpactStyle.Light : ImpactStyle.Medium,
    });
  } catch {
    // Ignore when unavailable
  }
}

export function registerAndroidBackHandler(onBack: () => boolean): () => void {
  if (!isNativeAndroid()) return () => {};
  let removed = false;
  const handlePromise = CapApp.addListener('backButton', ({ canGoBack }) => {
    const handled = onBack();
    if (!handled && !canGoBack) {
      CapApp.minimizeApp();
    }
  });
  return () => {
    if (removed) return;
    removed = true;
    handlePromise.then((h) => h.remove()).catch(() => {});
  };
}
