import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BadgeCheck,
  Bookmark,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Columns3,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  FilePlus2,
  FileText,
  FolderKanban,
  Heading,
  Hexagon,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  ListChecks,
  Minus,
  MoreVertical,
  Package,
  Palette,
  Pencil,
  PenTool,
  Plus,
  QrCode,
  RotateCcw,
  Save,
  Shapes,
  Sparkles,
  Square,
  Stamp,
  Star,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide';
import type { StudioStore } from '../state/studioStore.ts';
import type { CanvasElement, VectorIconName } from '../types/canvas.ts';
import type { CurrencyCode, LineItem, RoundingMode, SectionId, TableColumnKey } from '../types/invoice.ts';
import type { BrandProfile, SavedTablePreset, TemplateCategory, TemplateDocument } from '../types/template.ts';
import { BUILT_IN_TEMPLATES, TEMPLATE_CATEGORIES, getBuiltInTemplate } from '../templates/catalog.ts';
import {
  BRAND_PALETTES,
  COLUMN_LAYOUT_PRESETS,
  FONT_PAIRINGS,
  LEGAL_CLAUSE_PRESETS,
  SECTION_PRESETS,
  STATUS_BADGE_PRESETS,
  createColumnDef,
  createDefaultStyle,
  createElement,
  createEmptyLineItem,
  paletteToBrand,
} from '../state/defaults.ts';
import { CURRENCIES, CURRENCY_CODES } from '../engine/calculations/billing.ts';
import { DOCUMENT_TYPES, type DocumentTypeId } from '../engine/document/documentTypes.ts';
import { INDUSTRY_SECTORS, getTemplateSectors, recommendTemplates, type IndustrySector } from '../engine/templates/recommender.ts';
import { VECTOR_ICON_NAMES, VECTOR_ICON_PATHS } from '../engine/canvas/vectorIcons.ts';
import { assetCache, readFileAsSafeAsset } from '../engine/storage/assetCache.ts';
import {
  deleteAsset,
  deleteBadgePreset,
  deleteBrandProfile,
  deleteTablePreset,
  deleteUserTemplate,
  downloadJson,
  listBadgePresets,
  listBrandProfiles,
  listTablePresets,
  listUserTemplates,
  saveAsset,
  saveBadgePreset,
  saveBrandProfile,
  saveTablePreset,
  saveUserTemplate,
  type SavedBadgePreset,
} from '../engine/storage/indexedDb.ts';
import { FontManagerView } from './FontManagerView.ts';
import { InvoiceManagerView } from './InvoiceManagerView.ts';
import { ItemManagerView } from './ItemManagerView.ts';
import { ProjectsView } from './ProjectsView.ts';
import { reflowLayoutToDocument, validateDocumentLayout } from '../engine/document/layoutReflow.ts';
import { renderThumbnailDataUrl } from '../engine/export/exportManager.ts';
import { addDaysISO, formatMoney, sanitizeFilename } from '../utils/formatters.ts';
import {
  BUILT_IN_ORDER_SHEET_TEMPLATES,
  ORDER_SHEET_CATEGORIES,
  ORDER_SHEET_SECTION_REGISTRY,
  createBlankOrderRows,
} from '../templates/orderSheetCatalog.ts';
import { createId } from '../utils/id.ts';
import { btn, el, fieldWrap, lucideIcon, numInput, selectInput, textArea, textInput } from './dom.ts';
import { attachSheetDrag } from './sheetDrag.ts';
import { openSignatureStudio } from './modals/SignatureModal.ts';
import { openCatalogModal } from './modals/CatalogModal.ts';
import { openApplyTemplateModal } from './modals/ApplyTemplateModal.ts';
import { openSavedPreferencesModal } from './modals/SavedPreferencesModal.ts';

export type SidebarTab = 'projects' | 'templates' | 'invoices' | 'item-manager' | 'elements' | 'sections' | 'data' | 'fonts' | 'uploads' | 'brand' | 'saved';

export class LeftSidebar {
  public root: HTMLElement;
  private rail = el('nav', 'eis-rail');
  private drawer = el('aside', 'eis-drawer');
  private activeTab: SidebarTab = 'templates';
  private dataSubTab: 'parties' | 'items' | 'columns' | 'billing' = 'items';
  private tplCategory: TemplateCategory | 'All' = 'All';
  private templateLibraryView: 'invoice' | 'order_sheet' = 'invoice';
  private orderSheetCategory: TemplateCategory | 'All' = 'All';
  private tplSector: IndustrySector | 'All' = 'All';
  private showRecommender = false;
  private tplSearch = '';
  private thumbCache = new Map<string, string>();
  private savedTemplates: TemplateDocument[] = [];
  private brandProfiles: BrandProfile[] = [];
  private tablePresets: SavedTablePreset[] = [];
  private customBadges: SavedBadgePreset[] = [];
  private badgeTheme: 'light' | 'dark' = 'light';
  private customBadgeLabel = '';
  private collapsedInvoiceGroups = new Set<string>();
  private saveTemplateName = '';
  private saveProfileName = '';
  private saveTablePresetName = '';
  private fontManagerView: FontManagerView;
  private invoiceManagerView: InvoiceManagerView;
  private itemManagerView: ItemManagerView;
  private projectsView: ProjectsView;

  constructor(
    parent: HTMLElement,
    private store: StudioStore,
    private notify: (msg: string) => void,
    private onFitCanvas: () => void,
    private getInsertPoint: (wMm: number, hMm: number) => { x: number; y: number },
    private onOpenBackgroundSettings?: (onDone?: () => void) => void,
    private onDrawerStateChange?: (open: boolean) => void,
    private onOpenExportModal?: () => void,
    private onProjectSwitched?: () => void,
  ) {
    this.root = el('div', 'eis-left-panel no-print');
    this.rail.setAttribute('aria-label', 'Studio tools');
    this.root.append(this.rail, this.drawer);
    parent.append(this.root);
    this.fontManagerView = new FontManagerView(
      this.notify,
      () => {
        if (this.activeTab === 'fonts') this.renderDrawer();
      },
      () => this.store.state.brand.bodyFont,
      (family, cssFontFamily) => {
        if (this.store.brandLocked) {
          this.notify('Brand is locked — unlock to change default font');
          return;
        }
        this.store.mutate(w => {
          w.brand.headingFont = cssFontFamily;
          w.brand.bodyFont = cssFontFamily;
          w.elements.forEach(e => {
            e.style.text.fontFamily = cssFontFamily;
          });
        }, { scope: 'document' });
        this.notify(`Default font set to "${family}" across invoice`);
      },
    );

    this.invoiceManagerView = new InvoiceManagerView(
      this.store,
      this.notify,
      rec => {
        if (rec.workspaceSnapshot) {
          this.store.state = structuredClone(rec.workspaceSnapshot);
          this.store.ensurePages();
          this.store.calculation = this.store.workerClient.calculateSync(this.store.state.invoice);
          this.store.replaceDocument(
            this.store.state.document,
            this.store.state.elements,
            this.store.state.table,
            this.store.state.brand,
          );
        } else {
          this.store.mutate(w => { w.invoice = structuredClone(rec.invoiceSnapshot); }, { scope: 'data', recalc: true });
        }
        this.onFitCanvas();
        this.notify(`Opened "${rec.invoiceNumber}" in editor`);
      },
      () => this.onOpenExportModal?.(),
    );

    this.itemManagerView = new ItemManagerView(
      this.store,
      this.notify,
      snapshot => {
        this.store.mutate(w => {
          const skuKey = (snapshot.sku || '').trim().toLowerCase();
          const descKey = (snapshot.description || '').trim().toLowerCase();
          const existing = w.invoice.items.find(li => {
            if (skuKey && (li.sku || '').trim().toLowerCase() === skuKey) return true;
            if (!skuKey && descKey && (li.description || '').trim().toLowerCase() === descKey) return true;
            return false;
          });
          if (existing) {
            existing.quantity = Number(((existing.quantity || 0) + (snapshot.quantity || 1)).toFixed(3));
          } else {
            w.invoice.items.push(snapshot);
          }
        }, { scope: 'data', recalc: true });
      },
    );

    this.projectsView = new ProjectsView(
      this.store,
      this.notify,
      () => this.onProjectSwitched?.(),
    );

    this.renderRail();
    this.renderDrawer();
    void this.refreshSavedTemplates();
  }

  public drawerOpen = true;

  isDrawerOpen(): boolean {
    return this.drawerOpen;
  }

  setDrawerOpen(open: boolean): void {
    this.drawerOpen = open;
    this.root.classList.toggle('drawer-closed', !open);
    this.drawer.hidden = !open;
    this.onDrawerStateChange?.(open);
  }

  openFontTesting(family: string): void {
    this.activeTab = 'fonts';
    this.setDrawerOpen(true);
    this.renderRail();
    this.fontManagerView.openTestingWith(family);
  }

  openDataSubTab(sub: 'parties' | 'items' | 'columns' | 'billing', focusTarget?: string): void {
    this.dataSubTab = sub;
    this.setTab('data', false);
    if (focusTarget) {
      requestAnimationFrame(() => {
        const target = this.drawer.querySelector<HTMLElement>(`[data-focus-target="${focusTarget}"]`);
        if (!target) return;
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.classList.remove('eis-focus-pulse');
        void target.offsetWidth;
        target.classList.add('eis-focus-pulse');
        setTimeout(() => target.classList.remove('eis-focus-pulse'), 1600);
        const inp = target.matches('input, textarea, select')
          ? target
          : target.querySelector<HTMLElement>('input, textarea, select');
        inp?.focus({ preventScroll: true });
      });
    }
  }

  setTab(tab: SidebarTab, toggleIfSame = false): void {
    if (toggleIfSame && this.activeTab === tab && this.drawerOpen) {
      this.setDrawerOpen(false);
      this.renderRail();
      return;
    }
    this.activeTab = tab;
    this.setDrawerOpen(true);
    this.renderRail();
    this.renderDrawer();
  }

  async refreshSavedTemplates(): Promise<void> {
    this.savedTemplates = await listUserTemplates();
    this.brandProfiles = await listBrandProfiles();
    this.tablePresets = await listTablePresets();
    this.customBadges = await listBadgePresets();
    if (this.activeTab === 'saved' || this.activeTab === 'brand' || this.activeTab === 'elements') this.renderDrawer();
  }

  refreshIfNeeded(scope: string): void {
    if (this.activeTab === 'sections' && scope === 'data') this.renderDrawer();
    if (this.activeTab === 'brand' && scope === 'document') this.renderDrawer();
    if (this.activeTab === 'data' && this.dataSubTab === 'items') {
      if (scope === 'calc') {
        this.refreshVirtualTotals();
      } else if (scope === 'data' || scope === 'document') {
        const active = document.activeElement as HTMLElement | null;
        const typingInsideDrawer = active && this.drawer.contains(active) && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT');
        if (!typingInsideDrawer) {
          this.renderData();
        } else {
          this.refreshVirtualTotals();
        }
      }
    }
  }

  private renderRail(): void {
    this.rail.replaceChildren();
    const tabs: [SidebarTab, string, typeof LayoutGrid][] = [
      ['projects', 'Projects', FolderKanban],
      ['templates', 'Templates', LayoutGrid],
      ['elements', 'Elements', Shapes],
      ['sections', 'Sections', ListChecks],
      ['data', 'Data', Database],
      ['item-manager', 'Items', Package],
      ['invoices', 'Invoices', FileText],
      ['fonts', 'Fonts', Type],
      ['uploads', 'Upload', Upload],
      ['brand', 'Brand', Palette],
      ['saved', 'Saved', Bookmark],
    ];
    tabs.forEach(([id, label, icon]) => {
      const b = el('button', 'eis-rail-btn' + (this.activeTab === id ? ' active' : ''));
      b.type = 'button';
      b.title = label;
      b.append(lucideIcon(icon, 18), el('span', '', label));
      b.addEventListener('click', () => this.setTab(id, true));
      this.rail.append(b);
    });
  }

  private lastRenderedTab: SidebarTab | null = null;
  private lastRenderedDataSubTab: typeof this.dataSubTab | null = null;

  renderDrawer(): void {
    const prevBody = this.drawer.querySelector<HTMLElement>('.eis-drawer-body');
    const keepScroll =
      this.lastRenderedTab === this.activeTab &&
        (this.activeTab !== 'data' || this.lastRenderedDataSubTab === this.dataSubTab) &&
        prevBody
        ? prevBody.scrollTop
        : 0;

    this.drawer.replaceChildren();
    if (this.activeTab === 'projects') {
      this.drawerHeader('Projects', 'Manage multiple invoice workspaces with shared items, assets & invoices.');
      this.projectsView.render(this.drawer);
    }
    else if (this.activeTab === 'templates') this.renderTemplates();
    else if (this.activeTab === 'invoices') {
      this.drawerHeader('Invoices', 'Search, filter, archive, reopen, and track exported invoices offline.');
      this.invoiceManagerView.render(this.drawer);
    }
    else if (this.activeTab === 'item-manager') {
      this.drawerHeader('Item Manager', 'Reusable products & services catalogue. Insert copies historical snapshots.');
      this.itemManagerView.render(this.drawer);
    }
    else if (this.activeTab === 'elements') this.renderElements();
    else if (this.activeTab === 'sections') this.renderSections();
    else if (this.activeTab === 'data') this.renderData();
    else if (this.activeTab === 'fonts') {
      this.drawerHeader('Font Manager', 'Browse 39 licensed fonts, upload & validate custom fonts, and test safely.');
      this.fontManagerView.render(this.drawer);
    }
    else if (this.activeTab === 'uploads') this.renderUploads();
    else if (this.activeTab === 'brand') this.renderBrand();
    else if (this.activeTab === 'saved') this.renderSaved();

    this.lastRenderedTab = this.activeTab;
    this.lastRenderedDataSubTab = this.dataSubTab;

    if (keepScroll > 0) {
      const nextBody = this.drawer.querySelector<HTMLElement>('.eis-drawer-body');
      if (nextBody) nextBody.scrollTop = keepScroll;
    }
  }

  private drawerHeader(title: string, subtitle: string): void {
    const prevBody = this.drawer.querySelector<HTMLElement>('.eis-drawer-body');
    const keepScroll =
      this.lastRenderedTab === this.activeTab &&
        (this.activeTab !== 'data' || this.lastRenderedDataSubTab === this.dataSubTab) &&
        prevBody
        ? prevBody.scrollTop
        : 0;
    this.drawer.replaceChildren();
    const h = el('div', 'eis-drawer-head');
    const grab = el('div', 'eis-sheet-grab');
    grab.title = 'Drag up/down to resize or close';
    const setDrawerDetent = (detent: 'peek' | 'half' | 'full') => {
      this.drawer.classList.remove('drawer-peek', 'drawer-half', 'drawer-full');
      this.drawer.classList.add(`drawer-${detent}`);
    };
    attachSheetDrag({
      handle: grab,
      sheet: this.drawer,
      onTap: () => {
        const next = this.drawer.classList.contains('drawer-full') ? 'half' : 'full';
        setDrawerDetent(next);
      },
      onClose: () => {
        this.drawer.classList.remove('drawer-peek', 'drawer-half', 'drawer-full');
        this.setDrawerOpen(false);
      },
      onDetent: setDrawerDetent,
    });
    const titleRow = el('div', 'eis-spread');
    titleRow.append(
      el('h3', '', title),
      btn('', () => this.setDrawerOpen(false), { icon: X, className: 'eis-icon-btn eis-drawer-close-btn', title: 'Collapse panel', size: 15 }),
    );
    h.append(grab, titleRow, el('p', 'eis-muted', subtitle));
    this.drawer.append(h);
    if (keepScroll > 0) {
      requestAnimationFrame(() => {
        const nextBody = this.drawer.querySelector<HTMLElement>('.eis-drawer-body');
        if (nextBody) nextBody.scrollTop = keepScroll;
      });
    }
  }

  private getThumbnail(tpl: TemplateDocument): string {
    const key = tpl.metadata.id;
    const hit = this.thumbCache.get(key);
    if (hit) return hit;
    const isOrder = 'templateKind' in tpl && (tpl as { templateKind?: string }).templateKind === 'order_sheet';
    const previewInvoice = isOrder
      ? {
          ...this.store.state.invoice,
          documentMode: 'order_sheet' as const,
          title: (tpl as { defaultTitle?: string }).defaultTitle ?? 'ORDER SHEET',
          orderSheetSettings: {
            calculationEnabled: false,
            autoFillCatalogueData: false,
            defaultQuantity: null,
            defaultPrice: null,
            blankFieldStrategy: 'blank' as const,
          },
          items: createBlankOrderRows((tpl as { blankRows?: number }).blankRows ?? 14),
        }
      : this.store.state.invoice;
    const url = renderThumbnailDataUrl(
      tpl.document,
      tpl.elements,
      previewInvoice,
      tpl.table,
      this.store.calculation,
      tpl.brand,
      isOrder && tpl.document.orientation === 'landscape' ? 240 : 190,
      isOrder && tpl.document.orientation === 'landscape' ? 170 : 220,
    );
    this.thumbCache.set(key, url);
    return url;
  }

  private buildLibraryViewSelector(): HTMLElement {
    const bar = el('div', 'eis-dual-mode-bar mb-2');
    bar.append(
      btn('Invoice', () => {
        if (this.templateLibraryView === 'invoice') return;
        this.templateLibraryView = 'invoice';
        this.renderTemplates();
      }, { className: 'eis-btn-xs' + (this.templateLibraryView === 'invoice' ? ' active' : '') }),
      btn('Order Sheet', () => {
        if (this.templateLibraryView === 'order_sheet') return;
        this.templateLibraryView = 'order_sheet';
        this.renderTemplates();
      }, { className: 'eis-btn-xs' + (this.templateLibraryView === 'order_sheet' ? ' active' : '') }),
    );
    return bar;
  }

  private renderTemplates(): void {
    const isOrderView = this.templateLibraryView === 'order_sheet';
    this.drawerHeader(
      isOrderView ? 'Order Sheet Templates' : 'Invoice Templates',
      isOrderView
        ? 'Independent blank write-in order sheets & ledger books — separate from invoices.'
        : 'Real vector-accurate designs from POS receipts to SWIFT international billing.',
    );
    const body = el('div', 'eis-drawer-body');
    body.append(this.buildLibraryViewSelector());

    if (isOrderView) {
      const search = textInput(this.tplSearch, v => {
        this.tplSearch = v;
        renderOrderGrid();
      }, 'Search order sheets...');
      body.append(search);

      const cats = el('div', 'eis-chip-row mt-2');
      const allCats: (TemplateCategory | 'All')[] = ['All', ...ORDER_SHEET_CATEGORIES];
      allCats.forEach(cat => {
        const label = cat === 'All' ? 'All' : cat.split(' ')[0]!;
        const c = btn(label, () => {
          this.orderSheetCategory = cat;
          this.renderTemplates();
        }, { className: 'eis-chip' + (this.orderSheetCategory === cat ? ' active' : '') });
        c.title = cat;
        cats.append(c);
      });
      body.append(cats);

      const grid = el('div', 'tpl-grid');
      const renderOrderGrid = () => {
        grid.replaceChildren();
        const q = this.tplSearch.trim().toLowerCase();
        const filtered = BUILT_IN_ORDER_SHEET_TEMPLATES.filter(t => {
          if (this.orderSheetCategory !== 'All' && t.metadata.category !== this.orderSheetCategory) return false;
          if (q && !(`${t.metadata.name} ${t.metadata.description} ${t.metadata.features.join(' ')}`).toLowerCase().includes(q)) return false;
          return true;
        });
        filtered.forEach(tpl => {
          const card = el('button', 'tpl-card' + (this.store.state.activeTemplateId === tpl.metadata.id ? ' active' : ''));
          card.type = 'button';
          const thumbWrap = el('div', 'tpl-thumb');
          const img = el('img');
          img.alt = tpl.metadata.name;
          img.loading = 'lazy';
          img.src = this.getThumbnail(tpl);
          const dimBadge = el('span', 'tpl-dim-badge eis-num', tpl.metadata.paperFormat);
          thumbWrap.append(img, dimBadge);

          const meta = el('div', 'tpl-meta');
          meta.append(el('strong', '', tpl.metadata.name), el('span', 'eis-muted', tpl.metadata.category));
          const tags = el('div', 'tpl-tags');
          tpl.metadata.features.slice(0, 2).forEach(f => tags.append(el('span', 'tpl-tag', f)));
          meta.append(tags);

          card.append(thumbWrap, meta);
          card.addEventListener('click', () => {
            openApplyTemplateModal(tpl, action => {
              const blankItems = createBlankOrderRows(tpl.blankRows);
              if (action === 'new-page') {
                this.store.addTemplateAsNewPage(tpl, true);
              } else {
                this.store.applyTemplate(tpl, true);
              }
              this.store.mutate(w => {
                w.invoice.documentMode = 'order_sheet';
                w.invoice.title = tpl.defaultTitle;
                w.invoice.orderSheetSettings = {
                  calculationEnabled: false,
                  autoFillCatalogueData: false,
                  defaultQuantity: null,
                  defaultPrice: null,
                  blankFieldStrategy: 'blank',
                };
                w.invoice.items = blankItems;
              }, { scope: 'document', recalc: true });
              this.onFitCanvas();
              this.notify(`Loaded Order Sheet "${tpl.metadata.name}" (${tpl.blankRows} blank rows)`);
              this.renderTemplates();
            });
          });
          grid.append(card);
        });
      };
      renderOrderGrid();
      body.append(grid);
      this.drawer.append(body);
      return;
    }

    const search = textInput(this.tplSearch, v => {
      this.tplSearch = v;
      renderGrid();
    }, 'Search templates...');
    body.append(search);

    // Smart Sector Filter + Recommender toggle
    const filterRow = el('div', 'eis-inline-row mt-2');
    const sectorSel = selectInput<string>(
      this.tplSector,
      [{ value: 'All', label: 'All Sectors (10)' }, ...INDUSTRY_SECTORS.map(s => ({ value: s, label: s }))],
      v => {
        this.tplSector = v as IndustrySector | 'All';
        renderGrid();
      },
    );
    sectorSel.style.flex = '1';
    const recBtn = btn('Suggest', () => {
      this.showRecommender = !this.showRecommender;
      this.renderTemplates();
    }, { icon: Sparkles, className: 'eis-btn-sm' + (this.showRecommender ? ' active' : '') });
    filterRow.append(sectorSel, recBtn);
    body.append(filterRow);

    if (this.showRecommender) {
      const recs = recommendTemplates(BUILT_IN_TEMPLATES, {
        sector: this.tplSector === 'All' ? '' : this.tplSector,
        documentType: this.store.state.invoice.documentType,
        itemCount: this.store.state.invoice.items.length,
        needsWire: Boolean(this.store.state.invoice.business.swiftBic || this.store.state.invoice.sections['swift-bic'].visible),
        needsQr: Boolean(this.store.state.invoice.business.paymentQr),
      }, 3);
      const rBox = el('div', 'eis-mini-card mt-2');
      rBox.append(el('div', 'eis-field-label', 'Smart Recommendations'));
      recs.forEach(rec => {
        const rr = el('button', 'col-preset-btn');
        rr.type = 'button';
        rr.append(
          el('strong', '', `${rec.template.metadata.name} (${rec.template.metadata.paperFormat})`),
          el('span', 'eis-muted', rec.reasons.slice(0, 2).join(' · ') || rec.template.metadata.category),
        );
        rr.addEventListener('click', () => {
          openApplyTemplateModal(rec.template, action => {
            if (action === 'new-page') {
              this.store.addTemplateAsNewPage(rec.template, true);
              this.onFitCanvas();
              this.notify(`Added "${rec.template.metadata.name}" as page ${this.store.ensurePages().length}`);
            } else {
              this.store.applyTemplate(rec.template, true);
              this.onFitCanvas();
              this.notify(`Applied recommended "${rec.template.metadata.name}"`);
            }
            this.renderTemplates();
          });
        });
        rBox.append(rr);
      });
      body.append(rBox);
    }

    const cats = el('div', 'eis-chip-row');
    const allCats: (TemplateCategory | 'All')[] = ['All', ...TEMPLATE_CATEGORIES];
    allCats.forEach(cat => {
      const label = cat === 'All' ? 'All' : cat.split(' ')[0]!;
      const c = btn(label, () => {
        this.tplCategory = cat;
        this.renderTemplates();
      }, { className: 'eis-chip' + (this.tplCategory === cat ? ' active' : '') });
      c.title = cat;
      cats.append(c);
    });
    body.append(cats);

    const grid = el('div', 'tpl-grid');
    const renderGrid = () => {
      grid.replaceChildren();
      const q = this.tplSearch.trim().toLowerCase();
      const filtered = BUILT_IN_TEMPLATES.filter(t => {
        if (this.tplCategory !== 'All' && t.metadata.category !== this.tplCategory) return false;
        if (this.tplSector !== 'All' && !getTemplateSectors(t.metadata.id).includes(this.tplSector)) return false;
        if (q && !(`${t.metadata.name} ${t.metadata.description} ${t.metadata.features.join(' ')} ${getTemplateSectors(t.metadata.id).join(' ')}`).toLowerCase().includes(q)) return false;
        return true;
      });
      filtered.forEach(tpl => {
        const card = el('button', 'tpl-card' + (this.store.state.activeTemplateId === tpl.metadata.id ? ' active' : ''));
        card.type = 'button';
        const thumbWrap = el('div', 'tpl-thumb');
        const img = el('img');
        img.alt = tpl.metadata.name;
        img.loading = 'lazy';
        img.src = this.getThumbnail(tpl);
        const dimBadge = el('span', 'tpl-dim-badge eis-num', tpl.metadata.paperFormat);
        thumbWrap.append(img, dimBadge);

        const meta = el('div', 'tpl-meta');
        meta.append(el('strong', '', tpl.metadata.name), el('span', 'eis-muted', tpl.metadata.category));
        const tags = el('div', 'tpl-tags');
        tpl.metadata.features.slice(0, 2).forEach(f => tags.append(el('span', 'tpl-tag', f)));
        meta.append(tags);

        card.append(thumbWrap, meta);
        card.addEventListener('click', () => {
          openApplyTemplateModal(tpl, action => {
            if (action === 'new-page') {
              this.store.addTemplateAsNewPage(tpl, true);
              this.onFitCanvas();
              this.notify(`Added "${tpl.metadata.name}" as page ${this.store.ensurePages().length}`);
            } else {
              this.store.applyTemplate(tpl, true);
              this.onFitCanvas();
              this.notify(`Applied "${tpl.metadata.name}" (${tpl.metadata.paperFormat})`);
            }
            this.renderTemplates();
          });
        });
        grid.append(card);
      });
    };
    renderGrid();
    body.append(grid);
    this.drawer.append(body);
  }

  private addCanvasElement(partial: Parameters<typeof createElement>[0], useSmartPlacement = true): void {
    const pt = useSmartPlacement ? this.getInsertPoint(partial.w, partial.h) : { x: partial.x, y: partial.y };
    let createdId = '';
    this.store.mutate(w => {
      const maxZ = w.elements.reduce((m, e) => Math.max(m, e.zIndex), 0);
      const element = createElement({ ...partial, x: pt.x, y: pt.y, zIndex: maxZ + 1 }, w.brand);
      createdId = element.id;
      w.elements.push(element);
    }, { scope: 'document' });
    this.store.setSelection([createdId]);
    this.notify(`Added ${partial.name}`);
  }

  private renderElements(): void {
    this.drawerHeader('Elements & Graphics', 'Click to insert freeform elements onto your canvas.');
    const body = el('div', 'eis-drawer-body');
    const b = this.store.state.brand;
    const cx = this.store.state.document.margins.left + 12;
    const cy = Math.min(this.store.state.document.heightMm - 45, 70);

    const addGroup = (title: string, items: { label: string; icon: typeof Type; action: () => void }[]) => {
      const sec = el('div', 'eis-section-block');
      sec.append(el('div', 'eis-field-label', title));
      const g = el('div', 'el-palette-grid');
      items.forEach(it => {
        const card = el('button', 'el-palette-btn');
        card.type = 'button';
        card.append(lucideIcon(it.icon, 18), el('span', '', it.label));
        card.addEventListener('click', it.action);
        g.append(card);
      });
      sec.append(g);
      body.append(sec);
    };

    addGroup('Typography & Boxes', [
      {
        label: 'Heading', icon: Heading,
        action: () => this.addCanvasElement({
          kind: 'heading', name: 'Custom Heading', x: cx, y: cy, w: 72, h: 12, text: 'HEADING TITLE',
          style: createDefaultStyle({ text: { ...createDefaultStyle({}, b).text, fontFamily: b.headingFont, fontSizePt: 16, fontWeight: 750, color: b.primary } }, b),
        }),
      },
      {
        label: 'Text Block', icon: Type,
        action: () => this.addCanvasElement({
          kind: 'text', name: 'Custom Text', x: cx, y: cy, w: 75, h: 14, text: 'Double-click to edit custom text',
          style: createDefaultStyle({ text: { ...createDefaultStyle({}, b).text, fontSizePt: 9, color: b.text } }, b),
        }),
      },
      {
        label: 'Info Box', icon: Layers,
        action: () => this.addCanvasElement({
          kind: 'info-box', name: 'Custom Info Box', x: cx, y: cy, w: 76, h: 22, headingLabel: 'Notice', text: 'Custom payment or delivery instructions appear here.',
          style: createDefaultStyle({ fill: b.surface, stroke: b.border, strokeWidthMm: 0.3, radiusMm: 1.8, paddingMm: 3 }, b),
        }),
      },
      {
        label: 'Status Badge', icon: BadgeCheck,
        action: () => this.addCanvasElement({
          kind: 'badge', name: 'Status Badge', x: cx, y: cy, w: 28, h: 8, text: 'PAID',
          style: createDefaultStyle({ fill: b.accent, radiusMm: 4, text: { ...createDefaultStyle({}, b).text, fontSizePt: 7.5, fontWeight: 750, color: '#ffffff', align: 'center' } }, b),
        }),
      },
    ]);

    addGroup('Shapes & Dividers', [
      {
        label: 'Color Block', icon: Square,
        action: () => this.addCanvasElement({
          kind: 'rect', name: 'Color Block', x: cx, y: cy, w: 50, h: 20,
          style: createDefaultStyle({ fill: b.surface, stroke: b.border, strokeWidthMm: 0.3, radiusMm: 1.5 }, b),
        }),
      },
      {
        label: 'Circle', icon: Circle,
        action: () => this.addCanvasElement({
          kind: 'ellipse', name: 'Circle Shape', x: cx, y: cy, w: 24, h: 24,
          style: createDefaultStyle({ fill: b.surface, stroke: b.accent, strokeWidthMm: 0.5 }, b),
        }),
      },
      {
        label: 'Divider Line', icon: Minus,
        action: () => this.addCanvasElement({
          kind: 'divider', name: 'Horizontal Divider', x: cx, y: cy, w: 90, h: 0.8, lineDirection: 'horizontal',
          style: createDefaultStyle({ stroke: b.primary, strokeWidthMm: 0.4 }, b),
        }),
      },
      {
        label: 'Polygon', icon: Hexagon,
        action: () => this.addCanvasElement({
          kind: 'polygon', name: 'Hexagon', x: cx, y: cy, w: 22, h: 22, sides: 6,
          style: createDefaultStyle({ fill: b.surface, stroke: b.primary, strokeWidthMm: 0.4 }, b),
        }),
      },
      {
        label: 'Star Mark', icon: Star,
        action: () => this.addCanvasElement({
          kind: 'star', name: 'Star', x: cx, y: cy, w: 18, h: 18, sides: 5,
          style: createDefaultStyle({ fill: b.accent, stroke: 'transparent', strokeWidthMm: 0 }, b),
        }),
      },
      {
        label: 'Watermark Text', icon: Sparkles,
        action: () => this.addCanvasElement({
          kind: 'watermark', name: 'Watermark Label', x: cx, y: cy + 20, w: 110, h: 24, text: 'CONFIDENTIAL', rotation: -22,
          style: createDefaultStyle({ opacity: 0.14, text: { ...createDefaultStyle({}, b).text, fontSizePt: 30, fontWeight: 800, color: b.muted, align: 'center' } }, b),
        }),
      },
    ]);

    addGroup('Media & Authorization', [
      { label: 'Signature Studio', icon: PenTool, action: () => openSignatureStudio(this.store, this.notify, { initialTab: 'draw' }) },
      { label: 'Company Stamp', icon: Stamp, action: () => openSignatureStudio(this.store, this.notify, { initialTab: 'stamp' }) },
      {
        label: 'Payment QR', icon: QrCode,
        action: () => {
          this.store.mutate(w => { w.invoice.sections['qr-code'].visible = true; }, { scope: 'data' });
          this.addCanvasElement({
            kind: 'qr', name: 'Payment QR', x: cx, y: cy, w: 24, h: 24, pageMode: 'last',
            qrPayloadOverride: 'https://example.com', labelText: 'Scan to Pay',
          });
        },
      },
      {
        label: 'Upload Image', icon: ImageIcon,
        action: () => this.triggerFileUpload('image', asset => {
          const ratio = asset.height / Math.max(1, asset.width);
          const w = 44;
          this.addCanvasElement({ kind: 'image', name: asset.name, x: cx, y: cy, w, h: Math.max(10, Math.min(70, w * ratio)), assetId: asset.id, imageFit: 'contain' });
        }),
      },
    ]);

    // Status Badge Presets (7 default + Light/Dark theme + Custom saved)
    const badgeSec = el('div', 'eis-section-block');
    const bTop = el('div', 'eis-spread mb-1');
    bTop.append(el('div', 'eis-field-label', 'Invoice Status Badges'));
    const themeToggle = btn(this.badgeTheme === 'light' ? 'Light' : 'Dark', () => {
      this.badgeTheme = this.badgeTheme === 'light' ? 'dark' : 'light';
      this.renderElements();
    }, { className: 'eis-btn-xs' });
    bTop.append(themeToggle);
    badgeSec.append(bTop);

    const bGrid = el('div', 'badge-preset-grid');
    STATUS_BADGE_PRESETS.forEach(p => {
      const th = this.badgeTheme === 'light' ? p.light : p.dark;
      const chip = el('button', 'status-preset-chip');
      chip.type = 'button';
      chip.textContent = p.text;
      chip.style.background = th.fill;
      chip.style.color = th.text;
      chip.style.borderColor = th.border;
      chip.addEventListener('click', () => {
        const widthMm = Math.max(24, Math.min(48, p.text.length * 2.5 + 10));
        this.addCanvasElement({
          kind: 'badge', name: `${p.label} Badge`, x: cx, y: cy, w: widthMm, h: 8, text: p.text,
          style: createDefaultStyle({
            fill: th.fill, stroke: th.border, strokeWidthMm: 0.35, radiusMm: p.radiusMm,
            text: { ...createDefaultStyle({}, b).text, fontSizePt: 7.2, fontWeight: 750, color: th.text, align: 'center' },
          }, b),
        });
      });
      bGrid.append(chip);
    });
    this.customBadges.forEach(cb => {
      const chip = el('button', 'status-preset-chip');
      chip.type = 'button';
      chip.textContent = cb.text;
      chip.style.background = cb.fill;
      chip.style.color = cb.textColor;
      chip.style.borderColor = cb.borderColor;
      chip.title = 'Custom saved badge (right-click to remove)';
      chip.addEventListener('click', () => {
        this.addCanvasElement({
          kind: 'badge', name: cb.label, x: cx, y: cy, w: Math.max(24, cb.text.length * 2.5 + 10), h: 8, text: cb.text,
          style: createDefaultStyle({
            fill: cb.fill, stroke: cb.borderColor, strokeWidthMm: 0.35, radiusMm: cb.radiusMm,
            text: { ...createDefaultStyle({}, b).text, fontSizePt: 7.2, fontWeight: 750, color: cb.textColor, align: 'center' },
          }, b),
        });
      });
      chip.addEventListener('contextmenu', async e => {
        e.preventDefault();
        await deleteBadgePreset(cb.id);
        this.customBadges = await listBadgePresets();
        this.renderElements();
        this.notify(`Removed badge preset "${cb.label}"`);
      });
      bGrid.append(chip);
    });
    badgeSec.append(bGrid);

    const saveBadgeRow = el('div', 'eis-inline-row mt-2');
    const bInp = textInput(this.customBadgeLabel, v => { this.customBadgeLabel = v; }, 'Custom badge text...');
    bInp.style.flex = '1';
    saveBadgeRow.append(bInp, btn('Save', async () => {
      const txt = (this.customBadgeLabel.trim() || 'APPROVED').toUpperCase();
      await saveBadgePreset({
        id: createId('bdg'), label: txt, text: txt,
        fill: this.badgeTheme === 'light' ? b.surface : b.accent,
        textColor: this.badgeTheme === 'light' ? b.primary : '#ffffff',
        borderColor: b.accent, radiusMm: 4, createdAt: Date.now(),
      });
      this.customBadges = await listBadgePresets();
      this.customBadgeLabel = '';
      this.renderElements();
      this.notify(`Saved badge preset "${txt}"`);
    }, { icon: Plus, className: 'eis-btn-xs' }));
    badgeSec.append(saveBadgeRow);
    body.append(badgeSec);

    const iconSec = el('div', 'eis-section-block');
    iconSec.append(el('div', 'eis-field-label', 'Vector Business Icons'));
    const iconGrid = el('div', 'icon-picker-grid');
    VECTOR_ICON_NAMES.forEach((name: VectorIconName) => {
      const def = VECTOR_ICON_PATHS[name];
      const bEl = el('button', 'icon-pick-btn');
      bEl.type = 'button';
      bEl.title = `Insert ${def.label} icon`;
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('width', '16');
      svg.setAttribute('height', '16');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.8');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      def.paths.forEach(d => {
        const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        p.setAttribute('d', d);
        svg.append(p);
      });
      (def.circles ?? []).forEach(([ccx, ccy, r]) => {
        const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        c.setAttribute('cx', String(ccx));
        c.setAttribute('cy', String(ccy));
        c.setAttribute('r', String(r));
        svg.append(c);
      });
      bEl.append(svg);
      bEl.addEventListener('click', () => {
        this.addCanvasElement({
          kind: 'icon', name: `${def.label} Icon`, x: cx, y: cy, w: 10, h: 10, iconName: name,
          style: createDefaultStyle({ stroke: b.accent, strokeWidthMm: 0.45 }, b),
        });
      });
      iconGrid.append(bEl);
    });
    iconSec.append(iconGrid);
    body.append(iconSec);
    this.drawer.append(body);
  }

  private renderSections(): void {
    const isOrderSheet = this.store.state.invoice.documentMode === 'order_sheet';
    this.drawerHeader(
      isOrderSheet ? 'Order Sheet Sections' : 'Invoice Structure (28 Sections)',
      isOrderSheet
        ? 'Independent Order Sheet section registry for customer ordering & fulfillment.'
        : 'Hide unused fields, rename labels, or add custom sections.',
    );
    const body = el('div', 'eis-drawer-body');

    if (isOrderSheet) {
      const seenGroups: string[] = [];
      ORDER_SHEET_SECTION_REGISTRY.forEach(entry => {
        if (!seenGroups.includes(entry.group)) seenGroups.push(entry.group);
      });
      seenGroups.forEach(group => {
        const block = el('div', 'eis-section-block');
        block.append(el('div', 'eis-field-label', group));
        ORDER_SHEET_SECTION_REGISTRY.filter(e => e.group === group).forEach(entry => {
          const sec = this.store.state.invoice.sections[entry.id];
          if (!sec) return;
          const row = el('div', 'sec-row' + (sec.visible ? '' : ' muted'));
          const toggle = btn('', () => {
            this.store.mutate(w => {
              w.invoice.sections[entry.id].visible = !w.invoice.sections[entry.id].visible;
            }, { scope: 'data' });
            this.renderSections();
          }, { icon: sec.visible ? Eye : EyeOff, className: 'eis-icon-btn', title: sec.visible ? 'Hide section' : 'Show section', size: 14 });
          const lbl = textInput(sec.label || entry.label, v => {
            this.store.mutate(w => { w.invoice.sections[entry.id].label = v; }, { scope: 'visual', coalesceKey: `sec.${entry.id}` });
          });
          lbl.className = 'eis-input-bare';
          row.append(toggle, lbl);
          block.append(row);
        });
        body.append(block);
      });

      const customSec = el('div', 'eis-section-block');
      customSec.append(el('div', 'eis-field-label', 'Custom Order Fields'));
      this.store.state.invoice.customSections.forEach((cs, idx) => {
        const card = el('div', 'eis-mini-card');
        card.append(
          textInput(cs.title, v => this.store.mutate(w => { w.invoice.customSections[idx]!.title = v; }, { scope: 'visual', coalesceKey: `cs.${cs.id}.t` }), 'Field title'),
          textArea(cs.body, v => this.store.mutate(w => { w.invoice.customSections[idx]!.body = v; }, { scope: 'visual', coalesceKey: `cs.${cs.id}.b` }), 2, 'Blank write-in line or instructions'),
          btn('Remove', () => {
            this.store.mutate(w => {
              w.invoice.customSections.splice(idx, 1);
              w.elements = w.elements.filter(e => e.customSectionId !== cs.id);
            }, { scope: 'document' });
            this.renderSections();
          }, { icon: Trash2, className: 'eis-btn-sm' }),
        );
        customSec.append(card);
      });
      customSec.append(btn('Add Custom Order Field', () => {
        const id = createId('csec');
        const b = this.store.state.brand;
        this.store.mutate(w => {
          w.invoice.customSections.push({ id, title: 'Custom Field', body: '________________________________________', visible: true });
          w.elements.push(createElement({
            kind: 'section', customSectionId: id, name: 'Custom Order Field',
            x: w.document.margins.left, y: Math.min(w.document.heightMm - 40, 175), w: 92, h: 16,
            zIndex: w.elements.reduce((m, e) => Math.max(m, e.zIndex), 0) + 1,
            style: createDefaultStyle({ fill: b.surface, radiusMm: 1.5, paddingMm: 2.5 }, b),
          }, b));
        }, { scope: 'document' });
        this.renderSections();
        this.notify('Added custom order field');
      }, { icon: Plus, className: 'eis-btn' }));
      body.append(customSec);
      this.drawer.append(body);
      return;
    }

    const presets = el('div', 'eis-chip-row');
    (['compact', 'standard', 'corporate', 'wire'] as const).forEach(pName => {
      const label = pName === 'wire' ? 'SWIFT / Wire' : pName[0]!.toUpperCase() + pName.slice(1);
      presets.append(btn(label, () => {
        const keep = new Set<SectionId>(SECTION_PRESETS[pName]);
        this.store.mutate(w => {
          (Object.keys(w.invoice.sections) as SectionId[]).forEach(id => {
            w.invoice.sections[id].visible = keep.has(id);
          });
        }, { scope: 'data' });
        this.renderSections();
        this.notify(`Applied ${label} section preset`);
      }, { className: 'eis-chip' }));
    });
    body.append(el('div', 'eis-field-label', 'Quick Section Presets'), presets);

    const sections = Object.values(this.store.state.invoice.sections).sort((a, b) => a.order - b.order);
    const groups: ('Header' | 'Parties' | 'Items' | 'Totals' | 'Payment' | 'Legal & Sign')[] = ['Header', 'Parties', 'Items', 'Totals', 'Payment', 'Legal & Sign'];

    groups.forEach(group => {
      const block = el('div', 'eis-section-block');
      block.append(el('div', 'eis-field-label', group));
      sections.filter(s => s.group === group).forEach(sec => {
        const row = el('div', 'sec-row' + (sec.visible ? '' : ' muted'));
        const toggle = btn('', () => {
          this.store.mutate(w => {
            w.invoice.sections[sec.id].visible = !w.invoice.sections[sec.id].visible;
          }, { scope: 'data' });
          this.renderSections();
        }, { icon: sec.visible ? Eye : EyeOff, className: 'eis-icon-btn', title: sec.visible ? 'Hide section' : 'Show section', size: 14 });
        const lbl = textInput(sec.label, v => {
          this.store.mutate(w => { w.invoice.sections[sec.id].label = v; }, { scope: 'visual', coalesceKey: `sec.${sec.id}` });
        });
        lbl.className = 'eis-input-bare';
        const focusBtn = btn('', () => {
          const match = this.store.state.elements.find(e => e.sectionId === sec.id || (sec.id === 'items-table' && e.kind === 'table') || (sec.group === 'Totals' && e.kind === 'totals') || (sec.id === 'signature' && e.kind === 'signature') || (sec.id === 'qr-code' && e.kind === 'qr') || (sec.id === 'logo' && e.kind === 'logo'));
          if (match) {
            this.store.setSelection([match.id]);
            this.notify(`Selected "${match.name}"`);
          }
        }, { icon: Layers, className: 'eis-icon-btn', title: 'Select on canvas', size: 13 });
        row.append(toggle, lbl, focusBtn);
        block.append(row);
      });
      body.append(block);
    });

    // Custom sections
    const customSec = el('div', 'eis-section-block');
    customSec.append(el('div', 'eis-field-label', 'Custom Sections'));
    this.store.state.invoice.customSections.forEach((cs, idx) => {
      const card = el('div', 'eis-mini-card');
      card.append(
        textInput(cs.title, v => this.store.mutate(w => { w.invoice.customSections[idx]!.title = v; }, { scope: 'visual', coalesceKey: `cs.${cs.id}.t` }), 'Section title'),
        textArea(cs.body, v => this.store.mutate(w => { w.invoice.customSections[idx]!.body = v; }, { scope: 'visual', coalesceKey: `cs.${cs.id}.b` }), 2, 'Custom content'),
        btn('Remove', () => {
          this.store.mutate(w => {
            w.invoice.customSections.splice(idx, 1);
            w.elements = w.elements.filter(e => e.customSectionId !== cs.id);
          }, { scope: 'document' });
          this.renderSections();
        }, { icon: Trash2, className: 'eis-btn-sm' }),
      );
      customSec.append(card);
    });
    customSec.append(btn('Add Custom Section', () => {
      const id = createId('csec');
      const b = this.store.state.brand;
      this.store.mutate(w => {
        w.invoice.customSections.push({ id, title: 'Additional Info', body: 'Custom clause, bank routing note, or export declaration.', visible: true });
        w.elements.push(createElement({
          kind: 'section', customSectionId: id, name: 'Custom Section',
          x: w.document.margins.left, y: Math.min(w.document.heightMm - 50, 175), w: 85, h: 18,
          zIndex: w.elements.reduce((m, e) => Math.max(m, e.zIndex), 0) + 1,
          style: createDefaultStyle({ fill: b.surface, radiusMm: 1.5, paddingMm: 2.5 }, b),
        }, b));
      }, { scope: 'document' });
      this.renderSections();
      this.notify('Custom section added to canvas');
    }, { icon: Plus, className: 'eis-btn' }));
    body.append(customSec);
    this.drawer.append(body);
  }

  private virtualTotalBox: HTMLElement | null = null;
  private groupChipLabels = new Map<string, HTMLElement>();
  private groupHeaderCounts = new Map<string, HTMLElement>();

  private refreshVirtualTotals(): void {
    if (!this.virtualTotalBox) return;
    const c = this.store.calculation;
    const cur = this.store.state.invoice.settings.currency;
    const items = this.store.state.invoice.items;
    this.virtualTotalBox.textContent = `${items.length} items  ·  Total ${formatMoney(c.grandTotal, cur, c.decimals)}  ·  ${c.computedBy === 'worker' ? 'Worker' : 'Exact'} (${c.durationMs.toFixed(1)} ms)`;

    // Update collapsible group counts in real time (e.g. Baby Items: 2/40 -> 3/40)
    const counts = new Map<string, { total: number; active: number }>();
    items.forEach(it => {
      if (!it.groupName) return;
      const entry = counts.get(it.groupName) ?? { total: 0, active: 0 };
      entry.total++;
      if (it.quantity > 0) entry.active++;
      counts.set(it.groupName, entry);
    });
    counts.forEach((cnt, gName) => {
      const chipLbl = this.groupChipLabels.get(gName);
      if (chipLbl) chipLbl.textContent = `${gName}: ${cnt.active}/${cnt.total}`;
      const hdrCnt = this.groupHeaderCounts.get(gName);
      if (hdrCnt) hdrCnt.textContent = `${cnt.active}/${cnt.total}`;
    });
  }

  private renderData(): void {
    const isOrderSheetData = this.store.state.invoice.documentMode === 'order_sheet';
    this.drawerHeader(
      isOrderSheetData ? 'Order Sheet Data & Table' : 'Invoice Data & Table',
      isOrderSheetData
        ? 'Edit order rows, SKUs, units, remarks, delivery status & columns.'
        : 'Edit billing parties, product rows, custom columns, taxes & wire details.',
    );
    const seg = el('div', 'eis-seg-bar compact');
    (['parties', 'items', 'columns', 'billing'] as const).forEach(sub => {
      const lbl = sub === 'parties' ? 'Parties' : sub === 'items' ? 'Items' : sub === 'columns' ? 'Columns' : 'Tax/Wire';
      seg.append(btn(lbl, () => { this.dataSubTab = sub; this.renderData(); }, { className: 'eis-seg-btn' + (this.dataSubTab === sub ? ' active' : '') }));
    });
    this.drawer.append(seg);

    const body = el('div', 'eis-drawer-body');
    const inv = this.store.state.invoice;

    if (this.dataSubTab === 'parties') {
      const meta = el('div', 'eis-section-block');
      meta.append(el('div', 'eis-field-label', 'Document Type & Metadata'));
      const docTypeSel = selectInput<DocumentTypeId>(
        inv.documentType ?? 'invoice',
        DOCUMENT_TYPES.map(d => ({ value: d.id, label: `${d.label} (${d.numberPrefix})` })),
        v => {
          this.store.applyDocumentType(v);
          this.notify(`Switched to ${DOCUMENT_TYPES.find(d => d.id === v)?.label ?? v}`);
          this.renderData();
        },
      );
      meta.append(fieldWrap('Document Type (19 Modes)', docTypeSel));
      const mg = el('div', 'eis-grid-2');
      mg.append(
        fieldWrap('Title', textInput(inv.title, v => this.store.mutate(w => {
          w.invoice.title = v;
          const h = w.elements.find(e => e.kind === 'heading' && e.name === 'Invoice Title');
          if (h) h.text = v;
        }, { scope: 'visual', coalesceKey: 'title' }))),
        fieldWrap('Invoice No.', textInput(inv.number, v => this.store.mutate(w => { w.invoice.number = v; }, { scope: 'data', coalesceKey: 'num' }))),
        fieldWrap('PO Number', textInput(inv.po, v => this.store.mutate(w => { w.invoice.po = v; }, { scope: 'data', coalesceKey: 'po' }))),
        fieldWrap('Reference', textInput(inv.reference, v => this.store.mutate(w => { w.invoice.reference = v; }, { scope: 'data', coalesceKey: 'ref' }))),
        fieldWrap('Issue Date', textInput(inv.issueDate, v => this.store.mutate(w => { w.invoice.issueDate = v; }, { scope: 'data' }), '', 'date')),
        fieldWrap('Due Date', textInput(inv.dueDate, v => this.store.mutate(w => { w.invoice.dueDate = v; }, { scope: 'data' }), '', 'date')),
      );
      meta.append(mg);
      const netRow = el('div', 'eis-chip-row');
      [7, 15, 30, 45, 60].forEach(days => netRow.append(btn(`Net ${days}`, () => {
        this.store.mutate(w => {
          w.invoice.dueDate = addDaysISO(w.invoice.issueDate, days);
          w.invoice.settings.paymentTerms = `Net ${days}`;
        }, { scope: 'data' });
        this.renderData();
      }, { className: 'eis-chip' })));
      meta.append(netRow);
      body.append(meta);

      const logoCard = el('div', 'eis-section-block');
      logoCard.dataset.focusTarget = 'logo';
      logoCard.append(el('div', 'eis-field-label', 'Logo / Branding'));
      const logoPreviewRow = el('div', 'eis-logo-editor-row');
      const logoThumb = el('img', 'eis-logo-preview-thumb');
      const curLogoAsset = assetCache.get(inv.business.logoAssetId);
      logoThumb.src = curLogoAsset?.dataUrl || './EliteStartLogo.svg';
      logoThumb.alt = 'Active logo';
      const logoBtns = el('div', 'eis-inline-row');
      logoBtns.append(
        btn('Upload Logo', () => this.triggerFileUpload('logo', asset => {
          this.store.mutate(w => {
            w.invoice.business.logoAssetId = asset.id;
            w.invoice.sections['logo'].visible = true;
            w.elements.forEach(el => {
              if (el.kind === 'logo') {
                el.assetId = null;
                el.visible = true;
              }
            });
          }, { scope: 'document' });
          this.renderData();
        }), { icon: Upload, className: 'eis-btn-sm' }),
      );
      if (inv.business.logoAssetId) {
        logoBtns.append(
          btn('Default', () => {
            this.store.mutate(w => {
              w.invoice.business.logoAssetId = null;
            }, { scope: 'document' });
            this.renderData();
            this.notify('Restored default logo');
          }, { icon: RotateCcw, className: 'eis-btn-xs' }),
        );
      }
      logoPreviewRow.append(logoThumb, logoBtns);
      logoCard.append(
        logoPreviewRow,
        fieldWrap('Logo Branding Title', textInput(inv.business.logoTitle ?? '', v => this.store.mutate(w => { w.invoice.business.logoTitle = v; }, { scope: 'visual', coalesceKey: 'b.lt' }), 'Optional header title beside logo')),
        fieldWrap('Logo Subtitle', textInput(inv.business.logoSubtitle ?? '', v => this.store.mutate(w => { w.invoice.business.logoSubtitle = v; }, { scope: 'visual', coalesceKey: 'b.ls' }), 'Optional subtitle under logo title')),
      );
      body.append(logoCard);

      const biz = el('div', 'eis-section-block');
      biz.dataset.focusTarget = 'company';
      biz.append(el('div', 'eis-field-label', 'Company / Seller'));
      biz.append(
        fieldWrap('Business Name', textInput(inv.business.name, v => this.store.mutate(w => { w.invoice.business.name = v; }, { scope: 'visual', coalesceKey: 'b.name' }))),
        fieldWrap('Tagline', textInput(inv.business.tagline, v => this.store.mutate(w => { w.invoice.business.tagline = v; }, { scope: 'visual', coalesceKey: 'b.tag' }))),
        fieldWrap('Tax ID / VAT', textInput(inv.business.taxId, v => this.store.mutate(w => { w.invoice.business.taxId = v; }, { scope: 'visual', coalesceKey: 'b.tax' }))),
        fieldWrap('Address', textArea(inv.business.address, v => this.store.mutate(w => { w.invoice.business.address = v; }, { scope: 'visual', coalesceKey: 'b.addr' }), 2)),
        fieldWrap('Email', textInput(inv.business.email, v => this.store.mutate(w => { w.invoice.business.email = v; }, { scope: 'visual', coalesceKey: 'b.em' }))),
        fieldWrap('Phone', textInput(inv.business.phone, v => this.store.mutate(w => { w.invoice.business.phone = v; }, { scope: 'visual', coalesceKey: 'b.ph' }))),
        fieldWrap('Website', textInput(inv.business.website, v => this.store.mutate(w => { w.invoice.business.website = v; }, { scope: 'visual', coalesceKey: 'b.web' }))),
      );
      body.append(biz);

      const cli = el('div', 'eis-section-block');
      cli.dataset.focusTarget = 'customer';
      cli.append(el('div', 'eis-field-label', 'Customer / Bill To & Ship To'));
      cli.append(
        fieldWrap('Customer Name', textInput(inv.client.name, v => this.store.mutate(w => { w.invoice.client.name = v; }, { scope: 'visual', coalesceKey: 'c.name' }))),
        fieldWrap('Company', textInput(inv.client.company, v => this.store.mutate(w => { w.invoice.client.company = v; }, { scope: 'visual', coalesceKey: 'c.co' }))),
        fieldWrap('Tax ID', textInput(inv.client.taxId, v => this.store.mutate(w => { w.invoice.client.taxId = v; }, { scope: 'visual', coalesceKey: 'c.tax' }))),
        fieldWrap('Billing Address', textArea(inv.client.address, v => this.store.mutate(w => { w.invoice.client.address = v; }, { scope: 'visual', coalesceKey: 'c.addr' }), 2)),
        fieldWrap('Shipping Address', textArea(inv.client.shippingAddress, v => this.store.mutate(w => {
          w.invoice.client.shippingAddress = v;
          if (v.trim()) w.invoice.sections['shipping-address'].visible = true;
        }, { scope: 'visual', coalesceKey: 'c.ship' }), 2)),
        fieldWrap('Contact Person', textInput(inv.client.contact, v => this.store.mutate(w => { w.invoice.client.contact = v; }, { scope: 'visual', coalesceKey: 'c.ct' }))),
        fieldWrap('Phone', textInput(inv.client.phone, v => this.store.mutate(w => { w.invoice.client.phone = v; }, { scope: 'visual', coalesceKey: 'c.ph' }))),
        fieldWrap('Email', textInput(inv.client.email, v => this.store.mutate(w => { w.invoice.client.email = v; }, { scope: 'visual', coalesceKey: 'c.em' }))),
      );
      body.append(cli);
    } else if (this.dataSubTab === 'items') {
      const topBar = el('div', 'eis-grid-2');
      topBar.append(
        btn('Add Row', () => {
          this.store.mutate(w => { w.invoice.items.push(createEmptyLineItem()); }, { scope: 'data' });
          this.renderData();
        }, { icon: Plus, className: 'eis-btn eis-btn-sm' }),
        btn('Catalog', () => this.setTab('item-manager', false), { icon: Package, className: 'eis-btn eis-btn-sm' }),
        btn('CSV', () => openCatalogModal(this.store, this.notify), { icon: Database, className: 'eis-btn eis-btn-sm' }),
        btn('Collection Group', () => openSavedPreferencesModal(this.store, this.notify, () => this.setTab('item-manager', false)), { icon: Bookmark, className: 'eis-btn eis-btn-sm' }),
      );
      this.virtualTotalBox = el('div', 'eis-muted eis-num mt-2 mb-1');
      this.virtualTotalBox.style.lineHeight = '1.45';
      this.virtualTotalBox.style.paddingTop = '2px';
      this.refreshVirtualTotals();
      body.append(topBar, this.virtualTotalBox);

      // Show collapsible monochrome Collection Group chips (arrow inline on one row!)
      this.groupChipLabels.clear();
      this.groupHeaderCounts.clear();
      const groupCounts = new Map<string, { total: number; active: number }>();
      inv.items.forEach(it => {
        if (!it.groupName) return;
        const cur = groupCounts.get(it.groupName) ?? { total: 0, active: 0 };
        cur.total++;
        if (it.quantity > 0) cur.active++;
        groupCounts.set(it.groupName, cur);
      });
      if (groupCounts.size > 0) {
        const gBar = el('div', 'eis-chip-row');
        gBar.style.margin = '2px 0 6px';
        groupCounts.forEach((counts, gName) => {
          const isCollapsed = this.collapsedInvoiceGroups.has(gName);
          const chip = btn(`${gName}: ${counts.active}/${counts.total}`, () => {
            if (this.collapsedInvoiceGroups.has(gName)) this.collapsedInvoiceGroups.delete(gName);
            else this.collapsedInvoiceGroups.add(gName);
            this.renderData();
          }, {
            icon: isCollapsed ? ChevronRight : ChevronDown,
            className: 'eis-group-chip',
            size: 12,
          });
          const lblSpan = chip.querySelector('span');
          if (lblSpan) this.groupChipLabels.set(gName, lblSpan);
          chip.title = isCollapsed
            ? `Expand ${gName} (${counts.total} items)`
            : `Collapse ${gName} (${counts.active} with qty > 0)`;
          gBar.append(chip);
        });
        body.append(gBar);
      }

      // Build visible flat entries (group headers + uncollapsed item rows) for smooth virtualization
      type VisibleEntry =
        | { type: 'header'; groupName: string; total: number; active: number; collapsed: boolean }
        | { type: 'item'; index: number; item: LineItem };
      const items = inv.items;
      const entries: VisibleEntry[] = [];
      let prevGrp = '';
      for (let idx = 0; idx < items.length; idx++) {
        const it = items[idx]!;
        const g = it.groupName || '';
        if (g && g !== prevGrp) {
          const gc = groupCounts.get(g) ?? { total: 1, active: it.quantity > 0 ? 1 : 0 };
          entries.push({
            type: 'header',
            groupName: g,
            total: gc.total,
            active: gc.active,
            collapsed: this.collapsedInvoiceGroups.has(g),
          });
        }
        prevGrp = g;
        if (g && this.collapsedInvoiceGroups.has(g)) continue;
        entries.push({ type: 'item', index: idx, item: it });
      }

      const ROW_H = inv.documentMode === 'order_sheet' ? 134 : 104;
      const scroller = el('div', 'virtual-items-scroller');
      const spacer = el('div', 'virtual-items-spacer');
      spacer.style.height = `${Math.max(100, entries.length * ROW_H)}px`;
      const layer = el('div', 'virtual-items-layer');
      spacer.append(layer);
      scroller.append(spacer);
      body.append(scroller);

      const renderWindow = () => {
        const scrollTop = scroller.scrollTop;
        const viewH = scroller.clientHeight || 420;
        const start = Math.max(0, Math.floor(scrollTop / ROW_H) - 2);
        const end = Math.min(entries.length, Math.ceil((scrollTop + viewH) / ROW_H) + 3);
        layer.style.transform = `translateY(${start * ROW_H}px)`;
        layer.replaceChildren();

        for (let ei = start; ei < end; ei++) {
          const entry = entries[ei]!;
          if (entry.type === 'header') {
            const hdr = el('button', 'eis-collapsible-group-head');
            hdr.type = 'button';
            const cntSpan = el('span', 'eis-muted eis-num', `${entry.active}/${entry.total}`);
            this.groupHeaderCounts.set(entry.groupName, cntSpan);
            hdr.append(
              lucideIcon(entry.collapsed ? ChevronRight : ChevronDown, 13),
              el('strong', 'eis-truncate', entry.groupName.toUpperCase()),
              cntSpan,
            );
            hdr.addEventListener('click', () => {
              if (this.collapsedInvoiceGroups.has(entry.groupName)) this.collapsedInvoiceGroups.delete(entry.groupName);
              else this.collapsedInvoiceGroups.add(entry.groupName);
              this.renderData();
            });
            layer.append(hdr);
            continue;
          }

          const i = entry.index;
          const item = entry.item;
          const card = el('div', 'item-v-card');
          const top = el('div', 'item-v-top');
          const descInp = textInput(item.description, v => {
            this.store.mutate(w => { w.invoice.items[i]!.description = v; }, { scope: 'data', coalesceKey: `it.${i}.d` });
          }, item.groupName ? `[${item.groupName}] Item #${i + 1}` : `Item #${i + 1} description`);
          const dupBtn = btn('', () => {
            this.store.mutate(w => {
              const copy: LineItem = { ...structuredClone(w.invoice.items[i]!), id: createId('item') };
              w.invoice.items.splice(i + 1, 0, copy);
            }, { scope: 'data' });
            this.renderData();
          }, { icon: Copy, className: 'eis-icon-btn', title: 'Duplicate row', size: 13 });
          const delBtn = btn('', () => {
            this.store.mutate(w => { w.invoice.items.splice(i, 1); }, { scope: 'data' });
            this.renderData();
          }, { icon: Trash2, className: 'eis-icon-btn', title: 'Delete row', size: 13 });
          top.append(descInp, dupBtn, delBtn);

          const nums = el('div', 'item-v-nums');
          const lineCalc = this.store.calculation.lines[i];
          const amtEl = el('span', 'item-v-total eis-num', formatMoney(lineCalc?.total ?? 0, inv.settings.currency, inv.settings.decimals));
          const isOs = inv.documentMode === 'order_sheet';
          if (isOs) {
            nums.append(
              fieldWrap('SKU', textInput(item.sku, v => {
                this.store.mutate(w => { w.invoice.items[i]!.sku = v; }, { scope: 'data', coalesceKey: `it.${i}.s` });
              }, 'Code')),
              fieldWrap('Unit', textInput(item.unit, v => {
                this.store.mutate(w => { w.invoice.items[i]!.unit = v; }, { scope: 'data', coalesceKey: `it.${i}.u` });
              }, 'pcs')),
              fieldWrap('Qty', numInput(item.quantity, v => {
                const n = Math.max(0, v);
                this.store.mutate(w => {
                  w.invoice.items[i]!.quantity = n;
                  w.invoice.items[i]!.quantityBlank = n === 0;
                }, { scope: 'data', coalesceKey: `it.${i}.q` });
              }, { min: 0 })),
              fieldWrap('Status', textInput(item.deliveryStatus ?? '', v => {
                this.store.mutate(w => { w.invoice.items[i]!.deliveryStatus = v; }, { scope: 'data', coalesceKey: `it.${i}.ds` });
              }, 'Status')),
            );
            const remInp = textInput(item.remarks ?? '', v => {
              this.store.mutate(w => { w.invoice.items[i]!.remarks = v; }, { scope: 'data', coalesceKey: `it.${i}.rm` });
            }, 'Remarks / notes...');
            card.append(top, nums, remInp);
          } else {
            nums.append(
              fieldWrap('Qty', numInput(item.quantity, v => {
                this.store.mutate(w => { w.invoice.items[i]!.quantity = Math.max(0, v); }, { scope: 'data', coalesceKey: `it.${i}.q` });
                amtEl.textContent = formatMoney(this.store.calculation.lines[i]?.total ?? 0, inv.settings.currency, inv.settings.decimals);
              }, { min: 0 })),
              fieldWrap('Price', numInput(item.price, v => {
                this.store.mutate(w => { w.invoice.items[i]!.price = Math.max(0, v); }, { scope: 'data', coalesceKey: `it.${i}.p` });
                amtEl.textContent = formatMoney(this.store.calculation.lines[i]?.total ?? 0, inv.settings.currency, inv.settings.decimals);
              }, { min: 0 })),
              fieldWrap('Tax%', numInput(item.tax ?? inv.settings.taxRate, v => {
                this.store.mutate(w => { w.invoice.items[i]!.tax = Math.max(0, Math.min(100, v)); }, { scope: 'data', coalesceKey: `it.${i}.t` });
                amtEl.textContent = formatMoney(this.store.calculation.lines[i]?.total ?? 0, inv.settings.currency, inv.settings.decimals);
              }, { min: 0, max: 100 })),
              fieldWrap('SKU', textInput(item.sku, v => {
                this.store.mutate(w => { w.invoice.items[i]!.sku = v; }, { scope: 'data', coalesceKey: `it.${i}.s` });
              }, 'SKU')),
            );
            card.append(top, nums, amtEl);
          }
          layer.append(card);
        }
      };
      scroller.addEventListener('scroll', renderWindow, { passive: true });
      requestAnimationFrame(renderWindow);
    } else if (this.dataSubTab === 'columns') {
      body.append(el('div', 'eis-field-label', 'Column Layout Presets'));
      COLUMN_LAYOUT_PRESETS.forEach(p => {
        const bEl = el('button', 'col-preset-btn');
        bEl.type = 'button';
        bEl.append(el('strong', '', p.name), el('span', 'eis-muted', p.preview));
        bEl.addEventListener('click', () => {
          this.store.mutate(w => { w.table.columns = p.columns(); }, { scope: 'document' });
          this.renderData();
          this.notify(`Applied column layout: ${p.name}`);
        });
        body.append(bEl);
      });

      body.append(el('div', 'eis-field-label mt-3', 'Reorder, Resize & Toggle Columns'));
      const cols = this.store.state.table.columns;
      cols.forEach((col, i) => {
        const card = el('div', 'col-editor-row');
        const vis = btn('', () => {
          this.store.mutate(w => { w.table.columns[i]!.visible = !w.table.columns[i]!.visible; }, { scope: 'document' });
          this.renderData();
        }, { icon: col.visible ? Eye : EyeOff, className: 'eis-icon-btn', size: 13 });
        const lbl = textInput(col.label, v => {
          this.store.mutate(w => { w.table.columns[i]!.label = v; }, { scope: 'visual', coalesceKey: `col.${col.id}.l` });
        });
        const widthInp = numInput(col.widthRatio, v => {
          this.store.mutate(w => { w.table.columns[i]!.widthRatio = Math.max(0.4, Math.min(8, v)); }, { scope: 'document', coalesceKey: `col.${col.id}.w` });
        }, { min: 0.4, max: 8, step: 0.1 });
        widthInp.title = 'Relative column width';
        const up = btn('', () => {
          if (i === 0) return;
          this.store.mutate(w => {
            const arr = w.table.columns;
            [arr[i - 1], arr[i]] = [arr[i]!, arr[i - 1]!];
          }, { scope: 'document' });
          this.renderData();
        }, { icon: ArrowUp, className: 'eis-icon-btn', size: 12, disabled: i === 0 });
        const dn = btn('', () => {
          if (i === cols.length - 1) return;
          this.store.mutate(w => {
            const arr = w.table.columns;
            [arr[i], arr[i + 1]] = [arr[i + 1]!, arr[i]!];
          }, { scope: 'document' });
          this.renderData();
        }, { icon: ArrowDown, className: 'eis-icon-btn', size: 12, disabled: i === cols.length - 1 });
        card.append(vis, lbl, widthInp, up, dn);
        body.append(card);
      });

      const addColRow = el('div', 'eis-chip-row mt-2');
      const addable: TableColumnKey[] = ['index', 'sku', 'barcode', 'unit', 'discount', 'tax', 'custom'];
      addable.forEach(k => {
        if (k !== 'custom' && cols.some(c => c.key === k)) return;
        addColRow.append(btn(`+ ${k === 'custom' ? 'Custom Col' : k.toUpperCase()}`, () => {
          const label = k === 'index' ? '#' : k === 'custom' ? 'Custom' : k[0]!.toUpperCase() + k.slice(1);
          this.store.mutate(w => {
            w.table.columns.push(createColumnDef(k, label, 1.1, k === 'discount' || k === 'tax' ? 'right' : 'left', true));
          }, { scope: 'document' });
          this.renderData();
        }, { icon: Columns3, className: 'eis-chip' }));
      });
      body.append(addColRow);

      // Save / Apply Reusable Table Presets
      const tpCard = el('div', 'eis-mini-card mt-3');
      tpCard.append(
        el('div', 'eis-field-label', 'Saved Table Presets'),
        fieldWrap('Preset Name', textInput(this.saveTablePresetName, v => { this.saveTablePresetName = v; }, 'e.g. Export Matrix')),
        btn('Save Table Preset', async () => {
          const name = this.saveTablePresetName.trim() || 'Custom Table';
          await saveTablePreset({ id: createId('tblp'), name, table: structuredClone(this.store.state.table), createdAt: Date.now() });
          this.tablePresets = await listTablePresets();
          this.saveTablePresetName = '';
          this.renderData();
          this.notify(`Saved table preset "${name}"`);
        }, { icon: Save, className: 'eis-btn-sm' }),
      );
      this.tablePresets.forEach(tp => {
        const rr = el('div', 'eis-spread mt-1');
        rr.append(
          el('span', 'eis-truncate', tp.name),
          btn('Apply', () => {
            this.store.mutate(w => { w.table = structuredClone(tp.table); }, { scope: 'document' });
            this.renderData();
          }, { className: 'eis-btn-xs' }),
          btn('', async () => {
            await deleteTablePreset(tp.id);
            this.tablePresets = await listTablePresets();
            this.renderData();
          }, { icon: Trash2, className: 'eis-icon-btn', size: 12 }),
        );
        tpCard.append(rr);
      });
      body.append(tpCard);
    } else {
      const set = inv.settings;
      const g = el('div', 'eis-grid-2');
      g.append(
        fieldWrap('Currency', selectInput<CurrencyCode>(set.currency,
          CURRENCY_CODES.map(code => ({ value: code, label: `${code} (${CURRENCIES[code].symbol.trim()})` })),
          v => {
            this.store.mutate(w => {
              w.invoice.settings.currency = v;
              w.invoice.settings.decimals = CURRENCIES[v].decimals;
            }, { scope: 'data' });
            this.renderData();
          })),
        fieldWrap('Decimals', selectInput(String(set.decimals), [
          { value: '0', label: '0 (e.g. JPY)' },
          { value: '2', label: '2 (Standard)' },
          { value: '3', label: '3 (e.g. KWD)' },
          { value: '4', label: '4 (High Precision)' },
        ], v => this.store.mutate(w => { w.invoice.settings.decimals = Number(v); }, { scope: 'data' }))),
        fieldWrap('Rounding Mode', selectInput<RoundingMode>(set.roundingMode, [
          { value: 'half-up', label: 'Half-Up (Standard)' },
          { value: 'half-even', label: 'Half-Even (Banker)' },
          { value: 'down', label: 'Round Down' },
          { value: 'up', label: 'Round Up' },
        ], v => this.store.mutate(w => { w.invoice.settings.roundingMode = v; }, { scope: 'data' }))),
        fieldWrap('Default Tax %', numInput(set.taxRate, v => this.store.mutate(w => { w.invoice.settings.taxRate = Math.max(0, Math.min(100, v)); }, { scope: 'data', coalesceKey: 'tax' }), { min: 0, max: 100 })),
        fieldWrap('Discount', numInput(set.discount, v => this.store.mutate(w => { w.invoice.settings.discount = Math.max(0, v); }, { scope: 'data', coalesceKey: 'disc' }), { min: 0 })),
        fieldWrap('Discount Type', selectInput(set.discountType, [{ value: 'percent', label: 'Percent (%)' }, { value: 'amount', label: 'Fixed Amount' }], v => this.store.mutate(w => { w.invoice.settings.discountType = v; }, { scope: 'data' }))),
        fieldWrap('Shipping Charge', numInput(set.shipping, v => this.store.mutate(w => {
          w.invoice.settings.shipping = Math.max(0, v);
          if (v > 0) w.invoice.sections['shipping-charges'].visible = true;
        }, { scope: 'data', coalesceKey: 'ship' }), { min: 0 })),
        fieldWrap('Amount Paid', numInput(set.amountPaid, v => this.store.mutate(w => {
          w.invoice.settings.amountPaid = Math.max(0, v);
          if (v > 0) {
            w.invoice.sections['amount-paid'].visible = true;
            w.invoice.sections['outstanding-balance'].visible = true;
          }
        }, { scope: 'data', coalesceKey: 'paid' }), { min: 0 })),
        fieldWrap('Withholding Tax %', numInput(set.withholdingTaxRate ?? 0, v => this.store.mutate(w => {
          w.invoice.settings.withholdingTaxRate = Math.max(0, Math.min(100, v));
        }, { scope: 'data', coalesceKey: 'wht' }), { min: 0, max: 100 })),
        fieldWrap('Deposit / Retainer', numInput(set.depositAmount ?? 0, v => this.store.mutate(w => {
          w.invoice.settings.depositAmount = Math.max(0, v);
          if (v > 0) w.invoice.sections['outstanding-balance'].visible = true;
        }, { scope: 'data', coalesceKey: 'dep' }), { min: 0 })),
        fieldWrap('FX Target Currency', selectInput<string>(set.fxTargetCurrency ?? '', [
          { value: '', label: 'None' },
          ...CURRENCY_CODES.map(code => ({ value: code, label: code })),
        ], v => this.store.mutate(w => { w.invoice.settings.fxTargetCurrency = v as CurrencyCode | ''; }, { scope: 'data' }))),
        fieldWrap('FX Rate', numInput(set.fxRate ?? 0, v => this.store.mutate(w => {
          w.invoice.settings.fxRate = Math.max(0, v);
        }, { scope: 'data', coalesceKey: 'fxr' }), { min: 0, step: 0.0001 })),
        fieldWrap('Language / Locale', selectInput<'en' | 'bn'>(set.locale ?? 'en', [
          { value: 'en', label: 'English' },
          { value: 'bn', label: 'বাংলা (Bangla)' },
        ], v => this.store.mutate(w => { w.invoice.settings.locale = v; }, { scope: 'document' }))),
      );
      body.append(g);

      const wordsChk = el('input'); wordsChk.type = 'checkbox'; wordsChk.checked = Boolean(set.showAmountInWords);
      wordsChk.addEventListener('change', () => this.store.mutate(w => { w.invoice.settings.showAmountInWords = wordsChk.checked; }, { scope: 'visual' }));
      const wordsLbl = el('label', 'eis-check-row'); wordsLbl.append(wordsChk, el('span', '', 'Show Amount in Words (EN)'));

      const inclChk = el('input'); inclChk.type = 'checkbox'; inclChk.checked = set.taxInclusive;
      inclChk.addEventListener('change', () => this.store.mutate(w => { w.invoice.settings.taxInclusive = inclChk.checked; }, { scope: 'data' }));
      const inclLbl = el('label', 'eis-check-row'); inclLbl.append(inclChk, el('span', '', 'Prices include Tax / VAT (Tax-Inclusive mode)'));

      const cnChk = el('input'); cnChk.type = 'checkbox'; cnChk.checked = set.isCreditNote;
      cnChk.addEventListener('change', () => this.store.mutate(w => { w.invoice.settings.isCreditNote = cnChk.checked; }, { scope: 'data' }));
      const cnLbl = el('label', 'eis-check-row'); cnLbl.append(cnChk, el('span', '', 'Credit Note mode (negative adjustment total)'));
      body.append(wordsLbl, inclLbl, cnLbl);

      const bank = el('div', 'eis-section-block');
      bank.dataset.focusTarget = 'bank';
      bank.append(el('div', 'eis-field-label', 'International Wire, SWIFT / BIC & IBAN'));
      const notesWrap = fieldWrap('Notes', textArea(set.notes, v => this.store.mutate(w => { w.invoice.settings.notes = v; }, { scope: 'visual', coalesceKey: 'notes' }), 2));
      notesWrap.dataset.focusTarget = 'notes';
      const termsWrap = fieldWrap('Terms & Conditions', textArea(set.terms, v => this.store.mutate(w => {
        w.invoice.settings.terms = v;
        if (v.trim()) w.invoice.sections['terms-conditions'].visible = true;
      }, { scope: 'visual', coalesceKey: 'terms' }), 2));
      termsWrap.dataset.focusTarget = 'terms';
      const footerWrap = fieldWrap('Footer Text', textInput(set.footerText, v => this.store.mutate(w => { w.invoice.settings.footerText = v; }, { scope: 'visual', coalesceKey: 'ftr' })));
      footerWrap.dataset.focusTarget = 'footer';
      bank.append(
        fieldWrap('Bank Name', textInput(inv.business.bankName, v => this.store.mutate(w => { w.invoice.business.bankName = v; }, { scope: 'visual', coalesceKey: 'bn' }))),
        fieldWrap('Account Name', textInput(inv.business.accountName, v => this.store.mutate(w => { w.invoice.business.accountName = v; }, { scope: 'visual', coalesceKey: 'an' }))),
        fieldWrap('Account Number', textInput(inv.business.accountNumber, v => this.store.mutate(w => { w.invoice.business.accountNumber = v; }, { scope: 'visual', coalesceKey: 'anum' }))),
        fieldWrap('Routing / Sort Code', textInput(inv.business.routingNumber, v => this.store.mutate(w => { w.invoice.business.routingNumber = v; }, { scope: 'visual', coalesceKey: 'rt' }))),
        fieldWrap('SWIFT / BIC Code', textInput(inv.business.swiftBic, v => this.store.mutate(w => {
          w.invoice.business.swiftBic = v;
          if (v.trim()) w.invoice.sections['swift-bic'].visible = true;
        }, { scope: 'visual', coalesceKey: 'sw' }))),
        fieldWrap('IBAN', textInput(inv.business.iban, v => this.store.mutate(w => {
          w.invoice.business.iban = v;
          if (v.trim()) w.invoice.sections['iban'].visible = true;
        }, { scope: 'visual', coalesceKey: 'ib' }))),
        fieldWrap('Payment QR URL / Payload', textInput(inv.business.paymentQr, v => this.store.mutate(w => {
          w.invoice.business.paymentQr = v;
          if (v.trim()) w.invoice.sections['qr-code'].visible = true;
        }, { scope: 'visual', coalesceKey: 'qr' }))),
        fieldWrap('Payment Instructions', textArea(inv.business.paymentInstructions, v => this.store.mutate(w => { w.invoice.business.paymentInstructions = v; }, { scope: 'visual', coalesceKey: 'pi' }), 2)),
        notesWrap,
        termsWrap,
        footerWrap,
      );
      const clauseBox = el('div', 'eis-section-block');
      clauseBox.append(el('div', 'eis-field-label', 'Reusable Legal Clauses'));
      const clauseChips = el('div', 'eis-chip-row');
      LEGAL_CLAUSE_PRESETS.forEach(cl => {
        clauseChips.append(btn(`+ ${cl.label}`, () => {
          this.store.mutate(w => {
            w.invoice.settings.terms = w.invoice.settings.terms.trim()
              ? `${w.invoice.settings.terms.trim()}\n${cl.text}`
              : cl.text;
            w.invoice.sections['terms-conditions'].visible = true;
          }, { scope: 'visual' });
          this.renderData();
          this.notify(`Inserted "${cl.label}"`);
        }, { className: 'eis-chip' }));
      });
      clauseBox.append(clauseChips);
      bank.append(clauseBox);
      body.append(bank);
    }

    this.drawer.append(body);
  }

  private triggerFileUpload(kind: 'logo' | 'image' | 'background', onUploaded: (asset: { id: string; name: string; width: number; height: number }) => void, useCamera = false): void {
    const inp = el('input');
    inp.type = 'file';
    inp.hidden = true;
    inp.accept = useCamera ? 'image/*' : '.png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml';
    if (useCamera) inp.setAttribute('capture', 'environment');
    const cleanup = () => {
      try { inp.remove(); } catch { /* ignore */ }
    };
    inp.addEventListener('cancel', cleanup, { once: true });
    inp.addEventListener('change', () => {
      const f = inp.files?.[0];
      cleanup();
      if (!f) return;
      const id = createId(kind);
      void readFileAsSafeAsset(f, kind, id).then(async rec => {
        assetCache.put(rec);
        onUploaded(rec);
        this.notify(`Uploaded "${rec.name}"`);
        if (this.activeTab === 'uploads') this.renderUploads();
        try {
          await saveAsset(rec);
        } catch {
          this.notify('Image applied (local storage full — export backup to keep)');
        }
      }).catch(err => this.notify((err as Error).message || 'Failed to read image'));
    }, { once: true });
    document.body.append(inp);
    inp.click();
  }

  private openAssetMenuEl: HTMLElement | null = null;
  private closeAssetMenuBound = (): void => {
    if (this.openAssetMenuEl) {
      this.openAssetMenuEl.remove();
      this.openAssetMenuEl = null;
    }
    document.removeEventListener('pointerdown', this.handleOutsideAssetMenu, true);
    document.removeEventListener('keydown', this.handleEscapeAssetMenu, true);
  };
  private handleOutsideAssetMenu = (ev: PointerEvent): void => {
    const pop = this.openAssetMenuEl;
    if (!pop) return;
    const t = ev.target as Node | null;
    if (t && (pop.contains(t) || (t as HTMLElement).closest?.('.asset-menu-btn'))) return;
    this.closeAssetMenuBound();
  };
  private handleEscapeAssetMenu = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape') this.closeAssetMenuBound();
  };

  private renderUploads(): void {
    this.closeAssetMenuBound();
    this.drawerHeader('Uploads & Media', 'Logos, signatures, stamps, and backgrounds saved locally in IndexedDB.');
    const body = el('div', 'eis-drawer-body');
    const row = el('div', 'eis-grid-2');
    const applyLogoAsset = (assetId: string) => {
      this.store.mutate(w => {
        w.invoice.business.logoAssetId = assetId;
        w.invoice.sections['logo'].visible = true;
        w.elements.forEach(elem => {
          if (elem.kind === 'logo') {
            elem.assetId = null;
            elem.visible = true;
          }
        });
      }, { scope: 'document' });
    };

    row.append(
      btn('Upload Logo', () => this.triggerFileUpload('logo', asset => {
        applyLogoAsset(asset.id);
      }), { icon: Upload, className: 'eis-btn-primary' }),
      btn('Upload Image', () => this.triggerFileUpload('image', asset => {
        const r = asset.height / Math.max(1, asset.width);
        this.addCanvasElement({ kind: 'image', name: asset.name, x: 25, y: 70, w: 46, h: Math.max(12, Math.min(70, 46 * r)), assetId: asset.id });
      }), { icon: ImageIcon, className: 'eis-btn' }),
      btn('Background', () => this.triggerFileUpload('background', asset => {
        this.store.mutate(w => {
          w.document.backgroundImageAssetId = asset.id;
          w.document.backgroundImageOpacity = 0.18;
          w.document.backgroundImageScale = 1;
          w.document.backgroundImageOffsetX = 0;
          w.document.backgroundImageOffsetY = 0;
        }, { scope: 'document' });
        this.onOpenBackgroundSettings?.(() => {
          if (this.activeTab === 'uploads') this.renderUploads();
        });
      }), { icon: Layers, className: 'eis-btn' }),
      btn('Signature Studio', () => openSignatureStudio(this.store, this.notify), { icon: PenTool, className: 'eis-btn' }),
      btn('Take Photo', () => this.triggerFileUpload('image', asset => {
        const r = asset.height / Math.max(1, asset.width);
        this.addCanvasElement({ kind: 'image', name: asset.name, x: 25, y: 70, w: 46, h: Math.max(12, Math.min(70, 46 * r)), assetId: asset.id });
      }, true), { icon: Camera, className: 'eis-btn eis-mobile-camera-btn' }),
    );
    body.append(row);

    const activeBgId = this.store.state.document.backgroundImageAssetId;
    const activeLogoId = this.store.state.invoice.business.logoAssetId;
    const assets = [...assetCache.list()].sort((a, b) => {
      const aBg = a.id === activeBgId ? 1 : 0;
      const bBg = b.id === activeBgId ? 1 : 0;
      return bBg - aBg || b.createdAt - a.createdAt;
    });

    if (assets.length === 0) {
      body.append(el('p', 'eis-muted mt-3', 'Uploaded files are stored offline on this device.'));
    } else {
      const grid = el('div', 'asset-grid mt-3');

      assets.forEach(a => {
        const isBg = a.id === activeBgId;
        const isLogo = a.id === activeLogoId;
        const card = el('div', 'asset-card' + (isBg ? ' is-bg' : ''));
        const imgWrap = el('div', 'asset-card-img-wrap');
        const img = el('img');
        img.src = a.dataUrl;
        img.alt = a.name;
        imgWrap.append(img);
        if (isBg) {
          imgWrap.append(el('span', 'asset-bg-badge', 'Background'));
        } else if (isLogo) {
          imgWrap.append(el('span', 'asset-bg-badge', 'Logo'));
        }

        const bar = el('div', 'asset-card-bar');
        const controls = el('div', 'eis-inline-row');
        controls.style.gap = '2px';
        controls.style.flexWrap = 'nowrap';

        if (isBg) {
          controls.append(
            btn('', () => this.onOpenBackgroundSettings?.(() => {
              if (this.activeTab === 'uploads') this.renderUploads();
            }), { icon: Pencil, className: 'asset-menu-btn', title: 'Edit background settings', size: 13 }),
          );
        }

        const menuBtn = el('button', 'asset-menu-btn');
        menuBtn.type = 'button';
        menuBtn.title = 'Image options';
        menuBtn.append(lucideIcon(MoreVertical, 13));
        menuBtn.addEventListener('click', e => {
          e.stopPropagation();
          if (this.openAssetMenuEl && this.openAssetMenuEl.dataset.for === a.id) {
            this.closeAssetMenuBound();
            return;
          }
          this.closeAssetMenuBound();
          const pop = el('div', 'asset-menu-popover');
          pop.dataset.for = a.id;

          const mkItem = (label: string, ic: typeof ImageIcon, onClick: () => void, danger = false) => {
            const it = el('button', 'asset-menu-item' + (danger ? ' danger' : ''));
            it.type = 'button';
            it.append(lucideIcon(ic, 13), el('span', '', label));
            it.addEventListener('click', ev => {
              ev.stopPropagation();
              this.closeAssetMenuBound();
              onClick();
            });
            return it;
          };

          if (isBg) {
            pop.append(mkItem('Edit background', Pencil, () => this.onOpenBackgroundSettings?.(() => {
              if (this.activeTab === 'uploads') this.renderUploads();
            })));
          } else {
            pop.append(mkItem('Set as background', Layers, () => {
              this.store.mutate(w => {
                w.document.backgroundImageAssetId = a.id;
                w.document.backgroundImageOpacity = w.document.backgroundImageOpacity > 0.9 ? 0.18 : (w.document.backgroundImageOpacity || 0.18);
                w.document.backgroundImageScale = 1;
                w.document.backgroundImageOffsetX = 0;
                w.document.backgroundImageOffsetY = 0;
              }, { scope: 'document' });
              this.renderUploads();
              this.onOpenBackgroundSettings?.(() => {
                if (this.activeTab === 'uploads') this.renderUploads();
              });
            }));
          }

          pop.append(
            mkItem('Set as logo', Upload, () => {
              applyLogoAsset(a.id);
              this.renderUploads();
              this.notify(`Set "${a.name}" as logo`);
            }),
            mkItem('Insert on canvas', ImageIcon, () => {
              const r = a.height / Math.max(1, a.width);
              this.addCanvasElement({ kind: 'image', name: a.name, x: 25, y: 70, w: 46, h: Math.max(10, Math.min(70, 46 * r)), assetId: a.id });
            }),
            mkItem('Delete', Trash2, async () => {
              if (this.store.state.document.backgroundImageAssetId === a.id) {
                this.store.mutate(w => { w.document.backgroundImageAssetId = null; }, { scope: 'document' });
              }
              if (this.store.state.invoice.business.logoAssetId === a.id) {
                this.store.mutate(w => { w.invoice.business.logoAssetId = null; }, { scope: 'document' });
              }
              assetCache.remove(a.id);
              await deleteAsset(a.id);
              this.renderUploads();
              this.notify(`Deleted "${a.name}"`);
            }, true),
          );

          document.body.append(pop);
          const rect = menuBtn.getBoundingClientRect();
          const popW = pop.offsetWidth || 162;
          const popH = pop.offsetHeight || 140;
          const left = Math.max(8, Math.min(window.innerWidth - popW - 8, rect.right - popW));
          const top = rect.bottom + 4 + popH > window.innerHeight - 8
            ? Math.max(8, rect.top - popH - 4)
            : rect.bottom + 4;
          pop.style.left = `${left}px`;
          pop.style.top = `${top}px`;

          this.openAssetMenuEl = pop;
          document.addEventListener('pointerdown', this.handleOutsideAssetMenu, true);
          document.addEventListener('keydown', this.handleEscapeAssetMenu, true);
        });
        controls.append(menuBtn);

        bar.append(el('span', 'eis-truncate', a.name), controls);
        img.addEventListener('click', () => {
          if (isBg) {
            this.onOpenBackgroundSettings?.(() => {
              if (this.activeTab === 'uploads') this.renderUploads();
            });
          } else if (a.kind === 'logo') {
            applyLogoAsset(a.id);
            this.renderUploads();
            this.notify(`Set "${a.name}" as logo`);
          } else {
            const r = a.height / Math.max(1, a.width);
            this.addCanvasElement({ kind: 'image', name: a.name, x: 25, y: 70, w: 46, h: Math.max(10, Math.min(70, 46 * r)), assetId: a.id });
          }
        });
        card.append(imgWrap, bar);
        grid.append(card);
      });
      body.append(grid);
    }
    this.drawer.append(body);
  }

  private renderBrand(): void {
    this.drawerHeader('Brand, Style & Layout', 'Curated color palettes, typography pairings, watermark, grid & smart reflow.');
    const body = el('div', 'eis-drawer-body');
    const br = this.store.state.brand;

    // Master Brand Profiles & Brand Lock
    const bpCard = el('div', 'eis-mini-card');
    bpCard.append(el('div', 'eis-field-label', 'Master Brand Profiles'));
    const bLockChk = el('input'); bLockChk.type = 'checkbox'; bLockChk.checked = this.store.brandLocked;
    bLockChk.addEventListener('change', () => {
      this.store.brandLocked = bLockChk.checked;
      this.notify(bLockChk.checked ? 'Brand locked — palette & fonts protected' : 'Brand unlocked');
      this.renderBrand();
    });
    const bLockRow = el('label', 'eis-check-row'); bLockRow.append(bLockChk, el('span', '', 'Lock brand identity (colors & fonts)'));
    bpCard.append(
      bLockRow,
      fieldWrap('Save Profile As', textInput(this.saveProfileName, v => { this.saveProfileName = v; }, this.store.state.invoice.business.name || 'My Brand')),
      btn('Save Brand Profile', async () => {
        const profile = this.store.createBrandProfile(this.saveProfileName);
        await saveBrandProfile(profile);
        this.brandProfiles = await listBrandProfiles();
        this.saveProfileName = '';
        this.renderBrand();
        this.notify(`Saved brand profile "${profile.name}"`);
      }, { icon: Save, className: 'eis-btn-sm' }),
    );
    this.brandProfiles.forEach(prof => {
      const rr = el('div', 'eis-spread mt-1');
      rr.append(
        el('span', 'eis-truncate', prof.name),
        btn('Apply', () => {
          this.store.applyBrandProfile(prof);
          this.thumbCache.clear();
          this.renderBrand();
          this.notify(`Applied brand "${prof.name}" (layout preserved)`);
        }, { className: 'eis-btn-xs' }),
        btn('', async () => {
          await deleteBrandProfile(prof.id);
          this.brandProfiles = await listBrandProfiles();
          this.renderBrand();
        }, { icon: Trash2, className: 'eis-icon-btn', size: 12 }),
      );
      bpCard.append(rr);
    });
    body.append(bpCard);

    body.append(el('div', 'eis-field-label mt-2', 'Color Palettes'));
    const pGrid = el('div', 'palette-grid');
    BRAND_PALETTES.forEach(pal => {
      const card = el('button', 'palette-card' + (br.paletteId === pal.id ? ' active' : ''));
      card.type = 'button';
      const sws = el('div', 'palette-swatches');
      [pal.primary, pal.secondary, pal.accent, pal.surface].forEach(col => {
        const s = el('i'); s.style.background = col; sws.append(s);
      });
      card.append(sws, el('span', '', pal.name));
      card.addEventListener('click', () => {
        if (this.store.brandLocked) { this.notify('Brand is locked — unlock to change palette'); return; }
        const pair = FONT_PAIRINGS.find(f => f.id === br.fontPairingId) ?? FONT_PAIRINGS[0]!;
        this.store.mutate(w => {
          w.brand = paletteToBrand(pal, pair);
          w.table.style.headerBg = pal.primary;
          w.table.style.altRowBg = pal.surface;
          w.table.style.borderColor = pal.border;
          w.table.style.textColor = pal.text;
        }, { scope: 'document' });
        this.thumbCache.clear();
        this.renderBrand();
        this.notify(`Applied ${pal.name} palette`);
      });
      pGrid.append(card);
    });
    body.append(pGrid);

    body.append(el('div', 'eis-field-label mt-3', 'Typography Pairings'));
    FONT_PAIRINGS.forEach(pair => {
      const bEl = el('button', 'col-preset-btn' + (br.fontPairingId === pair.id ? ' active' : ''));
      bEl.type = 'button';
      bEl.append(el('strong', '', pair.name), el('span', 'eis-muted', pair.description));
      bEl.addEventListener('click', () => {
        if (this.store.brandLocked) { this.notify('Brand is locked — unlock to change typography'); return; }
        this.store.mutate(w => {
          w.brand.fontPairingId = pair.id;
          w.brand.headingFont = pair.headingFont;
          w.brand.bodyFont = pair.bodyFont;
          w.brand.monoFont = pair.monoFont;
          w.elements.forEach(e => {
            e.style.text.fontFamily = e.kind === 'heading' ? pair.headingFont : pair.bodyFont;
          });
        }, { scope: 'visual' });
        this.renderBrand();
      });
      body.append(bEl);
    });

    const colorGrid = el('div', 'eis-grid-3 mt-3');
    const cPicker = (label: string, val: string, onPick: (c: string) => void) => {
      const inp = el('input', 'eis-color-block');
      inp.type = 'color'; inp.value = val;
      inp.addEventListener('input', () => onPick(inp.value));
      return fieldWrap(label, inp);
    };
    colorGrid.append(
      cPicker('Primary', br.primary, c => this.store.mutate(w => { w.brand.primary = c; w.table.style.headerBg = c; }, { scope: 'visual', coalesceKey: 'br.p' })),
      cPicker('Accent', br.accent, c => this.store.mutate(w => { w.brand.accent = c; }, { scope: 'visual', coalesceKey: 'br.a' })),
      cPicker('Page Bg', this.store.state.document.backgroundColor, c => this.store.mutate(w => { w.document.backgroundColor = c; }, { scope: 'visual', coalesceKey: 'doc.bg' })),
    );
    body.append(colorGrid);

    // Watermark
    const wm = this.store.state.document.watermark;
    const wmSec = el('div', 'eis-section-block mt-3');
    wmSec.append(el('div', 'eis-field-label', 'Page Watermark'));
    const wmChk = el('input'); wmChk.type = 'checkbox'; wmChk.checked = wm.enabled;
    wmChk.addEventListener('change', () => this.store.mutate(w => { w.document.watermark.enabled = wmChk.checked; }, { scope: 'visual' }));
    const wmLbl = el('label', 'eis-check-row'); wmLbl.append(wmChk, el('span', '', 'Show diagonal watermark'));
    wmSec.append(
      wmLbl,
      fieldWrap('Watermark Text', textInput(wm.text, v => this.store.mutate(w => { w.document.watermark.text = v; }, { scope: 'visual', coalesceKey: 'wm.t' }))),
    );
    body.append(wmSec);

    // Canvas Guides & Smart Tools
    const gr = this.store.state.document.grid;
    const gSec = el('div', 'eis-section-block mt-3');
    gSec.append(el('div', 'eis-field-label', 'Canvas Guides & Assistance'));
    const mkChk = (lbl: string, checked: boolean, onChange: (c: boolean) => void) => {
      const inp = el('input'); inp.type = 'checkbox'; inp.checked = checked;
      inp.addEventListener('change', () => onChange(inp.checked));
      const row = el('label', 'eis-check-row'); row.append(inp, el('span', '', lbl)); return row;
    };
    gSec.append(
      mkChk('Show grid', gr.showGrid, c => this.store.mutate(w => { w.document.grid.showGrid = c; }, { scope: 'visual', recordUndo: false })),
      mkChk('Snap to grid', gr.snapToGrid, c => this.store.mutate(w => { w.document.grid.snapToGrid = c; }, { scope: 'visual', recordUndo: false })),
      mkChk('Smart alignment guides', gr.showSmartGuides, c => this.store.mutate(w => { w.document.grid.showSmartGuides = c; }, { scope: 'visual', recordUndo: false })),
      mkChk('Show margin guides', gr.showMargins, c => this.store.mutate(w => { w.document.grid.showMargins = c; }, { scope: 'visual', recordUndo: false })),
      mkChk('Show rulers', gr.showRulers, c => this.store.mutate(w => { w.document.grid.showRulers = c; }, { scope: 'visual', recordUndo: false })),
      btn('Auto-Reflow to Margins', () => {
        const ref = reflowLayoutToDocument(this.store.state.elements, this.store.state.document, this.store.state.document, this.store.state.table, true);
        this.store.replaceDocument(ref.document, ref.elements, ref.table);
        this.notify('Layout re-balanced inside safe margins');
      }, { icon: Sparkles, className: 'eis-btn mt-2' }),
    );
    body.append(gSec);

    const issues = validateDocumentLayout(this.store.state.document, this.store.state.elements, this.store.state.invoice, this.store.state.table);
    const vBox = el('div', 'eis-section-block mt-3');
    vBox.append(el('div', 'eis-field-label', 'Layout Validation'));
    if (issues.length === 0) {
      const ok = el('div', 'eis-alert ok');
      ok.append(lucideIcon(CheckCircle2, 14), el('span', '', 'No overlaps, clipping, or missing fields detected.'));
      vBox.append(ok);
    } else {
      issues.slice(0, 6).forEach(iss => {
        const row = el('div', `eis-alert ${iss.severity === 'error' ? 'warn' : 'info'}`);
        row.append(lucideIcon(AlertTriangle, 14), el('span', '', iss.message));
        vBox.append(row);
      });
    }
    body.append(vBox);

    this.drawer.append(body);
  }

  private renderSaved(): void {
    this.drawerHeader('Saved Templates', 'Design once, save locally as structured JSON, and reuse forever.');
    const body = el('div', 'eis-drawer-body');

    const saveCard = el('div', 'eis-mini-card');
    saveCard.append(
      fieldWrap('Template Name', textInput(this.saveTemplateName, v => { this.saveTemplateName = v; }, `${this.store.state.activeTemplateName} Copy`)),
      btn('Save Current Design', async () => {
        const name = this.saveTemplateName.trim() || `${this.store.state.activeTemplateName} Custom`;
        const tpl = this.store.exportAsTemplate(name);
        const ok = await saveUserTemplate(tpl);
        if (ok) {
          this.saveTemplateName = '';
          await this.refreshSavedTemplates();
          this.notify(`Saved template "${name}" locally`);
        } else {
          this.notify('IndexedDB unavailable — use Export JSON instead.');
        }
      }, { icon: Save, className: 'eis-btn-primary' }),
    );
    body.append(saveCard);

    const actions = el('div', 'eis-inline-row mt-2');
    actions.append(
      btn('Export JSON', () => {
        const tpl = this.store.exportAsTemplate(this.store.state.activeTemplateName);
        downloadJson(`${sanitizeFilename(tpl.metadata.name)}.template.json`, tpl);
        this.notify('Template JSON exported');
      }, { icon: Download, className: 'eis-btn-sm' }),
      btn('Restore Default', () => {
        const def = getBuiltInTemplate(this.store.state.activeTemplateId);
        this.store.applyTemplate(def, true);
        this.onFitCanvas();
        this.notify('Restored built-in default layout');
      }, { icon: RotateCcw, className: 'eis-btn-sm' }),
      btn('Blank A4', () => {
        const tpl = getBuiltInTemplate('tpl-minimal-receipt');
        this.store.applyTemplate(tpl, false);
        this.onFitCanvas();
        this.notify('Loaded clean template');
      }, { icon: FilePlus2, className: 'eis-btn-sm' }),
    );
    body.append(actions);

    body.append(el('div', 'eis-field-label mt-3', `Your Templates (${this.savedTemplates.length})`));
    if (this.savedTemplates.length === 0) {
      body.append(el('p', 'eis-muted', 'No custom templates saved yet. Save your current layout above to reuse it indefinitely.'));
    } else {
      this.savedTemplates.forEach(tpl => {
        const card = el('div', 'saved-tpl-card');
        const top = el('div', 'eis-spread');
        top.append(el('strong', '', tpl.metadata.name), el('span', 'eis-muted eis-num', `v${tpl.metadata.version} · ${tpl.metadata.paperFormat}`));
        const btns = el('div', 'eis-inline-row mt-1');
        btns.append(
          btn('Apply', () => {
            openApplyTemplateModal(tpl, action => {
              if (action === 'new-page') {
                this.store.addTemplateAsNewPage(tpl, true);
                this.onFitCanvas();
                this.notify(`Added "${tpl.metadata.name}" as page ${this.store.ensurePages().length}`);
              } else {
                this.store.applyTemplate(tpl, true);
                this.onFitCanvas();
                this.notify(`Loaded "${tpl.metadata.name}"`);
              }
            });
          }, { className: 'eis-btn-sm' }),
          btn('Duplicate', async () => {
            const dup = structuredClone(tpl);
            dup.metadata.id = createId('tpl');
            dup.metadata.name = `${tpl.metadata.name} Copy`;
            dup.metadata.updatedAt = Date.now();
            await saveUserTemplate(dup);
            await this.refreshSavedTemplates();
          }, { icon: Copy, className: 'eis-btn-sm' }),
          btn('JSON', () => downloadJson(`${sanitizeFilename(tpl.metadata.name)}.template.json`, tpl), { icon: Download, className: 'eis-btn-sm' }),
          btn('', async () => {
            await deleteUserTemplate(tpl.metadata.id);
            await this.refreshSavedTemplates();
            this.notify('Template deleted');
          }, { icon: Trash2, className: 'eis-icon-btn', size: 13 }),
        );
        card.append(top, btns);
        body.append(card);
      });
    }

    this.drawer.append(body);
  }
}
