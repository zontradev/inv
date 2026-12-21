import type { CalculationResult, InvoiceData } from '../../types/invoice.ts';
import { calculateInvoice, type CalculationPayload } from './billing.ts';

const WORKER_THRESHOLD = 180;

// Self-contained ES5/ES2020 worker code so it works seamlessly even under file:// offline bundles!
const WORKER_SOURCE = `
const SCALE_DIGITS = 8;
const SCALE = 100000000n;
const MAX_ABS_SCALED = 10000000000000n * SCALE;
function pow10(n) { let r = 1n; for (let i = 0; i < n; i++) r *= 10n; return r; }
function clampNum(n, min, max) { return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min; }
function divRoundBigInt(num, den, mode) {
  if (den === 0n) return 0n;
  const neg = (num < 0n) !== (den < 0n);
  const aN = num < 0n ? -num : num;
  const aD = den < 0n ? -den : den;
  const q = aN / aD;
  const rem = aN % aD;
  if (rem === 0n) return neg && q !== 0n ? -q : q;
  let up = false;
  if (mode === 'up') up = true;
  else if (mode === 'half-up') up = rem * 2n >= aD;
  else if (mode === 'half-even') { const c = rem * 2n; up = c > aD || (c === aD && (q % 2n) === 1n); }
  const res = up ? q + 1n : q;
  return neg && res !== 0n ? -res : res;
}
function parseDecimal(val, min, max) {
  if (val == null) return 0n;
  const n = typeof val === 'number' ? val : Number(String(val).trim().replace(/,/g, ''));
  if (!Number.isFinite(n)) return 0n;
  let s = Math.min(max, Math.max(min, n)).toString();
  let neg = false;
  if (s.startsWith('-')) { neg = true; s = s.slice(1); }
  const eIdx = s.search(/[eE]/);
  let exp = 0;
  if (eIdx >= 0) { exp = parseInt(s.slice(eIdx + 1), 10) || 0; s = s.slice(0, eIdx); }
  const dIdx = s.indexOf('.');
  let digits = dIdx >= 0 ? s.slice(0, dIdx) + s.slice(dIdx + 1) : s;
  const frac = dIdx >= 0 ? s.length - dIdx - 1 : 0;
  digits = digits.replace(/^0+/, '') || '0';
  const shift = SCALE_DIGITS - frac + exp;
  let r = shift >= 0 ? BigInt(digits) * pow10(shift) : divRoundBigInt(BigInt(digits), pow10(-shift), 'half-up');
  if (r > MAX_ABS_SCALED) r = MAX_ABS_SCALED;
  return neg && r !== 0n ? -r : r;
}
function mulS(a, b, mode) { return divRoundBigInt(a * b, SCALE, mode); }
function pctOf(base, pct, mode) { return divRoundBigInt(base * pct, SCALE * 100n, mode); }
function roundDec(v, d, mode) { const f = pow10(SCALE_DIGITS - Math.max(0, Math.min(SCALE_DIGITS, Math.round(d)))); return divRoundBigInt(v, f, mode) * f; }
function toNum(v, d) { const s = Math.max(0, Math.min(6, Math.round(d))); const step = pow10(SCALE_DIGITS - s); return Number(v / step) / Number(pow10(s)); }
self.onmessage = function(ev) {
  const { id, payload } = ev.data;
  const t0 = performance.now();
  const s = payload.settings;
  const decimals = Math.round(clampNum(s.decimals, 0, 4));
  const mode = s.roundingMode || 'half-up';
  const defaultTax = clampNum(s.taxRate, 0, 100);
  const defaultTaxS = parseDecimal(defaultTax, 0, 100);
  const incl = !!s.taxInclusive;
  const sign = s.isCreditNote ? -1 : 1;
  const items = payload.items || [];
  const n = items.length;
  const grossArr = new Array(n), discArr = new Array(n), netArr = new Array(n), rateArr = new Array(n), rateSArr = new Array(n);
  let grossSub = 0n, itemDiscTotal = 0n, sub = 0n;
  for (let i = 0; i < n; i++) {
    const it = items[i];
    const g = roundDec(mulS(parseDecimal(it.quantity, 0, 1e9), parseDecimal(it.price, 0, 1e12), mode), decimals, mode);
    const rd = it.discountType === 'percent' ? pctOf(g, parseDecimal(it.discount, 0, 100), mode) : parseDecimal(it.discount, 0, 1e12);
    const d = roundDec(rd < 0n ? 0n : (rd > g ? g : rd), decimals, mode);
    const net = g - d;
    const rn = it.tax == null ? defaultTax : clampNum(it.tax, 0, 100);
    const rs = it.tax == null ? defaultTaxS : parseDecimal(rn, 0, 100);
    grossArr[i] = g; discArr[i] = d; netArr[i] = net; rateArr[i] = rn; rateSArr[i] = rs;
    grossSub += g; itemDiscTotal += d; sub += net;
  }
  const rawInvD = s.discountType === 'percent' ? pctOf(sub, parseDecimal(s.discount, 0, 100), mode) : parseDecimal(s.discount, 0, 1e12);
  const invDisc = roundDec(rawInvD < 0n ? 0n : (rawInvD > sub ? sub : rawInvD), decimals, mode);
  const taxableArr = new Array(n);
  let allocSum = 0n, maxIdx = -1, maxNet = -1n;
  for (let i = 0; i < n; i++) {
    const net = netArr[i];
    if (net > maxNet) { maxNet = net; maxIdx = i; }
    if (sub > 0n && invDisc > 0n) {
      let sh = divRoundBigInt(net * invDisc, sub, mode);
      if (sh > net) sh = net;
      taxableArr[i] = net - sh; allocSum += sh;
    } else taxableArr[i] = net;
  }
  if (sub > 0n && invDisc > 0n && maxIdx >= 0) {
    const adj = taxableArr[maxIdx] - (invDisc - allocSum);
    if (adj >= 0n && adj <= netArr[maxIdx]) taxableArr[maxIdx] = adj;
  }
  const groups = new Map();
  const taxArr = new Array(n);
  for (let i = 0; i < n; i++) {
    const rn = rateArr[i], rs = rateSArr[i], base = taxableArr[i];
    const ex = groups.get(rn);
    if (ex) ex.base += base; else groups.set(rn, { rs, base });
    if (incl && rs > 0n) {
      const excl = divRoundBigInt(base * SCALE * 100n, SCALE * 100n + rs, mode);
      taxArr[i] = roundDec(base - excl, decimals, mode);
    } else taxArr[i] = roundDec(pctOf(base, rs, mode), decimals, mode);
  }
  let feesTotal = 0n;
  const fees = s.additionalFees || [];
  for (let i = 0; i < fees.length; i++) {
    const amt = roundDec(parseDecimal(fees[i].amount, 0, 1e12), decimals, mode);
    feesTotal += amt;
    if (fees[i].taxable && amt > 0n) {
      const ex = groups.get(defaultTax);
      if (ex) ex.base += amt; else groups.set(defaultTax, { rs: defaultTaxS, base: amt });
    }
  }
  const taxes = [];
  let taxTotal = 0n, taxableSub = sub - invDisc;
  const sorted = Array.from(groups.entries()).sort((a, b) => a[0] - b[0]);
  if (incl) {
    let exclSum = 0n;
    for (const [rn, g] of sorted) {
      let ta = 0n, eb = g.base;
      if (g.rs > 0n) {
        eb = roundDec(divRoundBigInt(g.base * SCALE * 100n, SCALE * 100n + g.rs, mode), decimals, mode);
        ta = g.base - eb;
      }
      exclSum += eb; taxTotal += ta;
      if (rn > 0 || ta > 0n) taxes.push({ rate: rn, taxableScaled: eb.toString(), amount: toNum(ta * BigInt(sign), decimals), amountScaled: ta.toString() });
    }
    taxableSub = exclSum;
  } else {
    for (const [rn, g] of sorted) {
      const ta = roundDec(pctOf(g.base, g.rs, mode), decimals, mode);
      taxTotal += ta;
      if (rn > 0 || ta > 0n) taxes.push({ rate: rn, taxableScaled: g.base.toString(), amount: toNum(ta * BigInt(sign), decimals), amountScaled: ta.toString() });
    }
  }
  const shipping = roundDec(parseDecimal(s.shipping, 0, 1e12), decimals, mode);
  const whtRate = clampNum(s.withholdingTaxRate || 0, 0, 100);
  const whtAmt = whtRate > 0 ? roundDec(pctOf(sub - invDisc, parseDecimal(whtRate, 0, 100), mode), decimals, mode) : 0n;
  const preSign = incl ? (sub - invDisc) + feesTotal + shipping - whtAmt : (sub - invDisc) + taxTotal + feesTotal + shipping - whtAmt;
  const grandS = preSign * BigInt(sign);
  const deposit = roundDec(parseDecimal(s.depositAmount || 0, 0, 1e12), decimals, mode);
  const paid = roundDec(parseDecimal(s.amountPaid, 0, 1e12), decimals, mode);
  const outS = s.isCreditNote ? grandS + deposit + paid : grandS - deposit - paid;
  const fxRateNum = Number(s.fxRate || 0);
  const fxConvertedTotal = Number.isFinite(fxRateNum) && fxRateNum > 0 ? toNum(roundDec(mulS(grandS, parseDecimal(fxRateNum, 0, 1e6), mode), decimals, mode), decimals) : null;
  const lines = new Array(n);
  for (let i = 0; i < n; i++) {
    lines[i] = {
      id: items[i].id,
      gross: toNum(grossArr[i], decimals),
      discount: toNum(discArr[i], decimals),
      net: toNum(netArr[i], decimals),
      taxRate: rateArr[i],
      tax: toNum(taxArr[i], decimals),
      total: toNum(incl ? netArr[i] : netArr[i] + taxArr[i], decimals)
    };
  }
  self.postMessage({
    id,
    result: {
      currency: s.currency, decimals, lines,
      grossSubtotal: toNum(grossSub, decimals),
      itemDiscountTotal: toNum(itemDiscTotal, decimals),
      subtotal: toNum(sub, decimals),
      invoiceDiscount: toNum(invDisc, decimals),
      taxableSubtotal: toNum(taxableSub < 0n ? -taxableSub : taxableSub, decimals),
      taxes,
      taxTotal: toNum(taxTotal * BigInt(sign), decimals),
      withholdingTaxAmount: toNum(whtAmt * BigInt(sign), decimals),
      shipping: toNum(shipping, decimals),
      feesTotal: toNum(feesTotal, decimals),
      depositAmount: toNum(deposit, decimals),
      grandTotal: toNum(grandS, decimals),
      fxConvertedTotal,
      amountPaid: toNum(paid, decimals),
      outstandingBalance: toNum(outS, decimals),
      signFactor: sign,
      computedBy: 'worker',
      durationMs: performance.now() - t0
    }
  });
};
`;

export class BillingWorkerClient {
  private worker: Worker | null = null;
  private workerUrl: string | null = null;
  private seq = 0;
  private latestSeq = 0;
  private pending = new Map<number, (result: CalculationResult) => void>();

  private ensureWorker(): Worker | null {
    if (this.worker) return this.worker;
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
      return null;
    }
    try {
      const blob = new Blob([WORKER_SOURCE], { type: 'application/javascript' });
      this.workerUrl = URL.createObjectURL(blob);
      const w = new Worker(this.workerUrl);
      w.onmessage = (ev: MessageEvent<{ id: number; result: CalculationResult }>) => {
        const resolve = this.pending.get(ev.data.id);
        this.pending.delete(ev.data.id);
        if (resolve && ev.data.id === this.latestSeq) {
          resolve(ev.data.result);
        }
      };
      w.onerror = () => {
        this.dispose();
      };
      this.worker = w;
      return w;
    } catch {
      return null;
    }
  }

  calculateSync(invoice: InvoiceData): CalculationResult {
    return calculateInvoice(invoice);
  }

  calculateAsync(invoice: InvoiceData): Promise<CalculationResult> {
    if (invoice.items.length < WORKER_THRESHOLD) {
      return Promise.resolve(calculateInvoice(invoice));
    }
    const worker = this.ensureWorker();
    if (!worker) {
      return Promise.resolve(calculateInvoice(invoice));
    }
    const id = ++this.seq;
    this.latestSeq = id;
    const payload: CalculationPayload = {
      items: invoice.items,
      settings: {
        currency: invoice.settings.currency,
        decimals: invoice.settings.decimals,
        roundingMode: invoice.settings.roundingMode,
        taxRate: invoice.settings.taxRate,
        taxInclusive: invoice.settings.taxInclusive,
        withholdingTaxRate: invoice.settings.withholdingTaxRate,
        discount: invoice.settings.discount,
        discountType: invoice.settings.discountType,
        shipping: invoice.settings.shipping,
        additionalFees: invoice.settings.additionalFees,
        depositAmount: invoice.settings.depositAmount,
        amountPaid: invoice.settings.amountPaid,
        fxRate: invoice.settings.fxRate,
        isCreditNote: invoice.settings.isCreditNote,
      },
    };
    return new Promise<CalculationResult>(resolve => {
      this.pending.set(id, resolve);
      worker.postMessage({ id, payload });
    });
  }

  dispose(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    if (this.workerUrl) {
      URL.revokeObjectURL(this.workerUrl);
      this.workerUrl = null;
    }
    this.pending.clear();
  }
}
