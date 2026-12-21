import assert from 'node:assert/strict';
import {
  buildImportPreview,
  catalogItemToLineItemSnapshot,
  exportItemsToCsv,
  makeUniqueExportFilename,
  parseCsvText,
} from '../src/engine/storage/managersDb.ts';
import type { CatalogItemRecord, ItemCategoryRecord } from '../src/types/managers.ts';

// 1. Unique non-overwriting export filenames
assert.equal(makeUniqueExportFilename('INV-100', 'pdf', []), 'INV-100.pdf');
assert.equal(makeUniqueExportFilename('INV-100', 'pdf', ['INV-100.pdf']), 'INV-100-2.pdf');
assert.equal(makeUniqueExportFilename('INV-100', 'pdf', ['inv-100.pdf', 'INV-100-2.pdf']), 'INV-100-3.pdf');

// 2. Historical snapshot isolation
const item: CatalogItemRecord = {
  id: 'c1',
  sku: 'WEB-01',
  name: 'Website Audit',
  description: 'Full technical audit',
  categoryId: 'cat-services',
  itemType: 'service',
  unit: 'hrs',
  unitPrice: 150,
  currency: 'USD',
  taxRate: 10,
  discount: 0,
  discountType: 'amount',
  imageAssetId: null,
  barcode: '',
  tags: ['web'],
  notes: '',
  status: 'active',
  createdAt: 1,
  updatedAt: 1,
};
const line = catalogItemToLineItemSnapshot(item, 4);
assert.equal(line.price, 150);
assert.equal(line.tax, 10);
assert.equal(line.quantity, 4);
assert.equal(line.sku, 'WEB-01');
// Mutating the catalogue item later must NOT alter the invoice line snapshot
item.unitPrice = 999;
item.name = 'Changed Name';
assert.equal(line.price, 150, 'Snapshot price must stay historically unchanged');
assert.ok(line.description.includes('Website Audit'), 'Snapshot description must stay historically unchanged');

// 3. CSV export + parse round-trip (with quoted commas)
const cats: ItemCategoryRecord[] = [{ id: 'cat-services', name: 'Services', color: '#047857', isDefault: true, createdAt: 1 }];
item.name = 'Design, Build & Launch';
const csv = exportItemsToCsv([item], cats);
const parsed = parseCsvText(csv);
assert.equal(parsed.length, 2, 'CSV must have header + 1 row');
assert.equal(parsed[1]![1], 'Design, Build & Launch', 'Quoted CSV comma must survive round-trip');

// 4. Import validation & duplicate SKU detection
const report = buildImportPreview(
  [
    { sku: 'NEW-01', name: 'Fresh Product', unit_price: 25, currency: 'USD' },
    { sku: 'WEB-01', name: 'Duplicate SKU Item', unit_price: 50, currency: 'USD' },
    { sku: 'BAD-01', name: '', unit_price: 10 },
    { sku: 'BAD-02', name: 'Negative', unit_price: -5 },
  ],
  [item],
);
assert.equal(report.validRows.length, 1);
assert.equal(report.duplicateRows.length, 1);
assert.equal(report.invalidRows.length, 2);

console.log('managers.test.ts: All Invoice Manager & Item Manager assertions passed.');
