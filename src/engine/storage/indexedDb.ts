import type { AssetRecord } from '../../types/canvas.ts';
import type { DocumentSizePreset } from '../../types/document.ts';
import type { StoredFontRecord } from '../../types/font.ts';
import type { BrandProfile, SavedTablePreset, StudioWorkspace, TemplateDocument } from '../../types/template.ts';
import {
  blobToDataUrl,
  collectReferencedAssetIds,
  dataUrlToBlob,
  deserializeFontRecord,
  isValidWorkspace,
  serializeFontRecord,
} from './backup.ts';
import type {
  BackupBundle,
  ProjectRecord,
  ProjectSummary,
  StorageMeta,
  StorageRepository,
} from './repository.ts';
import {
  getStorageHealthReport,
  isQuotaError,
  type SavedViewportState,
  type SaveResult,
} from './storageHealth.ts';

const DB_NAME = 'elite-invoice-studio-db';
const DB_VERSION = 6;
const STORE_WORKSPACE = 'workspace';
const STORE_TEMPLATES = 'templates';
const STORE_ASSETS = 'assets';
const STORE_ASSET_BLOBS = 'assetBlobs';
const STORE_PRESETS = 'presets';
const STORE_BRAND_PROFILES = 'brandProfiles';
const STORE_TABLE_PRESETS = 'tablePresets';
const STORE_FONTS = 'fonts';
const STORE_BADGE_PRESETS = 'badgePresets';
const STORE_PROJECTS = 'projects';
const STORE_META = 'meta';
export const STORE_INVOICES = 'invoices';
export const STORE_INVOICE_EXPORTS = 'invoice_exports';
export const STORE_INVOICE_ITEMS = 'invoice_items';
export const STORE_ITEMS = 'items';
export const STORE_ITEM_CATEGORIES = 'item_categories';
export const STORE_SAVED_PREFERENCES = 'saved_preferences';
export const STORE_SAVED_PREFERENCE_ITEMS = 'saved_preference_items';

export interface SavedBadgePreset {
  id: string;
  label: string;
  text: string;
  fill: string;
  textColor: string;
  borderColor: string;
  radiusMm: number;
  createdAt: number;
}

interface AssetBlobEntry {
  id: string;
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  updatedAt: number;
}

interface MetaEntry {
  key: string;
  value: unknown;
}

const FALLBACK_WS_KEY = 'elite-invoice-studio.workspace.v2';
const FALLBACK_META_KEY = 'elite-invoice-studio.meta.v1';
const LEGACY_WS_KEY = 'elite-invoicer-pro.workspace.v1';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  dbPromise = new Promise(resolve => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_WORKSPACE)) db.createObjectStore(STORE_WORKSPACE);
        if (!db.objectStoreNames.contains(STORE_TEMPLATES)) db.createObjectStore(STORE_TEMPLATES, { keyPath: 'metadata.id' });
        if (!db.objectStoreNames.contains(STORE_ASSETS)) db.createObjectStore(STORE_ASSETS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_ASSET_BLOBS)) db.createObjectStore(STORE_ASSET_BLOBS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_PRESETS)) db.createObjectStore(STORE_PRESETS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_BRAND_PROFILES)) db.createObjectStore(STORE_BRAND_PROFILES, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_TABLE_PRESETS)) db.createObjectStore(STORE_TABLE_PRESETS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_FONTS)) db.createObjectStore(STORE_FONTS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_BADGE_PRESETS)) db.createObjectStore(STORE_BADGE_PRESETS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
          const projStore = db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
          projStore.createIndex('documentUpdatedAt', 'documentUpdatedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META, { keyPath: 'key' });
        if (!db.objectStoreNames.contains(STORE_INVOICES)) {
          const s = db.createObjectStore(STORE_INVOICES, { keyPath: 'id' });
          s.createIndex('invoiceNumber', 'invoiceNumber', { unique: false });
          s.createIndex('paymentStatus', 'paymentStatus', { unique: false });
          s.createIndex('lifecycleStatus', 'lifecycleStatus', { unique: false });
          s.createIndex('currency', 'currency', { unique: false });
          s.createIndex('updatedAt', 'updatedAt', { unique: false });
          s.createIndex('issueDate', 'issueDate', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_INVOICE_EXPORTS)) {
          const s = db.createObjectStore(STORE_INVOICE_EXPORTS, { keyPath: 'id' });
          s.createIndex('invoiceId', 'invoiceId', { unique: false });
          s.createIndex('format', 'format', { unique: false });
          s.createIndex('exportedAt', 'exportedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_INVOICE_ITEMS)) {
          const s = db.createObjectStore(STORE_INVOICE_ITEMS, { keyPath: 'id' });
          s.createIndex('invoiceId', 'invoiceId', { unique: false });
          s.createIndex('sourceItemId', 'sourceItemId', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_ITEMS)) {
          const s = db.createObjectStore(STORE_ITEMS, { keyPath: 'id' });
          s.createIndex('sku', 'sku', { unique: false });
          s.createIndex('name', 'name', { unique: false });
          s.createIndex('categoryId', 'categoryId', { unique: false });
          s.createIndex('itemType', 'itemType', { unique: false });
          s.createIndex('status', 'status', { unique: false });
          s.createIndex('currency', 'currency', { unique: false });
          s.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_ITEM_CATEGORIES)) {
          const s = db.createObjectStore(STORE_ITEM_CATEGORIES, { keyPath: 'id' });
          s.createIndex('name', 'name', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_SAVED_PREFERENCES)) {
          const s = db.createObjectStore(STORE_SAVED_PREFERENCES, { keyPath: 'id' });
          s.createIndex('category', 'category', { unique: false });
          s.createIndex('name', 'name', { unique: false });
          s.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_SAVED_PREFERENCE_ITEMS)) {
          const s = db.createObjectStore(STORE_SAVED_PREFERENCE_ITEMS, { keyPath: 'id' });
          s.createIndex('preferenceId', 'preferenceId', { unique: false });
          s.createIndex('itemId', 'itemId', { unique: false });
          s.createIndex('pref_item', ['preferenceId', 'itemId'], { unique: true });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function idbReq<T>(storeName: string, mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return openDb().then(db => {
    if (!db) return null;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = fn(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        tx.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  });
}

function idbTx(
  storeNames: string[],
  mode: IDBTransactionMode,
  fn: (tx: IDBTransaction) => void,
): Promise<SaveResult> {
  return openDb().then(db => {
    if (!db) {
      return { ok: false, error: 'unavailable', message: 'IndexedDB is unavailable in this browser context.' };
    }
    return new Promise<SaveResult>(resolve => {
      try {
        const tx = db.transaction(storeNames, mode);
        let handledError: SaveResult | null = null;
        tx.oncomplete = () => resolve({ ok: true, savedAt: Date.now() });
        tx.onerror = () => {
          if (handledError) { resolve(handledError); return; }
          const err = tx.error;
          if (isQuotaError(err)) {
            resolve({ ok: false, error: 'quota', message: 'Browser storage quota exceeded. Export a backup or remove unused assets.' });
          } else {
            resolve({ ok: false, error: 'unknown', message: err?.message || 'IndexedDB transaction failed.' });
          }
        };
        tx.onabort = () => {
          if (handledError) { resolve(handledError); return; }
          const err = tx.error;
          if (isQuotaError(err)) {
            resolve({ ok: false, error: 'quota', message: 'Browser storage quota exceeded. Export a backup or remove unused assets.' });
          } else {
            resolve({ ok: false, error: 'unknown', message: err?.message || 'Database write was aborted.' });
          }
        };
        fn(tx);
      } catch (err) {
        if (isQuotaError(err)) {
          resolve({ ok: false, error: 'quota', message: 'Browser storage quota exceeded. Export a backup or remove unused assets.' });
        } else {
          resolve({ ok: false, error: 'unknown', message: err instanceof Error ? err.message : 'Database write failed.' });
        }
      }
    });
  });
}

export async function getStorageMeta(): Promise<StorageMeta> {
  const entries = await idbReq<MetaEntry[]>(STORE_META, 'readonly', s => s.getAll());
  const map = new Map<string, unknown>();
  if (Array.isArray(entries)) {
    entries.forEach(e => { if (e && typeof e.key === 'string') map.set(e.key, e.value); });
  }
  if (map.size > 0) {
    return {
      activeProjectId: typeof map.get('activeProjectId') === 'string' ? (map.get('activeProjectId') as string) : null,
      lastSavedAt: typeof map.get('lastSavedAt') === 'number' ? (map.get('lastSavedAt') as number) : null,
      documentUpdatedAt: typeof map.get('documentUpdatedAt') === 'number' ? (map.get('documentUpdatedAt') as number) : null,
      viewport: (map.get('viewport') as SavedViewportState | null) ?? null,
    };
  }
  try {
    const raw = localStorage.getItem(FALLBACK_META_KEY);
    if (raw) return JSON.parse(raw) as StorageMeta;
  } catch { /* ignore */ }
  return { activeProjectId: null, lastSavedAt: null, documentUpdatedAt: null, viewport: null };
}

export async function saveViewportState(viewport: SavedViewportState): Promise<boolean> {
  const res = await idbTx([STORE_META], 'readwrite', tx => {
    tx.objectStore(STORE_META).put({ key: 'viewport', value: viewport } satisfies MetaEntry);
  });
  if (res.ok) return true;
  try {
    const cur = JSON.parse(localStorage.getItem(FALLBACK_META_KEY) || '{}') as Record<string, unknown>;
    cur.viewport = viewport;
    localStorage.setItem(FALLBACK_META_KEY, JSON.stringify(cur));
    return true;
  } catch {
    return false;
  }
}

export async function saveWorkspaceWithStatus(ws: StudioWorkspace, projectIdOverride?: string | null): Promise<SaveResult> {
  if (!isValidWorkspace(ws)) {
    return { ok: false, error: 'corrupt', message: 'Skipped saving incomplete or invalid workspace snapshot.' };
  }
  const now = Date.now();
  const projectId = projectIdOverride ?? ws.projectId ?? 'default-project';
  const snapshot: StudioWorkspace = {
    ...ws,
    projectId,
    documentUpdatedAt: ws.lastModified || now,
    lastSavedAt: now,
  };
  const projectRecord: ProjectRecord = {
    id: projectId,
    name: snapshot.activeTemplateName || snapshot.invoice.number || 'Untitled Invoice',
    invoiceNumber: snapshot.invoice.number || '',
    templateName: snapshot.activeTemplateName || '',
    paperFormat: snapshot.document.format,
    pageCount: snapshot.pages?.length ?? 1,
    lastSavedAt: now,
    documentUpdatedAt: snapshot.documentUpdatedAt ?? now,
    workspace: snapshot,
  };

  const res = await idbTx([STORE_WORKSPACE, STORE_PROJECTS, STORE_META], 'readwrite', tx => {
    tx.objectStore(STORE_WORKSPACE).put(snapshot, 'active');
    tx.objectStore(STORE_PROJECTS).put(projectRecord);
    const metaStore = tx.objectStore(STORE_META);
    metaStore.put({ key: 'activeProjectId', value: projectId } satisfies MetaEntry);
    metaStore.put({ key: 'lastSavedAt', value: now } satisfies MetaEntry);
    metaStore.put({ key: 'documentUpdatedAt', value: snapshot.documentUpdatedAt } satisfies MetaEntry);
  });

  if (res.ok) {
    ws.projectId = projectId;
    ws.lastSavedAt = now;
    ws.documentUpdatedAt = snapshot.documentUpdatedAt;
    return { ok: true, savedAt: now };
  }

  // Fallback only if IndexedDB itself is unavailable (never silently swallow quota errors)
  if (res.error === 'unavailable') {
    try {
      localStorage.setItem(FALLBACK_WS_KEY, JSON.stringify(snapshot));
      localStorage.setItem(FALLBACK_META_KEY, JSON.stringify({
        activeProjectId: projectId,
        lastSavedAt: now,
        documentUpdatedAt: snapshot.documentUpdatedAt,
      }));
      ws.projectId = projectId;
      ws.lastSavedAt = now;
      return { ok: true, savedAt: now };
    } catch (err) {
      if (isQuotaError(err)) {
        return { ok: false, error: 'quota', message: 'Browser storage quota exceeded. Please export a backup.' };
      }
      return { ok: false, error: 'unavailable', message: 'Local storage is unavailable in this browser context.' };
    }
  }
  return res;
}

export async function saveWorkspace(ws: StudioWorkspace): Promise<boolean> {
  const res = await saveWorkspaceWithStatus(ws);
  return res.ok;
}

export async function loadWorkspace(): Promise<StudioWorkspace | null> {
  const fromIdb = await idbReq<StudioWorkspace>(STORE_WORKSPACE, 'readonly', s => s.get('active'));
  if (fromIdb && isValidWorkspace(fromIdb)) return fromIdb;
  try {
    const raw = localStorage.getItem(FALLBACK_WS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (isValidWorkspace(parsed)) return parsed;
    }
  } catch { /* ignore */ }
  return null;
}

export function readLegacyWorkspace(): Record<string, unknown> | null {
  try {
    const raw = localStorage.getItem(LEGACY_WS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const all = await idbReq<ProjectRecord[]>(STORE_PROJECTS, 'readonly', s => s.getAll());
  if (!Array.isArray(all)) return [];
  return all
    .map(p => ({
      id: p.id,
      name: p.name,
      invoiceNumber: p.invoiceNumber,
      templateName: p.templateName,
      paperFormat: p.paperFormat,
      pageCount: p.pageCount || 1,
      lastSavedAt: p.lastSavedAt || 0,
      documentUpdatedAt: p.documentUpdatedAt || 0,
    }))
    .sort((a, b) => b.documentUpdatedAt - a.documentUpdatedAt);
}

export async function getProject(id: string): Promise<ProjectRecord | null> {
  const rec = await idbReq<ProjectRecord>(STORE_PROJECTS, 'readonly', s => s.get(id));
  return rec && isValidWorkspace(rec.workspace) ? rec : null;
}

export async function saveProjectRecord(record: ProjectRecord): Promise<SaveResult> {
  if (!isValidWorkspace(record.workspace)) {
    return { ok: false, error: 'corrupt', message: 'Invalid project workspace data.' };
  }
  return idbTx([STORE_PROJECTS], 'readwrite', tx => {
    tx.objectStore(STORE_PROJECTS).put(record);
  });
}

export async function deleteProject(id: string): Promise<boolean> {
  const res = await idbReq(STORE_PROJECTS, 'readwrite', s => s.delete(id));
  return res !== null;
}

export async function saveUserTemplateWithStatus(tpl: TemplateDocument): Promise<SaveResult> {
  return idbTx([STORE_TEMPLATES], 'readwrite', tx => {
    tx.objectStore(STORE_TEMPLATES).put(tpl);
  });
}

export async function saveUserTemplate(tpl: TemplateDocument): Promise<boolean> {
  const res = await saveUserTemplateWithStatus(tpl);
  return res.ok;
}

export async function listUserTemplates(): Promise<TemplateDocument[]> {
  const res = await idbReq<TemplateDocument[]>(STORE_TEMPLATES, 'readonly', s => s.getAll());
  return Array.isArray(res) ? res.sort((a, b) => b.metadata.updatedAt - a.metadata.updatedAt) : [];
}

export async function deleteUserTemplate(id: string): Promise<boolean> {
  const res = await idbReq(STORE_TEMPLATES, 'readwrite', s => s.delete(id));
  return res !== null;
}

/**
 * Stores uploaded binary image as a real IndexedDB Blob inside `assetBlobs`,
 * keeping lightweight metadata in `assets` inside a single atomic transaction.
 */
export async function saveAssetWithStatus(record: AssetRecord): Promise<SaveResult> {
  const blob = dataUrlToBlob(record.dataUrl);
  const blobId = blob ? record.id : undefined;
  const metaRecord: AssetRecord = {
    ...record,
    blobId,
    sizeBytes: blob ? blob.size : record.dataUrl.length,
    // Keep dataUrl for seamless offline v3 compatibility and immediate canvas/PDF export
    dataUrl: record.dataUrl,
  };

  return idbTx([STORE_ASSETS, STORE_ASSET_BLOBS], 'readwrite', tx => {
    tx.objectStore(STORE_ASSETS).put(metaRecord);
    if (blob) {
      const entry: AssetBlobEntry = {
        id: record.id,
        blob,
        mimeType: record.mimeType || blob.type || 'image/png',
        sizeBytes: blob.size,
        updatedAt: Date.now(),
      };
      tx.objectStore(STORE_ASSET_BLOBS).put(entry);
    }
  });
}

export async function saveAsset(record: AssetRecord): Promise<boolean> {
  const res = await saveAssetWithStatus(record);
  return res.ok;
}

export async function listAssets(): Promise<AssetRecord[]> {
  const res = await idbReq<AssetRecord[]>(STORE_ASSETS, 'readonly', s => s.getAll());
  if (!Array.isArray(res)) return [];
  const out: AssetRecord[] = [];
  for (const item of res) {
    if (!item || typeof item.id !== 'string') continue;
    if (item.dataUrl && item.dataUrl.startsWith('data:image/')) {
      out.push(item);
      continue;
    }
    // Reconnect from binary Blob store if metadata has no inline dataUrl
    const blobEntry = await idbReq<AssetBlobEntry>(STORE_ASSET_BLOBS, 'readonly', s => s.get(item.blobId || item.id));
    if (blobEntry?.blob) {
      const rebuilt = await blobToDataUrl(blobEntry.blob);
      if (rebuilt) {
        out.push({ ...item, dataUrl: rebuilt, sizeBytes: blobEntry.sizeBytes });
      }
    }
  }
  return out;
}

export async function deleteAsset(id: string): Promise<boolean> {
  const res = await idbTx([STORE_ASSETS, STORE_ASSET_BLOBS], 'readwrite', tx => {
    tx.objectStore(STORE_ASSETS).delete(id);
    tx.objectStore(STORE_ASSET_BLOBS).delete(id);
  });
  return res.ok;
}

export async function saveSizePreset(preset: DocumentSizePreset): Promise<boolean> {
  const res = await idbReq(STORE_PRESETS, 'readwrite', s => s.put(preset));
  return res !== null;
}

export async function listSizePresets(): Promise<DocumentSizePreset[]> {
  const res = await idbReq<DocumentSizePreset[]>(STORE_PRESETS, 'readonly', s => s.getAll());
  return Array.isArray(res) ? res : [];
}

export async function deleteSizePreset(id: string): Promise<boolean> {
  const res = await idbReq(STORE_PRESETS, 'readwrite', s => s.delete(id));
  return res !== null;
}

export async function saveBrandProfile(profile: BrandProfile): Promise<boolean> {
  const res = await idbReq(STORE_BRAND_PROFILES, 'readwrite', s => s.put(profile));
  return res !== null;
}

export async function listBrandProfiles(): Promise<BrandProfile[]> {
  const res = await idbReq<BrandProfile[]>(STORE_BRAND_PROFILES, 'readonly', s => s.getAll());
  return Array.isArray(res) ? res.sort((a, b) => b.updatedAt - a.updatedAt) : [];
}

export async function deleteBrandProfile(id: string): Promise<boolean> {
  const res = await idbReq(STORE_BRAND_PROFILES, 'readwrite', s => s.delete(id));
  return res !== null;
}

export async function saveTablePreset(preset: SavedTablePreset): Promise<boolean> {
  const res = await idbReq(STORE_TABLE_PRESETS, 'readwrite', s => s.put(preset));
  return res !== null;
}

export async function listTablePresets(): Promise<SavedTablePreset[]> {
  const res = await idbReq<SavedTablePreset[]>(STORE_TABLE_PRESETS, 'readonly', s => s.getAll());
  return Array.isArray(res) ? res.sort((a, b) => b.createdAt - a.createdAt) : [];
}

export async function deleteTablePreset(id: string): Promise<boolean> {
  const res = await idbReq(STORE_TABLE_PRESETS, 'readwrite', s => s.delete(id));
  return res !== null;
}

export async function saveApprovedFontWithStatus(font: StoredFontRecord): Promise<SaveResult> {
  const fontBlob = new Blob([font.buffer], { type: 'font/' + font.format.toLowerCase() });
  return idbTx([STORE_FONTS, STORE_ASSET_BLOBS], 'readwrite', tx => {
    tx.objectStore(STORE_FONTS).put(font);
    tx.objectStore(STORE_ASSET_BLOBS).put({
      id: `font:${font.id}`,
      blob: fontBlob,
      mimeType: fontBlob.type,
      sizeBytes: fontBlob.size,
      updatedAt: Date.now(),
    } satisfies AssetBlobEntry);
  });
}

export async function saveApprovedFont(font: StoredFontRecord): Promise<boolean> {
  const res = await saveApprovedFontWithStatus(font);
  return res.ok;
}

export async function listApprovedFonts(): Promise<StoredFontRecord[]> {
  const res = await idbReq<StoredFontRecord[]>(STORE_FONTS, 'readonly', s => s.getAll());
  return Array.isArray(res) ? res.sort((a, b) => b.uploadedAt - a.uploadedAt) : [];
}

export async function deleteApprovedFont(id: string): Promise<boolean> {
  const res = await idbTx([STORE_FONTS, STORE_ASSET_BLOBS], 'readwrite', tx => {
    tx.objectStore(STORE_FONTS).delete(id);
    tx.objectStore(STORE_ASSET_BLOBS).delete(`font:${id}`);
  });
  return res.ok;
}

export async function saveBadgePreset(preset: SavedBadgePreset): Promise<boolean> {
  const res = await idbReq(STORE_BADGE_PRESETS, 'readwrite', s => s.put(preset));
  return res !== null;
}

export async function listBadgePresets(): Promise<SavedBadgePreset[]> {
  const res = await idbReq<SavedBadgePreset[]>(STORE_BADGE_PRESETS, 'readonly', s => s.getAll());
  return Array.isArray(res) ? res.sort((a, b) => b.createdAt - a.createdAt) : [];
}

export async function deleteBadgePreset(id: string): Promise<boolean> {
  const res = await idbReq(STORE_BADGE_PRESETS, 'readwrite', s => s.delete(id));
  return res !== null;
}

/**
 * Exports full local database, single project (with referenced assets), or all saved templates.
 */
export async function exportLocalBackup(
  scope: 'full' | 'project' | 'templates',
  currentWorkspace?: StudioWorkspace,
): Promise<BackupBundle> {
  const now = Date.now();
  if (scope === 'templates') {
    const templates = await listUserTemplates();
    return {
      backupType: 'elite-invoice-studio-backup',
      backupSchemaVersion: 1,
      scope: 'templates',
      exportedAt: now,
      templates,
    };
  }

  const allAssets = await listAssets();
  const allFonts = await listApprovedFonts();

  if (scope === 'project' && currentWorkspace) {
    const refs = collectReferencedAssetIds(currentWorkspace);
    const bundledAssets = allAssets.filter(a => refs.has(a.id));
    return {
      backupType: 'elite-invoice-studio-backup',
      backupSchemaVersion: 1,
      scope: 'project',
      exportedAt: now,
      activeProjectId: currentWorkspace.projectId ?? 'default-project',
      workspace: currentWorkspace,
      assets: bundledAssets,
      fonts: allFonts.map(serializeFontRecord),
    };
  }

  const [meta, projectsRaw, templates, sizePresets, brandProfiles, tablePresets, badgePresets] = await Promise.all([
    getStorageMeta(),
    idbReq<ProjectRecord[]>(STORE_PROJECTS, 'readonly', s => s.getAll()),
    listUserTemplates(),
    listSizePresets(),
    listBrandProfiles(),
    listTablePresets(),
    listBadgePresets(),
  ]);

  const workspace = currentWorkspace ?? (await loadWorkspace());
  return {
    backupType: 'elite-invoice-studio-backup',
    backupSchemaVersion: 1,
    scope: 'full',
    exportedAt: now,
    activeProjectId: meta.activeProjectId,
    workspace,
    projects: Array.isArray(projectsRaw) ? projectsRaw : [],
    templates,
    assets: allAssets,
    fonts: allFonts.map(serializeFontRecord),
    sizePresets,
    brandProfiles,
    tablePresets,
    badgePresets,
  };
}

/**
 * Restores a validated BackupBundle into IndexedDB.
 * Uses atomic transactions and never deletes existing data when mode === 'merge'.
 */
export async function applyBackupBundle(
  bundle: BackupBundle,
  mode: 'merge' | 'replace',
): Promise<SaveResult & { restoredCounts: { projects: number; templates: number; assets: number; fonts: number } }> {
  const restoredCounts = { projects: 0, templates: 0, assets: 0, fonts: 0 };
  const fontRecords: StoredFontRecord[] = [];
  if (Array.isArray(bundle.fonts)) {
    for (const sf of bundle.fonts) {
      const dec = deserializeFontRecord(sf);
      if (dec) fontRecords.push(dec);
    }
  }

  const stores = [
    STORE_ASSETS,
    STORE_ASSET_BLOBS,
    STORE_FONTS,
    STORE_TEMPLATES,
    STORE_PROJECTS,
    STORE_WORKSPACE,
    STORE_PRESETS,
    STORE_BRAND_PROFILES,
    STORE_TABLE_PRESETS,
    STORE_BADGE_PRESETS,
    STORE_META,
  ];

  const txRes = await idbTx(stores, 'readwrite', tx => {
    if (mode === 'replace') {
      if (bundle.scope === 'templates') {
        tx.objectStore(STORE_TEMPLATES).clear();
      } else if (bundle.scope === 'full') {
        stores.forEach(name => tx.objectStore(name).clear());
      }
    }

    // Store assets first so references are always valid
    if (Array.isArray(bundle.assets)) {
      const aStore = tx.objectStore(STORE_ASSETS);
      const bStore = tx.objectStore(STORE_ASSET_BLOBS);
      for (const asset of bundle.assets) {
        if (!asset || typeof asset.id !== 'string') continue;
        const blob = dataUrlToBlob(asset.dataUrl);
        aStore.put({ ...asset, blobId: blob ? asset.id : undefined, sizeBytes: blob ? blob.size : asset.dataUrl.length });
        if (blob) {
          bStore.put({ id: asset.id, blob, mimeType: asset.mimeType || blob.type || 'image/png', sizeBytes: blob.size, updatedAt: Date.now() } satisfies AssetBlobEntry);
        }
        restoredCounts.assets++;
      }
    }

    // Store approved fonts + binary blobs
    const fStore = tx.objectStore(STORE_FONTS);
    const bStore = tx.objectStore(STORE_ASSET_BLOBS);
    for (const font of fontRecords) {
      fStore.put(font);
      const blob = new Blob([font.buffer], { type: 'font/' + font.format.toLowerCase() });
      bStore.put({ id: `font:${font.id}`, blob, mimeType: blob.type, sizeBytes: blob.size, updatedAt: Date.now() } satisfies AssetBlobEntry);
      restoredCounts.fonts++;
    }

    if (Array.isArray(bundle.templates)) {
      const tStore = tx.objectStore(STORE_TEMPLATES);
      for (const tpl of bundle.templates) {
        if (tpl?.metadata?.id) {
          tStore.put(tpl);
          restoredCounts.templates++;
        }
      }
    }

    if (Array.isArray(bundle.sizePresets)) {
      const pStore = tx.objectStore(STORE_PRESETS);
      bundle.sizePresets.forEach(p => { if (p?.id) pStore.put(p); });
    }
    if (Array.isArray(bundle.brandProfiles)) {
      const bpStore = tx.objectStore(STORE_BRAND_PROFILES);
      bundle.brandProfiles.forEach(p => { if (p?.id) bpStore.put(p); });
    }
    if (Array.isArray(bundle.tablePresets)) {
      const tpStore = tx.objectStore(STORE_TABLE_PRESETS);
      bundle.tablePresets.forEach(p => { if (p?.id) tpStore.put(p); });
    }
    if (Array.isArray(bundle.badgePresets)) {
      const bgStore = tx.objectStore(STORE_BADGE_PRESETS);
      bundle.badgePresets.forEach(p => { if (p?.id) bgStore.put(p); });
    }

    if (Array.isArray(bundle.projects)) {
      const projStore = tx.objectStore(STORE_PROJECTS);
      for (const proj of bundle.projects) {
        if (proj?.id && isValidWorkspace(proj.workspace)) {
          projStore.put(proj);
          restoredCounts.projects++;
        }
      }
    }

    if (bundle.workspace && isValidWorkspace(bundle.workspace)) {
      tx.objectStore(STORE_WORKSPACE).put(bundle.workspace, 'active');
      const mStore = tx.objectStore(STORE_META);
      mStore.put({ key: 'lastSavedAt', value: Date.now() } satisfies MetaEntry);
      if (bundle.activeProjectId) {
        mStore.put({ key: 'activeProjectId', value: bundle.activeProjectId } satisfies MetaEntry);
      }
    }
  });

  return { ...txRes, restoredCounts };
}

/**
 * Default local-first StorageRepository backed by IndexedDB (cloud-ready interface).
 */
export const localStorageRepository: StorageRepository = {
  kind: 'local-indexeddb',
  getHealth: getStorageHealthReport,
  getMeta: getStorageMeta,
  saveViewport: saveViewportState,
  saveActiveWorkspace: saveWorkspaceWithStatus,
  loadActiveWorkspace: loadWorkspace,
  listProjects,
  getProject,
  saveProject: saveProjectRecord,
  deleteProject,
  listTemplates: listUserTemplates,
  saveTemplate: saveUserTemplateWithStatus,
  deleteTemplate: deleteUserTemplate,
  listAssets,
  saveAsset: saveAssetWithStatus,
  deleteAsset,
  listFonts: listApprovedFonts,
  saveFont: saveApprovedFontWithStatus,
  deleteFont: deleteApprovedFont,
  exportBackup: exportLocalBackup,
};

export function openStudioDb(): Promise<IDBDatabase | null> {
  return openDb();
}

export function getDbStoreBlobName(): string {
  return STORE_ASSET_BLOBS;
}

export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}
