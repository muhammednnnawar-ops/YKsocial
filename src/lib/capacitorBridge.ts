import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { ThemeMode } from '../types/social';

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

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL;
  if (configured && typeof configured === 'string') {
    return configured.replace(/\/$/, '');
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
