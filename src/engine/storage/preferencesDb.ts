import type { CurrencyCode } from '../../types/invoice.ts';
import type {
  CatalogItemRecord,
  ItemType,
  SavedPreferenceItemRecord,
  SavedPreferenceRecord,
} from '../../types/managers.ts';
import { createId } from '../../utils/id.ts';
import { isQuotaError, type SaveResult } from './storageHealth.ts';
import {
  STORE_ITEMS,
  STORE_SAVED_PREFERENCES,
  STORE_SAVED_PREFERENCE_ITEMS,
  openStudioDb,
} from './indexedDb.ts';
import { listCatalogItems, listItemCategories, saveCatalogItem, saveItemCategory } from './managersDb.ts';

export interface ExampleCollectionPreset {
  name: string;
  category: string;
  description: string;
  icon: string;
  tags: string[];
  sampleItems: { sku: string; name: string; unit: string; price: number; itemType: ItemType }[];
}

export const EXAMPLE_COLLECTION_PRESETS: ExampleCollectionPreset[] = [
  {
    name: 'Baby Items',
    category: 'Baby & Kids',
    description: 'Essential baby care and distributor products.',
    icon: 'package',
    tags: ['baby', 'distribution', 'retail'],
    sampleItems: [
      { sku: 'BBY-001', name: 'Baby Diapers', unit: 'pack', price: 14.5, itemType: 'product' },
      { sku: 'BBY-002', name: 'Baby Wipes', unit: 'pack', price: 4.2, itemType: 'product' },
      { sku: 'BBY-003', name: 'Baby Lotion', unit: 'bottle', price: 7.5, itemType: 'product' },
      { sku: 'BBY-004', name: 'Baby Shampoo', unit: 'bottle', price: 6.8, itemType: 'product' },
      { sku: 'BBY-005', name: 'Baby Powder', unit: 'bottle', price: 5.0, itemType: 'product' },
      { sku: 'BBY-006', name: 'Baby Soap', unit: 'bar', price: 2.5, itemType: 'product' },
      { sku: 'BBY-007', name: 'Baby Feeding Bottles', unit: 'pcs', price: 9.0, itemType: 'product' },
      { sku: 'BBY-008', name: 'Baby Tissue', unit: 'box', price: 3.4, itemType: 'product' },
      { sku: 'BBY-009', name: 'Baby Rash Cream', unit: 'tube', price: 8.2, itemType: 'product' },
      { sku: 'BBY-010', name: 'Baby Accessories', unit: 'set', price: 12.0, itemType: 'product' },
    ],
  },
  {
    name: 'Clothing Items',
    category: 'Apparel',
    description: 'Standard garments and retail apparel.',
    icon: 'tag',
    tags: ['clothing', 'apparel'],
    sampleItems: [
      { sku: 'CLT-001', name: 'Cotton T-Shirt', unit: 'pcs', price: 15, itemType: 'product' },
      { sku: 'CLT-002', name: 'Denim Jeans', unit: 'pcs', price: 42, itemType: 'product' },
      { sku: 'CLT-003', name: 'Formal Shirt', unit: 'pcs', price: 28, itemType: 'product' },
    ],
  },
  {
    name: 'Beverages',
    category: 'Food & Drink',
    description: 'Bottled drinks and wholesale beverage cartons.',
    icon: 'box',
    tags: ['beverages', 'wholesale'],
    sampleItems: [
      { sku: 'BEV-001', name: 'Mineral Water 500ml', unit: 'case', price: 8, itemType: 'product' },
      { sku: 'BEV-002', name: 'Orange Juice 1L', unit: 'case', price: 22, itemType: 'product' },
      { sku: 'BEV-003', name: 'Sparkling Soda', unit: 'case', price: 18, itemType: 'product' },
    ],
  },
  {
    name: 'Electronics',
    category: 'Electronics',
    description: 'Devices, cables, and accessories.',
    icon: 'cpu',
    tags: ['electronics', 'tech'],
    sampleItems: [
      { sku: 'ELC-001', name: 'USB-C Fast Charger', unit: 'pcs', price: 24, itemType: 'product' },
      { sku: 'ELC-002', name: 'Wireless Mouse', unit: 'pcs', price: 19, itemType: 'product' },
    ],
  },
  {
    name: 'Grocery',
    category: 'Grocery',
    description: 'Everyday pantry staples.',
    icon: 'shopping-bag',
    tags: ['grocery', 'retail'],
    sampleItems: [
      { sku: 'GRC-001', name: 'Basmati Rice 5kg', unit: 'bag', price: 11, itemType: 'product' },
      { sku: 'GRC-002', name: 'Olive Oil 1L', unit: 'bottle', price: 14, itemType: 'product' },
    ],
  },
  {
    name: 'Cosmetics',
    category: 'Beauty',
    description: 'Skincare and beauty care line.',
    icon: 'sparkles',
    tags: ['cosmetics', 'beauty'],
    sampleItems: [
      { sku: 'COS-001', name: 'Facial Cleanser', unit: 'bottle', price: 16, itemType: 'product' },
      { sku: 'COS-002', name: 'Hydrating Serum', unit: 'bottle', price: 29, itemType: 'product' },
    ],
  },
  {
    name: 'Furniture',
    category: 'Furniture',
    description: 'Office and home furniture.',
    icon: 'layers',
    tags: ['furniture', 'office'],
    sampleItems: [
      { sku: 'FRN-001', name: 'Ergonomic Desk Chair', unit: 'pcs', price: 185, itemType: 'product' },
      { sku: 'FRN-002', name: 'Standing Desk 140cm', unit: 'pcs', price: 320, itemType: 'product' },
    ],
  },
  {
    name: 'Healthcare',
    category: 'Healthcare',
    description: 'Medical supplies and wellness kits.',
    icon: 'shield',
    tags: ['healthcare', 'supplies'],
    sampleItems: [
      { sku: 'HLC-001', name: 'First Aid Kit', unit: 'box', price: 28, itemType: 'product' },
      { sku: 'HLC-002', name: 'Digital Thermometer', unit: 'pcs', price: 14, itemType: 'product' },
    ],
  },
  {
    name: 'Stationery',
    category: 'Office',
    description: 'Paper, pens, and desk essentials.',
    icon: 'file-text',
    tags: ['stationery', 'office'],
    sampleItems: [
      { sku: 'STN-001', name: 'A4 Copy Paper 500sh', unit: 'ream', price: 6.5, itemType: 'product' },
      { sku: 'STN-002', name: 'Gel Pen Box (12)', unit: 'box', price: 9.0, itemType: 'product' },
    ],
  },
  {
    name: 'Custom Collection',
    category: 'General',
    description: 'Start an empty custom product collection.',
    icon: 'folder',
    tags: ['custom'],
    sampleItems: [],
  },
];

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

async function dbTx(storeNames: string[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => void): Promise<SaveResult> {
  const db = await openStudioDb();
  if (!db) return { ok: false, error: 'unavailable', message: 'IndexedDB is unavailable.' };
  const valid = storeNames.filter(n => db.objectStoreNames.contains(n));
  if (valid.length === 0) return { ok: false, error: 'unavailable', message: 'Reload to complete database upgrade.' };
  return new Promise(resolve => {
    try {
      const tx = db.transaction(valid, mode);
      tx.oncomplete = () => resolve({ ok: true, savedAt: Date.now() });
      tx.onerror = () => resolve(
        isQuotaError(tx.error)
          ? { ok: false, error: 'quota', message: 'Storage quota exceeded.' }
          : { ok: false, error: 'unknown', message: tx.error?.message || 'Database write failed.' },
      );
      tx.onabort = () => resolve({ ok: false, error: 'unknown', message: tx.error?.message || 'Transaction aborted.' });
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

export function dedupePreferenceItemLinks(preferenceId: string, itemIds: string[], now = Date.now()): SavedPreferenceItemRecord[] {
  const seen = new Set<string>();
  const out: SavedPreferenceItemRecord[] = [];
  itemIds.forEach(itemId => {
    const clean = itemId.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    out.push({
      id: `${preferenceId}:${clean}`,
      preferenceId,
      itemId: clean,
      sortOrder: out.length,
      createdAt: now,
    });
  });
  return out;
}

export function getRelatedItemsFromPreference(
  allItems: CatalogItemRecord[],
  links: SavedPreferenceItemRecord[],
  preferenceId: string,
  excludeItemIds: Iterable<string>,
): CatalogItemRecord[] {
  const excluded = new Set(excludeItemIds);
  const itemMap = new Map(allItems.map(i => [i.id, i]));
  return links
    .filter(l => l.preferenceId === preferenceId && !excluded.has(l.itemId))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(l => itemMap.get(l.itemId))
    .filter((x): x is CatalogItemRecord => Boolean(x && x.status === 'active'));
}

export async function listSavedPreferences(): Promise<SavedPreferenceRecord[]> {
  const all = await dbGetAll<SavedPreferenceRecord>(STORE_SAVED_PREFERENCES);
  return all.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function listAllPreferenceItemLinks(): Promise<SavedPreferenceItemRecord[]> {
  return dbGetAll<SavedPreferenceItemRecord>(STORE_SAVED_PREFERENCE_ITEMS);
}

export async function listPreferenceItemLinks(preferenceId: string): Promise<SavedPreferenceItemRecord[]> {
  const db = await openStudioDb();
  if (!db || !db.objectStoreNames.contains(STORE_SAVED_PREFERENCE_ITEMS)) return [];
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_SAVED_PREFERENCE_ITEMS, 'readonly');
      const idx = tx.objectStore(STORE_SAVED_PREFERENCE_ITEMS).index('preferenceId');
      const req = idx.getAll(preferenceId);
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as SavedPreferenceItemRecord[]) : [];
        resolve(rows.sort((a, b) => a.sortOrder - b.sortOrder));
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function saveSavedPreferenceWithItems(
  pref: SavedPreferenceRecord,
  itemIds: string[],
): Promise<SaveResult> {
  const existingLinks = await listPreferenceItemLinks(pref.id);
  const nextLinks = dedupePreferenceItemLinks(pref.id, itemIds);
  const updatedPref: SavedPreferenceRecord = { ...pref, updatedAt: Date.now() };
  return dbTx([STORE_SAVED_PREFERENCES, STORE_SAVED_PREFERENCE_ITEMS], 'readwrite', tx => {
    tx.objectStore(STORE_SAVED_PREFERENCES).put(updatedPref);
    const lStore = tx.objectStore(STORE_SAVED_PREFERENCE_ITEMS);
    existingLinks.forEach(old => lStore.delete(old.id));
    nextLinks.forEach(lnk => lStore.put(lnk));
  });
}

/**
 * Deletes a saved collection and its join links ONLY.
 * Never deletes catalogue items in `items`.
 */
export async function deleteSavedPreference(preferenceId: string): Promise<boolean> {
  const existingLinks = await listPreferenceItemLinks(preferenceId);
  const res = await dbTx([STORE_SAVED_PREFERENCES, STORE_SAVED_PREFERENCE_ITEMS], 'readwrite', tx => {
    tx.objectStore(STORE_SAVED_PREFERENCES).delete(preferenceId);
    const lStore = tx.objectStore(STORE_SAVED_PREFERENCE_ITEMS);
    existingLinks.forEach(old => lStore.delete(old.id));
  });
  return res.ok;
}

export async function duplicateSavedPreference(source: SavedPreferenceRecord): Promise<SavedPreferenceRecord | null> {
  const links = await listPreferenceItemLinks(source.id);
  const now = Date.now();
  const copy: SavedPreferenceRecord = {
    ...structuredClone(source),
    id: createId('pref'),
    name: `${source.name} Copy`,
    createdAt: now,
    updatedAt: now,
  };
  const res = await saveSavedPreferenceWithItems(copy, links.map(l => l.itemId));
  return res.ok ? copy : null;
}

export async function createCollectionFromExamplePreset(
  preset: ExampleCollectionPreset,
  currency: CurrencyCode,
  taxRate: number,
): Promise<SavedPreferenceRecord | null> {
  const [cats, existingItems] = await Promise.all([listItemCategories(), listCatalogItems()]);
  let cat = cats.find(c => c.name.toLowerCase() === preset.category.toLowerCase());
  if (!cat) {
    cat = { id: createId('cat'), name: preset.category, color: '#1d4ed8', isDefault: false, createdAt: Date.now() };
    await saveItemCategory(cat);
  }

  const bySku = new Map(existingItems.map(i => [i.sku.toLowerCase(), i]));
  const itemIds: string[] = [];
  const now = Date.now();
  for (const sample of preset.sampleItems) {
    const found = bySku.get(sample.sku.toLowerCase());
    if (found) {
      itemIds.push(found.id);
    } else {
      const rec: CatalogItemRecord = {
        id: createId('citem'),
        sku: sample.sku,
        name: sample.name,
        description: '',
        categoryId: cat.id,
        itemType: sample.itemType,
        unit: sample.unit,
        unitPrice: sample.price,
        currency,
        taxRate,
        discount: 0,
        discountType: 'amount',
        imageAssetId: null,
        barcode: '',
        tags: [...preset.tags],
        notes: '',
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };
      await saveCatalogItem(rec);
      itemIds.push(rec.id);
    }
  }

  const pref: SavedPreferenceRecord = {
    id: createId('pref'),
    name: preset.name,
    category: preset.category,
    description: preset.description,
    icon: preset.icon,
    tags: [...preset.tags],
    defaultCurrency: currency,
    defaultTaxRate: taxRate,
    defaultDiscount: 0,
    defaultDiscountType: 'amount',
    defaultUnit: preset.sampleItems[0]?.unit ?? 'pcs',
    createdAt: now,
    updatedAt: now,
  };
  const res = await saveSavedPreferenceWithItems(pref, itemIds);
  void STORE_ITEMS;
  return res.ok ? pref : null;
}
