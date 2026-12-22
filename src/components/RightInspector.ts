import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Bug,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Group,
  Layers,
  Lock,
  PenTool,
  RotateCcw,
  Stamp,
  Trash2,
  Ungroup,
  Unlock,
  X,
} from 'lucide';
import { assetCache } from '../engine/storage/assetCache.ts';
import type { StudioStore } from '../state/studioStore.ts';
import type { EditorController } from '../engine/canvas/editorController.ts';
import type { CanvasElement, PageMode } from '../types/canvas.ts';
import { formatUnit, mmToUnit, unitToMm } from '../engine/document/paperSizes.ts';
import { validateDocumentLayout, fixElementsToSafeZone } from '../engine/document/layoutReflow.ts';
import { fontManager } from '../engine/fonts/fontManager.ts';
import { FONT_CATEGORIES } from '../engine/fonts/fontCatalog.ts';
import type { FontCategory } from '../types/font.ts';
import type { TableColumnDef } from '../types/invoice.ts';
import { formatMoney } from '../utils/formatters.ts';
import { btn, el, fieldWrap, lucideIcon, numInput, selectInput, textArea, textInput } from './dom.ts';
import { openSignatureStudio } from './modals/SignatureModal.ts';
import { openDocumentSizeModal } from './modals/DocumentSizeModal.ts';
import { attachSheetDrag } from './sheetDrag.ts';

export class RightInspector {
  public root: HTMLElement;
  private body = el('div', 'eis-insp-body');
  private summaryFooter = el('div', 'eis-insp-footer');
  private mobileSheetBar = el('div', 'eis-insp-sheet-bar');
  private mobilePills = el('div', 'eis-insp-pills');
  private mobileSubView: 'layers' | 'preflight' = 'layers';
  public sheetDetent: 'peek' | 'half' | 'full' | 'expanded' = 'peek';
  private summaryCollapsed = false;
  private fontDrawerOpen = false;
  private fontSearch = '';
  private fontCategory: FontCategory | 'All' | 'Recent' = 'All';
  private selectedTableColId: string | null = null;
  private backgroundPanelOpen = false;
  private onBackgroundChange?: () => void;
  public panelOpen = true;

  public setSheetDetent(detent: 'peek' | 'half' | 'full' | 'expanded'): void {
    this.sheetDetent = detent;
    this.root.classList.remove('detent-peek', 'detent-half', 'detent-full', 'detent-expanded');
    this.root.classList.add(`detent-${detent}`);
    if (detent === 'full') this.root.classList.add('detent-expanded');
  }

  public setPanelOpen(open: boolean): void {
    this.panelOpen = open;
    this.root.classList.toggle('panel-open', open);
    this.root.classList.toggle('panel-closed', !open);
    if (open) {
      this.setSheetDetent(this.sheetDetent);
    }
    this.onPanelStateChange?.(open);
  }

  public openBackgroundSettings(onDone?: () => void): void {
    this.backgroundPanelOpen = true;
    this.onBackgroundChange = onDone;
    this.store.setSelection([]);
    this.setPanelOpen(true);
    this.render();
  }

  public closeBackgroundSettings(): void {
    if (!this.backgroundPanelOpen) return;
    this.backgroundPanelOpen = false;
    this.onBackgroundChange?.();
    this.render();
  }

  constructor(
    parent: HTMLElement,
    private store: StudioStore,
    private editor: EditorController,
    private notify: (msg: string) => void,
    private onOpenFontStudio: (family: string) => void,
    private onPanelStateChange?: (open: boolean) => void,
  ) {
    this.root = el('aside', 'eis-right-panel no-print');
    this.root.setAttribute('aria-label', 'Properties panel');
    const grab = el('div', 'eis-sheet-grab');
    grab.title = 'Drag up/down to resize or close sheet';
    const barRow = el('div', 'eis-spread');
    const titleEl = el('strong', 'eis-insp-sheet-title', 'Inspector & Layers');
    titleEl.style.cursor = 'pointer';
    const toggleDetent = () => {
      this.setSheetDetent(this.sheetDetent === 'peek' ? 'half' : this.sheetDetent === 'half' ? 'full' : 'peek');
    };
    attachSheetDrag({
      handle: grab,
      sheet: this.root,
      onTap: toggleDetent,
      onClose: () => this.setPanelOpen(false),
      onDetent: d => this.setSheetDetent(d),
    });
    titleEl.addEventListener('click', toggleDetent);
    barRow.append(
      titleEl,
      btn('', () => this.setPanelOpen(false), { icon: X, className: 'eis-icon-btn eis-insp-close-btn', title: 'Close properties panel', size: 15 }),
    );
    this.mobileSheetBar.append(grab, barRow, this.mobilePills);
    this.root.append(this.mobileSheetBar, this.body, this.summaryFooter);
    this.root.classList.add('detent-peek');
    parent.append(this.root);
    this.render();
  }

  private renderMobilePills(): void {
    const s = this.store.state;
    const issues = validateDocumentLayout(s.document, s.elements, s.invoice, s.table);
    this.mobilePills.replaceChildren();

    const sizeBtn = btn('Page Size', () => openDocumentSizeModal(this.store, this.notify), {
      icon: FileText,
      className: 'eis-insp-pill',
      size: 13,
    });
    sizeBtn.append(lucideIcon(ChevronDown, 12));
    const layersBtn = btn(`Layers (${s.elements.length})`, () => {
      this.mobileSubView = 'layers';
      this.store.setSelection([]);
      this.render();
    }, {
      icon: Layers,
      className: 'eis-insp-pill' + (this.mobileSubView === 'layers' && this.store.selectedIds.length === 0 ? ' active' : ''),
      size: 13,
    });
    const preflightBtn = btn(`Preflight (${issues.length})`, () => {
      this.mobileSubView = 'preflight';
      this.store.setSelection([]);
      this.setSheetDetent('expanded');
      this.render();
    }, {
      icon: Bug,
      className: 'eis-insp-pill' + (this.mobileSubView === 'preflight' && this.store.selectedIds.length === 0 ? ' active' : ''),
      size: 13,
    });
    this.mobilePills.append(sizeBtn, layersBtn, preflightBtn);
  }

  refreshSummary(): void {
    const c = this.store.calculation;
    const set = this.store.state.invoice.settings;
    const cur = set.currency;
    const d = c.decimals;

    this.summaryFooter.replaceChildren();
    this.summaryFooter.classList.toggle('collapsed', this.summaryCollapsed);

    const toggleRow = el('div', 'sum-toggle-row');
    const grandLabel = set.isCreditNote ? 'Credit Total' : 'Grand Total';
    const grandVal = formatMoney(c.grandTotal, cur, d);
    const toggleBtn = btn('', () => {
      this.summaryCollapsed = !this.summaryCollapsed;
      this.refreshSummary();
    }, {
      icon: this.summaryCollapsed ? ChevronUp : ChevronDown,
      className: 'eis-icon-btn sum-toggle-btn',
      title: this.summaryCollapsed ? 'Show totals breakdown' : 'Hide totals breakdown',
      size: 14,
    });
    if (this.summaryCollapsed) {
      toggleRow.append(
        el('span', 'sum-mini-label', grandLabel),
        el('strong', 'eis-num sum-mini-val', grandVal),
        toggleBtn,
      );
      this.summaryFooter.append(toggleRow);
      return;
    }
    toggleRow.append(el('span', 'sum-mini-label', 'Summary'), toggleBtn);
    this.summaryFooter.append(toggleRow);

    const rows: [string, string, string?][] = [
      ['Subtotal', formatMoney(c.subtotal, cur, d)],
    ];
    if (c.invoiceDiscount + c.itemDiscountTotal > 0) {
      rows.push(['Discounts', `-${formatMoney(c.invoiceDiscount + c.itemDiscountTotal, cur, d)}`]);
    }
    rows.push(['Tax / VAT', formatMoney(c.taxTotal, cur, d)]);
    if (c.withholdingTaxAmount !== 0) {
      rows.push(['Withholding Tax', `-${formatMoney(Math.abs(c.withholdingTaxAmount), cur, d)}`]);
    }
    if (c.shipping > 0 || c.feesTotal > 0) {
      rows.push(['Shipping & Fees', formatMoney(c.shipping + c.feesTotal, cur, d)]);
    }
    rows.push([grandLabel, grandVal, 'grand']);
    if (c.fxConvertedTotal !== null && set.fxTargetCurrency) {
      rows.push([`FX (${set.fxTargetCurrency})`, formatMoney(c.fxConvertedTotal, set.fxTargetCurrency, d)]);
    }
    if (c.depositAmount > 0) {
      rows.push(['Deposit', `-${formatMoney(c.depositAmount, cur, d)}`]);
    }
    if (c.amountPaid > 0 || c.depositAmount > 0) {
      rows.push(['Balance Due', formatMoney(c.outstandingBalance, cur, d), 'due']);
    }
    rows.forEach(([k, v, cls]) => {
      const r = el('div', `sum-row ${cls ?? ''}`);
      r.append(el('span', '', k), el('strong', 'eis-num', v));
      this.summaryFooter.append(r);
    });
  }

  render(): void {
    const prevScroll = this.body.scrollTop;
    this.body.replaceChildren();
    this.renderMobilePills();
    const selected = this.store.getSelectedElements();
    if (selected.length > 0) {
      this.backgroundPanelOpen = false;
    }
    if (this.backgroundPanelOpen) {
      this.renderBackgroundInspector();
    } else if (selected.length === 0) {
      this.renderDocumentSummary();
    } else if (selected.length > 1) {
      this.renderMultiSelection(selected);
    } else {
      this.renderElementInspector(selected[0]!);
    }
    this.refreshSummary();
    if (prevScroll > 0) {
      this.body.scrollTop = prevScroll;
    }
  }

  private renderBackgroundInspector(): void {
    const doc = this.store.state.document;
    const head = el('div', 'eis-insp-head');
    const titleRow = el('div', 'eis-spread');
    titleRow.style.width = '100%';
    titleRow.append(
      el('h3', '', 'Background Settings'),
      btn('', () => this.closeBackgroundSettings(), { icon: X, className: 'eis-icon-btn', title: 'Close background settings', size: 14 }),
    );
    head.append(titleRow, el('span', 'eis-muted', 'Adjust background fit, size, position, and transparency live.'));
    this.body.append(head);

    if (!doc.backgroundImageAssetId) {
      this.body.append(
        el('p', 'eis-muted', 'No background image is set. Upload one from the Uploads tab.'),
        btn('Done', () => this.closeBackgroundSettings(), { className: 'eis-btn mt-2' }),
      );
      return;
    }

    const bgAsset = assetCache.get(doc.backgroundImageAssetId);
    if (bgAsset) {
      const previewCard = el('div', 'eis-mini-card');
      const previewImg = el('img');
      previewImg.src = bgAsset.dataUrl;
      previewImg.alt = bgAsset.name;
      previewImg.style.width = '100%';
      previewImg.style.height = '88px';
      previewImg.style.objectFit = 'contain';
      previewImg.style.background = '#fff';
      previewImg.style.borderRadius = '5px';
      previewImg.style.border = '1px solid var(--border)';
      previewCard.append(previewImg, el('div', 'eis-muted eis-truncate mt-1', bgAsset.name));
      this.body.append(previewCard);
    }

    const sec = el('div', 'eis-section-block mt-2');
    const fitSel = selectInput<'cover' | 'contain' | 'tile'>(
      doc.backgroundImageFit,
      [
        { value: 'cover', label: 'Cover (Fill Page)' },
        { value: 'contain', label: 'Contain (Fit Whole Image)' },
        { value: 'tile', label: 'Tile (Repeat Pattern)' },
      ],
      v => this.store.mutate(w => { w.document.backgroundImageFit = v; }, { scope: 'visual' }),
    );

    const opPct = Math.round((doc.backgroundImageOpacity ?? 0.18) * 100);
    const opRange = el('input', 'eis-range');
    opRange.type = 'range'; opRange.min = '2'; opRange.max = '100'; opRange.value = String(opPct);
    const opVal = el('span', 'eis-num', `${opPct}%`);
    opRange.addEventListener('input', () => {
      opVal.textContent = `${opRange.value}%`;
      this.store.mutate(w => { w.document.backgroundImageOpacity = Number(opRange.value) / 100; }, { scope: 'visual', coalesceKey: 'bg.op' });
    });
    const opWrap = el('div', 'eis-field mt-2');
    const opTop = el('div', 'eis-spread');
    opTop.append(el('span', 'eis-field-label', 'Transparency / Opacity'), opVal);
    opWrap.append(opTop, opRange);

    const scPct = Math.round((doc.backgroundImageScale ?? 1) * 100);
    const scRange = el('input', 'eis-range');
    scRange.type = 'range'; scRange.min = '20'; scRange.max = '250'; scRange.value = String(scPct);
    const scVal = el('span', 'eis-num', `${scPct}%`);
    scRange.addEventListener('input', () => {
      scVal.textContent = `${scRange.value}%`;
      this.store.mutate(w => { w.document.backgroundImageScale = Number(scRange.value) / 100; }, { scope: 'visual', coalesceKey: 'bg.sc' });
    });
    const scWrap = el('div', 'eis-field mt-2');
    const scTop = el('div', 'eis-spread');
    scTop.append(el('span', 'eis-field-label', 'Size / Scale'), scVal);
    scWrap.append(scTop, scRange);

    const oxInp = numInput(doc.backgroundImageOffsetX ?? 0, v => {
      this.store.mutate(w => { w.document.backgroundImageOffsetX = Math.max(-300, Math.min(300, v)); }, { scope: 'visual', coalesceKey: 'bg.ox' });
    }, { min: -300, max: 300, step: 2 });
    const oyInp = numInput(doc.backgroundImageOffsetY ?? 0, v => {
      this.store.mutate(w => { w.document.backgroundImageOffsetY = Math.max(-300, Math.min(300, v)); }, { scope: 'visual', coalesceKey: 'bg.oy' });
    }, { min: -300, max: 300, step: 2 });
    const posGrid = el('div', 'eis-grid-2 mt-2');
    posGrid.append(fieldWrap('Position X (mm)', oxInp), fieldWrap('Position Y (mm)', oyInp));

    const resetBtn = btn('Reset Position & Scale', () => {
      scRange.value = '100'; scVal.textContent = '100%';
      oxInp.value = '0'; oyInp.value = '0';
      opRange.value = '18'; opVal.textContent = '18%';
      this.store.mutate(w => {
        w.document.backgroundImageScale = 1;
        w.document.backgroundImageOffsetX = 0;
        w.document.backgroundImageOffsetY = 0;
        w.document.backgroundImageOpacity = 0.18;
        w.document.backgroundImageFit = 'cover';
      }, { scope: 'visual' });
    }, { icon: RotateCcw, className: 'eis-btn-sm mt-2' });

    const actions = el('div', 'eis-grid-2 mt-3');
    actions.append(
      btn('Remove Bg', () => {
        this.store.mutate(w => {
          w.document.backgroundImageAssetId = null;
          w.document.backgroundImageOffsetX = 0;
          w.document.backgroundImageOffsetY = 0;
          w.document.backgroundImageScale = 1;
        }, { scope: 'document' });
        this.backgroundPanelOpen = false;
        this.onBackgroundChange?.();
        this.notify('Background removed');
        this.render();
      }, { icon: Trash2, className: 'eis-btn-danger eis-btn-sm' }),
      btn('Done', () => this.closeBackgroundSettings(), { className: 'eis-btn-primary eis-btn-sm' }),
    );

    sec.append(fieldWrap('Fit Mode', fitSel), opWrap, scWrap, posGrid, resetBtn, actions);
    this.body.append(sec);
  }

  private renderDocumentSummary(): void {
    const s = this.store.state;
    const doc = s.document;
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 600;

    if (!isMobile) {
      const head = el('div', 'eis-insp-head');
      head.append(el('h3', '', 'Document Inspector'), el('span', 'eis-muted', 'Select any element on the canvas to edit its properties.'));
      this.body.append(head);

      const card = el('div', 'eis-mini-card');
      card.append(
        el('div', 'eis-field-label', 'Active Template'),
        el('strong', '', s.activeTemplateName),
        el('div', 'eis-muted eis-num', `${doc.format} (${doc.orientation}) · ${formatUnit(doc.widthMm, doc.unit)} × ${formatUnit(doc.heightMm, doc.unit)}`),
        el('div', 'eis-muted eis-num', `${s.elements.length} layers · ${s.invoice.items.length} line items · ${this.editor.pages.length} page${this.editor.pages.length > 1 ? 's' : ''}`),
        btn('Change Page Size & Margins', () => openDocumentSizeModal(this.store, this.notify), { className: 'eis-btn mt-2' }),
      );
      if (doc.backgroundImageAssetId) {
        card.append(btn('Edit Background Settings', () => this.openBackgroundSettings(), { className: 'eis-btn-sm mt-1' }));
      }
      this.body.append(card);
    }

    // Quick Layers List (always shown on desktop; shown when mobileSubView === 'layers' on mobile)
    if (!isMobile || this.mobileSubView === 'layers') {
      const layerSec = el('div', isMobile ? 'eis-mob-layers-list' : 'eis-section-block mt-3');
      if (!isMobile) layerSec.append(el('div', 'eis-field-label', 'Layers (Top to Bottom)'));
      const sorted = [...s.elements].sort((a, b) => b.zIndex - a.zIndex);
      sorted.forEach(item => {
        const row = el('div', 'layer-row' + (this.store.selectedIds.includes(item.id) ? ' active' : ''));
        const nameBtn = el('button', 'layer-name-btn');
        nameBtn.type = 'button';
        nameBtn.textContent = item.name;
        nameBtn.addEventListener('click', () => {
          this.store.setSelection([item.id]);
          if (isMobile) this.setSheetDetent('expanded');
        });
        const vis = btn('', () => {
          this.store.mutate(w => {
            const target = w.elements.find(x => x.id === item.id);
            if (target) target.visible = !target.visible;
          }, { scope: 'document' });
          this.render();
        }, { icon: item.visible ? Eye : EyeOff, className: 'eis-icon-btn', size: 14 });
        const lock = btn('', () => {
          this.store.mutate(w => {
            const target = w.elements.find(x => x.id === item.id);
            if (target) target.locked = !target.locked;
          }, { scope: 'visual' });
          this.render();
        }, { icon: item.locked ? Lock : Unlock, className: 'eis-icon-btn', size: 14 });
        row.append(nameBtn, vis, lock);
        layerSec.append(row);
      });
      this.body.append(layerSec);
    }

    if (isMobile && this.mobileSubView !== 'preflight') return;

    // Missing Essential / Default Blocks — 1-click restore even on a Blank Page
    if (!isMobile) {
      const essentialDefs: {
        key: string;
        label: string;
        kind: CanvasElement['kind'];
        sectionId?: CanvasElement['sectionId'];
        w: number;
        h: number;
        x: number;
        y: number;
      }[] = (() => {
        const safeL = doc.margins.left;
        const safeT = doc.margins.top;
        const safeW = Math.max(40, doc.widthMm - doc.margins.left - doc.margins.right);
        const safeB = doc.heightMm - doc.margins.bottom;

        // Smart slot calculation for Product & Service Table between upper header/bill-to blocks and lower totals/bank blocks
        const upperBlocks = s.elements.filter(e =>
          e.visible &&
          (e.kind === 'logo' || e.kind === 'heading' ||
            (e.kind === 'section' && ['company-info', 'customer-info', 'billing-address', 'shipping-address', 'invoice-meta'].includes(e.sectionId ?? '')) ||
            (e.kind === 'divider' && e.y < doc.heightMm * 0.45)),
        );
        const lowerBlocks = s.elements.filter(e =>
          e.visible &&
          (e.kind === 'totals' || e.kind === 'signature' || e.kind === 'qr' ||
            (e.kind === 'section' && ['bank-details', 'notes', 'terms-conditions', 'footer-info'].includes(e.sectionId ?? ''))),
        );
        const topBottom = upperBlocks.length > 0 ? Math.max(...upperBlocks.map(e => e.y + e.h)) : safeT + 46;
        const lowTop = lowerBlocks.length > 0 ? Math.min(...lowerBlocks.map(e => e.y)) : safeB - 48;
        const tblY = Number(Math.min(safeB - 32, topBottom + 6).toFixed(2));
        const tblH = Number(Math.max(36, Math.min(safeB - tblY - 8, lowTop - tblY - 6)).toFixed(2));

        return [
          { key: 'logo', label: 'Company Logo', kind: 'logo', w: Math.min(64, safeW * 0.4), h: 16, x: safeL, y: safeT },
          { key: 'company', label: 'Company Information', kind: 'section', sectionId: 'company-info', w: Math.min(92, safeW * 0.48), h: 28, x: safeL, y: safeT + 18 },
          { key: 'bill-to', label: 'Bill To', kind: 'section', sectionId: 'customer-info', w: Math.min(92, safeW * 0.48), h: 28, x: safeL, y: safeT + 50 },
          { key: 'table', label: 'Product & Service Table', kind: 'table', w: safeW, h: tblH, x: safeL, y: tblY },
          { key: 'totals', label: 'Totals & Balance', kind: 'totals', w: Math.min(76, safeW * 0.42), h: 34, x: safeL + safeW - Math.min(76, safeW * 0.42), y: Math.max(safeT + 60, safeB - 70) },
          { key: 'bank', label: 'Bank & Wire Details', kind: 'section', sectionId: 'bank-details', w: Math.min(92, safeW * 0.48), h: 28, x: safeL, y: Math.max(safeT + 60, safeB - 70) },
          { key: 'signature', label: 'Authorized Signature', kind: 'signature', w: Math.min(54, safeW * 0.34), h: 24, x: safeL + safeW - Math.min(54, safeW * 0.34), y: Math.max(safeT + 80, safeB - 34) },
          { key: 'qr', label: 'Payment QR', kind: 'qr', w: 22, h: 22, x: safeL, y: Math.max(safeT + 80, safeB - 34) },
        ];
      })();

      const missing = essentialDefs.filter(d => !s.elements.some(e =>
        e.visible && e.kind === d.kind && (!d.sectionId || e.sectionId === d.sectionId),
      ));
      if (missing.length > 0) {
        const missSec = el('div', 'eis-section-block mt-3');
        missSec.append(el('div', 'eis-field-label', `Missing Essential Blocks (${missing.length})`));
        missing.forEach(def => {
          const row = el('div', 'eis-spread mt-1');
          row.append(
            el('span', 'eis-muted', def.label),
            btn('+ Add', () => {
              const existingHidden = this.store.state.elements.find(e =>
                !e.visible && e.kind === def.kind && (!def.sectionId || e.sectionId === def.sectionId),
              );
              if (existingHidden) {
                this.store.mutate(w => {
                  const t = w.elements.find(e => e.id === existingHidden.id);
                  if (t) {
                    t.visible = true;
                    if (def.kind === 'table') {
                      t.x = def.x;
                      t.y = def.y;
                      t.w = def.w;
                      t.h = def.h;
                    }
                  }
                  if (def.kind === 'logo') w.invoice.sections.logo.visible = true;
                  if (def.sectionId && w.invoice.sections[def.sectionId]) w.invoice.sections[def.sectionId].visible = true;
                  if (def.kind === 'signature') w.invoice.sections.signature.visible = true;
                  if (def.kind === 'qr') w.invoice.sections['qr-code'].visible = true;
                }, { scope: 'document', recalc: true });
                this.store.setSelection([existingHidden.id]);
                this.notify(`Restored ${def.label}`);
              } else {
                const newId = `${def.key}-${Date.now()}`;
                this.store.mutate(w => {
                  if (def.kind === 'logo') w.invoice.sections.logo.visible = true;
                  if (def.sectionId && w.invoice.sections[def.sectionId]) w.invoice.sections[def.sectionId].visible = true;
                  if (def.kind === 'signature') w.invoice.sections.signature.visible = true;
                  if (def.kind === 'qr') w.invoice.sections['qr-code'].visible = true;
                  w.elements.push({
                    id: newId,
                    name: def.label,
                    kind: def.kind,
                    sectionId: def.sectionId,
                    x: def.x,
                    y: def.y,
                    w: def.w,
                    h: def.h,
                    rotation: 0,
                    zIndex: w.elements.length + 1,
                    visible: true,
                    locked: false,
                    groupId: null,
                    pageMode: def.kind === 'totals' || def.kind === 'signature' || def.kind === 'qr' ? 'last' : def.kind === 'logo' || def.sectionId === 'company-info' || def.sectionId === 'customer-info' ? 'first' : 'all',
                    style: {
                      fill: 'transparent',
                      gradient: null,
                      stroke: 'transparent',
                      strokeWidthMm: 0,
                      strokeDash: 'solid',
                      radiusMm: 1.5,
                      opacity: 1,
                      paddingMm: 1,
                      shadow: { enabled: false, blurMm: 2, offsetXMm: 0, offsetYMm: 1, color: 'rgba(15,23,42,0.1)' },
                      text: {
                        fontFamily: w.brand.bodyFont,
                        fontSizePt: 8.5,
                        fontWeight: 500,
                        italic: false,
                        underline: false,
                        color: w.brand.primary,
                        align: 'left',
                        verticalAlign: 'top',
                        lineHeight: 1.35,
                        letterSpacing: 0,
                        uppercase: false,
                      },
                    },
                  });
                }, { scope: 'document', recalc: true });
                this.store.setSelection([newId]);
                this.notify(`Added ${def.label}`);
              }
              this.editor.recomputePages();
              this.editor.requestRender();
              this.render();
            }, { className: 'eis-btn-xs' }),
          );
          missSec.append(row);
        });
        this.body.append(missSec);
      }
    }

    const issues = validateDocumentLayout(doc, s.elements, s.invoice, s.table);
    if (isMobile && issues.length === 0) {
      this.body.append(el('div', 'eis-alert ok mt-2', 'All preflight checks passed — document is ready for export.'));
      return;
    }
    if (issues.length > 0) {
      const vSec = el('div', isMobile ? 'mt-2' : 'eis-section-block mt-3');
      vSec.append(el('div', 'eis-field-label', `Preflight Checks (${issues.length})`));
      const sevClassMap: Record<string, string> = {
        critical: 'critical',
        error: 'critical',
        warning: 'warn',
        caution: 'caution',
        info: 'info',
        notice: 'notice',
        abnormal: 'abnormal',
        ok: 'ok',
      };
      issues.slice(0, 12).forEach(iss => {
        const cls = sevClassMap[iss.severity] ?? 'notice';
        const alert = el('div', `eis-alert ${cls}`);
        const col = el('div');
        col.style.flex = '1';
        col.style.minWidth = '0';
        const msgRow = el('div', 'eis-preflight-msg', iss.message);
        col.append(msgRow);
        if (iss.suggestion) {
          col.append(el('div', 'eis-preflight-sub', iss.suggestion));
        }
        if (iss.fixAction) {
          col.append(btn('Fix', () => {
            if (iss.fixAction === 'bump-dpi' || iss.fixAction === 'cap-dpi') {
              this.store.mutate(w => { w.document.exportSettings.resolutionPreset = 300; w.document.exportSettings.dpi = 300; }, { scope: 'document' });
              this.notify('Resolution set to 300 DPI');
            } else if (iss.fixAction === 'enable-columns') {
              this.store.mutate(w => {
                w.table.columns.forEach(c => { if (['description', 'quantity', 'price', 'total'].includes(c.key)) c.visible = true; });
              }, { scope: 'document' });
              this.notify('Restored core table columns');
            } else if (iss.fixAction === 'add-invoice-no') {
              this.store.mutate(w => { w.invoice.number = `INV-${new Date().getFullYear()}-0001`; }, { scope: 'data' });
              this.notify('Assigned invoice number');
            } else if (iss.fixAction === 'show-bank') {
              this.store.mutate(w => { w.invoice.sections['swift-bic'].visible = true; w.invoice.sections['iban'].visible = true; }, { scope: 'data' });
              this.notify('Enabled SWIFT & IBAN sections');
            } else if (iss.fixAction === 'fix-negative-items') {
              this.store.mutate(w => {
                w.invoice.items.forEach(it => {
                  if (!Number.isFinite(it.quantity) || it.quantity < 0) it.quantity = 0;
                  if (!Number.isFinite(it.price) || it.price < 0) it.price = 0;
                });
              }, { scope: 'data', recalc: true });
              this.notify('Fixed invalid item values to 0');
            } else if (iss.fixAction === 'auto-fit') {
              const fixed = fixElementsToSafeZone(
                this.store.state.elements,
                this.store.state.document,
                iss.elementId,
              );
              this.store.replaceDocument(this.store.state.document, fixed, this.store.state.table);
              this.notify(iss.elementId ? 'Moved block into safe margin zone' : 'Auto-fitted elements inside safe zone');
            }
            this.render();
          }, { className: 'eis-btn-xs mt-1' }));
        }
        alert.append(col);
        vSec.append(alert);
      });
      this.body.append(vSec);
    }
  }

  private renderMultiSelection(els: CanvasElement[]): void {
    const head = el('div', 'eis-insp-head');
    head.append(el('h3', '', `${els.length} Elements Selected`), el('span', 'eis-muted', 'Align, distribute, group, or duplicate together.'));
    this.body.append(head);

    const actions = el('div', 'eis-grid-2');
    actions.append(
      btn('Group', () => { this.editor.groupSelected(); this.render(); }, { icon: Group, className: 'eis-btn' }),
      btn('Ungroup', () => { this.editor.ungroupSelected(); this.render(); }, { icon: Ungroup, className: 'eis-btn' }),
      btn('Duplicate', () => { this.editor.duplicateSelected(); this.render(); }, { icon: Copy, className: 'eis-btn' }),
      btn('Delete', () => { this.editor.deleteSelected(); this.render(); }, { icon: Trash2, className: 'eis-btn-danger' }),
    );
    this.body.append(actions, this.buildAlignGrid());

    if (els.length >= 3) {
      const dist = el('div', 'eis-grid-2 mt-2');
      dist.append(
        btn('Distribute X', () => this.editor.distributeSelected('x'), { className: 'eis-btn-sm' }),
        btn('Distribute Y', () => this.editor.distributeSelected('y'), { className: 'eis-btn-sm' }),
      );
      this.body.append(dist);
    }
  }

  private buildAlignGrid(): HTMLElement {
    const wrap = el('div', 'eis-section-block mt-2');
    wrap.append(el('div', 'eis-field-label', 'Alignment'));
    const bar = el('div', 'align-bar');
    const items: [typeof AlignStartHorizontal, string, () => void][] = [
      [AlignStartHorizontal, 'Align left', () => this.editor.alignSelected('left')],
      [AlignCenterHorizontal, 'Align center', () => this.editor.alignSelected('center')],
      [AlignEndHorizontal, 'Align right', () => this.editor.alignSelected('right')],
      [AlignStartVertical, 'Align top', () => this.editor.alignSelected('top')],
      [AlignCenterVertical, 'Align middle', () => this.editor.alignSelected('middle')],
      [AlignEndVertical, 'Align bottom', () => this.editor.alignSelected('bottom')],
    ];
    items.forEach(([ic, title, fn]) => bar.append(btn('', fn, { icon: ic, className: 'eis-icon-btn', title, size: 15 })));
    wrap.append(bar);
    return wrap;
  }

  private renderElementInspector(elem: CanvasElement): void {
    const unit = this.store.state.document.unit;
    const head = el('div', 'eis-insp-head');
    const pageTag = elem.targetPage !== undefined
      ? `Page ${elem.targetPage + 1}`
      : elem.pageMode === 'first'
        ? 'Page 1'
        : elem.pageMode === 'last'
          ? `Page ${Math.max(1, this.editor.pages.length)}`
          : `All Pages (${this.editor.pages.length})`;
    head.append(el('h3', '', `${pageTag} · ${elem.name}`), el('span', 'eis-badge-soft', elem.kind));
    this.body.append(head);

    const mutateEl = (fn: (target: CanvasElement) => void, key?: string, scope: 'visual' | 'document' = 'visual') => {
      this.store.mutate(w => {
        const target = w.elements.find(e => e.id === elem.id);
        if (target) fn(target);
      }, { scope, coalesceKey: key });
    };

    // Quick Actions Bar
    const qBar = el('div', 'eis-inline-row mb-2');
    qBar.append(
      btn('', () => this.editor.duplicateSelected(), { icon: Copy, className: 'eis-icon-btn', title: 'Duplicate (Ctrl+D)' }),
      btn('', () => { mutateEl(e => { e.locked = !e.locked; }); this.render(); }, { icon: elem.locked ? Lock : Unlock, className: 'eis-icon-btn', title: elem.locked ? 'Unlock' : 'Lock' }),
      btn('', () => { mutateEl(e => { e.visible = !e.visible; }); this.render(); }, { icon: elem.visible ? Eye : EyeOff, className: 'eis-icon-btn', title: 'Toggle visibility' }),
      btn('', () => this.editor.shiftLayer('front'), { icon: ArrowUpToLine, className: 'eis-icon-btn', title: 'Bring to front' }),
      btn('', () => this.editor.shiftLayer('back'), { icon: ArrowDownToLine, className: 'eis-icon-btn', title: 'Send to back' }),
      btn('', () => this.editor.deleteSelected(), { icon: Trash2, className: 'eis-icon-btn danger', title: 'Delete' }),
    );
    this.body.append(qBar);

    // Position & Size
    const pos = el('div', 'eis-section-block');
    pos.append(el('div', 'eis-field-label', `Position & Size (${unit})`));
    const pg = el('div', 'eis-grid-2');
    pg.append(
      fieldWrap('X', numInput(Number(mmToUnit(elem.x, unit).toFixed(2)), v => mutateEl(e => { e.x = Number(unitToMm(v, unit).toFixed(2)); }, `${elem.id}.x`))),
      fieldWrap('Y', numInput(Number(mmToUnit(elem.y, unit).toFixed(2)), v => mutateEl(e => { e.y = Number(unitToMm(v, unit).toFixed(2)); }, `${elem.id}.y`))),
      fieldWrap('Width', numInput(Number(mmToUnit(elem.w, unit).toFixed(2)), v => mutateEl(e => { e.w = Math.max(2, Number(unitToMm(v, unit).toFixed(2))); }, `${elem.id}.w`, 'document'), { min: 0.5 })),
      fieldWrap('Height', numInput(Number(mmToUnit(elem.h, unit).toFixed(2)), v => mutateEl(e => { e.h = Math.max(0.5, Number(unitToMm(v, unit).toFixed(2))); }, `${elem.id}.h`, 'document'), { min: 0.2 })),
      fieldWrap('Rotate (deg)', numInput(elem.rotation, v => mutateEl(e => { e.rotation = v % 360; }, `${elem.id}.r`), { min: -360, max: 360 })),
      fieldWrap('Display On', selectInput<string>(
        elem.targetPage !== undefined ? `page:${elem.targetPage}` : elem.pageMode,
        [
          { value: 'all', label: 'All Pages (Shared)' },
          { value: 'first', label: 'First Page' },
          { value: 'last', label: 'Last Page' },
          ...Array.from({ length: Math.max(1, this.editor.pages.length) }, (_, idx) => ({
            value: `page:${idx}`,
            label: `Page ${idx + 1} Only`,
          })),
        ],
        v => mutateEl(e => {
          if (v.startsWith('page:')) {
            e.targetPage = Number(v.slice(5));
            e.pageMode = 'all';
          } else {
            delete e.targetPage;
            e.pageMode = v as PageMode;
          }
        }, undefined, 'document'),
      )),
    );
    pos.append(pg);
    this.body.append(pos, this.buildAlignGrid());

    // Kind-specific controls
    if (elem.kind === 'text' || elem.kind === 'heading' || elem.kind === 'badge' || elem.kind === 'watermark') {
      const s = el('div', 'eis-section-block mt-2');
      s.append(fieldWrap('Content', textArea(elem.text ?? '', v => mutateEl(e => {
        e.text = v;
        if (e.kind === 'heading' && e.name === 'Invoice Title') this.store.state.invoice.title = v;
      }, `${elem.id}.txt`), 2)));
      this.body.append(s);
    }
    if (elem.kind === 'info-box') {
      const s = el('div', 'eis-section-block mt-2');
      s.append(
        fieldWrap('Box Heading', textInput(elem.headingLabel ?? '', v => mutateEl(e => { e.headingLabel = v; }, `${elem.id}.hl`))),
        fieldWrap('Body Text', textArea(elem.text ?? '', v => mutateEl(e => { e.text = v; }, `${elem.id}.tx`), 2)),
      );
      this.body.append(s);
    }
    if (elem.kind === 'signature') {
      const s = el('div', 'eis-section-block mt-2');
      s.append(btn('Open Signature Studio', () => openSignatureStudio(this.store, this.notify, { initialTab: 'draw' }), { icon: PenTool, className: 'eis-btn-primary' }));
      this.body.append(s);
    }
    if (elem.kind === 'stamp') {
      const s = el('div', 'eis-section-block mt-2');
      s.append(
        fieldWrap('Stamp Title', textInput(elem.stampTitle ?? 'APPROVED', v => mutateEl(e => { e.stampTitle = v; }, `${elem.id}.st`))),
        fieldWrap('Subtitle', textInput(elem.stampSubtitle ?? '', v => mutateEl(e => { e.stampSubtitle = v; }, `${elem.id}.ss`))),
        btn('Customize Stamp', () => openSignatureStudio(this.store, this.notify, { initialTab: 'stamp' }), { icon: Stamp, className: 'eis-btn mt-1' }),
      );
      this.body.append(s);
    }
    if (elem.kind === 'logo') {
      const s = el('div', 'eis-section-block mt-2');
      s.append(
        el('div', 'eis-field-label', 'Logo Branding'),
        fieldWrap('Logo Branding Title', textInput(this.store.state.invoice.business.logoTitle ?? '', v => {
          this.store.mutate(w => { w.invoice.business.logoTitle = v; }, { scope: 'visual', coalesceKey: 'b.lt' });
        }, 'Title beside logo')),
        fieldWrap('Subtitle', textInput(this.store.state.invoice.business.logoSubtitle ?? '', v => {
          this.store.mutate(w => { w.invoice.business.logoSubtitle = v; }, { scope: 'visual', coalesceKey: 'b.ls' });
        }, 'Subtitle under logo title')),
      );
      const lg = el('div', 'eis-grid-2 mt-2');
      lg.append(
        fieldWrap('Text Position', selectInput(elem.logoTextPosition ?? 'right', [
          { value: 'right', label: 'Right side' },
          { value: 'left', label: 'Left side' },
          { value: 'top', label: 'Top (Upside)' },
          { value: 'bottom', label: 'Bottom (Downside)' },
        ], v => mutateEl(e => { e.logoTextPosition = v; }))),
        fieldWrap('Shape Mask', selectInput(elem.logoShape ?? 'rounded', [
          { value: 'rounded', label: 'Rounded' },
          { value: 'rect', label: 'Square / Rect' },
          { value: 'circle', label: 'Circle / Round' },
          { value: 'star', label: 'Star' },
          { value: 'hexagon', label: 'Hexagon' },
        ], v => mutateEl(e => { e.logoShape = v; }))),
        fieldWrap('Mark Size (mm)', numInput(elem.logoSizeMm ?? Number(Math.min(elem.h, 12.5).toFixed(1)), v => mutateEl(e => { e.logoSizeMm = Math.max(4, Math.min(80, v)); }), { min: 4, max: 80, step: 0.5 })),
        fieldWrap('Zoom in Shape (%)', numInput(Math.round((elem.logoZoom ?? 1) * 100), v => mutateEl(e => { e.logoZoom = Math.max(0.5, Math.min(2.5, v / 100)); }), { min: 50, max: 250, step: 5 })),
        fieldWrap('Text Gap (mm)', numInput(elem.logoTextGapMm ?? (this.store.state.invoice.business.logoSubtitle?.trim() ? 2.4 : 1.2), v => mutateEl(e => { e.logoTextGapMm = Math.max(0, Math.min(20, v)); }), { min: 0, max: 20, step: 0.2 })),
      );
      const zoomRange = el('input', 'eis-range mt-1');
      zoomRange.type = 'range';
      zoomRange.min = '50';
      zoomRange.max = '250';
      zoomRange.step = '5';
      zoomRange.value = String(Math.round((elem.logoZoom ?? 1) * 100));
      zoomRange.addEventListener('input', () => {
        mutateEl(e => { e.logoZoom = Number(zoomRange.value) / 100; }, 'logo.zoom');
      });
      s.append(lg, zoomRange);
      this.body.append(s);
    }
    if (elem.kind === 'image' || elem.kind === 'logo') {
      const imgSec = el('div', 'eis-section-block mt-2');
      imgSec.append(el('div', 'eis-field-label', elem.kind === 'logo' ? 'Logo Image, Crop & Overlay' : 'Image, Crop & Overlay'));

      const fitSel = selectInput<'contain' | 'cover' | 'fill'>(
        elem.imageFit ?? 'contain',
        [
          { value: 'contain', label: 'Contain (Fit)' },
          { value: 'cover', label: 'Cover (Fill)' },
          { value: 'fill', label: 'Stretch Fill' },
        ],
        v => mutateEl(e => { e.imageFit = v; }),
      );
      imgSec.append(fieldWrap('Fit Mode', fitSel));

      // Crop controls (left / right / top / bottom %)
      const crop = elem.imageCrop ?? { x: 0, y: 0, w: 1, h: 1 };
      const cLeft = Math.round(crop.x * 100);
      const cTop = Math.round(crop.y * 100);
      const cRight = Math.max(0, Math.round((1 - crop.x - crop.w) * 100));
      const cBottom = Math.max(0, Math.round((1 - crop.y - crop.h) * 100));
      const setCrop = (l: number, r: number, t: number, b: number) => {
        const cl = Math.max(0, Math.min(45, l)) / 100;
        const cr = Math.max(0, Math.min(45, r)) / 100;
        const ct = Math.max(0, Math.min(45, t)) / 100;
        const cb = Math.max(0, Math.min(45, b)) / 100;
        mutateEl(e => {
          e.imageCrop = { x: cl, y: ct, w: Math.max(0.1, 1 - cl - cr), h: Math.max(0.1, 1 - ct - cb) };
        }, `${elem.id}.crop`);
      };
      const cropGrid = el('div', 'eis-grid-2 mt-1');
      let curL = cLeft, curR = cRight, curT = cTop, curB = cBottom;
      cropGrid.append(
        fieldWrap('Crop Left (%)', numInput(curL, v => { curL = v; setCrop(curL, curR, curT, curB); }, { min: 0, max: 45, step: 1 })),
        fieldWrap('Crop Right (%)', numInput(curR, v => { curR = v; setCrop(curL, curR, curT, curB); }, { min: 0, max: 45, step: 1 })),
        fieldWrap('Crop Top (%)', numInput(curT, v => { curT = v; setCrop(curL, curR, curT, curB); }, { min: 0, max: 45, step: 1 })),
        fieldWrap('Crop Bottom (%)', numInput(curB, v => { curB = v; setCrop(curL, curR, curT, curB); }, { min: 0, max: 45, step: 1 })),
      );
      imgSec.append(cropGrid, btn('Reset Crop', () => {
        mutateEl(e => { delete e.imageCrop; });
        this.render();
      }, { className: 'eis-btn-xs mt-1' }));

      // Color tint overlay
      const tintColor = el('input', 'eis-color-block');
      tintColor.type = 'color';
      tintColor.value = elem.imageTint && elem.imageTint.startsWith('#') ? elem.imageTint : '#0f172a';
      tintColor.addEventListener('input', () => mutateEl(e => {
        e.imageTint = tintColor.value;
        if ((e.imageTintOpacity ?? 0) === 0) e.imageTintOpacity = 0.25;
      }, `${elem.id}.tint`));
      const tintOpPct = Math.round((elem.imageTintOpacity ?? 0) * 100);
      const tintOpInp = numInput(tintOpPct, v => mutateEl(e => {
        if (!e.imageTint) e.imageTint = tintColor.value;
        e.imageTintOpacity = Math.max(0, Math.min(1, v / 100));
      }, `${elem.id}.tintop`), { min: 0, max: 100, step: 5 });
      const tintGrid = el('div', 'eis-grid-2 mt-2');
      tintGrid.append(fieldWrap('Tint Color', tintColor), fieldWrap('Tint (%)', tintOpInp));
      imgSec.append(tintGrid, btn('Clear Tint', () => {
        mutateEl(e => { delete e.imageTint; e.imageTintOpacity = 0; });
        this.render();
      }, { className: 'eis-btn-xs mt-1' }));

      // Overlay text on top of image
      const ovColor = el('input', 'eis-color-block');
      ovColor.type = 'color';
      ovColor.value = elem.overlayTextColor && elem.overlayTextColor.startsWith('#') ? elem.overlayTextColor : '#ffffff';
      ovColor.addEventListener('input', () => mutateEl(e => { e.overlayTextColor = ovColor.value; }, `${elem.id}.ovc`));
      const ovGrid = el('div', 'eis-grid-2 mt-1');
      ovGrid.append(
        fieldWrap('Text Position', selectInput<'top' | 'center' | 'bottom'>(
          elem.overlayTextPosition ?? 'center',
          [
            { value: 'top', label: 'Top' },
            { value: 'center', label: 'Center' },
            { value: 'bottom', label: 'Bottom' },
          ],
          v => mutateEl(e => { e.overlayTextPosition = v; }),
        )),
        fieldWrap('Text Color', ovColor),
        fieldWrap('Text Size (pt)', numInput(elem.overlayTextSizePt ?? 10, v => mutateEl(e => { e.overlayTextSizePt = Math.max(5, Math.min(64, v)); }, `${elem.id}.ovs`), { min: 5, max: 64, step: 0.5 })),
        fieldWrap('Weight', selectInput(String(elem.overlayTextWeight ?? 700), [
          { value: '400', label: 'Regular (400)' },
          { value: '500', label: 'Medium (500)' },
          { value: '600', label: 'Semibold (600)' },
          { value: '700', label: 'Bold (700)' },
          { value: '800', label: 'Extrabold (800)' },
        ], v => mutateEl(e => { e.overlayTextWeight = Number(v); }))),
      );
      imgSec.append(
        el('div', 'eis-field-label mt-2', 'Text On Top of Image'),
        fieldWrap('Overlay Text', textInput(elem.overlayText ?? '', v => mutateEl(e => { e.overlayText = v; }, `${elem.id}.ovt`), 'Optional text over image')),
        ovGrid,
      );

      this.body.append(imgSec);
    }
    if (elem.kind === 'qr') {
      const s = el('div', 'eis-section-block mt-2');
      const curPayload = elem.qrPayloadOverride ?? 'https://example.com';
      const valNote = el('div', 'eis-muted mt-1');
      const checkPayload = (val: string) => {
        const clean = val.trim();
        if (!clean) valNote.textContent = 'Enter a URL or payment payload (default: https://example.com).';
        else if (/^https?:\/\//i.test(clean) || /^mailto:|^upi:|^tel:/i.test(clean) || clean.length >= 6) valNote.textContent = 'Valid QR payload — preview updates live.';
        else valNote.textContent = 'Short payload; URLs like https://... are recommended.';
      };
      checkPayload(curPayload);
      s.append(
        fieldWrap('QR Override Payload', textInput(curPayload, v => {
          mutateEl(e => { e.qrPayloadOverride = v; }, `${elem.id}.qr`);
          checkPayload(v);
        }, 'https://example.com')),
        valNote,
        fieldWrap('Caption', textInput(elem.labelText ?? 'Scan to Pay', v => mutateEl(e => { e.labelText = v; }, `${elem.id}.ql`))),
      );
      this.body.append(s);
    }
    if (elem.kind === 'table') {
      this.renderTableInspector();
    }

    // Appearance (Fill, Stroke, Radius, Opacity, Padding, Shadow)
    if (elem.kind !== 'table') {
      const app = el('div', 'eis-section-block mt-2');
      app.append(el('div', 'eis-field-label', 'Appearance'));
      const fillInp = el('input', 'eis-color-block');
      fillInp.type = 'color';
      fillInp.value = elem.style.fill && elem.style.fill.startsWith('#') ? elem.style.fill : '#f8fafc';
      fillInp.addEventListener('input', () => mutateEl(e => { e.style.fill = fillInp.value; }, `${elem.id}.fill`));

      const strokeInp = el('input', 'eis-color-block');
      strokeInp.type = 'color';
      strokeInp.value = elem.style.stroke && elem.style.stroke.startsWith('#') ? elem.style.stroke : '#cbd5e1';
      strokeInp.addEventListener('input', () => mutateEl(e => {
        e.style.stroke = strokeInp.value;
        if (e.style.strokeWidthMm === 0) e.style.strokeWidthMm = 0.35;
      }, `${elem.id}.stk`));

      const ag = el('div', 'eis-grid-2');
      ag.append(
        fieldWrap('Fill', fillInp),
        fieldWrap('Stroke', strokeInp),
        fieldWrap('Stroke (mm)', numInput(elem.style.strokeWidthMm, v => mutateEl(e => { e.style.strokeWidthMm = Math.max(0, Math.min(8, v)); }, `${elem.id}.sw`), { min: 0, max: 8, step: 0.1 })),
        fieldWrap('Radius (mm)', numInput(elem.style.radiusMm, v => mutateEl(e => { e.style.radiusMm = Math.max(0, Math.min(30, v)); }, `${elem.id}.rad`), { min: 0, max: 30, step: 0.5 })),
        fieldWrap('Padding (mm)', numInput(elem.style.paddingMm, v => mutateEl(e => { e.style.paddingMm = Math.max(0, Math.min(16, v)); }, `${elem.id}.pad`), { min: 0, max: 16, step: 0.5 })),
        fieldWrap('Opacity (%)', numInput(Math.round(elem.style.opacity * 100), v => mutateEl(e => { e.style.opacity = Math.max(0.05, Math.min(1, v / 100)); }, `${elem.id}.op`), { min: 5, max: 100, step: 5 })),
      );
      const clearRow = el('div', 'eis-inline-row mb-1');
      clearRow.append(
        btn('Clear Fill', () => mutateEl(e => { e.style.fill = 'transparent'; }), { className: 'eis-btn-xs' }),
        btn('Clear Stroke', () => mutateEl(e => { e.style.stroke = 'transparent'; e.style.strokeWidthMm = 0; }), { className: 'eis-btn-xs' }),
      );
      const shChk = el('input'); shChk.type = 'checkbox'; shChk.checked = elem.style.shadow.enabled;
      shChk.addEventListener('change', () => mutateEl(e => { e.style.shadow.enabled = shChk.checked; }));
      const shLbl = el('label', 'eis-check-row'); shLbl.append(shChk, el('span', '', 'Subtle drop shadow'));
      app.append(ag, clearRow, shLbl);
      this.body.append(app);
    }

    // Typography → Font Drawer
    if (['text', 'heading', 'section', 'totals', 'info-box', 'badge', 'watermark', 'signature', 'logo'].includes(elem.kind)) {
      const ty = el('div', 'eis-section-block mt-2');
      ty.append(el('div', 'eis-field-label', 'Typography'));
      const curFam = fontManager.extractPrimaryFamily(elem.style.text.fontFamily);
      const drawerToggle = el('button', 'font-drawer-trigger' + (this.fontDrawerOpen ? ' open' : ''));
      drawerToggle.type = 'button';
      const famPreview = el('span', '', curFam || 'System Sans');
      famPreview.style.fontFamily = elem.style.text.fontFamily;
      drawerToggle.append(famPreview, el('span', 'eis-muted', this.fontDrawerOpen ? 'Close' : 'Font Drawer'));
      drawerToggle.addEventListener('click', () => {
        this.fontDrawerOpen = !this.fontDrawerOpen;
        this.render();
      });
      ty.append(drawerToggle);

      if (this.fontDrawerOpen) {
        const fd = el('div', 'font-drawer-panel');
        const srch = textInput(this.fontSearch, v => { this.fontSearch = v; renderFontItems(); }, 'Search fonts...');
        const catSel = selectInput<string>(
          this.fontCategory,
          [
            { value: 'All', label: 'All Library Fonts' },
            { value: 'Recent', label: 'Recently Used' },
            ...FONT_CATEGORIES.map(c => ({ value: c, label: c })),
          ],
          v => { this.fontCategory = v as FontCategory | 'All' | 'Recent'; renderFontItems(); },
        );
        const listWrap = el('div', 'font-drawer-list');
        const renderFontItems = () => {
          listWrap.replaceChildren();
          const allFonts = fontManager.getAllSelectableFonts();
          const recent = fontManager.getRecent();
          const q = this.fontSearch.trim().toLowerCase();
          const filtered = allFonts.filter(f => {
            if (this.fontCategory === 'Recent' && !recent.includes(f.family)) return false;
            if (this.fontCategory !== 'All' && this.fontCategory !== 'Recent' && f.category !== this.fontCategory) return false;
            if (q && !(`${f.family} ${f.category}`).toLowerCase().includes(q)) return false;
            return true;
          });
          filtered.slice(0, 45).forEach(f => {
            fontManager.ensureFontLoaded(f.family);
            const item = el('button', 'font-drawer-item' + (curFam.toLowerCase() === f.family.toLowerCase() ? ' active' : ''));
            item.type = 'button';
            const nm = el('span', '', f.family);
            nm.style.fontFamily = f.cssFontFamily;
            item.append(nm, el('small', 'eis-muted', f.isUploaded ? 'Library' : f.category.split(' ')[0]!));
            item.addEventListener('click', () => {
              fontManager.ensureFontLoaded(f.family);
              fontManager.markRecent(f.family);
              mutateEl(e => { e.style.text.fontFamily = f.cssFontFamily; });
              this.fontDrawerOpen = false;
              this.render();
            });
            listWrap.append(item);
          });
          if (filtered.length === 0) listWrap.append(el('div', 'eis-muted p-2', 'No matching fonts.'));
        };
        renderFontItems();
        fd.append(
          srch,
          el('div', 'mt-1'),
          catSel,
          listWrap,
          btn('Test in Font Studio', () => this.onOpenFontStudio(curFam || 'Inter'), { className: 'eis-btn-xs mt-1' }),
        );
        ty.append(fd);
      }

      const tColor = el('input', 'eis-color-block');
      tColor.type = 'color';
      tColor.value = elem.style.text.color && elem.style.text.color.startsWith('#') ? elem.style.text.color : '#0f172a';
      tColor.addEventListener('input', () => mutateEl(e => { e.style.text.color = tColor.value; }, `${elem.id}.tc`));

      const tg = el('div', 'eis-grid-2 mt-1');
      tg.append(
        fieldWrap('Color', tColor),
        fieldWrap('Size (pt)', numInput(elem.style.text.fontSizePt, v => mutateEl(e => { e.style.text.fontSizePt = Math.max(5, Math.min(72, v)); }, `${elem.id}.fs`), { min: 5, max: 72, step: 0.5 })),
        fieldWrap('Weight', selectInput(String(elem.style.text.fontWeight), [
          { value: '400', label: 'Regular (400)' },
          { value: '500', label: 'Medium (500)' },
          { value: '600', label: 'Semibold (600)' },
          { value: '700', label: 'Bold (700)' },
          { value: '800', label: 'Extrabold (800)' },
        ], v => mutateEl(e => { e.style.text.fontWeight = Number(v); }))),
        fieldWrap('Align', selectInput(elem.style.text.align, [
          { value: 'left', label: 'Left' },
          { value: 'center', label: 'Center' },
          { value: 'right', label: 'Right' },
        ], v => mutateEl(e => { e.style.text.align = v; }))),
        fieldWrap('Line Height', numInput(elem.style.text.lineHeight, v => mutateEl(e => { e.style.text.lineHeight = Math.max(0.9, Math.min(2.5, v)); }, `${elem.id}.lh`), { min: 0.9, max: 2.5, step: 0.05 })),
        fieldWrap('Letter Gap', numInput(elem.style.text.letterSpacing, v => mutateEl(e => { e.style.text.letterSpacing = Math.max(-1, Math.min(10, v)); }, `${elem.id}.ls`), { min: -1, max: 10, step: 0.1 })),
      );
      const tFlags = el('div', 'eis-inline-row mt-1');
      const mkFlag = (lbl: string, active: boolean, onToggle: () => void) =>
        btn(lbl, () => { onToggle(); this.render(); }, { className: 'eis-btn-xs' + (active ? ' active' : '') });
      tFlags.append(
        mkFlag('Italic', elem.style.text.italic, () => mutateEl(e => { e.style.text.italic = !e.style.text.italic; })),
        mkFlag('Underline', elem.style.text.underline, () => mutateEl(e => { e.style.text.underline = !e.style.text.underline; })),
        mkFlag('UPPER', elem.style.text.uppercase, () => mutateEl(e => { e.style.text.uppercase = !e.style.text.uppercase; })),
      );
      ty.append(tg, tFlags);
      this.body.append(ty);
    }
  }

  private renderTableInspector(): void {
    const tbl = this.store.state.table;
    const st = tbl.style;
    const cp = (lbl: string, val: string, fn: (c: string) => void) => {
      const i = el('input', 'eis-color-block');
      i.type = 'color';
      i.value = val && val.startsWith('#') ? val : '#0f172a';
      i.addEventListener('input', () => fn(i.value));
      return fieldWrap(lbl, i);
    };

    // 1. Design & Spacing
    const tSec = el('div', 'eis-section-block mt-2');
    tSec.append(el('div', 'eis-field-label', 'Table Design & Spacing'));
    const tg = el('div', 'eis-grid-2');
    tg.append(
      cp('Header Bg', st.headerBg, c => this.store.mutate(w => { w.table.style.headerBg = c; }, { scope: 'visual', coalesceKey: 'tbl.hb' })),
      cp('Header Text', st.headerText, c => this.store.mutate(w => { w.table.style.headerText = c; }, { scope: 'visual', coalesceKey: 'tbl.ht' })),
      cp('Body Text', st.textColor, c => this.store.mutate(w => { w.table.style.textColor = c; }, { scope: 'visual', coalesceKey: 'tbl.tc' })),
      cp('Border Color', st.borderColor, c => this.store.mutate(w => { w.table.style.borderColor = c; }, { scope: 'visual', coalesceKey: 'tbl.bc' })),
      fieldWrap('Borders', selectInput(st.borderStyle, [
        { value: 'horizontal', label: 'Horizontal' },
        { value: 'grid', label: 'Full Grid' },
        { value: 'outer', label: 'Outer Box' },
        { value: 'none', label: 'Minimal None' },
      ], v => this.store.mutate(w => { w.table.style.borderStyle = v; }, { scope: 'visual' }))),
      fieldWrap('Border (mm)', numInput(st.borderWidthMm, v => this.store.mutate(w => { w.table.style.borderWidthMm = Math.max(0.1, Math.min(2, v)); }, { scope: 'visual', coalesceKey: 'tbl.bw' }), { min: 0.1, max: 2, step: 0.05 })),
      fieldWrap('Horiz Pad (mm)', numInput(st.cellPaddingXMm ?? st.cellPaddingMm, v => this.store.mutate(w => { w.table.style.cellPaddingXMm = Math.max(0.5, Math.min(10, v)); }, { scope: 'document', coalesceKey: 'tbl.px' }), { min: 0.5, max: 10, step: 0.2 })),
      fieldWrap('Vert Pad (mm)', numInput(st.cellPaddingYMm ?? st.cellPaddingMm, v => this.store.mutate(w => { w.table.style.cellPaddingYMm = Math.max(0.3, Math.min(10, v)); }, { scope: 'document', coalesceKey: 'tbl.py' }), { min: 0.3, max: 10, step: 0.2 })),
      fieldWrap('Row Height (mm)', numInput(st.rowHeightMm, v => this.store.mutate(w => { w.table.style.rowHeightMm = Math.max(4, Math.min(32, v)); }, { scope: 'document', coalesceKey: 'tbl.rh' }), { min: 4, max: 32, step: 0.4 })),
      fieldWrap('Row Gap (mm)', numInput(st.rowGapMm ?? 0, v => this.store.mutate(w => { w.table.style.rowGapMm = Math.max(0, Math.min(12, v)); }, { scope: 'document', coalesceKey: 'tbl.rg' }), { min: 0, max: 12, step: 0.2 })),
      fieldWrap('Body Size (pt)', numInput(st.fontSizePt, v => this.store.mutate(w => { w.table.style.fontSizePt = Math.max(5.5, Math.min(18, v)); }, { scope: 'document', coalesceKey: 'tbl.fs' }), { min: 5.5, max: 18, step: 0.5 })),
      fieldWrap('Header Size (pt)', numInput(st.headerFontSizePt, v => this.store.mutate(w => { w.table.style.headerFontSizePt = Math.max(5.5, Math.min(18, v)); }, { scope: 'document', coalesceKey: 'tbl.hfs' }), { min: 5.5, max: 18, step: 0.5 })),
      fieldWrap('Body Weight', selectInput(String(st.bodyFontWeight ?? 400), [
        { value: '400', label: 'Regular (400)' },
        { value: '500', label: 'Medium (500)' },
        { value: '600', label: 'Semibold (600)' },
        { value: '700', label: 'Bold (700)' },
      ], v => this.store.mutate(w => { w.table.style.bodyFontWeight = Number(v); }, { scope: 'visual' }))),
      fieldWrap('Header Weight', selectInput(String(st.headerFontWeight ?? 700), [
        { value: '500', label: 'Medium (500)' },
        { value: '600', label: 'Semibold (600)' },
        { value: '700', label: 'Bold (700)' },
        { value: '800', label: 'Extrabold (800)' },
      ], v => this.store.mutate(w => { w.table.style.headerFontWeight = Number(v); }, { scope: 'visual' }))),
      fieldWrap('Header Radius (mm)', numInput(st.headerRadiusMm ?? 0, v => this.store.mutate(w => { w.table.style.headerRadiusMm = Math.max(0, Math.min(10, v)); }, { scope: 'visual', coalesceKey: 'tbl.hr' }), { min: 0, max: 10, step: 0.2 })),
      fieldWrap('Table Radius (mm)', numInput(st.tableRadiusMm ?? 0, v => this.store.mutate(w => { w.table.style.tableRadiusMm = Math.max(0, Math.min(10, v)); }, { scope: 'visual', coalesceKey: 'tbl.tr' }), { min: 0, max: 10, step: 0.2 })),
    );

    // Explicit Horizontal & Vertical Row/Column Lines controls
    const lineSec = el('div', 'eis-section-block mt-2');
    lineSec.append(el('div', 'eis-field-label', 'Row & Column Dividers'));

    const showH = st.showHorizontalLines ?? (st.borderStyle === 'horizontal' || st.borderStyle === 'grid');
    const hChk = el('input'); hChk.type = 'checkbox'; hChk.checked = showH;
    hChk.addEventListener('change', () => this.store.mutate(w => { w.table.style.showHorizontalLines = hChk.checked; }, { scope: 'visual' }));
    const hLbl = el('label', 'eis-check-row'); hLbl.append(hChk, el('span', '', 'Horizontal row lines (default)'));

    const hGrid = el('div', 'eis-grid-2');
    hGrid.append(
      fieldWrap('Row Thickness (mm)', numInput(st.horizontalLineWidthMm ?? st.borderWidthMm, v => this.store.mutate(w => { w.table.style.horizontalLineWidthMm = Math.max(0.1, Math.min(2.5, v)); }, { scope: 'visual', coalesceKey: 'tbl.hw' }), { min: 0.1, max: 2.5, step: 0.05 })),
      cp('Row Color', st.horizontalLineColor || st.borderColor, c => this.store.mutate(w => { w.table.style.horizontalLineColor = c; }, { scope: 'visual', coalesceKey: 'tbl.hc' })),
    );

    const showV = st.showVerticalLines ?? (st.borderStyle === 'grid');
    const vChk = el('input'); vChk.type = 'checkbox'; vChk.checked = showV;
    vChk.addEventListener('change', () => this.store.mutate(w => { w.table.style.showVerticalLines = vChk.checked; }, { scope: 'visual' }));
    const vLbl = el('label', 'eis-check-row mt-1'); vLbl.append(vChk, el('span', '', 'Vertical column lines (optional)'));

    const vGrid = el('div', 'eis-grid-2');
    vGrid.append(
      fieldWrap('Col Thickness (mm)', numInput(st.verticalLineWidthMm ?? st.borderWidthMm, v => this.store.mutate(w => { w.table.style.verticalLineWidthMm = Math.max(0.1, Math.min(2.5, v)); }, { scope: 'visual', coalesceKey: 'tbl.vw' }), { min: 0.1, max: 2.5, step: 0.05 })),
      cp('Col Color', st.verticalLineColor || st.borderColor, c => this.store.mutate(w => { w.table.style.verticalLineColor = c; }, { scope: 'visual', coalesceKey: 'tbl.vc' })),
    );
    lineSec.append(hLbl, hGrid, vLbl, vGrid);

    const hdrUpperChk = el('input'); hdrUpperChk.type = 'checkbox'; hdrUpperChk.checked = st.headerUppercase;
    hdrUpperChk.addEventListener('change', () => this.store.mutate(w => { w.table.style.headerUppercase = hdrUpperChk.checked; }, { scope: 'visual' }));
    const hdrUpperLbl = el('label', 'eis-check-row'); hdrUpperLbl.append(hdrUpperChk, el('span', '', 'Uppercase header labels'));

    const altChk = el('input'); altChk.type = 'checkbox'; altChk.checked = st.useAltRows;
    altChk.addEventListener('change', () => this.store.mutate(w => { w.table.style.useAltRows = altChk.checked; }, { scope: 'visual' }));
    const altRowWrap = el('div', 'eis-spread');
    const altLbl = el('label', 'eis-check-row'); altLbl.append(altChk, el('span', '', 'Alternating row striping'));
    const altColorInp = el('input', 'eis-color-block');
    altColorInp.type = 'color';
    altColorInp.title = 'Alternating row stripe color';
    altColorInp.style.width = '34px';
    altColorInp.style.height = '22px';
    altColorInp.value = st.altRowBg && st.altRowBg.startsWith('#') ? st.altRowBg : '#f8fafc';
    altColorInp.addEventListener('input', () => {
      this.store.mutate(w => {
        w.table.style.useAltRows = true;
        w.table.style.altRowBg = altColorInp.value;
      }, { scope: 'visual', coalesceKey: 'tbl.altBg' });
    });
    altRowWrap.append(altLbl, altColorInp);

    const repChk = el('input'); repChk.type = 'checkbox'; repChk.checked = st.repeatHeader;
    repChk.addEventListener('change', () => this.store.mutate(w => { w.table.style.repeatHeader = repChk.checked; }, { scope: 'document' }));
    const repLbl = el('label', 'eis-check-row'); repLbl.append(repChk, el('span', '', 'Repeat header across pages'));

    tSec.append(tg, lineSec, hdrUpperLbl, altRowWrap, repLbl);
    this.body.append(tSec);

    // 2. Column Sizing & Reorder
    const colSec = el('div', 'eis-section-block mt-2');
    colSec.append(el('div', 'eis-field-label', 'Columns — Width & Order'));
    const cols = tbl.columns;
    cols.forEach((col, i) => {
      const row = el('div', 'tbl-col-row' + (this.selectedTableColId === col.id ? ' active' : ''));
      const visChk = el('input');
      visChk.type = 'checkbox';
      visChk.checked = col.visible;
      visChk.title = 'Toggle column visibility';
      visChk.addEventListener('change', () => {
        this.store.mutate(w => { w.table.columns[i]!.visible = visChk.checked; }, { scope: 'document' });
        this.render();
      });

      const lblInp = textInput(col.label, v => {
        this.store.mutate(w => { w.table.columns[i]!.label = v; }, { scope: 'visual', coalesceKey: `tc.lbl.${col.id}` });
      }, col.key);
      lblInp.title = `Column label (${col.key})`;

      const wInp = numInput(col.widthRatio, v => {
        this.store.mutate(w => { w.table.columns[i]!.widthRatio = Math.max(0.3, Math.min(12, v)); }, { scope: 'document', coalesceKey: `tc.wr.${col.id}` });
      }, { min: 0.3, max: 12, step: 0.1 });
      wInp.title = 'Relative width ratio';

      const upBtn = btn('', () => {
        if (i === 0) return;
        this.store.mutate(w => {
          const arr = w.table.columns;
          [arr[i - 1], arr[i]] = [arr[i]!, arr[i - 1]!];
        }, { scope: 'document' });
        this.render();
      }, { icon: ArrowUp, className: 'eis-icon-btn', title: 'Move column left / up', size: 11 });
      upBtn.disabled = i === 0;

      const dnBtn = btn('', () => {
        if (i >= cols.length - 1) return;
        this.store.mutate(w => {
          const arr = w.table.columns;
          [arr[i + 1], arr[i]] = [arr[i]!, arr[i + 1]!];
        }, { scope: 'document' });
        this.render();
      }, { icon: ArrowDown, className: 'eis-icon-btn', title: 'Move column right / down', size: 11 });
      dnBtn.disabled = i === cols.length - 1;

      row.append(visChk, lblInp, wInp, upBtn, dnBtn);
      row.addEventListener('click', ev => {
        if (ev.target === visChk || ev.target === lblInp || ev.target === wInp) return;
        this.selectedTableColId = col.id;
        this.render();
      });
      colSec.append(row);
    });
    this.body.append(colSec);

    // 3. Per-Column Text Style & Size
    const activeCol = cols.find(c => c.id === this.selectedTableColId) ?? cols.find(c => c.key === 'description') ?? cols[0];
    if (!activeCol) return;
    this.selectedTableColId = activeCol.id;

    const styleSec = el('div', 'eis-section-block mt-2');
    styleSec.append(el('div', 'eis-field-label', 'Column Text Style & Size'));
    styleSec.append(
      fieldWrap('Target Column', selectInput(
        activeCol.id,
        cols.map(c => ({ value: c.id, label: `${c.label || c.key}${c.visible ? '' : ' (hidden)'}` })),
        v => { this.selectedTableColId = v; this.render(); },
      )),
    );

    const mutateCol = (fn: (c: TableColumnDef) => void, key?: string, scope: 'visual' | 'document' = 'visual') => {
      this.store.mutate(w => {
        const target = w.table.columns.find(c => c.id === activeCol.id);
        if (target) fn(target);
      }, { scope, coalesceKey: key });
    };

    const colFam = activeCol.fontFamily ? fontManager.extractPrimaryFamily(activeCol.fontFamily) : '';
    const colFontLabel = el('div', 'eis-field-label', 'Font Family');
    const colDrawerToggle = el('button', 'font-drawer-trigger' + (this.fontDrawerOpen ? ' open' : ''));
    colDrawerToggle.type = 'button';
    const colFamPrev = el('span', '', colFam || 'Table Default');
    if (activeCol.fontFamily) colFamPrev.style.fontFamily = activeCol.fontFamily;
    colDrawerToggle.append(colFamPrev, el('span', 'eis-muted', this.fontDrawerOpen ? 'Close' : 'Font Drawer'));
    colDrawerToggle.addEventListener('click', () => {
      this.fontDrawerOpen = !this.fontDrawerOpen;
      this.render();
    });
    styleSec.append(colFontLabel, colDrawerToggle);

    if (this.fontDrawerOpen) {
      const fd = el('div', 'font-drawer-panel mt-1');
      const srch = textInput(this.fontSearch, v => { this.fontSearch = v; renderColFonts(); }, 'Search fonts...');
      const catSel = selectInput<string>(
        this.fontCategory,
        [
          { value: 'All', label: 'All Library Fonts' },
          { value: 'Recent', label: 'Recently Used' },
          ...FONT_CATEGORIES.map(c => ({ value: c, label: c })),
        ],
        v => { this.fontCategory = v as FontCategory | 'All' | 'Recent'; renderColFonts(); },
      );
      const listWrap = el('div', 'font-drawer-list');
      const renderColFonts = () => {
        listWrap.replaceChildren();
        const defaultOpt = el('button', 'font-drawer-item' + (!activeCol.fontFamily ? ' active' : ''));
        defaultOpt.type = 'button';
        defaultOpt.append(el('span', '', 'Table Default'), el('small', 'eis-muted', 'Reset'));
        defaultOpt.addEventListener('click', () => {
          mutateCol(c => { c.fontFamily = undefined; }, `tc.ff.${activeCol.id}`, 'document');
          this.fontDrawerOpen = false;
          this.render();
        });
        listWrap.append(defaultOpt);

        const allFonts = fontManager.getAllSelectableFonts();
        const recent = fontManager.getRecent();
        const q = this.fontSearch.trim().toLowerCase();
        const filtered = allFonts.filter(f => {
          if (this.fontCategory === 'Recent' && !recent.includes(f.family)) return false;
          if (this.fontCategory !== 'All' && this.fontCategory !== 'Recent' && f.category !== this.fontCategory) return false;
          if (q && !(`${f.family} ${f.category}`).toLowerCase().includes(q)) return false;
          return true;
        });
        filtered.slice(0, 50).forEach(f => {
          fontManager.ensureFontLoaded(f.family);
          const item = el('button', 'font-drawer-item' + (colFam.toLowerCase() === f.family.toLowerCase() ? ' active' : ''));
          item.type = 'button';
          const nm = el('span', '', f.family);
          nm.style.fontFamily = f.cssFontFamily;
          item.append(nm, el('small', 'eis-muted', f.isUploaded ? 'Library' : f.category.split(' ')[0]!));
          item.addEventListener('click', () => {
            fontManager.ensureFontLoaded(f.family);
            fontManager.markRecent(f.family);
            mutateCol(c => { c.fontFamily = f.cssFontFamily; }, `tc.ff.${activeCol.id}`, 'document');
            this.fontDrawerOpen = false;
            this.render();
          });
          listWrap.append(item);
        });
      };
      renderColFonts();
      fd.append(
        srch,
        el('div', 'mt-1'),
        catSel,
        listWrap,
        btn('Test in Font Studio', () => this.onOpenFontStudio(colFam || 'Inter'), { className: 'eis-btn-xs mt-1' }),
      );
      styleSec.append(fd);
    }

    const cg = el('div', 'eis-grid-2 mt-1');
    const cColorInp = el('input', 'eis-color-block');
    cColorInp.type = 'color';
    cColorInp.value = activeCol.textColor && activeCol.textColor.startsWith('#') ? activeCol.textColor : (st.textColor && st.textColor.startsWith('#') ? st.textColor : '#0f172a');
    cColorInp.addEventListener('input', () => mutateCol(c => { c.textColor = cColorInp.value; }, `tc.cl.${activeCol.id}`));

    cg.append(
      fieldWrap('Text Size (pt)', numInput(activeCol.fontSizePt ?? st.fontSizePt, v => mutateCol(c => { c.fontSizePt = Math.max(5, Math.min(24, v)); }, `tc.fs.${activeCol.id}`, 'document'), { min: 5, max: 24, step: 0.5 })),
      fieldWrap('Header Size (pt)', numInput(activeCol.headerFontSizePt ?? st.headerFontSizePt, v => mutateCol(c => { c.headerFontSizePt = Math.max(5, Math.min(22, v)); }, `tc.hfs.${activeCol.id}`, 'document'), { min: 5, max: 22, step: 0.5 })),
      fieldWrap('Weight', selectInput(String(activeCol.fontWeight ?? ''), [
        { value: '', label: 'Default' },
        { value: '400', label: 'Regular (400)' },
        { value: '500', label: 'Medium (500)' },
        { value: '600', label: 'Semibold (600)' },
        { value: '700', label: 'Bold (700)' },
        { value: '800', label: 'Extrabold (800)' },
      ], v => mutateCol(c => { c.fontWeight = v ? Number(v) : undefined; }))),
      fieldWrap('Align', selectInput(activeCol.align, [
        { value: 'left', label: 'Left' },
        { value: 'center', label: 'Center' },
        { value: 'right', label: 'Right' },
      ], v => mutateCol(c => { c.align = v; }))),
      fieldWrap('Text Color', cColorInp),
    );
    styleSec.append(cg);

    const flags = el('div', 'eis-inline-row mt-1');
    const mkColFlag = (lbl: string, active: boolean, onToggle: () => void) =>
      btn(lbl, () => { onToggle(); this.render(); }, { className: 'eis-btn-xs' + (active ? ' active' : '') });
    flags.append(
      mkColFlag('Italic', Boolean(activeCol.italic), () => mutateCol(c => { c.italic = !c.italic; })),
      mkColFlag('UPPER', Boolean(activeCol.uppercase), () => mutateCol(c => { c.uppercase = !c.uppercase; })),
      mkColFlag('Wrap', activeCol.wrap, () => mutateCol(c => { c.wrap = !c.wrap; }, undefined, 'document')),
    );
    styleSec.append(
      flags,
      btn('Reset Column Style', () => {
        mutateCol(c => {
          delete c.fontSizePt;
          delete c.fontWeight;
          delete c.fontFamily;
          delete c.italic;
          delete c.uppercase;
          delete c.textColor;
          delete c.headerFontSizePt;
          delete c.headerColor;
        }, undefined, 'document');
        this.render();
      }, { className: 'eis-btn-xs mt-2' }),
    );
    this.body.append(styleSec);
  }
}
