import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  inMemoryPersistence,
  setPersistence,
  signOut,
} from 'firebase/auth';
import {
  doc,
  DocumentData,
  DocumentReference,
  DocumentSnapshot,
  enableNetwork,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  getFirestore,
  initializeFirestore,
  Query,
  QuerySnapshot,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import prodFirebaseConfig from '../firebase-applet-config.json';
import testFirebaseConfig from '../firebase-test-config.json';

const isTestBuildTarget =
  (import.meta.env ? import.meta.env.VITE_FIREBASE_TARGET : undefined) === 'taba-test';
const activeFirebaseConfig = isTestBuildTarget ? testFirebaseConfig : prodFirebaseConfig;

const app = initializeApp(activeFirebaseConfig);
const targetDbId =
  activeFirebaseConfig.firestoreDatabaseId && activeFirebaseConfig.firestoreDatabaseId !== '(default)'
    ? activeFirebaseConfig.firestoreDatabaseId
    : undefined;

function isEmbeddedIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

function createFirestoreInstance() {
  const settings = isEmbeddedIframe()
    ? {
        experimentalForceLongPolling: true,
        experimentalLongPollingOptions: { timeoutSeconds: 15 },
        ignoreUndefinedProperties: true,
      }
    : {
        experimentalAutoDetectLongPolling: true,
        ignoreUndefinedProperties: true,
      };
  try {
    return targetDbId
      ? initializeFirestore(app, settings, targetDbId)
      : initializeFirestore(app, settings);
  } catch {
    return targetDbId ? getFirestore(app, targetDbId) : getFirestore(app);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const storage = getStorage(app);

export async function createStaffAuthCredential(
  authEmailAlias: string,
  password: string
): Promise<string> {
  const secondaryAppName = `taba-staff-prov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const secondaryApp = initializeApp(activeFirebaseConfig, secondaryAppName);
  const secondaryAuth = getAuth(secondaryApp);
  try {
    await setPersistence(secondaryAuth, inMemoryPersistence);
    const cred = await createUserWithEmailAndPassword(secondaryAuth, authEmailAlias, password);
    const uid = cred.user.uid;
    await signOut(secondaryAuth);
    return uid;
  } finally {
    await deleteApp(secondaryApp).catch(() => {});
  }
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

export type ClassifiedFirebaseReason =
  | 'quota_exceeded'
  | 'offline'
  | 'permission_denied'
  | 'unauthorized_domain'
  | 'user_disabled'
  | 'operation_not_allowed'
  | 'invalid_credential'
  | 'too_many_requests'
  | 'invalid_config'
  | 'unknown';

export interface ClassifiedFirebaseError {
  code: string;
  reason: ClassifiedFirebaseReason;
  messageAr: string;
}

export function classifyFirebaseError(
  error: unknown,
  hostnameOverride?: string
): ClassifiedFirebaseError {
  const code = String((error as { code?: string })?.code ?? '').trim();
  const msg = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  const hostname =
    hostnameOverride ?? (typeof window !== 'undefined' ? window.location.hostname : '');

  if (
    code === 'resource-exhausted' ||
    code === 'firestore/resource-exhausted' ||
    msg.includes('quota exceeded') ||
    msg.includes('resource-exhausted')
  ) {
    return {
      code: code || 'resource-exhausted',
      reason: 'quota_exceeded',
      messageAr:
        'تم استهلاك الحصة اليومية لقاعدة بيانات Firestore (Quota Exceeded). تُجدد الحصة تلقائيًا عند منتصف الليل بتوقيت المحيط الهادئ أو عند الترقية لخطة Blaze.',
    };
  }

  if (
    code === 'auth/network-request-failed' ||
    code === 'unavailable' ||
    code === 'firestore/unavailable' ||
    msg.includes('network-request-failed') ||
    msg.includes('client is offline') ||
    msg.includes('unavailable')
  ) {
    return {
      code: code || 'unavailable',
      reason: 'offline',
      messageAr:
        'تعذر الاتصال بخادم Firebase حاليًا. تحقق من اتصال الإنترنت أو استقرار الشبكة ثم أعد المحاولة.',
    };
  }

  if (
    code === 'auth/unauthorized-domain' ||
    msg.includes('unauthorized-domain')
  ) {
    return {
      code: 'auth/unauthorized-domain',
      reason: 'unauthorized_domain',
      messageAr: `النطاق الحالي (${hostname || 'غير معروف'}) غير مضاف في Authorized Domains داخل إعدادات Firebase Authentication.`,
    };
  }

  if (code === 'auth/user-disabled' || msg.includes('user-disabled')) {
    return {
      code: 'auth/user-disabled',
      reason: 'user_disabled',
      messageAr: 'هذا الحساب معطل حاليًا في Firebase Authentication. تواصل مع المالك لتفعيله.',
    };
  }

  if (code === 'auth/operation-not-allowed' || msg.includes('operation-not-allowed')) {
    return {
      code: 'auth/operation-not-allowed',
      reason: 'operation_not_allowed',
      messageAr: 'تسجيل الدخول بالبريد وكلمة المرور غير مفعّل حاليًا في مشروع Firebase Authentication.',
    };
  }

  if (
    code === 'auth/wrong-password' ||
    code === 'auth/invalid-credential' ||
    code === 'auth/user-not-found' ||
    code === 'auth/invalid-login-credentials'
  ) {
    return {
      code,
      reason: 'invalid_credential',
      messageAr: 'اسم المستخدم أو كلمة المرور غير صحيحة.',
    };
  }

  if (code === 'auth/too-many-requests' || msg.includes('too-many-requests')) {
    return {
      code: 'auth/too-many-requests',
      reason: 'too_many_requests',
      messageAr: 'تم حظر المحاولات مؤقتًا لكثرة المحاولات الخاطئة. انتظر بضع دقائق ثم أعد المحاولة.',
    };
  }

  if (
    code === 'auth/invalid-api-key' ||
    code === 'auth/internal-error' ||
    msg.includes('invalid-api-key')
  ) {
    return {
      code: code || 'auth/internal-error',
      reason: 'invalid_config',
      messageAr: 'إعدادات المصادقة السحابية غير مكتملة أو تحتاج مراجعة (Firebase Auth Config).',
    };
  }

  if (
    code === 'permission-denied' ||
    code === 'firestore/permission-denied' ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('permission-denied')
  ) {
    return {
      code: 'permission-denied',
      reason: 'permission_denied',
      messageAr:
        'رفضت قواعد الأمان العملية المطلوبة (Permission Denied). تأكد من صلاحية حسابك أو تحديث قواعد Firestore.',
    };
  }

  return {
    code: code || 'unknown',
    reason: 'unknown',
    messageAr:
      'تعذر إتمام العملية السحابية حاليًا، يرجى التحقق من اتصال الإنترنت ثم المحاولة مرة أخرى.',
  };
}

export function isTransientFirestoreOfflineError(error: unknown): boolean {
  const code = (error as { code?: string })?.code ?? '';
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('unavailable') ||
    msg.includes('failed to get document because the client is offline')
  );
}

export async function getDocWithRetry<T = DocumentData>(
  ref: DocumentReference<T>,
  maxAttempts = 4,
  fromServer = false
): Promise<DocumentSnapshot<T>> {
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return fromServer ? await getDocFromServer(ref) : await getDoc(ref);
    } catch (error) {
      lastError = error;
      if (!isTransientFirestoreOfflineError(error) || attempt === maxAttempts - 1) {
        throw error;
      }
      await enableNetwork(db).catch(() => {});
      const delayMs = 450 * (attempt + 1);
      await new Promise((resolve) => window.setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

export async function getDocsWithRetry<T = DocumentData>(
  queryRef: Query<T>,
  maxAttempts = 3,
  fromServer = false
): Promise<QuerySnapshot<T>> {
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return fromServer ? await getDocsFromServer(queryRef) : await getDocs(queryRef);
    } catch (error) {
      lastError = error;
      if (!isTransientFirestoreOfflineError(error) || attempt === maxAttempts - 1) {
        throw error;
      }
      await enableNetwork(db).catch(() => {});
      const delayMs = 450 * (attempt + 1);
      await new Promise((resolve) => window.setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (isTransientFirestoreOfflineError(error)) {
      await enableNetwork(db).catch(() => {});
      await new Promise((resolve) => window.setTimeout(resolve, 1200));
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
        return true;
      } catch (retryError) {
        console.warn('Firestore connection check notice (offline/retry):', retryError);
        return false;
      }
    }
    console.warn('Firestore connection check notice:', error);
    return false;
  }
}
