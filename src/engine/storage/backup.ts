import type { AssetRecord } from '../../types/canvas.ts';
import type { StoredFontRecord } from '../../types/font.ts';
import type { StudioWorkspace } from '../../types/template.ts';
import type { BackupBundle, SerializedFontRecord } from './repository.ts';

export interface BackupValidationResult {
  ok: boolean;
  errors: string[];
  bundle?: BackupBundle;
  summary: {
    scope: 'full' | 'project' | 'templates' | 'unknown';
    exportedAt: number | null;
    projectCount: number;
    templateCount: number;
    assetCount: number;
    fontCount: number;
    hasWorkspace: boolean;
  };
}

export function isValidWorkspace(ws: unknown): ws is StudioWorkspace {
  if (!ws || typeof ws !== 'object') return false;
  const w = ws as Partial<StudioWorkspace>;
  if (w.schemaVersion !== 2) return false;
  if (!w.document || typeof w.document !== 'object') return false;
  if (!w.invoice || typeof w.invoice !== 'object') return false;
  if (!Array.isArray(w.elements)) return false;
  if (!w.table || typeof w.table !== 'object') return false;
  if (typeof w.document.widthMm !== 'number' || typeof w.document.heightMm !== 'number') return false;
  if (!Number.isFinite(w.document.widthMm) || !Number.isFinite(w.document.heightMm)) return false;
  return w.document.widthMm > 0 && w.document.heightMm > 0;
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const comma = dataUrl.indexOf(',');
    if (comma === -1 || !dataUrl.startsWith('data:')) return null;
    const header = dataUrl.slice(5, comma);
    const body = dataUrl.slice(comma + 1);
    const mimeMatch = header.match(/^([^;]+)/);
    const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
    if (header.includes(';base64')) {
      const bin = atob(body);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return new Blob([arr], { type: mime });
    }
    return new Blob([decodeURIComponent(body)], { type: mime });
  } catch {
    return null;
  }
}

export function blobToDataUrl(blob: Blob): Promise<string | null> {
  return new Promise(resolve => {
    try {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    } catch {
      resolve(null);
    }
  });
}

export function serializeFontRecord(rec: StoredFontRecord): SerializedFontRecord {
  return {
    id: rec.id,
    family: rec.family,
    styleName: rec.styleName,
    format: rec.format,
    sizeBytes: rec.sizeBytes,
    base64: arrayBufferToBase64(rec.buffer),
    validation: rec.validation,
    uploadedAt: rec.uploadedAt,
    approved: rec.approved,
  };
}

export function deserializeFontRecord(rec: SerializedFontRecord): StoredFontRecord | null {
  try {
    if (!rec || typeof rec.id !== 'string' || typeof rec.base64 !== 'string') return null;
    const buffer = base64ToArrayBuffer(rec.base64);
    if (buffer.byteLength < 64) return null;
    return {
      id: rec.id,
      family: rec.family,
      styleName: rec.styleName,
      format: rec.format,
      sizeBytes: buffer.byteLength,
      buffer,
      validation: rec.validation,
      uploadedAt: rec.uploadedAt || Date.now(),
      approved: Boolean(rec.approved),
    };
  } catch {
    return null;
  }
}

export function collectReferencedAssetIds(ws: StudioWorkspace): Set<string> {
  const ids = new Set<string>();
  const scanOne = (docBg?: string | null, logoId?: string | null, stampId?: string | null, sigs?: { assetId?: string | null }[], els?: { assetId?: string | null }[]) => {
    if (docBg) ids.add(docBg);
    if (logoId) ids.add(logoId);
    if (stampId) ids.add(stampId);
    sigs?.forEach(s => { if (s.assetId) ids.add(s.assetId); });
    els?.forEach(e => { if (e.assetId) ids.add(e.assetId); });
  };
  scanOne(ws.document.backgroundImageAssetId, ws.invoice.business.logoAssetId, ws.invoice.business.stampAssetId, ws.invoice.signatures, ws.elements);
  ws.pages?.forEach(p => {
    scanOne(p.document.backgroundImageAssetId, p.invoice.business.logoAssetId, p.invoice.business.stampAssetId, p.invoice.signatures, p.elements);
  });
  return ids;
}

export function validateBackupPayload(raw: unknown): BackupValidationResult {
  const emptySummary = {
    scope: 'unknown' as const,
    exportedAt: null,
    projectCount: 0,
    templateCount: 0,
    assetCount: 0,
    fontCount: 0,
    hasWorkspace: false,
  };
  if (!raw || typeof raw !== 'object') {
    return { ok: false, errors: ['Backup file is not a valid JSON object.'], summary: emptySummary };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.backupType !== 'elite-invoice-studio-backup') {
    return { ok: false, errors: ['Unrecognized backup signature. Expected an Elite Invoice Studio backup file.'], summary: emptySummary };
  }
  if (obj.backupSchemaVersion !== 1) {
    return { ok: false, errors: [`Unsupported backup schema version: ${String(obj.backupSchemaVersion)}.`], summary: emptySummary };
  }

  const errors: string[] = [];
  const projects = Array.isArray(obj.projects) ? obj.projects : [];
  const templates = Array.isArray(obj.templates) ? obj.templates : [];
  const assets = Array.isArray(obj.assets) ? obj.assets : [];
  const fonts = Array.isArray(obj.fonts) ? obj.fonts : [];
  const hasWorkspace = isValidWorkspace(obj.workspace);

  if (obj.workspace !== undefined && obj.workspace !== null && !hasWorkspace) {
    errors.push('Workspace payload inside backup is corrupted or incomplete.');
  }

  const invalidProjects = projects.filter(p => !p || typeof p !== 'object' || typeof (p as { id?: unknown }).id !== 'string' || !isValidWorkspace((p as { workspace?: unknown }).workspace));
  if (invalidProjects.length > 0) {
    errors.push(`${invalidProjects.length} project record(s) failed integrity validation.`);
  }

  const invalidTemplates = templates.filter(t => !t || typeof t !== 'object' || !(t as { metadata?: { id?: unknown } }).metadata?.id || !Array.isArray((t as { elements?: unknown }).elements));
  if (invalidTemplates.length > 0) {
    errors.push(`${invalidTemplates.length} template record(s) failed integrity validation.`);
  }

  const invalidAssets = assets.filter((a: unknown) => {
    const rec = a as Partial<AssetRecord> | null;
    return !rec || typeof rec.id !== 'string' || typeof rec.dataUrl !== 'string' || !rec.dataUrl.startsWith('data:image/');
  });
  if (invalidAssets.length > 0) {
    errors.push(`${invalidAssets.length} asset record(s) have invalid image data.`);
  }

  const scope: BackupValidationResult['summary']['scope'] =
    obj.scope === 'full' || obj.scope === 'project' || obj.scope === 'templates'
      ? obj.scope
      : 'unknown';
  const summary = {
    scope,
    exportedAt: typeof obj.exportedAt === 'number' ? obj.exportedAt : null,
    projectCount: projects.length,
    templateCount: templates.length,
    assetCount: assets.length,
    fontCount: fonts.length,
    hasWorkspace,
  };

  if (errors.length > 0) {
    return { ok: false, errors, summary };
  }

  return { ok: true, errors: [], bundle: obj as unknown as BackupBundle, summary };
}
