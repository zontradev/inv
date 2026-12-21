import assert from 'node:assert/strict';
import {
  PAPER_FORMATS,
  computeExportPlan,
  computeMaxSafeDpi,
  createDocumentConfig,
  defaultExportSettings,
  mmToPixelsAtDpi,
  mmToPoints,
  mmToUnit,
  unitToMm,
} from '../src/engine/document/paperSizes.ts';
import { reflowLayoutToDocument, validateDocumentLayout } from '../src/engine/document/layoutReflow.ts';
import { paginateDocument } from '../src/engine/canvas/paginateDocument.ts';
import { buildPdfDocument } from '../src/engine/export/pdfWriter.ts';
import { sanitizeSvg } from '../src/engine/storage/assetCache.ts';
import { BUILT_IN_TEMPLATES, getBuiltInTemplate } from '../src/templates/catalog.ts';
import { createSampleInvoice } from '../src/state/defaults.ts';

// 1. Paper format coverage & unit conversions
assert.ok(PAPER_FORMATS.length >= 22, 'Should support ISO A0-A7, B0-B6, US, DL, thermal, custom');
assert.equal(mmToPixelsAtDpi(210, 300), 2480); // A4 width @ 300 DPI
assert.equal(mmToPixelsAtDpi(297, 300), 3508); // A4 height @ 300 DPI
assert.ok(Math.abs(mmToPoints(25.4) - 72) < 0.001);
assert.ok(Math.abs(unitToMm(mmToUnit(210, 'in'), 'in') - 210) < 0.001);
assert.ok(Math.abs(unitToMm(mmToUnit(210, 'cm'), 'cm') - 210) < 0.001);
assert.ok(Math.abs(unitToMm(mmToUnit(210, 'px'), 'px') - 210) < 0.001);

// 2. Resolution safety limits & tiling
const a4 = createDocumentConfig('A4', 'portrait');
const a4Plan300 = computeExportPlan(a4, { ...defaultExportSettings(), resolutionPreset: 300, dpi: 300 });
assert.equal(a4Plan300.effectiveDpi, 300);
assert.equal(a4Plan300.widthPx, 2480);
assert.equal(a4Plan300.capped, false);

const a0 = createDocumentConfig('A0', 'portrait');
const maxA0 = computeMaxSafeDpi(a0.widthMm, a0.heightMm);
const a0Plan480 = computeExportPlan(a0, { ...defaultExportSettings(), resolutionPreset: 480, dpi: 480 });
assert.equal(a0Plan480.capped, true, 'A0 at 480 DPI must auto-cap to protect browser RAM');
assert.ok(a0Plan480.effectiveDpi <= maxA0);
assert.equal(a0Plan480.requiresTiling, true);

// 3. Built-in template catalog check
assert.equal(BUILT_IN_TEMPLATES.length, 24);
for (const tpl of BUILT_IN_TEMPLATES) {
  assert.ok(tpl.elements.length >= 6, `Template ${tpl.metadata.name} should have real layout elements`);
  assert.ok(tpl.table.columns.filter(c => c.visible).length >= 3, `Template ${tpl.metadata.name} should have visible columns`);
}

// 4. Dynamic reflow A4 -> POS 80mm & A4 -> A3 Landscape
const corp = getBuiltInTemplate('tpl-corporate-slate');
const posDoc = createDocumentConfig('Receipt80', 'portrait');
const posReflow = reflowLayoutToDocument(corp.elements, corp.document, posDoc, corp.table, true);
assert.ok(posReflow.table.style.fontSizePt < corp.table.style.fontSizePt, 'Receipt font must adapt smaller');
const a3Doc = createDocumentConfig('A3', 'landscape');
const a3Reflow = reflowLayoutToDocument(corp.elements, corp.document, a3Doc, corp.table, true);
assert.ok(a3Reflow.table.style.fontSizePt > corp.table.style.fontSizePt, 'A3 landscape font must adapt larger');

// 5. Multi-page pagination with 500 line items
const bigInv = createSampleInvoice();
bigInv.items = Array.from({ length: 500 }, (_, i) => ({
  id: `l${i}`, description: `Enterprise Software License Batch #${i + 1} with annual SLA support`,
  sku: `LIC-${i}`, barcode: '', unit: 'seat', quantity: 10, price: 45, discount: 0, discountType: 'amount', tax: 10, customValues: {},
}));
const pages = paginateDocument(corp.document, corp.elements, bigInv, corp.table);
assert.ok(pages.length >= 12, `500 wrapped rows should paginate cleanly across >=12 pages (got ${pages.length})`);
assert.equal(pages[0]!.totalPages, pages.length);

// 6. Layout validation catches empty columns
const badTable = structuredClone(corp.table);
badTable.columns.forEach(c => { c.visible = false; });
const issues = validateDocumentLayout(corp.document, corp.elements, createSampleInvoice(), badTable);
assert.ok(issues.some(i => i.severity === 'error'));

// 7. PDF 1.4 writer binary structure & multi-page verification
const dummyJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
const pdf = buildPdfDocument([
  { widthMm: 210, heightMm: 297, jpegBytes: dummyJpeg, imageWidthPx: 100, imageHeightPx: 141, textSpans: [{ text: 'INV-001 Total $292.50', xMm: 20, yMm: 30, fontSizePt: 10 }] },
  { widthMm: 210, heightMm: 297, jpegBytes: dummyJpeg, imageWidthPx: 100, imageHeightPx: 141 },
], 'Test Invoice');
const pdfAscii = new TextDecoder('latin1').decode(pdf);
assert.ok(pdfAscii.startsWith('%PDF-1.4\n'), 'Valid PDF 1.4 header');
assert.ok(pdfAscii.includes('/Count 2'), 'Two-page PDF tree');
assert.ok(pdfAscii.includes('/MediaBox [0 0 595.276 841.89]'), 'Exact A4 MediaBox in PDF points');
assert.ok(pdfAscii.includes('3 Tr'), 'Invisible searchable text layer present');
assert.ok(pdfAscii.includes('xref\n0 11\n'), 'Exact xref entry count');
assert.ok(pdfAscii.trimEnd().endsWith('%%EOF'), 'Valid PDF EOF marker');

// 8. SVG sanitizer security test
const dirtySvg = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>evil()</script><rect width="10" height="10" onclick="x()"/><a href="javascript:alert(2)">x</a></svg>';
const cleanSvg = sanitizeSvg(dirtySvg);
assert.ok(!cleanSvg.includes('<script'), 'Strips script tags');
assert.ok(!cleanSvg.includes('onload='), 'Strips inline event handlers');
assert.ok(!cleanSvg.includes('onclick='), 'Strips click handlers');
assert.ok(!cleanSvg.includes('javascript:'), 'Strips javascript: URIs');

console.log(`Engine tests passed (16 templates, ${pages.length} paginated pages for 500 rows, valid PDF 1.4 & SVG sanitizer).`);
