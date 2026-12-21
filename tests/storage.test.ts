import assert from 'node:assert/strict';
import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  collectReferencedAssetIds,
  isValidWorkspace,
  validateBackupPayload,
} from '../src/engine/storage/backup.ts';
import { formatBytes, isQuotaError } from '../src/engine/storage/storageHealth.ts';
import { createInitialWorkspace } from '../src/state/studioStore.ts';

// 1. Workspace validation
const ws = createInitialWorkspace('tpl-corporate-slate');
assert.equal(isValidWorkspace(ws), true, 'Initial workspace must be valid');
assert.equal(isValidWorkspace(null), false);
assert.equal(isValidWorkspace({ schemaVersion: 1 }), false);
assert.equal(isValidWorkspace({ ...ws, document: { ...ws.document, widthMm: 0 } }), false);

// 2. Quota error detection
assert.equal(isQuotaError({ name: 'QuotaExceededError' }), true);
assert.equal(isQuotaError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' }), true);
assert.equal(isQuotaError({ code: 22 }), true);
assert.equal(isQuotaError(new Error('Storage quota exceeded')), true);
assert.equal(isQuotaError(new Error('Network error')), false);

// 3. Human-readable byte formatting
assert.equal(formatBytes(0), '0 B');
assert.equal(formatBytes(512), '512 B');
assert.equal(formatBytes(2048), '2.0 KB');
assert.equal(formatBytes(5 * 1024 * 1024), '5.0 MB');

// 4. Base64 binary round-trip
const sampleBytes = new Uint8Array([0, 1, 2, 127, 128, 254, 255, 42, 99]);
const b64 = arrayBufferToBase64(sampleBytes.buffer);
const decoded = new Uint8Array(base64ToArrayBuffer(b64));
assert.deepEqual([...decoded], [...sampleBytes], 'Base64 round-trip must preserve bytes');

// 5. Asset reference collector across multi-page sheets
ws.document.backgroundImageAssetId = 'bg-1';
ws.invoice.business.logoAssetId = 'logo-1';
ws.pages![0]!.invoice.business.stampAssetId = 'stamp-1';
const refs = collectReferencedAssetIds(ws);
assert.equal(refs.has('bg-1'), true);
assert.equal(refs.has('logo-1'), true);
assert.equal(refs.has('stamp-1'), true);

// 6. Backup payload validation
const validBundle = {
  backupType: 'elite-invoice-studio-backup',
  backupSchemaVersion: 1,
  scope: 'full',
  exportedAt: Date.now(),
  workspace: ws,
  projects: [{
    id: 'p1',
    name: 'Test Project',
    invoiceNumber: 'INV-1',
    templateName: 'Corporate Slate',
    paperFormat: 'A4',
    pageCount: 1,
    lastSavedAt: Date.now(),
    documentUpdatedAt: Date.now(),
    workspace: ws,
  }],
  templates: [],
  assets: [{
    id: 'img-1',
    name: 'logo.png',
    kind: 'logo',
    mimeType: 'image/png',
    dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    width: 64,
    height: 64,
    createdAt: Date.now(),
  }],
  fonts: [],
};
const okRes = validateBackupPayload(validBundle);
assert.equal(okRes.ok, true, 'Valid backup should pass validation');
assert.equal(okRes.summary.projectCount, 1);
assert.equal(okRes.summary.assetCount, 1);

assert.equal(validateBackupPayload({ foo: 'bar' }).ok, false, 'Wrong signature must fail');
assert.equal(validateBackupPayload({ ...validBundle, backupSchemaVersion: 99 }).ok, false, 'Unsupported version must fail');
assert.equal(
  validateBackupPayload({ ...validBundle, assets: [{ id: 'bad', dataUrl: 'javascript:alert(1)' }] }).ok,
  false,
  'Invalid asset dataUrl must fail',
);

console.log('storage.test.ts: All local-first storage assertions passed.');
