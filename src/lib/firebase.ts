import { Analytics, getAnalytics, isSupported as isAnalyticsSupported } from 'firebase/analytics';
import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  Firestore,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { LIMITS } from '../types/social';

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyAC0w4QiirDEBozkPt1K8qgQBTCsgO-2qk',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'cairo-chat-app.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'cairo-chat-app',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'cairo-chat-app.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '447871793842',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:447871793842:web:c86c7fbb0aebe5a25aa7ab',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-5Q9QEWR1X9',
};

const envDatabaseId = (import.meta.env.VITE_FIREBASE_DATABASE_ID || '').trim();
export const FIRESTORE_DATABASE_ID = envDatabaseId || '(default)';
export const FIREBASE_CONFIG_PROJECT_ID = firebaseConfig.projectId;

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

let dbInstance: Firestore;
try {
  const cacheSettings = {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
  };
  dbInstance =
    FIRESTORE_DATABASE_ID !== '(default)'
      ? initializeFirestore(app, cacheSettings, FIRESTORE_DATABASE_ID)
      : initializeFirestore(app, cacheSettings);
} catch {
  dbInstance =
    FIRESTORE_DATABASE_ID !== '(default)'
      ? getFirestore(app, FIRESTORE_DATABASE_ID)
      : getFirestore(app);
}
export const db = dbInstance;

// Initialize Analytics safely (never crashes on GitHub Pages, ad-blockers, or offline mode)
export let analytics: Analytics | null = null;
if (typeof window !== 'undefined' && firebaseConfig.measurementId) {
  void isAnalyticsSupported()
    .then((supported) => {
      if (!supported) return;
      try {
        analytics = getAnalytics(app);
      } catch {
        analytics = null;
      }
    })
    .catch(() => {
      analytics = null;
    });
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function sanitizeHttpsUrl(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (!trimmed.startsWith('https://')) return '';
  return trimmed.slice(0, LIMITS.URL_MAX);
}

export function sanitizeImageValue(
  raw?: string | null,
  maxDataLen: number = LIMITS.IMAGE_DATA_MAX
): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('https://')) return trimmed.slice(0, LIMITS.URL_MAX);
  if (trimmed.startsWith('data:image/') && trimmed.length <= maxDataLen) return trimmed;
  return '';
}

export function sanitizeText(raw: string, max: number): string {
  return String(raw ?? '').normalize('NFC').trim().slice(0, max);
}

export function isValidFirestoreId(id: string): boolean {
  return id.length >= 1 && id.length <= LIMITS.ID_MAX && /^[a-zA-Z0-9_-]+$/.test(id);
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}
