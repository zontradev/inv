import QRCode from 'qrcode';

const qrCanvasCache = new Map<string, HTMLCanvasElement>();
const qrDataUrlCache = new Map<string, string>();
const pending = new Set<string>();
const listeners = new Set<() => void>();

export function subscribeQrUpdates(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function keyFor(value: string, color: string): string {
  return `${color}|${value.trim()}`;
}

export function getQrCanvas(value: string, color = '#0f172a'): HTMLCanvasElement | null {
  const clean = value.trim();
  if (!clean || clean.length > 1800) return null;
  const k = keyFor(clean, color);
  const cached = qrCanvasCache.get(k);
  if (cached) return cached;
  if (pending.has(k) || typeof document === 'undefined') return null;

  pending.add(k);
  const canvas = document.createElement('canvas');
  void QRCode.toCanvas(canvas, clean, {
    width: 320,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: { dark: color, light: '#ffffff' },
  })
    .then(() => {
      if (qrCanvasCache.size > 40) {
        const first = qrCanvasCache.keys().next().value;
        if (first) qrCanvasCache.delete(first);
      }
      qrCanvasCache.set(k, canvas);
      qrDataUrlCache.set(k, canvas.toDataURL('image/png'));
      listeners.forEach(fn => fn());
    })
    .catch(() => { /* ignore invalid QR payload */ })
    .finally(() => {
      pending.delete(k);
    });
  return null;
}

export async function ensureQrCanvas(value: string, color = '#0f172a'): Promise<HTMLCanvasElement | null> {
  const clean = value.trim();
  if (!clean || clean.length > 1800) return null;
  const k = keyFor(clean, color);
  const cached = qrCanvasCache.get(k);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  try {
    await QRCode.toCanvas(canvas, clean, {
      width: 320,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: color, light: '#ffffff' },
    });
    qrCanvasCache.set(k, canvas);
    qrDataUrlCache.set(k, canvas.toDataURL('image/png'));
    return canvas;
  } catch {
    return null;
  }
}

export function getQrDataUrl(value: string, color = '#0f172a'): string | null {
  return qrDataUrlCache.get(keyFor(value, color)) ?? null;
}
