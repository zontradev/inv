import type { RoundingMode } from '../../types/invoice.ts';

export const SCALE_DIGITS = 8;
export const SCALE = 100_000_000n;
const MAX_ABS_SCALED = 10_000_000_000_000n * SCALE; // 10 trillion

function pow10(n: number): bigint {
  let r = 1n;
  for (let i = 0; i < n; i++) r *= 10n;
  return r;
}

export function clampNum(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function parseDecimal(value: number | string | null | undefined, min = 0, max = 1e12): bigint {
  if (value === null || value === undefined) return 0n;
  let numStr: string;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 0n;
    const clamped = Math.min(max, Math.max(min, value));
    numStr = clamped.toString();
  } else {
    const cleaned = value.trim().replace(/,/g, '');
    if (!cleaned) return 0n;
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed)) return 0n;
    const clamped = Math.min(max, Math.max(min, parsed));
    numStr = clamped.toString();
  }

  let negative = false;
  if (numStr.startsWith('-')) {
    negative = true;
    numStr = numStr.slice(1);
  } else if (numStr.startsWith('+')) {
    numStr = numStr.slice(1);
  }

  // Handle scientific notation (e.g. 1e-7 or 2.5e10)
  const expIdx = numStr.search(/[eE]/);
  let exp = 0;
  if (expIdx >= 0) {
    exp = Number.parseInt(numStr.slice(expIdx + 1), 10) || 0;
    numStr = numStr.slice(0, expIdx);
  }

  const dotIdx = numStr.indexOf('.');
  let digits: string;
  let fracLen: number;
  if (dotIdx >= 0) {
    digits = numStr.slice(0, dotIdx) + numStr.slice(dotIdx + 1);
    fracLen = numStr.length - dotIdx - 1;
  } else {
    digits = numStr;
    fracLen = 0;
  }

  digits = digits.replace(/^0+/, '') || '0';
  const shift = SCALE_DIGITS - fracLen + exp;
  let result: bigint;
  if (shift >= 0) {
    result = BigInt(digits) * pow10(shift);
  } else {
    const divisor = pow10(-shift);
    result = divRoundBigInt(BigInt(digits), divisor, 'half-up');
  }

  if (result > MAX_ABS_SCALED) result = MAX_ABS_SCALED;
  return negative && result !== 0n ? -result : result;
}

export function divRoundBigInt(numerator: bigint, denominator: bigint, mode: RoundingMode): bigint {
  if (denominator === 0n) return 0n;
  const negative = (numerator < 0n) !== (denominator < 0n);
  const absNum = numerator < 0n ? -numerator : numerator;
  const absDen = denominator < 0n ? -denominator : denominator;

  const q = absNum / absDen;
  const rem = absNum % absDen;
  if (rem === 0n) return negative && q !== 0n ? -q : q;

  let roundUp = false;
  if (mode === 'up') {
    roundUp = true;
  } else if (mode === 'down') {
    roundUp = false;
  } else if (mode === 'half-up') {
    roundUp = rem * 2n >= absDen;
  } else if (mode === 'half-even') {
    const cmp = rem * 2n;
    if (cmp > absDen) roundUp = true;
    else if (cmp === absDen) roundUp = (q % 2n) === 1n;
  }

  const res = roundUp ? q + 1n : q;
  return negative && res !== 0n ? -res : res;
}

export function mulScaled(a: bigint, b: bigint, mode: RoundingMode = 'half-up'): bigint {
  return divRoundBigInt(a * b, SCALE, mode);
}

export function divScaled(a: bigint, b: bigint, mode: RoundingMode = 'half-up'): bigint {
  if (b === 0n) return 0n;
  return divRoundBigInt(a * SCALE, b, mode);
}

export function percentOf(base: bigint, percent: bigint, mode: RoundingMode = 'half-up'): bigint {
  return divRoundBigInt(base * percent, SCALE * 100n, mode);
}

export function roundToDecimals(value: bigint, decimals: number, mode: RoundingMode = 'half-up'): bigint {
  const safeDecimals = Math.max(0, Math.min(SCALE_DIGITS, Math.round(decimals)));
  const factor = pow10(SCALE_DIGITS - safeDecimals);
  return divRoundBigInt(value, factor, mode) * factor;
}

export function scaledToNumber(value: bigint, decimals = 2): number {
  const safeDecimals = Math.max(0, Math.min(6, Math.round(decimals)));
  const step = pow10(SCALE_DIGITS - safeDecimals);
  const roundedUnits = value / step;
  return Number(roundedUnits) / Number(pow10(safeDecimals));
}

export function minBig(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

export function maxBig(a: bigint, b: bigint): bigint {
  return a > b ? a : b;
}

export function absBig(a: bigint): bigint {
  return a < 0n ? -a : a;
}

export function scaledToFixedString(value: bigint, decimals: number): string {
  const safeDecimals = Math.max(0, Math.min(6, Math.round(decimals)));
  const negative = value < 0n;
  const absVal = negative ? -value : value;
  const step = pow10(SCALE_DIGITS - safeDecimals);
  const units = absVal / step;
  const unitScale = pow10(safeDecimals);
  const intPart = units / unitScale;
  if (safeDecimals === 0) return (negative && intPart !== 0n ? '-' : '') + intPart.toString();
  const fracPart = (units % unitScale).toString().padStart(safeDecimals, '0');
  const sign = negative && (intPart !== 0n || fracPart !== '0'.repeat(safeDecimals)) ? '-' : '';
  return `${sign}${intPart.toString()}.${fracPart}`;
}
