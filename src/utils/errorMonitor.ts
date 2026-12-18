export type AppErrorSource =
  | 'react'
  | 'window'
  | 'promise'
  | 'firestore'
  | 'auth'
  | 'storage'
  | 'catalog'
  | 'order';

export interface AppErrorRecord {
  id: string;
  timestamp: string;
  source: AppErrorSource;
  code?: string;
  messageAr: string;
  details?: string;
  view: 'store' | 'admin';
  occurrences: number;
}

const ERROR_MONITOR_STORAGE_KEY = 'taba_error_monitor_v1';
const MAX_ERROR_LOG_ENTRIES = 50;
const DEDUP_WINDOW_MS = 60_000;

type ErrorLogListener = (logs: AppErrorRecord[]) => void;
const listeners = new Set<ErrorLogListener>();
let globalMonitorInstalled = false;

function hasLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

function detectCurrentView(): 'store' | 'admin' {
  if (typeof window === 'undefined') return 'store';
  try {
    if (window.location.hash === '#/admin' || window.location.pathname === '/admin') {
      return 'admin';
    }
  } catch {
    // Ignore location access issues
  }
  return 'store';
}

function sanitizeDetails(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const cleaned = raw
    .replace(/01[0125][0-9]{8}/g, '[PHONE_MASKED]')
    .replace(/[a-zA-Z0-9._%+-]+@taba-staff\.firebaseapp\.com/g, '[STAFF_ALIAS]')
    .trim();
  if (!cleaned) return undefined;
  return cleaned.slice(0, 320);
}

export function getAppErrorLogs(): AppErrorRecord[] {
  if (!hasLocalStorage()) return [];
  try {
    const raw = window.localStorage.getItem(ERROR_MONITOR_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is AppErrorRecord =>
        Boolean(
          item &&
            typeof item.id === 'string' &&
            typeof item.timestamp === 'string' &&
            typeof item.source === 'string' &&
            typeof item.messageAr === 'string'
        )
    );
  } catch {
    return [];
  }
}

function saveAppErrorLogs(logs: AppErrorRecord[]): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(
      ERROR_MONITOR_STORAGE_KEY,
      JSON.stringify(logs.slice(0, MAX_ERROR_LOG_ENTRIES))
    );
  } catch {
    try {
      window.localStorage.setItem(
        ERROR_MONITOR_STORAGE_KEY,
        JSON.stringify(logs.slice(0, 15))
      );
    } catch {
      // Ignore quota failures cleanly
    }
  }
  listeners.forEach((cb) => {
    try {
      cb(logs);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function recordAppError(input: {
  source: AppErrorSource;
  code?: string;
  messageAr: string;
  details?: string;
  view?: 'store' | 'admin';
}): AppErrorRecord {
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const cleanMsg = input.messageAr.trim().slice(0, 260) || 'خطأ غير محدد في النظام';
  const cleanCode = input.code ? String(input.code).trim().slice(0, 80) : undefined;
  const cleanDetails = sanitizeDetails(input.details);
  const view = input.view ?? detectCurrentView();

  const existing = getAppErrorLogs();
  const first = existing[0];
  if (
    first &&
    first.source === input.source &&
    (first.code ?? '') === (cleanCode ?? '') &&
    first.messageAr === cleanMsg &&
    nowMs - new Date(first.timestamp).getTime() <= DEDUP_WINDOW_MS
  ) {
    const updated: AppErrorRecord = {
      ...first,
      timestamp: nowIso,
      details: cleanDetails ?? first.details,
      view,
      occurrences: (first.occurrences || 1) + 1,
    };
    saveAppErrorLogs([updated, ...existing.slice(1)]);
    return updated;
  }

  const record: AppErrorRecord = {
    id: `err-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: nowIso,
    source: input.source,
    ...(cleanCode ? { code: cleanCode } : {}),
    messageAr: cleanMsg,
    ...(cleanDetails ? { details: cleanDetails } : {}),
    view,
    occurrences: 1,
  };
  saveAppErrorLogs([record, ...existing].slice(0, MAX_ERROR_LOG_ENTRIES));
  return record;
}

export function clearAppErrorLogs(): void {
  if (hasLocalStorage()) {
    try {
      window.localStorage.removeItem(ERROR_MONITOR_STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
  }
  listeners.forEach((cb) => {
    try {
      cb([]);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function exportAppErrorLogsJson(): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      app: 'TABA_STORE',
      count: getAppErrorLogs().length,
      logs: getAppErrorLogs(),
    },
    null,
    2
  );
}

export function subscribeErrorLogs(listener: ErrorLogListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function installGlobalErrorMonitor(): void {
  if (typeof window === 'undefined' || globalMonitorInstalled) return;
  globalMonitorInstalled = true;

  window.addEventListener('error', (event) => {
    const message = event.message || event.error?.message || 'خطأ برمجي غير متوقع في الصفحة';
    // Ignore benign ResizeObserver or cross-origin WebSocket HMR messages
    if (
      message.includes('ResizeObserver loop') ||
      message.includes('WebSocket')
    ) {
      return;
    }
    recordAppError({
      source: 'window',
      code: event.error?.name || 'window_error',
      messageAr: 'حدث خطأ تشغيل غير متوقع في المتصفح',
      details: `${message}${event.filename ? ` (${event.filename}:${event.lineno})` : ''}`,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const rawMsg =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
        ? reason
        : JSON.stringify(reason ?? '');
    if (!rawMsg || rawMsg.includes('WebSocket')) return;
    const code =
      typeof reason === 'object' && reason !== null && 'code' in reason
        ? String((reason as { code?: unknown }).code)
        : 'unhandled_rejection';
    recordAppError({
      source: 'promise',
      code,
      messageAr: 'فشلت عملية غير متزامنة أثناء الاتصال أو المعالجة',
      details: rawMsg,
    });
  });
}
