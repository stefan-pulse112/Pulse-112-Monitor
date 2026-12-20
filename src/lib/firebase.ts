import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  Timestamp,
  doc,
  getDocFromServer,
  getFirestore,
} from 'firebase/firestore';

export const FIRESTORE_DATABASE_ID =
  'ai-studio-android-pulse112-d2d65003-049e-4b48-b400-14b3267dfec3';

const firebaseConfig = {
  apiKey: 'AIzaSyAd7gbUeFfFt_m86JrAGIYRF5RkDbnChrg',
  authDomain: 'gen-lang-client-0235028277.firebaseapp.com',
  projectId: 'gen-lang-client-0235028277',
  storageBucket: 'gen-lang-client-0235028277.firebasestorage.app',
  messagingSenderId: '186556327880',
  appId: '1:186556327880:web:fbce11e751da4ef74d82fd',
};

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, FIRESTORE_DATABASE_ID);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): Error {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error:', JSON.stringify(errInfo));
  return new Error(JSON.stringify(errInfo));
}

export function getFriendlyAuthErrorNl(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  if (code === 'auth/popup-closed-by-user') {
    return 'Inloggen geannuleerd.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Pop-up geblokkeerd door Safari. Sta pop-ups toe voor deze site en probeer opnieuw.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Dit domein staat nog niet op de lijst met geautoriseerde domeinen in Firebase Auth.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Netwerkfout tijdens inloggen. Controleer je internetverbinding.';
  }
  return 'Inloggen met Google mislukt. Probeer het opnieuw.';
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutFirebase() {
  return signOut(auth);
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'app_config', 'global'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Firebase client is offline — controleer netwerk of domeinconfiguratie.');
    }
    return false;
  }
}

export function toMillis(value: unknown, fallback = Date.now()): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Timestamp) return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (
    typeof value === 'object' &&
    value !== null &&
    'seconds' in value &&
    typeof (value as { seconds?: unknown }).seconds === 'number'
  ) {
    return (value as { seconds: number }).seconds * 1000;
  }
  return fallback;
}
