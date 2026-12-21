import type { CanvasElement } from '../types/canvas.ts';
import type { DocumentConfig } from '../types/document.ts';
import type { CalculationResult, InvoiceData, TableConfig } from '../types/invoice.ts';
import type { BrandConfig, BrandProfile, StudioWorkspace, TemplateDocument, WorkspacePage } from '../types/template.ts';
import { BillingWorkerClient } from '../engine/calculations/workerClient.ts';
import { getDocumentType, type DocumentTypeId } from '../engine/document/documentTypes.ts';
import { createSampleInvoice } from './defaults.ts';
import { getBuiltInTemplate } from '../templates/catalog.ts';
import { createId } from '../utils/id.ts';

export type ChangeScope = 'visual' | 'data' | 'document' | 'selection' | 'calc';

export interface StoreListener {
  (state: StudioWorkspace, scope: ChangeScope): void;
}

export function createInitialWorkspace(templateId = 'tpl-corporate-slate'): StudioWorkspace {
  const tpl = getBuiltInTemplate(templateId);
  const invoice = createSampleInvoice();
  invoice.title = tpl.sampleInvoice?.title ?? 'INVOICE';
  invoice.sections['shipping-address'].visible = tpl.metadata.features.some(f => f.toLowerCase().includes('ship')) || tpl.elements.some(e => e.sectionId === 'shipping-address');
  invoice.sections['qr-code'].visible = tpl.metadata.features.some(f => f.toLowerCase().includes('qr'));
  invoice.sections['company-stamp'].visible = tpl.metadata.features.some(f => f.toLowerCase().includes('stamp') || f.toLowerCase().includes('seal'));
  const hasSwift = tpl.metadata.features.some(f => f.toLowerCase().includes('swift') || f.toLowerCase().includes('iban'));
  invoice.sections['swift-bic'].visible = hasSwift;
  invoice.sections['iban'].visible = hasSwift;
  if (tpl.metadata.id === 'tpl-credit-note') {
    invoice.settings.isCreditNote = true;
  }
  const ws: StudioWorkspace = {
    schemaVersion: 2,
    activeTemplateId: tpl.metadata.id,
    activeTemplateName: tpl.metadata.name,
    document: structuredClone(tpl.document),
    brand: structuredClone(tpl.brand),
    invoice,
    table: structuredClone(tpl.table),
    elements: structuredClone(tpl.elements),
    catalog: invoice.items.map(i => ({ ...i, id: createId('cat') })),
    businesses: [],
    clients: [],
    lastModified: Date.now(),
    activePageIndex: 0,
  };
  ws.pages = [{
    id: createId('pg'),
    name: `Page 1`,
    activeTemplateId: ws.activeTemplateId,
    activeTemplateName: ws.activeTemplateName,
    document: structuredClone(ws.document),
    brand: structuredClone(ws.brand),
    invoice: structuredClone(ws.invoice),
    table: structuredClone(ws.table),
    elements: structuredClone(ws.elements),
  }];
  return ws;
}

export class StudioStore {
  public state: StudioWorkspace;
  public selectedIds: string[] = [];
  public calculation: CalculationResult;
  public workerClient = new BillingWorkerClient();
  public canvasLocked = false;
  public brandLocked = false;

  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private lastCoalesceKey = '';
  private lastCoalesceTime = 0;
  private listeners = new Set<StoreListener>();
  private maxHistory = 75;

  constructor(initial?: StudioWorkspace) {
    this.state = initial ?? createInitialWorkspace();
    this.calculation = this.workerClient.calculateSync(this.state.invoice);
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(scope: ChangeScope): void {
    this.listeners.forEach(fn => fn(this.state, scope));
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoCount(): number {
    return this.undoStack.length;
  }

  get maxHistorySteps(): number {
    return this.maxHistory;
  }

  markSavedCheckpoint(): void {
    this.syncActivePageToList();
    // Save checkpoint: keep history capped within configured limit and reset coalesce grouping
    if (this.undoStack.length > this.maxHistory) {
      this.undoStack = this.undoStack.slice(-this.maxHistory);
    }
    this.lastCoalesceKey = '';
    this.lastCoalesceTime = 0;
    this.state.lastModified = Date.now();
  }

  private pushUndo(coalesceKey?: string): void {
    const now = Date.now();
    if (coalesceKey && coalesceKey === this.lastCoalesceKey && now - this.lastCoalesceTime < 650) {
      this.lastCoalesceTime = now;
      return;
    }
    this.undoStack.push(JSON.stringify(this.state));
    if (this.undoStack.length > this.maxHistory) this.undoStack.shift();
    this.redoStack.length = 0;
    this.lastCoalesceKey = coalesceKey ?? '';
    this.lastCoalesceTime = now;
  }

  snapshotForDrag(): void {
    this.pushUndo();
  }

  mutate(
    mutator: (draft: StudioWorkspace) => void,
    options: { scope?: ChangeScope; recordUndo?: boolean; coalesceKey?: string; recalc?: boolean } = {},
  ): void {
    const { scope = 'visual', recordUndo = true, coalesceKey, recalc = scope === 'data' } = options;
    if (recordUndo) this.pushUndo(coalesceKey);
    mutator(this.state);
    this.state.lastModified = Date.now();

    if (recalc) {
      if (this.state.invoice.items.length >= 180) {
        void this.workerClient.calculateAsync(this.state.invoice).then(res => {
          this.calculation = res;
          this.emit('calc');
        });
      } else {
        this.calculation = this.workerClient.calculateSync(this.state.invoice);
      }
    }
    this.emit(scope);
  }

  setCanvasLocked(locked: boolean): void {
    if (this.canvasLocked === locked) return;
    this.canvasLocked = locked;
    if (locked) this.selectedIds = [];
    this.emit('selection');
  }

  setSelection(ids: string[]): void {
    const valid = ids.filter(id => this.state.elements.some(e => e.id === id));
    if (valid.length === this.selectedIds.length && valid.every((id, i) => id === this.selectedIds[i])) {
      return;
    }
    this.selectedIds = valid;
    this.emit('selection');
  }

  getSelectedElements(): CanvasElement[] {
    return this.state.elements.filter(e => this.selectedIds.includes(e.id));
  }

  getPrimarySelected(): CanvasElement | null {
    const id = this.selectedIds[this.selectedIds.length - 1];
    return id ? this.state.elements.find(e => e.id === id) ?? null : null;
  }

  undo(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.redoStack.push(JSON.stringify(this.state));
    this.state = JSON.parse(prev) as StudioWorkspace;
    this.selectedIds = this.selectedIds.filter(id => this.state.elements.some(e => e.id === id));
    this.calculation = this.workerClient.calculateSync(this.state.invoice);
    this.emit('document');
    return true;
  }

  redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push(JSON.stringify(this.state));
    this.state = JSON.parse(next) as StudioWorkspace;
    this.selectedIds = this.selectedIds.filter(id => this.state.elements.some(e => e.id === id));
    this.calculation = this.workerClient.calculateSync(this.state.invoice);
    this.emit('document');
    return true;
  }

  applyTemplate(tpl: TemplateDocument, preserveData = true): void {
    this.pushUndo();
    this.state.activeTemplateId = tpl.metadata.id;
    this.state.activeTemplateName = tpl.metadata.name;
    this.state.document = structuredClone(tpl.document);
    this.state.brand = structuredClone(tpl.brand);
    this.state.table = structuredClone(tpl.table);
    this.state.elements = structuredClone(tpl.elements);
    if (!preserveData) {
      this.state.invoice = createSampleInvoice();
    }
    if (tpl.sampleInvoice?.title) {
      this.state.invoice.title = tpl.sampleInvoice.title;
    }
    this.state.invoice.settings.isCreditNote = tpl.metadata.id === 'tpl-credit-note';
    // Toggle section visibility to match template flags
    const sections = this.state.invoice.sections;
    const hasSwift = tpl.metadata.features.some(f => f.toLowerCase().includes('swift') || f.toLowerCase().includes('iban'));
    const hasShip = tpl.metadata.features.some(f => f.toLowerCase().includes('ship')) || tpl.elements.some(e => e.sectionId === 'shipping-address');
    const hasQr = tpl.metadata.features.some(f => f.toLowerCase().includes('qr'));
    const hasStamp = tpl.metadata.features.some(f => f.toLowerCase().includes('stamp') || f.toLowerCase().includes('seal'));
    sections['swift-bic'].visible = hasSwift;
    sections['iban'].visible = hasSwift;
    sections['shipping-address'].visible = hasShip;
    sections['qr-code'].visible = hasQr;
    sections['company-stamp'].visible = hasStamp;

    this.selectedIds = [];
    this.calculation = this.workerClient.calculateSync(this.state.invoice);
    this.state.lastModified = Date.now();
    this.syncActivePageToList();
    this.emit('document');
  }

  ensurePages(): WorkspacePage[] {
    if (!this.state.pages || this.state.pages.length === 0) {
      this.state.pages = [{
        id: createId('pg'),
        name: this.state.activeTemplateName || 'Page 1',
        activeTemplateId: this.state.activeTemplateId,
        activeTemplateName: this.state.activeTemplateName,
        document: structuredClone(this.state.document),
        brand: structuredClone(this.state.brand),
        invoice: structuredClone(this.state.invoice),
        table: structuredClone(this.state.table),
        elements: structuredClone(this.state.elements),
      }];
      this.state.activePageIndex = 0;
    }
    const maxIdx = this.state.pages.length - 1;
    if (typeof this.state.activePageIndex !== 'number' || this.state.activePageIndex < 0 || this.state.activePageIndex > maxIdx) {
      this.state.activePageIndex = Math.max(0, Math.min(maxIdx, this.state.activePageIndex ?? 0));
    }
    return this.state.pages;
  }

  syncActivePageToList(): void {
    const pages = this.ensurePages();
    const idx = this.state.activePageIndex ?? 0;
    const existing = pages[idx];
    pages[idx] = {
      id: existing?.id ?? createId('pg'),
      name: existing?.name ?? `Page ${idx + 1}`,
      activeTemplateId: this.state.activeTemplateId,
      activeTemplateName: this.state.activeTemplateName,
      document: structuredClone(this.state.document),
      brand: structuredClone(this.state.brand),
      invoice: structuredClone(this.state.invoice),
      table: structuredClone(this.state.table),
      elements: structuredClone(this.state.elements),
    };
  }

  private loadPageIntoActive(page: WorkspacePage): void {
    this.state.activeTemplateId = page.activeTemplateId;
    this.state.activeTemplateName = page.activeTemplateName;
    this.state.document = structuredClone(page.document);
    this.state.brand = structuredClone(page.brand);
    this.state.invoice = structuredClone(page.invoice);
    this.state.table = structuredClone(page.table);
    this.state.elements = structuredClone(page.elements);
    this.selectedIds = [];
    this.calculation = this.workerClient.calculateSync(this.state.invoice);
  }

  getActivePageIndex(): number {
    this.ensurePages();
    return this.state.activePageIndex ?? 0;
  }

  getPages(): WorkspacePage[] {
    this.syncActivePageToList();
    return this.state.pages!;
  }

  switchPage(index: number): boolean {
    const pages = this.ensurePages();
    const curIdx = this.state.activePageIndex ?? 0;
    if (index < 0 || index >= pages.length || index === curIdx) return false;
    this.syncActivePageToList();
    this.state.activePageIndex = index;
    this.loadPageIntoActive(pages[index]!);
    this.state.lastModified = Date.now();
    this.emit('document');
    return true;
  }

  addTemplateAsNewPage(tpl: TemplateDocument, preserveCurrentData = true): void {
    this.pushUndo();
    const pages = this.ensurePages();
    this.syncActivePageToList();

    const nextInvoice = preserveCurrentData
      ? structuredClone(this.state.invoice)
      : createSampleInvoice();
    if (tpl.sampleInvoice?.title) {
      nextInvoice.title = tpl.sampleInvoice.title;
    }
    nextInvoice.settings.isCreditNote = tpl.metadata.id === 'tpl-credit-note';
    const sections = nextInvoice.sections;
    const hasSwift = tpl.metadata.features.some(f => f.toLowerCase().includes('swift') || f.toLowerCase().includes('iban'));
    const hasShip = tpl.metadata.features.some(f => f.toLowerCase().includes('ship')) || tpl.elements.some(e => e.sectionId === 'shipping-address');
    const hasQr = tpl.metadata.features.some(f => f.toLowerCase().includes('qr'));
    const hasStamp = tpl.metadata.features.some(f => f.toLowerCase().includes('stamp') || f.toLowerCase().includes('seal'));
    sections['swift-bic'].visible = hasSwift;
    sections['iban'].visible = hasSwift;
    sections['shipping-address'].visible = hasShip;
    sections['qr-code'].visible = hasQr;
    sections['company-stamp'].visible = hasStamp;

    const newPage: WorkspacePage = {
      id: createId('pg'),
      name: tpl.metadata.name,
      activeTemplateId: tpl.metadata.id,
      activeTemplateName: tpl.metadata.name,
      document: structuredClone(tpl.document),
      brand: structuredClone(tpl.brand),
      invoice: nextInvoice,
      table: structuredClone(tpl.table),
      elements: structuredClone(tpl.elements),
    };
    pages.push(newPage);
    this.state.activePageIndex = pages.length - 1;
    this.loadPageIntoActive(newPage);
    this.state.lastModified = Date.now();
    this.emit('document');
  }

  duplicatePage(index: number): boolean {
    const pages = this.ensurePages();
    if (index < 0 || index >= pages.length) return false;
    this.pushUndo();
    this.syncActivePageToList();
    const src = pages[index]!;
    const copy: WorkspacePage = {
      ...structuredClone(src),
      id: createId('pg'),
      name: `${src.name} Copy`,
    };
    pages.splice(index + 1, 0, copy);
    this.state.activePageIndex = index + 1;
    this.loadPageIntoActive(copy);
    this.state.lastModified = Date.now();
    this.emit('document');
    return true;
  }

  deletePage(index: number): boolean {
    const pages = this.ensurePages();
    if (pages.length <= 1 || index < 0 || index >= pages.length) return false;
    this.pushUndo();
    this.syncActivePageToList();
    pages.splice(index, 1);
    const cur = this.state.activePageIndex ?? 0;
    const nextIdx = index < cur ? cur - 1 : Math.min(cur, pages.length - 1);
    this.state.activePageIndex = nextIdx;
    this.loadPageIntoActive(pages[nextIdx]!);
    this.state.lastModified = Date.now();
    this.emit('document');
    return true;
  }

  exportAsTemplate(name: string, category: TemplateDocument['metadata']['category'] = 'Professional Business', id?: string): TemplateDocument {
    return {
      schemaVersion: 2,
      metadata: {
        id: id ?? createId('tpl'),
        name: name.trim() || 'Custom Template',
        category,
        description: `Custom saved template (${this.state.document.format}, ${this.state.elements.length} elements)`,
        features: [
          this.state.document.format,
          this.state.document.orientation === 'landscape' ? 'Landscape' : 'Portrait',
          'Custom Design',
        ],
        paperFormat: this.state.document.format,
        orientation: this.state.document.orientation,
        defaultColumns: this.state.table.columns.filter(c => c.visible).map(c => c.key),
        isBuiltIn: false,
        version: 1,
        updatedAt: Date.now(),
        palette: {
          id: this.state.brand.paletteId,
          name: 'Custom Palette',
          primary: this.state.brand.primary,
          secondary: this.state.brand.secondary,
          accent: this.state.brand.accent,
          surface: this.state.brand.surface,
          border: this.state.brand.border,
          text: this.state.brand.text,
          muted: this.state.brand.muted,
        },
        fontPairing: {
          id: this.state.brand.fontPairingId,
          name: 'Custom Typography',
          headingFont: this.state.brand.headingFont,
          bodyFont: this.state.brand.bodyFont,
          monoFont: this.state.brand.monoFont,
          description: 'Saved typography',
        },
      },
      document: structuredClone(this.state.document),
      brand: structuredClone(this.state.brand),
      table: structuredClone(this.state.table),
      elements: structuredClone(this.state.elements),
    };
  }

  replaceDocument(doc: DocumentConfig, elements: CanvasElement[], table: TableConfig, brand?: BrandConfig): void {
    this.pushUndo();
    this.state.document = structuredClone(doc);
    this.state.elements = structuredClone(elements);
    this.state.table = structuredClone(table);
    if (brand) this.state.brand = structuredClone(brand);
    this.state.lastModified = Date.now();
    this.emit('document');
  }

  migrateLegacyWorkspace(legacy: Record<string, unknown>): void {
    const inv = (legacy.invoice ?? {}) as Record<string, unknown>;
    const biz = (inv.business ?? {}) as Record<string, unknown>;
    const cli = (inv.client ?? {}) as Record<string, unknown>;
    const set = (inv.settings ?? {}) as Record<string, unknown>;
    this.mutate(w => {
      if (typeof inv.number === 'string' && inv.number) w.invoice.number = inv.number;
      if (typeof inv.po === 'string') w.invoice.po = inv.po;
      if (typeof biz.name === 'string' && biz.name) w.invoice.business.name = biz.name;
      if (typeof biz.taxId === 'string') w.invoice.business.taxId = biz.taxId;
      if (typeof biz.address === 'string') w.invoice.business.address = biz.address;
      if (typeof biz.email === 'string') w.invoice.business.email = biz.email;
      if (typeof biz.bank === 'string') w.invoice.business.bank = biz.bank;
      if (typeof biz.paymentQr === 'string') w.invoice.business.paymentQr = biz.paymentQr;
      if (typeof cli.name === 'string' && cli.name) w.invoice.client.name = cli.name;
      if (typeof cli.address === 'string') w.invoice.client.address = cli.address;
      if (typeof cli.contact === 'string') w.invoice.client.contact = cli.contact;
      if (typeof set.notes === 'string') w.invoice.settings.notes = set.notes;
      if (typeof set.tax === 'number') w.invoice.settings.taxRate = set.tax;
      if (typeof set.discount === 'number') w.invoice.settings.discount = set.discount;
      if (Array.isArray(inv.items) && inv.items.length > 0) {
        w.invoice.items = (inv.items as Array<Record<string, unknown>>).slice(0, 1000).map(it => ({
          id: typeof it.id === 'string' ? it.id : createId('item'),
          description: typeof it.description === 'string' ? it.description : '',
          sku: typeof it.sku === 'string' ? it.sku : '',
          barcode: '',
          unit: 'pcs',
          quantity: typeof it.quantity === 'number' ? it.quantity : 1,
          price: typeof it.price === 'number' ? it.price : 0,
          discount: 0,
          discountType: 'amount',
          tax: typeof it.tax === 'number' ? it.tax : null,
          customValues: {},
        }));
      }
    }, { scope: 'data', recordUndo: false, recalc: true });
  }

  applyDocumentType(docTypeId: DocumentTypeId): void {
    const spec = getDocumentType(docTypeId);
    this.mutate(w => {
      w.invoice.documentType = spec.id;
      w.invoice.title = spec.defaultTitle;
      const titleEl = w.elements.find(e => e.kind === 'heading' && (e.name === 'Invoice Title' || e.name === 'Slip Title' || e.name === 'Receipt Title'));
      if (titleEl) titleEl.text = spec.defaultTitle;

      // Smartly update number prefix while preserving numeric sequence
      const digitsMatch = w.invoice.number.match(/(\d{4}-)?\d+$/);
      const seq = digitsMatch ? digitsMatch[0] : '0001';
      w.invoice.number = `${spec.numberPrefix}-${seq}`;

      // Configure calculation mode
      w.invoice.settings.isCreditNote = spec.calcMode === 'credit';

      // Apply localized/semantic section labels & visibility
      w.invoice.sections['invoice-number'].label = spec.numberLabel;
      w.invoice.sections['customer-info'].label = spec.partyLabel;
      w.invoice.sections['shipping-address'].label = spec.shippingLabel;
      w.invoice.sections['grand-total'].label = spec.totalLabel;

      const vis = new Set(spec.visibleSections);
      const hid = new Set(spec.hiddenSections);
      (Object.keys(w.invoice.sections) as Array<keyof typeof w.invoice.sections>).forEach(id => {
        if (hid.has(id)) w.invoice.sections[id].visible = false;
        else if (vis.has(id)) w.invoice.sections[id].visible = true;
      });

      // Delivery note hides price/amount/tax/discount columns automatically
      w.table.columns.forEach(c => {
        if (!spec.showPrices && (c.key === 'price' || c.key === 'discount' || c.key === 'tax' || c.key === 'total')) {
          c.visible = false;
        } else if (spec.showPrices && (c.key === 'price' || c.key === 'total')) {
          c.visible = true;
        }
      });
    }, { scope: 'document', recalc: true });
  }

  createBrandProfile(name: string): BrandProfile {
    return {
      id: createId('bp'),
      name: name.trim() || this.state.invoice.business.name || 'Brand Profile',
      business: structuredClone(this.state.invoice.business),
      brand: structuredClone(this.state.brand),
      defaultTerms: this.state.invoice.settings.terms,
      defaultNotes: this.state.invoice.settings.notes,
      defaultFooter: this.state.invoice.settings.footerText,
      updatedAt: Date.now(),
    };
  }

  applyBrandProfile(profile: BrandProfile): void {
    this.mutate(w => {
      // Preserve custom canvas layout; only apply identity, palette, typography & defaults
      w.invoice.business = structuredClone(profile.business);
      w.brand = structuredClone(profile.brand);
      w.table.style.headerBg = profile.brand.primary;
      w.table.style.altRowBg = profile.brand.surface;
      w.table.style.borderColor = profile.brand.border;
      w.table.style.textColor = profile.brand.text;
      w.elements.forEach(el => {
        if (el.kind === 'heading') el.style.text.fontFamily = profile.brand.headingFont;
        else if (el.style.text.fontFamily) el.style.text.fontFamily = profile.brand.bodyFont;
      });
      if (profile.defaultTerms) w.invoice.settings.terms = profile.defaultTerms;
      if (profile.defaultNotes) w.invoice.settings.notes = profile.defaultNotes;
      if (profile.defaultFooter) w.invoice.settings.footerText = profile.defaultFooter;
    }, { scope: 'document', recalc: false });
  }

  getInvoice(): InvoiceData {
    return this.state.invoice;
  }
}
