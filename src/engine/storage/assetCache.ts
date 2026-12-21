import type { AssetRecord } from '../../types/canvas.ts';

const DANGEROUS_SVG_TAGS = /<(script|foreignObject|iframe|object|embed|applet|meta|link)[\s\S]*?>[\s\S]*?<\/\1>|<(script|foreignObject|iframe|object|embed|applet|meta|link)[^>]*\/?>/gi;
const EVENT_ATTRS = /\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi;
const JS_HREF = /\s+(xlink:href|href|src)\s*=\s*("\s*(javascript|vbscript|data:text\/html)[^"]*"|'\s*(javascript|vbscript|data:text\/html)[^']*')/gi;

export function sanitizeSvg(svgText: string): string {
  return svgText
    .replace(DANGEROUS_SVG_TAGS, '')
    .replace(EVENT_ATTRS, '')
    .replace(JS_HREF, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<!ENTITY[^>]*>/gi, '');
}

const MAX_CACHED_IMAGES = 60;

class AssetCache {
  private records = new Map<string, AssetRecord>();
  private images = new Map<string, HTMLImageElement>();
  private loading = new Set<string>();
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    this.listeners.forEach(fn => fn());
  }

  put(record: AssetRecord): void {
    this.records.set(record.id, record);
    this.images.delete(record.id);
    this.loading.delete(record.id);
    this.preload(record.id);
    this.emit();
  }

  hydrate(records: AssetRecord[]): void {
    records.forEach(r => this.records.set(r.id, r));
    this.emit();
  }

  get(id: string | null | undefined): AssetRecord | null {
    if (!id) return null;
    return this.records.get(id) ?? null;
  }

  list(kind?: AssetRecord['kind']): AssetRecord[] {
    const all = [...this.records.values()].sort((a, b) => b.createdAt - a.createdAt);
    return kind ? all.filter(r => r.kind === kind) : all;
  }

  remove(id: string): void {
    this.records.delete(id);
    this.images.delete(id);
    this.loading.delete(id);
    this.emit();
  }

  getImage(id: string | null | undefined): HTMLImageElement | null {
    if (!id) return null;
    const cached = this.images.get(id);
    if (cached && cached.complete && cached.naturalWidth > 0) {
      // Refresh LRU order
      this.images.delete(id);
      this.images.set(id, cached);
      return cached;
    }
    this.preload(id);
    return null;
  }

  preload(id: string): void {
    if (this.images.has(id) || this.loading.has(id)) return;
    const record = this.records.get(id);
    if (!record || !record.dataUrl) return;
    this.loading.add(id);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      this.loading.delete(id);
      if (this.images.size >= MAX_CACHED_IMAGES) {
        const oldestKey = this.images.keys().next().value;
        if (oldestKey) this.images.delete(oldestKey);
      }
      this.images.set(id, img);
      this.emit();
    };
    img.onerror = () => {
      this.loading.delete(id);
    };
    img.src = record.dataUrl;
  }
}

export const assetCache = new AssetCache();

export function readFileAsSafeAsset(
  file: File,
  kind: AssetRecord['kind'],
  id: string,
): Promise<AssetRecord> {
  return new Promise((resolve, reject) => {
    const isSvg = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.onload = () => {
      let dataUrl: string;
      let mime = file.type || 'image/png';
      if (isSvg) {
        const raw = typeof reader.result === 'string' ? reader.result : '';
        const clean = sanitizeSvg(raw);
        const encoded = btoa(unescape(encodeURIComponent(clean)));
        dataUrl = `data:image/svg+xml;base64,${encoded}`;
        mime = 'image/svg+xml';
      } else {
        dataUrl = typeof reader.result === 'string' ? reader.result : '';
      }
      if (!dataUrl.startsWith('data:image/')) {
        reject(new Error('Unsupported image format.'));
        return;
      }
      const probe = new Image();
      probe.onload = () => {
        resolve({
          id,
          name: file.name.slice(0, 80),
          kind,
          mimeType: mime,
          dataUrl,
          width: probe.naturalWidth || 256,
          height: probe.naturalHeight || 256,
          createdAt: Date.now(),
        });
      };
      probe.onerror = () => reject(new Error('Image could not be decoded.'));
      probe.src = dataUrl;
    };
    if (isSvg) reader.readAsText(file);
    else reader.readAsDataURL(file);
  });
}
