import type {
  CalculatedLine,
  CalculationResult,
  CurrencyCode,
  CurrencySpec,
  InvoiceData,
  RoundingMode,
  TaxBreakdownEntry,
} from '../../types/invoice.ts';
import {
  SCALE,
  absBig,
  clampNum,
  divRoundBigInt,
  maxBig,
  minBig,
  mulScaled,
  parseDecimal,
  percentOf,
  roundToDecimals,
  scaledToNumber,
} from './decimal.ts';

export const CURRENCIES: Record<CurrencyCode, CurrencySpec> = {
  USD: { code: 'USD', name: 'US Dollar', symbol: '$', decimals: 2 },
  EUR: { code: 'EUR', name: 'Euro', symbol: '€', decimals: 2 },
  GBP: { code: 'GBP', name: 'British Pound', symbol: '£', decimals: 2 },
  BDT: { code: 'BDT', name: 'Bangladeshi Taka', symbol: '৳', decimals: 2 },
  CAD: { code: 'CAD', name: 'Canadian Dollar', symbol: 'CA$', decimals: 2 },
  AUD: { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', decimals: 2 },
  JPY: { code: 'JPY', name: 'Japanese Yen', symbol: '¥', decimals: 0 },
  CHF: { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF ', decimals: 2 },
  INR: { code: 'INR', name: 'Indian Rupee', symbol: '₹', decimals: 2 },
  SGD: { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', decimals: 2 },
  AED: { code: 'AED', name: 'UAE Dirham', symbol: 'AED ', decimals: 2 },
  SAR: { code: 'SAR', name: 'Saudi Riyal', symbol: 'SAR ', decimals: 2 },
  CNY: { code: 'CNY', name: 'Chinese Yuan', symbol: '¥', decimals: 2 },
  SEK: { code: 'SEK', name: 'Swedish Krona', symbol: 'kr ', decimals: 2 },
  NOK: { code: 'NOK', name: 'Norwegian Krone', symbol: 'kr ', decimals: 2 },
  NZD: { code: 'NZD', name: 'New Zealand Dollar', symbol: 'NZ$', decimals: 2 },
  KWD: { code: 'KWD', name: 'Kuwaiti Dinar', symbol: 'KWD ', decimals: 3 },
  MYR: { code: 'MYR', name: 'Malaysian Ringgit', symbol: 'RM', decimals: 2 },
  ZAR: { code: 'ZAR', name: 'South African Rand', symbol: 'R', decimals: 2 },
  BRL: { code: 'BRL', name: 'Brazilian Real', symbol: 'R$', decimals: 2 },
  MXN: { code: 'MXN', name: 'Mexican Peso', symbol: 'MX$', decimals: 2 },
  HKD: { code: 'HKD', name: 'Hong Kong Dollar', symbol: 'HK$', decimals: 2 },
};

export const CURRENCY_CODES = Object.keys(CURRENCIES) as CurrencyCode[];

export interface CalculationPayload {
  items: InvoiceData['items'];
  settings: Pick<
    InvoiceData['settings'],
    | 'currency'
    | 'decimals'
    | 'roundingMode'
    | 'taxRate'
    | 'taxInclusive'
    | 'withholdingTaxRate'
    | 'discount'
    | 'discountType'
    | 'shipping'
    | 'additionalFees'
    | 'depositAmount'
    | 'amountPaid'
    | 'fxRate'
    | 'isCreditNote'
  >;
}

/**
 * Pure, deterministic, decimal-safe financial calculation engine.
 * All intermediate monetary quantities use BigInt scaled by 10^8.
 */
export function calculatePayload(payload: CalculationPayload): CalculationResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const s = payload.settings;
  const currency = s.currency in CURRENCIES ? s.currency : 'USD';
  const decimals = Math.round(clampNum(s.decimals, 0, 4));
  const mode: RoundingMode = s.roundingMode || 'half-up';
  const defaultTaxRate = clampNum(s.taxRate, 0, 100);
  const defaultTaxScaled = parseDecimal(defaultTaxRate, 0, 100);
  const taxInclusive = Boolean(s.taxInclusive);
  const signFactor: 1 | -1 = s.isCreditNote ? -1 : 1;

  const lineCount = payload.items.length;
  const lineGrossArr: bigint[] = new Array(lineCount);
  const lineDiscArr: bigint[] = new Array(lineCount);
  const lineNetArr: bigint[] = new Array(lineCount);
  const lineTaxRateArr: number[] = new Array(lineCount);
  const lineTaxRateScaledArr: bigint[] = new Array(lineCount);

  let grossSubtotal = 0n;
  let itemDiscountTotal = 0n;
  let subtotal = 0n;

  for (let i = 0; i < lineCount; i++) {
    const item = payload.items[i]!;
    const qty = parseDecimal(item.quantity, 0, 1e9);
    const price = parseDecimal(item.price, 0, 1e12);
    const gross = roundToDecimals(mulScaled(qty, price, mode), decimals, mode);

    const rawDisc = item.discountType === 'percent'
      ? percentOf(gross, parseDecimal(item.discount, 0, 100), mode)
      : parseDecimal(item.discount, 0, 1e12);
    const disc = roundToDecimals(minBig(gross, maxBig(0n, rawDisc)), decimals, mode);
    const net = gross - disc;

    const rateNum = item.tax === null || item.tax === undefined
      ? defaultTaxRate
      : clampNum(item.tax, 0, 100);
    const rateScaled = item.tax === null || item.tax === undefined
      ? defaultTaxScaled
      : parseDecimal(rateNum, 0, 100);

    lineGrossArr[i] = gross;
    lineDiscArr[i] = disc;
    lineNetArr[i] = net;
    lineTaxRateArr[i] = rateNum;
    lineTaxRateScaledArr[i] = rateScaled;

    grossSubtotal += gross;
    itemDiscountTotal += disc;
    subtotal += net;
  }

  // Invoice-level discount (capped at subtotal)
  const rawInvDiscount = s.discountType === 'percent'
    ? percentOf(subtotal, parseDecimal(s.discount, 0, 100), mode)
    : parseDecimal(s.discount, 0, 1e12);
  const invoiceDiscount = roundToDecimals(minBig(subtotal, maxBig(0n, rawInvDiscount)), decimals, mode);

  // Allocate invoice discount proportionally across lines so tax-by-rate reconciles exactly.
  const lineTaxableArr: bigint[] = new Array(lineCount);
  let allocatedDiscSum = 0n;
  let largestIdx = -1;
  let largestNet = -1n;

  for (let i = 0; i < lineCount; i++) {
    const net = lineNetArr[i]!;
    if (net > largestNet) {
      largestNet = net;
      largestIdx = i;
    }
    if (subtotal > 0n && invoiceDiscount > 0n) {
      const share = divRoundBigInt(net * invoiceDiscount, subtotal, mode);
      const clampedShare = minBig(net, share);
      lineTaxableArr[i] = net - clampedShare;
      allocatedDiscSum += clampedShare;
    } else {
      lineTaxableArr[i] = net;
    }
  }

  if (subtotal > 0n && invoiceDiscount > 0n && largestIdx >= 0) {
    const diff = invoiceDiscount - allocatedDiscSum;
    if (diff !== 0n) {
      const current = lineTaxableArr[largestIdx]!;
      const adjusted = current - diff;
      if (adjusted >= 0n && adjusted <= lineNetArr[largestIdx]!) {
        lineTaxableArr[largestIdx] = adjusted;
      }
    }
  }

  // Group taxable amounts by exact tax rate so rounding matches enterprise accounting
  const taxGroups = new Map<number, { rateScaled: bigint; base: bigint }>();
  const lineTaxArr: bigint[] = new Array(lineCount);

  for (let i = 0; i < lineCount; i++) {
    const rateNum = lineTaxRateArr[i]!;
    const rateScaled = lineTaxRateScaledArr[i]!;
    const base = lineTaxableArr[i]!;

    const existing = taxGroups.get(rateNum);
    if (existing) existing.base += base;
    else taxGroups.set(rateNum, { rateScaled, base });

    if (taxInclusive && rateScaled > 0n) {
      const denom = SCALE * 100n + rateScaled;
      const excl = divRoundBigInt(base * SCALE * 100n, denom, mode);
      lineTaxArr[i] = roundToDecimals(base - excl, decimals, mode);
    } else {
      lineTaxArr[i] = roundToDecimals(percentOf(base, rateScaled, mode), decimals, mode);
    }
  }

  // Additional fees (taxable fees join default tax rate group)
  let feesTotal = 0n;
  const fees = s.additionalFees ?? [];
  for (let i = 0; i < fees.length; i++) {
    const fee = fees[i]!;
    const amt = roundToDecimals(parseDecimal(fee.amount, 0, 1e12), decimals, mode);
    feesTotal += amt;
    if (fee.taxable && amt > 0n) {
      const existing = taxGroups.get(defaultTaxRate);
      if (existing) existing.base += amt;
      else taxGroups.set(defaultTaxRate, { rateScaled: defaultTaxScaled, base: amt });
    }
  }

  const taxes: TaxBreakdownEntry[] = [];
  let taxTotal = 0n;
  let taxableSubtotal = subtotal - invoiceDiscount;
  if (taxInclusive) {
    let exclusiveSum = 0n;
    for (const [rateNum, group] of [...taxGroups.entries()].sort((a, b) => a[0] - b[0])) {
      if (group.base <= 0n && rateNum === 0) continue;
      let taxAmt = 0n;
      let exclBase = group.base;
      if (group.rateScaled > 0n) {
        const denom = SCALE * 100n + group.rateScaled;
        exclBase = roundToDecimals(divRoundBigInt(group.base * SCALE * 100n, denom, mode), decimals, mode);
        taxAmt = group.base - exclBase;
      }
      exclusiveSum += exclBase;
      taxTotal += taxAmt;
      if (rateNum > 0 || taxAmt > 0n) {
        taxes.push({
          rate: rateNum,
          taxableScaled: exclBase.toString(),
          amount: scaledToNumber(taxAmt * BigInt(signFactor), decimals),
          amountScaled: taxAmt.toString(),
        });
      }
    }
    taxableSubtotal = exclusiveSum;
  } else {
    for (const [rateNum, group] of [...taxGroups.entries()].sort((a, b) => a[0] - b[0])) {
      const taxAmt = roundToDecimals(percentOf(group.base, group.rateScaled, mode), decimals, mode);
      taxTotal += taxAmt;
      if (rateNum > 0 || taxAmt > 0n) {
        taxes.push({
          rate: rateNum,
          taxableScaled: group.base.toString(),
          amount: scaledToNumber(taxAmt * BigInt(signFactor), decimals),
          amountScaled: taxAmt.toString(),
        });
      }
    }
  }

  const shipping = roundToDecimals(parseDecimal(s.shipping, 0, 1e12), decimals, mode);
  const whtRate = clampNum(s.withholdingTaxRate ?? 0, 0, 100);
  const withholdingTax = whtRate > 0
    ? roundToDecimals(percentOf(subtotal - invoiceDiscount, parseDecimal(whtRate, 0, 100), mode), decimals, mode)
    : 0n;
  const preSignTotal = taxInclusive
    ? (subtotal - invoiceDiscount) + feesTotal + shipping - withholdingTax
    : (subtotal - invoiceDiscount) + taxTotal + feesTotal + shipping - withholdingTax;

  const grandTotalScaled = preSignTotal * BigInt(signFactor);
  const deposit = roundToDecimals(parseDecimal(s.depositAmount ?? 0, 0, 1e12), decimals, mode);
  const amountPaid = roundToDecimals(parseDecimal(s.amountPaid, 0, 1e12), decimals, mode);
  const totalApplied = deposit + amountPaid;
  const outstandingScaled = s.isCreditNote
    ? grandTotalScaled + totalApplied
    : grandTotalScaled - totalApplied;

  const fxRate = Number(s.fxRate ?? 0);
  const fxConvertedTotal = Number.isFinite(fxRate) && fxRate > 0
    ? scaledToNumber(roundToDecimals(mulScaled(grandTotalScaled, parseDecimal(fxRate, 0, 1e6), mode), decimals, mode), decimals)
    : null;

  const lines: CalculatedLine[] = new Array(lineCount);
  for (let i = 0; i < lineCount; i++) {
    const net = lineNetArr[i]!;
    const tax = lineTaxArr[i]!;
    const total = taxInclusive ? net : net + tax;
    lines[i] = {
      id: payload.items[i]!.id,
      gross: scaledToNumber(lineGrossArr[i]!, decimals),
      discount: scaledToNumber(lineDiscArr[i]!, decimals),
      net: scaledToNumber(net, decimals),
      taxRate: lineTaxRateArr[i]!,
      tax: scaledToNumber(tax, decimals),
      total: scaledToNumber(total, decimals),
    };
  }

  const durationMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;

  return {
    currency,
    decimals,
    lines,
    grossSubtotal: scaledToNumber(grossSubtotal, decimals),
    itemDiscountTotal: scaledToNumber(itemDiscountTotal, decimals),
    subtotal: scaledToNumber(subtotal, decimals),
    invoiceDiscount: scaledToNumber(invoiceDiscount, decimals),
    taxableSubtotal: scaledToNumber(absBig(taxableSubtotal), decimals),
    taxes,
    taxTotal: scaledToNumber(taxTotal * BigInt(signFactor), decimals),
    withholdingTaxAmount: scaledToNumber(withholdingTax * BigInt(signFactor), decimals),
    shipping: scaledToNumber(shipping, decimals),
    feesTotal: scaledToNumber(feesTotal, decimals),
    depositAmount: scaledToNumber(deposit, decimals),
    grandTotal: scaledToNumber(grandTotalScaled, decimals),
    fxConvertedTotal,
    amountPaid: scaledToNumber(amountPaid, decimals),
    outstandingBalance: scaledToNumber(outstandingScaled, decimals),
    signFactor,
    computedBy: 'sync',
    durationMs,
  };
}

export function calculateInvoice(invoice: InvoiceData): CalculationResult {
  return calculatePayload({
    items: invoice.items,
    settings: invoice.settings,
  });
}
