import assert from 'node:assert/strict';
import { DOCUMENT_TYPES, getDocumentType } from '../src/engine/document/documentTypes.ts';
import { INDUSTRY_SECTORS, recommendTemplates } from '../src/engine/templates/recommender.ts';
import { amountInWords } from '../src/engine/i18n/amountInWords.ts';
import { toBanglaDigits, localizeDate, getLocale } from '../src/engine/i18n/locales.ts';
import { calculatePayload } from '../src/engine/calculations/billing.ts';
import { validateDocumentLayout } from '../src/engine/document/layoutReflow.ts';
import { buildPdfDocument } from '../src/engine/export/pdfWriter.ts';
import { BUILT_IN_TEMPLATES } from '../src/templates/catalog.ts';
import { createSampleInvoice } from '../src/state/defaults.ts';

// 1. All 19 Document Types
assert.equal(DOCUMENT_TYPES.length, 19, 'Must support all 19 document types');
assert.equal(getDocumentType('delivery-note').showPrices, false, 'Delivery Note hides prices');
assert.equal(getDocumentType('credit-note').calcMode, 'credit', 'Credit Note uses credit mode');
assert.equal(getDocumentType('commercial-invoice').requiresBankSwift, true, 'Commercial Invoice requires SWIFT/IBAN check');
assert.equal(getDocumentType('tax-invoice').requiresTaxId, true, 'Tax Invoice requires seller Tax ID');

// 2. All 10 Industry Sectors & Recommender
assert.equal(INDUSTRY_SECTORS.length, 10, 'Must cover all 10 industry sectors');
const intlRecs = recommendTemplates(BUILT_IN_TEMPLATES, {
  sector: 'International Trade', documentType: 'commercial-invoice', needsWire: true, itemCount: 20,
}, 3);
assert.equal(intlRecs.length, 3);
assert.ok(intlRecs[0]!.score >= intlRecs[1]!.score);
assert.ok(intlRecs[0]!.reasons.length > 0);

const posRecs = recommendTemplates(BUILT_IN_TEMPLATES, {
  sector: 'Retail & POS', documentType: 'receipt', itemCount: 2,
}, 2);
assert.ok(['Receipt80', 'Receipt58', 'A6', 'DL', 'B5'].includes(posRecs[0]!.template.metadata.paperFormat));

// 3. Amount in Words (English Intl, English Lakh/Crore for BDT, Bangla Unicode)
assert.equal(amountInWords(1250.5, 'USD', 'en', 2), 'One Thousand Two Hundred Fifty Dollars and Fifty Cents Only');
assert.equal(amountInWords(250000, 'BDT', 'en', 2), 'Two Lakh Fifty Thousand Taka Only');
assert.equal(amountInWords(15000, 'BDT', 'bn', 2), 'পনেরো হাজার টাকা মাত্র');
assert.equal(amountInWords(100.25, 'BDT', 'bn', 2), 'এক শত টাকা পঁচিশ পয়সা মাত্র');
assert.equal(amountInWords(0, 'USD', 'en', 2), 'Zero Dollars Only');
assert.equal(amountInWords(-500, 'USD', 'en', 2), 'Minus Five Hundred Dollars Only');

// 4. Localization (Bangla digits, dates, Unicode font stack)
assert.equal(toBanglaDigits('INV-2026-0104'), 'INV-২০২৬-০১০৪');
assert.equal(localizeDate('2026-12-21', 'bn'), '২০২৬-১২-২১');
assert.ok(getLocale('bn').fontStack.includes('Noto Sans Bengali'));

// 5. Advanced Financial Engine: WHT, Deposit, FX conversion
const advCalc = calculatePayload({
  items: [{ id: 'x', description: 'Consulting', sku: '', barcode: '', unit: 'hrs', quantity: 10, price: 100, discount: 0, discountType: 'amount', tax: 10, customValues: {} }],
  settings: {
    currency: 'USD', decimals: 2, roundingMode: 'half-up',
    taxRate: 10, taxInclusive: false, withholdingTaxRate: 5,
    discount: 0, discountType: 'amount', shipping: 0, additionalFees: [],
    depositAmount: 200, amountPaid: 300, fxRate: 120, isCreditNote: false,
  },
});
assert.equal(advCalc.subtotal, 1000);
assert.equal(advCalc.taxTotal, 100);
assert.equal(advCalc.withholdingTaxAmount, 50); // 5% of 1000
assert.equal(advCalc.grandTotal, 1050); // 1000 + 100 - 50
assert.equal(advCalc.depositAmount, 200);
assert.equal(advCalc.outstandingBalance, 550); // 1050 - 200 - 300
assert.equal(advCalc.fxConvertedTotal, 126000); // 1050 * 120

// 6. Preflight validation checks (Tax ID, SWIFT/IBAN, invalid items, fixAction)
const inv = createSampleInvoice();
inv.documentType = 'commercial-invoice';
inv.business.taxId = '';
inv.business.swiftBic = '';
inv.items[0]!.price = -10;
const tpl = BUILT_IN_TEMPLATES[0]!;
const issues = validateDocumentLayout(tpl.document, tpl.elements, inv, tpl.table);
assert.ok(issues.some(i => i.message.includes('Tax ID')));
assert.ok(issues.some(i => i.message.includes('SWIFT/BIC') && i.fixAction === 'show-bank'));
assert.ok(issues.some(i => i.severity === 'error' && i.message.includes('negative/NaN')));

// 7. Binary PDF 1.4 check across A4 + DL + Letter + Bangla safe fallback
const dummyJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
const pdf = buildPdfDocument([
  { widthMm: 210, heightMm: 297, jpegBytes: dummyJpeg, imageWidthPx: 100, imageHeightPx: 141, textSpans: [{ text: 'সর্বমোট ৳1,050.00', xMm: 20, yMm: 30, fontSizePt: 10 }] },
  { widthMm: 215.9, heightMm: 279.4, jpegBytes: dummyJpeg, imageWidthPx: 100, imageHeightPx: 130 },
  { widthMm: 99, heightMm: 210, jpegBytes: dummyJpeg, imageWidthPx: 80, imageHeightPx: 170 },
], 'Multilingual Expansion PDF');
const pdfText = new TextDecoder('latin1').decode(pdf);
assert.ok(pdfText.startsWith('%PDF-1.4\n'));
assert.ok(pdfText.includes('/Count 3'));
assert.ok(pdfText.includes('/MediaBox [0 0 612 792]')); // Exact US Letter in points!
assert.ok(pdfText.trimEnd().endsWith('%%EOF'));

console.log('Expansion tests passed (19 doc types, 10 sectors, EN/BN words & i18n, WHT/Deposit/FX, preflight, 3-size PDF 1.4).');
