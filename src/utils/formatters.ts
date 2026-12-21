import { CURRENCIES } from '../engine/calculations/billing.ts';
import type { CurrencyCode } from '../types/invoice.ts';

export function formatMoney(amount: number, currency: CurrencyCode, decimals?: number): string {
  const spec = CURRENCIES[currency] ?? CURRENCIES.USD;
  const d = decimals ?? spec.decimals;
  const safe = Number.isFinite(amount) ? amount : 0;
  const neg = safe < 0;
  const formatted = Math.abs(safe).toLocaleString('en-US', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
  return `${neg ? '-' : ''}${spec.symbol}${formatted}`;
}

export function formatNumber(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '0';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });
}

export function localDateISO(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function addDaysISO(isoDate: string, days: number): string {
  const d = new Date(`${isoDate || localDateISO()}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return localDateISO();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function sanitizeFilename(name: string): string {
  return (name || 'invoice').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'invoice';
}
