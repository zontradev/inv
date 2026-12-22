import { AlertTriangle, CheckCircle2, Plus, Trash2, Type, Upload, X } from 'lucide';
import type { FontCategory, StoredFontRecord } from '../types/font.ts';
import { BUILT_IN_FONTS, FONT_CATEGORIES } from '../engine/fonts/fontCatalog.ts';
import { validateUploadedFont } from '../engine/fonts/fontValidator.ts';
import { fontManager } from '../engine/fonts/fontManager.ts';
import { deleteApprovedFont, saveApprovedFont } from '../engine/storage/indexedDb.ts';
import { createId } from '../utils/id.ts';
import { btn, el, fieldWrap, lucideIcon, numInput, selectInput, textArea, textInput } from './dom.ts';
import { openConfirmDialog } from './modals/CustomDialog.ts';

function isRiskyDefaultFont(family: string, category?: string): string | null {
  const lower = `${family} ${category ?? ''}`.toLowerCase();
  if (/cursive|handwrit|script|brush|calligraph|homemade|apple|pacifico|lobster|dancing|creep|horror|glitch|graffiti|comic|chiller|jokerman|papyrus|tattoo|display/.test(lower)) {
    return `"${family}" is a decorative, cursive, or expressive font. Setting it as the default across all invoice text, tables, and totals may hurt readability on business documents.`;
  }
  return null;
}

function parseGoogleOrEmbedInput(raw: string): { family: string; cssUrl: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Case 1: Full <link href="..."> embed snippet
  const hrefMatch = trimmed.match(/href\s*=\s*["']([^"']+)["']/i);
  const urlCandidate = hrefMatch ? hrefMatch[1]! : trimmed;

  // Case 2: Direct URL (https://fonts.googleapis.com/... or https://...)
  if (/^https?:\/\//i.test(urlCandidate)) {
    try {
      const u = new URL(urlCandidate);
      const famParam = u.searchParams.get('family') || '';
      const cleanFam = (famParam.split(':')[0] || '').replace(/\+/g, ' ').trim();
      return {
        family: cleanFam || 'Custom Web Font',
        cssUrl: u.toString(),
      };
    } catch {
      return null;
    }
  }

  // Case 3: Plain Google Font family name (e.g. "Plus Jakarta Sans" or "Hind Siliguri")
  if (/^[a-zA-Z0-9\s\-_]+$/.test(trimmed)) {
    const family = trimmed.replace(/\s+/g, ' ');
    const encoded = encodeURIComponent(family).replace(/%20/g, '+');
    return {
      family,
      cssUrl: `https://fonts.googleapis.com/css2?family=${encoded}:wght@400;500;600;700&display=swap`,
    };
  }
  return null;
}

function loadWebFontStylesheet(cssUrl: string): void {
  const existing = document.querySelector(`link[data-eis-web-font="${CSS.escape(cssUrl)}"]`);
  if (existing) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = cssUrl;
  link.dataset.eisWebFont = cssUrl;
  document.head.append(link);
}

type FontTab = 'default' | 'uploaded' | 'testing' | 'library';

const SAMPLE_PRESETS: { id: string; label: string; text: string }[] = [
  { id: 'invoice', label: 'Invoice Mix', text: 'INVOICE #INV-2026-0104\nMeridian Advisory Group  |  $9,255.00  €8,420.50  £7,110.00  ৳1,08,500.00\nSubtotal · Discount · VAT (10%) · Grand Total' },
  { id: 'bilingual', label: 'EN / বাংলা', text: 'Invoice / চালান নং: INV-২০২৬-০১০৪\nTotal / সর্বমোট: ৳১৫,০০০.০০ (পনেরো হাজার টাকা মাত্র)\nABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789' },
  { id: 'table', label: 'Table & Numerals', text: 'SKU-101  Enterprise Architecture Audit   24 hrs   $185.00   $4,440.00\nSYS-204  Multi-Currency Tax Module        1 pkg  $2,400.00   $2,160.00\n0123456789  1,234,567.89  $ € £ ৳ ₹ ¥ %' },
  { id: 'pangram', label: 'Alphabet', text: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ\nabcdefghijklmnopqrstuvwxyz\n0123456789  .,:;!?@#$%&*()+-=/' },
];

export class FontManagerView {
  private subTab: FontTab = 'default';
  private search = '';
  private category: FontCategory | 'All' = 'All';
  private requiredLang: 'en' | 'bn' = 'en';

  // Isolated temporary preview state — NEVER mutates the active invoice!
  private testFontA = 'Inter';
  private testFontB = '';
  private testWeight = 400;
  private testSize = 15;
  private testLineHeight = 1.45;
  private testItalic = false;
  private testUpper = false;
  private testText = SAMPLE_PRESETS[0]!.text;

  constructor(
    private notify: (msg: string) => void,
    private onRerender: () => void,
    private getActiveFontFamily: () => string,
    private onApplyDefaultFont: (family: string, cssFontFamily: string) => void,
  ) {}

  openTestingWith(family: string): void {
    this.testFontA = family;
    this.subTab = 'testing';
    fontManager.ensureFontLoaded(family);
    this.onRerender();
  }

  render(container: HTMLElement): void {
    const seg = el('div', 'eis-seg-bar compact');
    const tabs: [FontTab, string][] = [
      ['default', 'Default'],
      ['uploaded', 'Upload'],
      ['testing', 'Studio'],
      ['library', 'Library'],
    ];
    tabs.forEach(([id, label]) => {
      seg.append(btn(label, () => {
        this.subTab = id;
        this.onRerender();
      }, { className: 'eis-seg-btn' + (this.subTab === id ? ' active' : '') }));
    });
    container.append(seg);

    const body = el('div', 'eis-drawer-body');
    if (this.subTab === 'default') this.renderDefaultFonts(body);
    else if (this.subTab === 'uploaded') this.renderUploadedFonts(body);
    else if (this.subTab === 'testing') this.renderTestingStudio(body);
    else this.renderLibrary(body);
    container.append(body);
  }

  private renderDefaultFonts(body: HTMLElement): void {
    const sInp = textInput(this.search, v => { this.search = v; renderList(); }, 'Search 39 OFL/Apache fonts...');
    const catSel = selectInput<string>(
      this.category,
      [{ value: 'All', label: 'All Categories (39)' }, ...FONT_CATEGORIES.filter(c => c !== 'Custom Upload').map(c => ({ value: c, label: c }))],
      v => { this.category = v as FontCategory | 'All'; renderList(); },
    );
    body.append(sInp, el('div', 'mt-1'), catSel);

    const list = el('div', 'mt-2');
    const renderList = () => {
      list.replaceChildren();
      const q = this.search.trim().toLowerCase();
      const activePrimary = fontManager.extractPrimaryFamily(this.getActiveFontFamily()).toLowerCase();
      const items = BUILT_IN_FONTS.filter(f => {
        if (this.category !== 'All' && f.category !== this.category) return false;
        if (q && !(`${f.family} ${f.category} ${f.languages.join(' ')}`).toLowerCase().includes(q)) return false;
        return true;
      });
      // Pin the currently active default font at the very top of the list
      items.sort((a, b) => {
        const aAct = a.family.toLowerCase() === activePrimary ? 1 : 0;
        const bAct = b.family.toLowerCase() === activePrimary ? 1 : 0;
        return bAct - aAct;
      });
      items.forEach(font => {
        fontManager.ensureFontLoaded(font.family);
        const isActive = font.family.toLowerCase() === activePrimary;
        const card = el('div', 'eis-mini-card' + (isActive ? ' active-font-card' : ''));
        const top = el('div', 'eis-spread');
        top.append(el('strong', '', font.family), el('span', 'eis-badge-soft', font.license));
        const sample = el('div', 'font-preview-sample', font.languages.includes('bangla') ? 'Invoice · চালান ৳১২,৫০০' : 'Invoice #104 · $9,255.00');
        sample.style.fontFamily = font.cssFontFamily;
        const meta = el('div', 'eis-muted', `${font.category} · ${font.weights.join('/')}`);
        const copy = el('div', 'eis-muted', font.copyright);
        copy.style.fontSize = '9.5px';
        const actions = el('div', 'eis-inline-row mt-1');
        actions.append(
          btn('Test in Studio', () => this.openTestingWith(font.family), { icon: Type, className: 'eis-btn-xs' }),
          btn(isActive ? 'Active' : 'Use as Default', async () => {
            const warning = isRiskyDefaultFont(font.family, font.category);
            if (warning) {
              const ok = await openConfirmDialog({
                title: 'Use Expressive Font as Default?',
                message: `${warning}\n\nCancel to keep your current default, or continue to apply it anyway.`,
                confirmLabel: 'Make Default Anyway',
                cancelLabel: 'Cancel',
              });
              if (!ok) return;
            }
            fontManager.ensureFontLoaded(font.family);
            fontManager.markRecent(font.family);
            this.onApplyDefaultFont(font.family, font.cssFontFamily);
            this.onRerender();
          }, { className: isActive ? 'eis-btn-xs active' : 'eis-btn-xs' }),
        );
        card.append(top, sample, meta, copy, actions);
        list.append(card);
      });
      if (items.length === 0) list.append(el('p', 'eis-muted', 'No fonts match your filter.'));
    };
    renderList();
    body.append(list);
  }

  private renderUploadedFonts(body: HTMLElement): void {
    const info = el('p', 'eis-muted mb-2', 'Uploaded fonts are validated and staged here. They stay INACTIVE in the invoice editor until you explicitly click "Add to Font Library".');
    const langSel = selectInput<'en' | 'bn'>(this.requiredLang, [
      { value: 'en', label: 'Check coverage: English / Latin' },
      { value: 'bn', label: 'Check coverage: Bangla (বাংলা) + Latin' },
    ], v => { this.requiredLang = v; });

    const fileInp = el('input');
    fileInp.type = 'file';
    fileInp.accept = '.ttf,.otf,.woff,.woff2';
    fileInp.hidden = true;
    fileInp.addEventListener('change', () => {
      const f = fileInp.files?.[0];
      if (!f) return;
      void f.arrayBuffer().then(async buf => {
        const report = await validateUploadedFont(f.name, buf, this.requiredLang);
        const rec: StoredFontRecord = {
          id: createId('fnt'),
          family: report.familyName,
          styleName: report.styleName,
          format: report.format === 'UNKNOWN' ? 'TTF' : report.format,
          sizeBytes: buf.byteLength,
          buffer: buf,
          validation: report,
          uploadedAt: Date.now(),
          approved: false,
        };
        fontManager.stageUploadedFont(rec);
        this.notify(report.ok ? `Validated "${report.familyName}" — ready to test & approve` : `Validation failed for "${f.name}"`);
        this.onRerender();
      }).finally(() => { fileInp.value = ''; });
    });

    const dz = el('div', 'eis-dropzone');
    dz.append(
      lucideIcon(Upload, 22),
      el('div', '', 'Upload TTF, OTF, WOFF, or WOFF2 (max 10 MB)'),
      btn('Select Font File', () => fileInp.click(), { icon: Upload, className: 'eis-btn-primary' }),
      fileInp,
    );
    body.append(info, fieldWrap('Language Coverage Check', langSel), dz);

    // Google Fonts / Web Embed loader (free/OFL Google Fonts or user's own licensed embed URL)
    const gfCard = el('div', 'eis-mini-card mt-3');
    gfCard.append(
      el('strong', '', 'Add Google Font / Web Embed'),
      el('p', 'eis-muted mt-1', 'Paste a Google Fonts family name (e.g. "Syne"), a CSS URL, or a <link> embed snippet. Use only free/OFL fonts unless you supply your own licensed embed code.'),
    );
    let embedVal = '';
    const embedInput = textArea('', v => { embedVal = v; }, 2, 'e.g. Syne  OR  <link href="https://fonts.googleapis.com/css2?family=..." rel="stylesheet">');
    gfCard.append(
      embedInput,
      btn('Load & Add to Library', async () => {
        const parsed = parseGoogleOrEmbedInput(embedVal);
        if (!parsed) {
          this.notify('Enter a valid Google Font name, URL, or <link> embed snippet.');
          return;
        }
        loadWebFontStylesheet(parsed.cssUrl);
        const rec: StoredFontRecord = {
          id: createId('fnt-gf'),
          family: parsed.family,
          styleName: 'Regular',
          format: 'WOFF2',
          sizeBytes: 0,
          buffer: new ArrayBuffer(0),
          validation: {
            ok: true,
            format: 'WOFF2',
            signatureHex: 'WEB-EMBED',
            sizeBytes: 0,
            familyName: parsed.family,
            styleName: 'Regular',
            glyphCount: 0,
            hasLatin: true,
            hasCurrency: true,
            hasBangla: /bengali|bangla|siliguri/i.test(parsed.family),
            warnings: ['Loaded via web embed URL — requires internet for initial fetch.'],
            errors: [],
          },
          uploadedAt: Date.now(),
          approved: true,
        };
        fontManager.stageUploadedFont(rec);
        fontManager.approveFontToLibrary(rec.id);
        fontManager.markRecent(parsed.family);
        await saveApprovedFont(rec);
        this.notify(`Loaded & added "${parsed.family}" to Font Library`);
        this.onRerender();
      }, { icon: Plus, className: 'eis-btn-primary eis-btn-sm mt-2' }),
    );
    body.append(gfCard);

    const staged = fontManager.getStagedFonts();
    if (staged.length > 0) {
      body.append(el('div', 'eis-field-label mt-3', `Staged for Review (${staged.length})`));
      staged.forEach(rec => {
        const r = rec.validation;
        const card = el('div', 'eis-mini-card');
        const head = el('div', 'eis-spread');
        head.append(el('strong', '', r.familyName), el('span', 'eis-badge-soft', `${r.format} · ${(r.sizeBytes / 1024).toFixed(0)} KB`));
        card.append(head);

        const status = el('div', `eis-alert ${r.ok ? 'ok' : 'warn'}`);
        status.append(lucideIcon(r.ok ? CheckCircle2 : AlertTriangle, 14), el('span', '', r.ok ? `Valid ${r.format} font (${r.signatureHex})${r.glyphCount ? ` · ${r.glyphCount} glyphs` : ''}` : r.errors[0] || 'Invalid font file'));
        card.append(status);

        if (r.ok) {
          const cov = el('div', 'eis-muted', `Coverage: Latin ${r.hasLatin ? 'Yes' : 'Low'} · Currency ${r.hasCurrency ? 'Yes' : 'Partial'} · Bangla ${r.hasBangla ? 'Yes' : 'No'}`);
          const preview = el('div', 'font-preview-sample', r.hasBangla ? 'Invoice · চালান ৳12,500' : 'Invoice #INV-2026 · $9,255.00');
          preview.style.fontFamily = `"${rec.family}", system-ui, sans-serif`;
          card.append(cov, preview);
        }
        r.warnings.forEach(w => card.append(el('div', 'eis-muted', `Warning: ${w}`)));

        const row = el('div', 'eis-inline-row mt-2');
        if (r.ok) {
          row.append(
            btn('Add to Font Library', async () => {
              const approved = fontManager.approveFontToLibrary(rec.id);
              if (approved) {
                await saveApprovedFont(approved);
                this.notify(`Added "${approved.family}" to Font Library`);
                this.onRerender();
              }
            }, { icon: Plus, className: 'eis-btn-primary eis-btn-sm' }),
            btn('Test', () => this.openTestingWith(rec.family), { icon: Type, className: 'eis-btn-sm' }),
          );
        }
        row.append(btn('Discard', () => {
          fontManager.discardStagedFont(rec.id);
          this.onRerender();
        }, { icon: X, className: 'eis-btn-sm' }));
        card.append(row);
        body.append(card);
      });
    }
  }

  private renderTestingStudio(body: HTMLElement): void {
    body.append(el('div', 'eis-alert info', 'Isolated preview mode — testing fonts here never modifies your invoice.'));

    const allOptions = [
      ...fontManager.getStagedFonts().filter(f => f.validation.ok).map(f => ({ value: f.family, label: `${f.family} (Staged)` })),
      ...fontManager.getAllSelectableFonts().map(f => ({ value: f.family, label: f.isUploaded ? `${f.family} (Library)` : f.family })),
    ];

    const grid = el('div', 'eis-grid-2');
    grid.append(
      fieldWrap('Primary Font', selectInput(this.testFontA, allOptions, v => {
        this.testFontA = v;
        fontManager.ensureFontLoaded(v);
        refreshPreview();
      })),
      fieldWrap('Compare With', selectInput(this.testFontB, [{ value: '', label: 'Single view' }, ...allOptions], v => {
        this.testFontB = v;
        if (v) fontManager.ensureFontLoaded(v);
        refreshPreview();
      })),
      fieldWrap('Weight', selectInput(String(this.testWeight), [400, 500, 600, 700, 800].map(w => ({ value: String(w), label: String(w) })), v => { this.testWeight = Number(v); refreshPreview(); })),
      fieldWrap('Size (px)', numInput(this.testSize, v => { this.testSize = Math.max(9, Math.min(48, v)); refreshPreview(); }, { min: 9, max: 48 })),
      fieldWrap('Line Height', numInput(this.testLineHeight, v => { this.testLineHeight = Math.max(1, Math.min(2.4, v)); refreshPreview(); }, { min: 1, max: 2.4, step: 0.05 })),
    );
    const toggles = el('div', 'eis-inline-row mb-1');
    const mkChk = (lbl: string, val: boolean, set: (b: boolean) => void) => {
      const c = el('input'); c.type = 'checkbox'; c.checked = val;
      c.addEventListener('change', () => { set(c.checked); refreshPreview(); });
      const l = el('label', 'eis-check-row'); l.append(c, el('span', '', lbl)); return l;
    };
    toggles.append(mkChk('Italic', this.testItalic, b => { this.testItalic = b; }), mkChk('Uppercase', this.testUpper, b => { this.testUpper = b; }));

    const presetRow = el('div', 'eis-chip-row');
    SAMPLE_PRESETS.forEach(p => {
      presetRow.append(btn(p.label, () => {
        this.testText = p.text;
        ta.value = p.text;
        refreshPreview();
      }, { className: 'eis-chip' }));
    });
    const ta = textArea(this.testText, v => { this.testText = v; refreshPreview(); }, 3);

    const previewWrap = el('div', 'mt-2');
    const refreshPreview = () => {
      previewWrap.replaceChildren();
      const renderBox = (fam: string, tag: string) => {
        const box = el('div', 'eis-mini-card');
        box.append(el('div', 'eis-field-label', `${tag}: ${fam}`));
        const txt = el('div', 'font-studio-preview', this.testUpper ? this.testText.toUpperCase() : this.testText);
        txt.style.fontFamily = `"${fam}", "Noto Sans Bengali", system-ui, sans-serif`;
        txt.style.fontWeight = String(this.testWeight);
        txt.style.fontSize = `${this.testSize}px`;
        txt.style.lineHeight = String(this.testLineHeight);
        txt.style.fontStyle = this.testItalic ? 'italic' : 'normal';
        txt.style.whiteSpace = 'pre-wrap';
        box.append(txt);
        return box;
      };
      previewWrap.append(renderBox(this.testFontA, 'Font A'));
      if (this.testFontB) previewWrap.append(renderBox(this.testFontB, 'Font B'));
    };

    fontManager.ensureFontLoaded(this.testFontA);
    refreshPreview();
    body.append(grid, toggles, presetRow, ta, previewWrap);
  }

  private renderLibrary(body: HTMLElement): void {
    const approved = fontManager.getApprovedFonts();
    body.append(el('div', 'eis-field-label', `Approved Uploaded Fonts (${approved.length})`));
    if (approved.length === 0) {
      body.append(el('p', 'eis-muted mb-2', 'No custom fonts approved yet. Upload and validate a font in the Upload tab, then click "Add to Font Library".'));
    } else {
      approved.forEach(rec => {
        const card = el('div', 'eis-mini-card');
        const top = el('div', 'eis-spread');
        top.append(el('strong', '', rec.family), el('span', 'eis-badge-soft', rec.format));
        const preview = el('div', 'font-preview-sample', 'Invoice #INV-2026 · $9,255.00');
        preview.style.fontFamily = `"${rec.family}", system-ui, sans-serif`;
        const row = el('div', 'eis-inline-row mt-1');
        row.append(
          btn('Test', () => this.openTestingWith(rec.family), { icon: Type, className: 'eis-btn-xs' }),
          btn('Use as Default', async () => {
            const warning = isRiskyDefaultFont(rec.family, 'Custom Upload');
            const ok = await openConfirmDialog({
              title: 'Set Custom Font as Default?',
              message: `${warning ?? `Setting "${rec.family}" as default will apply it across all invoice elements.`}\n\nMake sure you have a valid license for commercial/PDF embedding.`,
              confirmLabel: 'Make Default Anyway',
              cancelLabel: 'Cancel',
            });
            if (!ok) return;
            const cssFam = `"${rec.family}", system-ui, sans-serif`;
            fontManager.ensureFontLoaded(rec.family);
            fontManager.markRecent(rec.family);
            this.onApplyDefaultFont(rec.family, cssFam);
            this.onRerender();
          }, { className: 'eis-btn-xs' }),
          btn('Remove', async () => {
            fontManager.removeApprovedFont(rec.id);
            await deleteApprovedFont(rec.id);
            this.notify(`Removed "${rec.family}" from library`);
            this.onRerender();
          }, { icon: Trash2, className: 'eis-btn-xs' }),
        );
        card.append(top, preview, row);
        body.append(card);
      });
    }

    body.append(el('div', 'eis-field-label mt-3', `Built-In Commercial Fonts (${BUILT_IN_FONTS.length})`));
    body.append(el('p', 'eis-muted', 'All 39 built-in fonts are distributed under SIL OFL 1.1 or Apache 2.0 licenses permitting commercial use and PDF/web embedding, and are loaded on demand.'));
  }
}
