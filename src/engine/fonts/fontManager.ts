import type { FontCatalogEntry, StoredFontRecord } from '../../types/font.ts';
import { BUILT_IN_FONTS, findBuiltInFont } from './fontCatalog.ts';

const RECENT_KEY = 'elite-invoice-studio.recent-fonts.v1';
const MAX_RECENT = 8;

class FontManager {
  private stagedFonts: StoredFontRecord[] = [];
  private libraryFonts: StoredFontRecord[] = [];
  private registeredFamilies = new Set<string>();
  private injectedGoogleLinks = new Set<string>();
  private recentFamilies: string[] = [];
  private listeners = new Set<() => void>();

  constructor() {
    this.loadRecent();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    this.listeners.forEach(fn => fn());
  }

  private loadRecent(): void {
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          this.recentFamilies = parsed.filter((s): s is string => typeof s === 'string').slice(0, MAX_RECENT);
        }
      }
    } catch { /* ignore */ }
  }

  markRecent(family: string): void {
    const clean = family.trim();
    if (!clean) return;
    this.recentFamilies = [clean, ...this.recentFamilies.filter(f => f !== clean)].slice(0, MAX_RECENT);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(this.recentFamilies));
    } catch { /* ignore */ }
  }

  getRecent(): string[] {
    return [...this.recentFamilies];
  }

  stageUploadedFont(rec: StoredFontRecord): void {
    rec.approved = false;
    this.stagedFonts = [rec, ...this.stagedFonts.filter(f => f.id !== rec.id)];
    this.registerPreviewFace(rec);
    this.emit();
  }

  discardStagedFont(id: string): void {
    this.stagedFonts = this.stagedFonts.filter(f => f.id !== id);
    this.emit();
  }

  getStagedFonts(): StoredFontRecord[] {
    return [...this.stagedFonts];
  }

  approveFontToLibrary(id: string): StoredFontRecord | null {
    const found = this.stagedFonts.find(f => f.id === id);
    if (!found || !found.validation.ok) return null;
    this.stagedFonts = this.stagedFonts.filter(f => f.id !== id);
    const approvedRec: StoredFontRecord = { ...found, approved: true };
    this.libraryFonts = [approvedRec, ...this.libraryFonts.filter(f => f.family.toLowerCase() !== approvedRec.family.toLowerCase())];
    this.registerPreviewFace(approvedRec);
    this.emit();
    return approvedRec;
  }

  hydrateApprovedFonts(records: StoredFontRecord[]): void {
    this.libraryFonts = records.filter(r => r.approved && r.validation.ok);
    this.libraryFonts.forEach(r => this.registerPreviewFace(r));
    this.emit();
  }

  removeApprovedFont(id: string): void {
    this.libraryFonts = this.libraryFonts.filter(f => f.id !== id);
    this.emit();
  }

  getApprovedFonts(): StoredFontRecord[] {
    return [...this.libraryFonts];
  }

  getApprovedCatalogEntries(): FontCatalogEntry[] {
    return this.libraryFonts.map(f => ({
      id: f.id,
      family: f.family,
      category: 'Custom Upload',
      fallbackStack: 'system-ui, "Segoe UI", sans-serif',
      cssFontFamily: `"${f.family}", system-ui, "Segoe UI", sans-serif`,
      weights: [400, 700],
      hasItalic: true,
      license: 'User Uploaded',
      commercialUse: true,
      pdfEmbeddable: true,
      copyright: `Uploaded locally (${f.format}, ${(f.sizeBytes / 1024).toFixed(0)} KB)`,
      languages: f.validation.hasBangla ? ['latin', 'bangla'] : ['latin'],
      isUploaded: true,
    }));
  }

  getAllSelectableFonts(): FontCatalogEntry[] {
    return [...this.getApprovedCatalogEntries(), ...BUILT_IN_FONTS];
  }

  private registerPreviewFace(rec: StoredFontRecord): void {
    if (typeof FontFace === 'undefined' || typeof document === 'undefined') return;
    if (this.registeredFamilies.has(rec.family)) return;
    this.registeredFamilies.add(rec.family);
    const ff = new FontFace(rec.family, rec.buffer.slice(0));
    void ff.load().then(loaded => {
      document.fonts.add(loaded);
      this.emit();
    }).catch(() => {
      this.registeredFamilies.delete(rec.family);
    });
  }

  /**
   * Lazily loads a built-in Google Font on demand when online;
   * gracefully falls back offline without blocking rendering.
   */
  ensureFontLoaded(familyOrCss: string): void {
    if (typeof document === 'undefined') return;
    const entry = findBuiltInFont(familyOrCss);
    if (!entry?.googleFontsQuery) return;
    if (this.injectedGoogleLinks.has(entry.id)) return;
    this.injectedGoogleLinks.add(entry.id);
    if (!navigator.onLine) return;

    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${entry.googleFontsQuery}&display=swap`;
    link.addEventListener('load', () => {
      void document.fonts.ready.then(() => this.emit());
    });
    document.head.append(link);
  }

  extractPrimaryFamily(cssFontFamily: string): string {
    const first = cssFontFamily.split(',')[0] ?? cssFontFamily;
    return first.replace(/["']/g, '').trim();
  }
}

export const fontManager = new FontManager();
