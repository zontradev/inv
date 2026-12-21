import assert from 'node:assert/strict';
import {
  EXAMPLE_COLLECTION_PRESETS,
  dedupePreferenceItemLinks,
  getRelatedItemsFromPreference,
} from '../src/engine/storage/preferencesDb.ts';
import type { CatalogItemRecord } from '../src/types/managers.ts';

// 1. Optional example presets include Baby Items with 10 products
const baby = EXAMPLE_COLLECTION_PRESETS.find(p => p.name === 'Baby Items');
assert.ok(baby, 'Baby Items example preset must exist');
assert.equal(baby.sampleItems.length, 10, 'Baby Items preset must include 10 sample products');

// 2. Deduplicated (preferenceId, itemId) links
const links = dedupePreferenceItemLinks('pref-baby', ['i1', 'i2', 'i1', 'i3', 'i2'], 100);
assert.equal(links.length, 3, 'Duplicate item links must be prevented');
assert.deepEqual(links.map(l => l.itemId), ['i1', 'i2', 'i3']);
assert.deepEqual(links.map(l => l.sortOrder), [0, 1, 2]);

// 3. Related products discovery excludes already added items and archived items
const makeItem = (id: string, name: string, status: 'active' | 'archived' = 'active'): CatalogItemRecord => ({
  id, sku: id.toUpperCase(), name, description: '', categoryId: 'cat-1',
  itemType: 'product', unit: 'pack', unitPrice: 10, currency: 'USD',
  taxRate: 0, discount: 0, discountType: 'amount', imageAssetId: null,
  barcode: '', tags: [], notes: '', status, createdAt: 1, updatedAt: 1,
});
const allItems = [
  makeItem('i1', 'Baby Diapers'),
  makeItem('i2', 'Baby Wipes'),
  makeItem('i3', 'Baby Lotion'),
  makeItem('i4', 'Old Soap', 'archived'),
];
const linksWithArchived = dedupePreferenceItemLinks('pref-baby', ['i1', 'i2', 'i3', 'i4'], 100);
const related = getRelatedItemsFromPreference(allItems, linksWithArchived, 'pref-baby', ['i1']);
assert.deepEqual(related.map(r => r.name), ['Baby Wipes', 'Baby Lotion'], 'Related products must exclude added & archived items');

console.log('preferences.test.ts: All Collection Group assertions passed.');
