import assert from 'node:assert/strict';
import { calculateInvoice, calculatePayload } from '../src/engine/calculations/billing.ts';
import { divRoundBigInt, parseDecimal, roundToDecimals, scaledToFixedString } from '../src/engine/calculations/decimal.ts';
import { createSampleInvoice } from '../src/state/defaults.ts';

// 1. Floating-point drift elimination: 0.1 + 0.2 === 0.3 exactly
const sumDec = parseDecimal(0.1) + parseDecimal(0.2);
assert.equal(scaledToFixedString(sumDec, 2), '0.30', '0.1 + 0.2 must be exactly 0.30');

// 2. Rounding modes check
assert.equal(divRoundBigInt(5n, 2n, 'half-up'), 3n);
assert.equal(divRoundBigInt(5n, 2n, 'half-even'), 2n);
assert.equal(divRoundBigInt(7n, 2n, 'half-even'), 4n);
assert.equal(divRoundBigInt(5n, 2n, 'down'), 2n);
assert.equal(divRoundBigInt(5n, 2n, 'up'), 3n);
assert.equal(scaledToFixedString(roundToDecimals(parseDecimal('12.345'), 2, 'half-up'), 2), '12.35');
assert.equal(scaledToFixedString(roundToDecimals(parseDecimal('12.345'), 2, 'half-even'), 2), '12.34');

// 3. Multi-rate tax + invoice percentage discount + reconciliation
const inv = createSampleInvoice();
inv.items = [
  { id: '1', description: 'A', sku: '', barcode: '', unit: 'pcs', quantity: 2, price: 100, discount: 0, discountType: 'amount', tax: null, customValues: {} },
  { id: '2', description: 'B', sku: '', barcode: '', unit: 'pcs', quantity: 1, price: 100, discount: 0, discountType: 'amount', tax: 5, customValues: {} },
];
inv.settings.taxRate = 10;
inv.settings.discount = 10;
inv.settings.discountType = 'percent';
inv.settings.taxInclusive = false;
inv.settings.shipping = 0;
inv.settings.additionalFees = [];
inv.settings.amountPaid = 0;
inv.settings.isCreditNote = false;

const r1 = calculateInvoice(inv);
assert.equal(r1.subtotal, 300);
assert.equal(r1.invoiceDiscount, 30);
assert.equal(r1.taxTotal, 22.5);
assert.equal(r1.grandTotal, 292.5);

// 4. Tax-inclusive mode (e.g. $110 @ 10% incl. -> net $100, tax $10)
const inclRes = calculatePayload({
  items: [{ id: '1', description: 'Inclusive', sku: '', barcode: '', unit: 'pcs', quantity: 1, price: 110, discount: 0, discountType: 'amount', tax: 10, customValues: {} }],
  settings: {
    currency: 'USD', decimals: 2, roundingMode: 'half-up',
    taxRate: 10, taxInclusive: true, discount: 0, discountType: 'amount',
    shipping: 0, additionalFees: [], amountPaid: 0, isCreditNote: false,
  },
});
assert.equal(inclRes.taxTotal, 10);
assert.equal(inclRes.taxableSubtotal, 100);
assert.equal(inclRes.grandTotal, 110);

// 5. Currency precision: JPY (0 decimals) & KWD (3 decimals)
const jpyRes = calculatePayload({
  items: [{ id: '1', description: 'Yen item', sku: '', barcode: '', unit: 'pcs', quantity: 3, price: 333.4, discount: 0, discountType: 'amount', tax: 10, customValues: {} }],
  settings: {
    currency: 'JPY', decimals: 0, roundingMode: 'half-up',
    taxRate: 10, taxInclusive: false, discount: 0, discountType: 'amount',
    shipping: 0, additionalFees: [], amountPaid: 0, isCreditNote: false,
  },
});
assert.equal(jpyRes.subtotal, 1000);
assert.equal(jpyRes.taxTotal, 100);
assert.equal(jpyRes.grandTotal, 1100);

const kwdRes = calculatePayload({
  items: [{ id: '1', description: 'KWD item', sku: '', barcode: '', unit: 'pcs', quantity: 1, price: 10.125, discount: 0, discountType: 'amount', tax: 0, customValues: {} }],
  settings: {
    currency: 'KWD', decimals: 3, roundingMode: 'half-up',
    taxRate: 0, taxInclusive: false, discount: 0, discountType: 'amount',
    shipping: 0, additionalFees: [], amountPaid: 5.005, isCreditNote: false,
  },
});
assert.equal(kwdRes.grandTotal, 10.125);
assert.equal(kwdRes.outstandingBalance, 5.12);

// 6. Per-item discount, shipping, taxable fee, partial payment, credit note
const fullRes = calculatePayload({
  items: [{ id: '1', description: 'Item', sku: '', barcode: '', unit: 'pcs', quantity: 2, price: 100, discount: 20, discountType: 'percent', tax: 10, customValues: {} }],
  settings: {
    currency: 'USD', decimals: 2, roundingMode: 'half-up',
    taxRate: 10, taxInclusive: false, discount: 0, discountType: 'amount',
    shipping: 15, additionalFees: [{ id: 'f1', label: 'Handling', amount: 10, taxable: true }],
    amountPaid: 50, isCreditNote: false,
  },
});
assert.equal(fullRes.grossSubtotal, 200);
assert.equal(fullRes.itemDiscountTotal, 40);
assert.equal(fullRes.subtotal, 160);
assert.equal(fullRes.feesTotal, 10);
assert.equal(fullRes.taxTotal, 17); // 10% of (160 + 10)
assert.equal(fullRes.grandTotal, 202); // 160 + 17 + 10 + 15
assert.equal(fullRes.outstandingBalance, 152);

const creditRes = calculatePayload({
  items: [{ id: '1', description: 'Refund', sku: '', barcode: '', unit: 'pcs', quantity: 1, price: 100, discount: 0, discountType: 'amount', tax: 10, customValues: {} }],
  settings: {
    currency: 'USD', decimals: 2, roundingMode: 'half-up',
    taxRate: 10, taxInclusive: false, discount: 0, discountType: 'amount',
    shipping: 0, additionalFees: [], amountPaid: 0, isCreditNote: true,
  },
});
assert.equal(creditRes.grandTotal, -110);

// 7. Invalid inputs & over-discount clamping
const clampRes = calculatePayload({
  items: [{ id: '1', description: 'NaN test', sku: '', barcode: '', unit: 'pcs', quantity: Number.NaN, price: -50, discount: 999, discountType: 'amount', tax: 150, customValues: {} }],
  settings: {
    currency: 'USD', decimals: 2, roundingMode: 'half-up',
    taxRate: 10, taxInclusive: false, discount: 99999, discountType: 'amount',
    shipping: -10, additionalFees: [], amountPaid: 0, isCreditNote: false,
  },
});
assert.equal(clampRes.grandTotal, 0);

// 8. 5,000-row performance stress benchmark
const bigItems = Array.from({ length: 5000 }, (_, i) => ({
  id: `r${i}`, description: `SKU Line Item ${i}`, sku: `SKU-${i}`, barcode: '', unit: 'pcs',
  quantity: (i % 7) + 1, price: 12.35, discount: i % 5 === 0 ? 5 : 0, discountType: 'percent' as const,
  tax: i % 3 === 0 ? 15 : 10, customValues: {},
}));
const bigRes = calculatePayload({
  items: bigItems,
  settings: {
    currency: 'USD', decimals: 2, roundingMode: 'half-up',
    taxRate: 10, taxInclusive: false, discount: 2.5, discountType: 'percent',
    shipping: 45, additionalFees: [], amountPaid: 1000, isCreditNote: false,
  },
});
assert.equal(bigRes.lines.length, 5000);
assert.ok(bigRes.grandTotal > 0);
assert.ok(bigRes.durationMs < 500, `Expected 5000 rows under 500ms, got ${bigRes.durationMs.toFixed(1)}ms`);

console.log(`Calculation tests passed (5,000 rows computed in ${bigRes.durationMs.toFixed(1)} ms).`);
