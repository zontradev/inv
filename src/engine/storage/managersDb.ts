import type { CurrencyCode, InvoiceData, LineItem } from '../../types/invoice.ts';
import type {
  CatalogItemRecord,
  DuplicateStrategy,
  ExportFileFormat,
  ImportPreviewReport,
  ImportRowValidation,
  InvoiceExportRecord,
  InvoiceItemHistoryRecord,
  InvoicePaymentStatus,
  ItemCategoryRecord,
  ItemType,
  ManagedInvoiceRecord,
} from '../../types/managers.ts';
import type { StudioWorkspace } from '../../types/template.ts';
import { createId } from '../../utils/id.ts';
import { sanitizeFilename } from '../../utils/formatters.ts';
import { isQuotaError, type SaveResult } from './storageHealth.ts';
import {
  STORE_INVOICES,
  STORE_INVOICE_EXPORTS,
  STORE_INVOICE_ITEMS,
  STORE_ITEMS,
  STORE_ITEM_CATEGORIES,
  getDbStoreBlobName,
  openStudioDb,
} from './indexedDb.ts';

export const DEFAULT_ITEM_CATEGORIES: ItemCategoryRecord[] = [
  { id: 'cat-products', name: 'Products', color: '#1d4ed8', isDefault: true, createdAt: 1 },
  { id: 'cat-services', name: 'Services', color: '#047857', isDefault: true, createdAt: 2 },
  { id: 'cat-digital', name: 'Digital Products', color: '#7c3aed', isDefault: true, createdAt: 3 },
  { id: 'cat-charges', name: 'Custom Charges', color: '#b45309', isDefault: true, createdAt: 4 },
  { id: 'cat-other', name: 'Other', color: '#475569', isDefault: true, createdAt: 5 },
];

const CURRENCY_SET = new Set<string>([
  'USD', 'EUR', 'GBP', 'BDT', 'CAD', 'AUD', 'JPY', 'CHF', 'INR', 'SGD',
  'AED', 'SAR', 'CNY', 'SEK', 'NOK', 'NZD', 'KWD', 'MYR', 'ZAR', 'BRL', 'MXN', 'HKD',
]);

async function dbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openStudioDb();
  if (!db || !db.objectStoreNames.contains(storeName)) return [];
  return new Promise(resolve => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function dbGet<T>(storeName: string, key: string): Promise<T | null> {
  const db = await openStudioDb();
  if (!db || !db.objectStoreNames.contains(storeName)) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function dbTx(storeNames: string[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => void): Promise<SaveResult> {
  const db = await openStudioDb();
  if (!db) return { ok: false, error: 'unavailable', message: 'IndexedDB is unavailable.' };
  const validStores = storeNames.filter(n => db.objectStoreNames.contains(n));
  if (validStores.length === 0) return { ok: false, error: 'unavailable', message: 'Database upgrade pending — reload the page.' };
  return new Promise(resolve => {
    try {
      const tx = db.transaction(validStores, mode);
      tx.oncomplete = () => resolve({ ok: true, savedAt: Date.now() });
      tx.onerror = () => {
        const err = tx.error;
        resolve(
          isQuotaError(err)
            ? { ok: false, error: 'quota', message: 'Storage quota exceeded. Export a backup or free up space.' }
            : { ok: false, error: 'unknown', message: err?.message || 'Database write failed.' },
        );
      };
      tx.onabort = () => {
        const err = tx.error;
        resolve(
          isQuotaError(err)
            ? { ok: false, error: 'quota', message: 'Storage quota exceeded. Export a backup or free up space.' }
            : { ok: false, error: 'unknown', message: err?.message || 'Database transaction aborted.' },
        );
      };
      fn(tx);
    } catch (err) {
      resolve(
        isQuotaError(err)
          ? { ok: false, error: 'quota', message: 'Storage quota exceeded.' }
          : { ok: false, error: 'unknown', message: err instanceof Error ? err.message : 'Database error.' },
      );
    }
  });
}

export function buildInvoiceSearchText(inv: InvoiceData): string {
  const itemText = inv.items.map(i => `${i.sku} ${i.description}`).join(' ');
  return `${inv.number} ${inv.title} ${inv.client.name} ${inv.client.company} ${inv.business.name} ${itemText}`.toLowerCase();
}

export function derivePaymentStatus(inv: InvoiceData, totalAmount: number): InvoicePaymentStatus {
  const paid = (inv.settings.amountPaid || 0) + (inv.settings.depositAmount || 0);
  if (totalAmount > 0 && paid >= totalAmount - 0.005) return 'paid';
  if (paid > 0) return 'partially-paid';
  if (inv.dueDate && inv.dueDate < new Date().toISOString().slice(0, 10)) return 'overdue';
  return 'unpaid';
}

export function makeUniqueExportFilename(baseName: string, ext: string, existingFilenames: Iterable<string>): string {
  const cleanBase = sanitizeFilename(baseName || 'invoice');
  const set = new Set([...existingFilenames].map(s => s.toLowerCase()));
  const first = `${cleanBase}.${ext}`;
  if (!set.has(first.toLowerCase())) return first;
  let n = 2;
  while (set.has(`${cleanBase}-${n}.${ext}`.toLowerCase())) n++;
  return `${cleanBase}-${n}.${ext}`;
}

/**
 * Snapshot converter — guarantees Item Manager edits NEVER mutate historical invoices.
 * Supports qty = 0 for distributor group sheets where only ordered items get positive qty.
 */
export function catalogItemToLineItemSnapshot(item: CatalogItemRecord, quantity = 1, groupName?: string): LineItem {
  return {
    id: createId('item'),
    description: item.name + (item.description ? ` — ${item.description}` : ''),
    sku: item.sku,
    barcode: item.barcode,
    unit: item.unit || 'pcs',
    quantity: Math.max(0, quantity),
    price: item.unitPrice,
    discount: item.discount || 0,
    discountType: item.discountType || 'amount',
    tax: item.taxRate,
    customValues: {},
    ...(groupName ? { groupName } : {}),
  };
}

// =========================================================================
// INVOICE MANAGER REPOSITORY
// =========================================================================

export async function upsertManagedInvoice(
  workspace: StudioWorkspace,
  totalAmount: number,
  options?: { id?: string; paymentStatus?: InvoicePaymentStatus; lastExportFormat?: ExportFileFormat; lastExportedAt?: number },
): Promise<{ result: SaveResult; record: ManagedInvoiceRecord }> {
  const inv = workspace.invoice;
  const id = options?.id || `inv:${sanitizeFilename(inv.number || workspace.projectId || 'current')}`;
  const existing = await dbGet<ManagedInvoiceRecord>(STORE_INVOICES, id);
  const now = Date.now();
  const record: ManagedInvoiceRecord = {
    id,
    invoiceNumber: inv.number || 'INV-DRAFT',
    title: inv.title || 'INVOICE',
    customerName: inv.client.name || inv.client.company || 'Unnamed Customer',
    issueDate: inv.issueDate || new Date().toISOString().slice(0, 10),
    dueDate: inv.dueDate || '',
    totalAmount,
    currency: inv.settings.currency,
    paymentStatus: options?.paymentStatus ?? existing?.paymentStatus ?? derivePaymentStatus(inv, totalAmount),
    lifecycleStatus: existing?.lifecycleStatus ?? 'active',
    lastExportFormat: options?.lastExportFormat ?? existing?.lastExportFormat,
    lastExportedAt: options?.lastExportedAt ?? existing?.lastExportedAt,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    invoiceSnapshot: structuredClone(inv),
    workspaceSnapshot: structuredClone(workspace),
    searchText: buildInvoiceSearchText(inv),
  };

  const historyItems: InvoiceItemHistoryRecord[] = inv.items.map(it => ({
    id: `${id}:${it.id}`,
    invoiceId: id,
    sourceItemId: null,
    sku: it.sku,
    description: it.description,
    unit: it.unit,
    quantity: it.quantity,
    unitPrice: it.price,
    discount: it.discount,
    discountType: it.discountType,
    taxRate: it.tax,
    recordedAt: now,
  }));

  const result = await dbTx([STORE_INVOICES, STORE_INVOICE_ITEMS], 'readwrite', tx => {
    tx.objectStore(STORE_INVOICES).put(record);
    const iStore = tx.objectStore(STORE_INVOICE_ITEMS);
    historyItems.forEach(hi => iStore.put(hi));
  });
  return { result, record };
}

export async function saveManagedInvoiceRecord(record: ManagedInvoiceRecord): Promise<SaveResult> {
  return dbTx([STORE_INVOICES], 'readwrite', tx => {
    tx.objectStore(STORE_INVOICES).put(record);
  });
}

export async function listManagedInvoices(): Promise<ManagedInvoiceRecord[]> {
  const all = await dbGetAll<ManagedInvoiceRecord>(STORE_INVOICES);
  return all.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function getManagedInvoice(id: string): Promise<ManagedInvoiceRecord | null> {
  return dbGet<ManagedInvoiceRecord>(STORE_INVOICES, id);
}

export async function deleteManagedInvoice(id: string): Promise<boolean> {
  const exportsList = await listExportsForInvoice(id);
  const blobStoreName = getDbStoreBlobName();
  const res = await dbTx([STORE_INVOICES, STORE_INVOICE_EXPORTS, blobStoreName], 'readwrite', tx => {
    tx.objectStore(STORE_INVOICES).delete(id);
    const eStore = tx.objectStore(STORE_INVOICE_EXPORTS);
    const bStore = tx.objectStore(blobStoreName);
    exportsList.forEach(ex => {
      eStore.delete(ex.id);
      if (ex.blobKey) bStore.delete(ex.blobKey);
    });
  });
  return res.ok;
}

export async function listAllInvoiceExports(): Promise<InvoiceExportRecord[]> {
  const all = await dbGetAll<InvoiceExportRecord>(STORE_INVOICE_EXPORTS);
  return all.sort((a, b) => (b.exportedAt || 0) - (a.exportedAt || 0));
}

export async function listExportsForInvoice(invoiceId: string): Promise<InvoiceExportRecord[]> {
  const db = await openStudioDb();
  if (!db || !db.objectStoreNames.contains(STORE_INVOICE_EXPORTS)) return [];
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_INVOICE_EXPORTS, 'readonly');
      const idx = tx.objectStore(STORE_INVOICE_EXPORTS).index('invoiceId');
      const req = idx.getAll(invoiceId);
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as InvoiceExportRecord[]) : [];
        resolve(rows.sort((a, b) => b.exportedAt - a.exportedAt));
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function recordInvoiceExport(
  workspace: StudioWorkspace,
  totalAmount: number,
  format: ExportFileFormat,
  baseFilename: string,
  blob?: Blob,
  dpi?: number,
): Promise<{ exportRecord: InvoiceExportRecord; invoiceRecord: ManagedInvoiceRecord; filename: string; result: SaveResult }> {
  const { record: invoiceRecord } = await upsertManagedInvoice(workspace, totalAmount, {
    lastExportFormat: format,
    lastExportedAt: Date.now(),
  });
  const existing = await listAllInvoiceExports();
  const ext = format === 'jpeg' ? 'jpg' : format;
  const filename = makeUniqueExportFilename(baseFilename.replace(/\.(pdf|png|jpe?g|svg)$/i, ''), ext, existing.map(e => e.filename));
  const exportId = createId('exp');
  const shouldKeepBlob = Boolean(blob && blob.size <= 12 * 1024 * 1024);
  const blobKey = shouldKeepBlob ? `export:${exportId}` : undefined;
  const blobStoreName = getDbStoreBlobName();

  const exportRecord: InvoiceExportRecord = {
    id: exportId,
    invoiceId: invoiceRecord.id,
    invoiceNumber: invoiceRecord.invoiceNumber,
    filename,
    format,
    dpi,
    sizeBytes: blob ? blob.size : 0,
    exportedAt: Date.now(),
    blobKey,
    status: shouldKeepBlob ? 'available' : 'missing',
  };

  const result = await dbTx([STORE_INVOICE_EXPORTS, blobStoreName], 'readwrite', tx => {
    tx.objectStore(STORE_INVOICE_EXPORTS).put(exportRecord);
    if (shouldKeepBlob && blob && blobKey) {
      tx.objectStore(blobStoreName).put({
        id: blobKey,
        blob,
        mimeType: blob.type || (format === 'pdf' ? 'application/pdf' : `image/${format}`),
        sizeBytes: blob.size,
        updatedAt: Date.now(),
      });
    }
  });

  return { exportRecord, invoiceRecord, filename, result };
}

export async function getRetainedExportBlob(blobKey: string | undefined): Promise<Blob | null> {
  if (!blobKey) return null;
  const entry = await dbGet<{ blob?: Blob }>(getDbStoreBlobName(), blobKey);
  return entry?.blob instanceof Blob ? entry.blob : null;
}

export async function relinkExportFile(exportId: string, file: File): Promise<SaveResult> {
  const existing = await dbGet<InvoiceExportRecord>(STORE_INVOICE_EXPORTS, exportId);
  if (!existing) return { ok: false, error: 'unknown', message: 'Export record not found.' };
  const blobKey = `export:${exportId}`;
  const blobStoreName = getDbStoreBlobName();
  const updated: InvoiceExportRecord = {
    ...existing,
    relinkedFileName: file.name,
    relinkedAt: Date.now(),
    sizeBytes: file.size,
    blobKey,
    status: 'relinked',
  };
  return dbTx([STORE_INVOICE_EXPORTS, blobStoreName], 'readwrite', tx => {
    tx.objectStore(STORE_INVOICE_EXPORTS).put(updated);
    tx.objectStore(blobStoreName).put({
      id: blobKey,
      blob: file,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      updatedAt: Date.now(),
    });
  });
}

// =========================================================================
// ITEM MANAGER & CATEGORIES REPOSITORY
// =========================================================================

export async function listItemCategories(): Promise<ItemCategoryRecord[]> {
  const stored = await dbGetAll<ItemCategoryRecord>(STORE_ITEM_CATEGORIES);
  if (stored.length === 0) {
    await dbTx([STORE_ITEM_CATEGORIES], 'readwrite', tx => {
      const st = tx.objectStore(STORE_ITEM_CATEGORIES);
      DEFAULT_ITEM_CATEGORIES.forEach(c => st.put(c));
    });
    return [...DEFAULT_ITEM_CATEGORIES];
  }
  return stored.sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveItemCategory(cat: ItemCategoryRecord): Promise<SaveResult> {
  return dbTx([STORE_ITEM_CATEGORIES], 'readwrite', tx => {
    tx.objectStore(STORE_ITEM_CATEGORIES).put(cat);
  });
}

export async function deleteItemCategory(id: string): Promise<boolean> {
  const res = await dbTx([STORE_ITEM_CATEGORIES], 'readwrite', tx => {
    tx.objectStore(STORE_ITEM_CATEGORIES).delete(id);
  });
  return res.ok;
}

export async function listCatalogItems(): Promise<CatalogItemRecord[]> {
  const all = await dbGetAll<CatalogItemRecord>(STORE_ITEMS);
  return all.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function saveCatalogItem(item: CatalogItemRecord): Promise<SaveResult> {
  return dbTx([STORE_ITEMS], 'readwrite', tx => {
    tx.objectStore(STORE_ITEMS).put({ ...item, updatedAt: Date.now() });
  });
}

export async function deleteCatalogItem(id: string): Promise<boolean> {
  const res = await dbTx([STORE_ITEMS], 'readwrite', tx => {
    tx.objectStore(STORE_ITEMS).delete(id);
  });
  return res.ok;
}

// =========================================================================
// ITEM IMPORT & EXPORT (CSV, EXCEL-COMPATIBLE CSV, JSON)
// =========================================================================

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function parseCsvText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const clean = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') { cell += '"'; i++; }
        else inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some(c => c.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some(c => c.trim() !== '')) rows.push(row);
  return rows;
}

export function exportItemsToCsv(items: CatalogItemRecord[], categories: ItemCategoryRecord[]): string {
  const catMap = new Map(categories.map(c => [c.id, c.name]));
  const header = ['sku', 'name', 'description', 'category', 'item_type', 'unit', 'unit_price', 'currency', 'tax_rate', 'barcode', 'tags', 'status'];
  const lines = [header.join(',')];
  items.forEach(it => {
    lines.push([
      it.sku,
      it.name,
      it.description,
      catMap.get(it.categoryId) || 'Products',
      it.itemType,
      it.unit,
      it.unitPrice,
      it.currency,
      it.taxRate ?? '',
      it.barcode,
      it.tags.join(';'),
      it.status,
    ].map(escapeCsvCell).join(','));
  });
  return '\uFEFF' + lines.join('\r\n');
}

export function buildImportPreview(
  rawRows: Record<string, unknown>[],
  existingItems: CatalogItemRecord[],
): ImportPreviewReport {
  const existingSkus = new Set(existingItems.map(i => i.sku.trim().toLowerCase()).filter(Boolean));
  const seenSkus = new Set<string>();
  const validRows: ImportRowValidation[] = [];
  const invalidRows: ImportRowValidation[] = [];
  const duplicateRows: ImportRowValidation[] = [];

  rawRows.forEach((raw, idx) => {
    const sku = String(raw.sku ?? raw.SKU ?? '').trim();
    const name = String(raw.name ?? raw.Name ?? raw.item_name ?? '').trim();
    const description = String(raw.description ?? raw.Description ?? '').trim();
    const categoryName = String(raw.category ?? raw.Category ?? 'Products').trim() || 'Products';
    const rawType = String(raw.item_type ?? raw.type ?? 'product').trim().toLowerCase();
    const itemType: ItemType =
      rawType === 'service' ? 'service'
        : rawType === 'digital' ? 'digital'
          : rawType === 'custom-charge' || rawType === 'charge' ? 'custom-charge'
            : rawType === 'other' ? 'other' : 'product';
    const unit = String(raw.unit ?? raw.Unit ?? 'pcs').trim() || 'pcs';
    const priceNum = Number(raw.unit_price ?? raw.price ?? raw.Price ?? 0);
    const rawCur = String(raw.currency ?? raw.Currency ?? 'USD').trim().toUpperCase();
    const currency: CurrencyCode = CURRENCY_SET.has(rawCur) ? (rawCur as CurrencyCode) : 'USD';
    const rawTax = raw.tax_rate ?? raw.tax;
    const taxRate = rawTax === '' || rawTax === null || rawTax === undefined ? null : (Number.isFinite(Number(rawTax)) ? Number(rawTax) : null);
    const barcode = String(raw.barcode ?? raw.Barcode ?? '').trim();
    const rawTags = raw.tags ?? '';
    const tags = Array.isArray(rawTags)
      ? rawTags.map(String).filter(Boolean)
      : String(rawTags).split(/[;,]/).map(s => s.trim()).filter(Boolean);

    const errors: string[] = [];
    if (!name) errors.push('Missing item name');
    if (!Number.isFinite(priceNum) || priceNum < 0) errors.push('Invalid unit price');

    const skuKey = sku.toLowerCase();
    const isDuplicateSku = Boolean(skuKey && (existingSkus.has(skuKey) || seenSkus.has(skuKey)));
    if (skuKey) seenSkus.add(skuKey);

    const validated: ImportRowValidation = {
      rowIndex: idx + 1,
      sku,
      name,
      unitPrice: Number.isFinite(priceNum) ? priceNum : 0,
      currency,
      categoryName,
      itemType,
      unit,
      description,
      taxRate,
      barcode,
      tags,
      isDuplicateSku,
      errors,
    };

    if (errors.length > 0) invalidRows.push(validated);
    else if (isDuplicateSku) duplicateRows.push(validated);
    else validRows.push(validated);
  });

  return { totalRows: rawRows.length, validRows, invalidRows, duplicateRows };
}

export async function commitItemImport(
  report: ImportPreviewReport,
  duplicateStrategy: DuplicateStrategy,
  categories: ItemCategoryRecord[],
  existingItems: CatalogItemRecord[],
): Promise<{ imported: number; updated: number; skipped: number; failed: number }> {
  const catByName = new Map(categories.map(c => [c.name.toLowerCase(), c]));
  const existingBySku = new Map(existingItems.map(i => [i.sku.trim().toLowerCase(), i]));
  const now = Date.now();
  let imported = 0;
  let updated = 0;
  let skipped = 0;
  const failed = report.invalidRows.length;

  const ensureCatId = (catName: string): string => {
    const key = catName.trim().toLowerCase();
    const found = catByName.get(key);
    if (found) return found.id;
    const newCat: ItemCategoryRecord = {
      id: createId('cat'),
      name: catName.trim() || 'Other',
      color: '#475569',
      isDefault: false,
      createdAt: now,
    };
    catByName.set(key, newCat);
    return newCat.id;
  };

  const toSave: CatalogItemRecord[] = [];
  const allCandidateRows = [...report.validRows, ...report.duplicateRows];
  for (const row of allCandidateRows) {
    const catId = ensureCatId(row.categoryName);
    if (row.isDuplicateSku) {
      if (duplicateStrategy === 'skip') { skipped++; continue; }
      if (duplicateStrategy === 'update') {
        const match = existingBySku.get(row.sku.toLowerCase());
        if (match) {
          toSave.push({
            ...match,
            name: row.name,
            description: row.description,
            categoryId: catId,
            itemType: row.itemType,
            unit: row.unit,
            unitPrice: row.unitPrice,
            currency: row.currency,
            taxRate: row.taxRate,
            barcode: row.barcode,
            tags: row.tags,
            updatedAt: now,
          });
          updated++;
          continue;
        }
      }
    }
    toSave.push({
      id: createId('citem'),
      sku: row.sku && duplicateStrategy === 'create-copy' && row.isDuplicateSku ? `${row.sku}-COPY` : row.sku,
      name: row.name,
      description: row.description,
      categoryId: catId,
      itemType: row.itemType,
      unit: row.unit,
      unitPrice: row.unitPrice,
      currency: row.currency,
      taxRate: row.taxRate,
      discount: 0,
      discountType: 'amount',
      imageAssetId: null,
      barcode: row.barcode,
      tags: row.tags,
      notes: '',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });
    imported++;
  }

  const newCats = [...catByName.values()].filter(c => !categories.some(orig => orig.id === c.id));
  await dbTx([STORE_ITEMS, STORE_ITEM_CATEGORIES], 'readwrite', tx => {
    const cStore = tx.objectStore(STORE_ITEM_CATEGORIES);
    newCats.forEach(c => cStore.put(c));
    const iStore = tx.objectStore(STORE_ITEMS);
    toSave.forEach(it => iStore.put(it));
  });

  return { imported, updated, skipped, failed };
}
