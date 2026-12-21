export type StorageHealthLevel = 'ok' | 'warning' | 'critical' | 'unavailable';

export interface StorageHealthReport {
  supported: boolean;
  persisted: boolean;
  usageBytes: number;
  quotaBytes: number;
  percentUsed: number;
  level: StorageHealthLevel;
}

export interface SaveResult {
  ok: boolean;
  error?: 'quota' | 'unavailable' | 'corrupt' | 'unknown';
  message?: string;
  savedAt?: number;
}

export interface SavedViewportState {
  zoom: number;
  fitMode: boolean;
  panX: number;
  panY: number;
  activePage: number;
  updatedAt: number;
}

export function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number; message?: string };
  if (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED') return true;
  if (e.code === 22 || e.code === 1014) return true;
  if (typeof e.message === 'string' && /quota/i.test(e.message)) return true;
  return false;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 10 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

export async function checkStoragePersisted(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persisted) return false;
    return await navigator.storage.persisted();
  } catch {
    return false;
  }
}

export async function requestPersistentStorage(): Promise<{ supported: boolean; granted: boolean }> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
      return { supported: false, granted: false };
    }
    const already = await navigator.storage.persisted?.().catch(() => false);
    if (already) return { supported: true, granted: true };
    const granted = await navigator.storage.persist();
    return { supported: true, granted };
  } catch {
    return { supported: false, granted: false };
  }
}

export async function getStorageHealthReport(): Promise<StorageHealthReport> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return {
      supported: false,
      persisted: false,
      usageBytes: 0,
      quotaBytes: 0,
      percentUsed: 0,
      level: typeof indexedDB === 'undefined' ? 'unavailable' : 'ok',
    };
  }
  try {
    const [est, persisted] = await Promise.all([
      navigator.storage.estimate(),
      checkStoragePersisted(),
    ]);
    const usage = Math.max(0, Number(est.usage ?? 0));
    const quota = Math.max(0, Number(est.quota ?? 0));
    const pct = quota > 0 ? Math.min(100, (usage / quota) * 100) : 0;
    const level: StorageHealthLevel = pct >= 90 ? 'critical' : pct >= 75 ? 'warning' : 'ok';
    return {
      supported: true,
      persisted,
      usageBytes: usage,
      quotaBytes: quota,
      percentUsed: pct,
      level,
    };
  } catch {
    return {
      supported: false,
      persisted: false,
      usageBytes: 0,
      quotaBytes: 0,
      percentUsed: 0,
      level: 'ok',
    };
  }
}
