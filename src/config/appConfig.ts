/**
 * Unified application configuration for Wasel (cairo-chat-app).
 * Edit values here without touching UI components.
 */
export const APP_CONFIG = {
  APP_NAME: 'واصل',
  ADMIN_EMAIL: 'aspicy27@gmail.com',
  SUPPORT_EMAIL: 'aspicy27@gmail.com',
  SUPPORT_WHATSAPP: '201110986333',
  /** Optional WhatsApp Cloud API / webhook endpoint for future integration */
  SUPPORT_WEBHOOK_URL: '',
  DEVELOPER_NAME: 'Ali Ismail',
  COPYRIGHT_TEXT: '© 2026 واصل — تطوير وإدارة: Ali Ismail',
  DEFAULT_FIREBASE_PROJECT_ID: 'cairo-chat-app',
  ONLINE_WINDOW_MS: 3 * 60 * 1000,
} as const;

export interface WaselNativeBridge {
  platform?: 'android' | 'ios';
  version?: string;
  supportsBluetoothClassic?: boolean;
  supportsWifiDirect?: boolean;
  openExternal?: (url: string) => void;
  sendBluetoothMessage?: (payload: string) => Promise<void> | void;
  scanBluetoothPeers?: () => Promise<Array<{ id: string; name: string }>> | Array<{ id: string; name: string }>;
}

declare global {
  interface Window {
    WaselNative?: WaselNativeBridge;
  }
}

export function getNativeBridge(): WaselNativeBridge | null {
  try {
    if (typeof window !== 'undefined' && window.WaselNative && typeof window.WaselNative === 'object') {
      return window.WaselNative;
    }
    return null;
  } catch {
    return null;
  }
}

export function isNativeApk(): boolean {
  const bridge = getNativeBridge();
  return Boolean(bridge);
}

export function openSafeExternal(url: string): void {
  const bridge = getNativeBridge();
  if (bridge?.openExternal) {
    try {
      bridge.openExternal(url);
      return;
    } catch {
      // Fallback to browser link
    }
  }
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.click();
}
