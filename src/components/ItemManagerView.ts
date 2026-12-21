import {
  Archive,
  Bookmark,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Package,
  Pencil,
  Plus,
  Rows3,
  Trash2,
  Upload,
  X,
} from 'lucide';
import type { StudioStore } from '../state/studioStore.ts';
import type { CurrencyCode, LineItem } from '../types/invoice.ts';
import type {
  CatalogItemRecord,
  DuplicateStrategy,
  ItemCategoryRecord,
  ItemType,
  SavedPreferenceItemRecord,
  SavedPreferenceRecord,
} from '../types/managers.ts';
import {
  listAllPreferenceItemLinks,
  listSavedPreferences,
} from '../engine/storage/preferencesDb.ts';
import { openSavedPreferencesModal } from './modals/SavedPreferencesModal.ts';
import { CURRENCY_CODES } from '../engine/calculations/billing.ts';
import { assetCache, readFileAsSafeAsset } from '../engine/storage/assetCache.ts';
import { downloadBlob, downloadJson, saveAsset } from '../engine/storage/indexedDb.ts';
import {
  buildImportPreview,
  catalogItemToLineItemSnapshot,
  commitItemImport,
  deleteCatalogItem,
  exportItemsToCsv,
  listCatalogItems,
  listItemCategories,
  parseCsvText,
  saveCatalogItem,
  saveItemCategory,
} from '../engine/storage/managersDb.ts';
import { formatMoney } from '../utils/formatters.ts';
import { createId } from '../utils/id.ts';
import { btn, el, fieldWrap, lucideIcon, numInput, selectInput, textArea, textInput } from './dom.ts';
import { openConfirmDialog, openPromptDialog } from './modals/CustomDialog.ts';

const PAGE_SIZE = 15;
const ITEM_TYPES: { value: ItemType; label: string }[] = [
  { value: 'product', label: 'Product' },
  { value: 'service', label: 'Service' },
  { value: 'digital', label: 'Digital Product' },
  { value: 'custom-charge', label: 'Custom Charge' },
  { value: 'other', label: 'Other' },
];

export class ItemManagerView {
  private items: CatalogItemRecord[] = [];
  private categories: ItemCategoryRecord[] = [];
  private savedGroups: SavedPreferenceRecord[] = [];
  private groupLinks: SavedPreferenceItemRecord[] = [];
  private collapsedGroups = new Set<string>();
  private search = '';
  private categoryFilter = 'all';
  private typeFilter: ItemType | 'all' = 'all';
  private statusFilter: 'active' | 'archived' | 'all' = 'active';
  private minPrice = '';
  private maxPrice = '';
  private sortBy: 'updated' | 'created' | 'name' | 'price-asc' | 'price-desc' | 'sku' = 'updated';
  private viewMode: 'grid' | 'table' | 'compact' = 'grid';
  private page = 0;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private hostEl: HTMLElement | null = null;

  constructor(
    private store: StudioStore,
    private notify: (msg: string) => void,
    private onInsertLineItem: (snapshot: LineItem) => void,
  ) {}

  async refresh(): Promise<void> {
    const [cats, its, grps, lnks] = await Promise.all([
      listItemCategories(),
      listCatalogItems(),
      listSavedPreferences(),
      listAllPreferenceItemLinks(),
    ]);
    this.categories = cats;
    this.items = its;
    this.savedGroups = grps;
    this.groupLinks = lnks;
    if (this.hostEl) this.renderBody(this.hostEl);
  }

  render(container: HTMLElement): void {
    const body = el('div', 'eis-drawer-body');
    this.hostEl = body;
    container.append(body);
    this.renderBody(body);
    void this.refresh();
  }

  private getFiltered(): CatalogItemRecord[] {
    const q = this.search.trim().toLowerCase();
    const min = this.minPrice.trim() ? Number(this.minPrice) : null;
    const max = this.maxPrice.trim() ? Number(this.maxPrice) : null;

    const list = this.items.filter(it => {
      if (this.statusFilter !== 'all' && it.status !== this.statusFilter) return false;
      if (this.categoryFilter !== 'all' && it.categoryId !== this.categoryFilter) return false;
      if (this.typeFilter !== 'all' && it.itemType !== this.typeFilter) return false;
      if (min !== null && Number.isFinite(min) && it.unitPrice < min) return false;
      if (max !== null && Number.isFinite(max) && it.unitPrice > max) return false;
      if (q) {
        const hay = `${it.name} ${it.sku} ${it.description} ${it.barcode} ${it.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (this.sortBy) {
        case 'name': return a.name.localeCompare(b.name);
        case 'sku': return a.sku.localeCompare(b.sku);
        case 'price-asc': return a.unitPrice - b.unitPrice;
        case 'price-desc': return b.unitPrice - a.unitPrice;
        case 'created': return b.createdAt - a.createdAt;
        default: return b.updatedAt - a.updatedAt;
      }
    });
    return list;
  }

  private renderBody(body: HTMLElement): void {
    body.replaceChildren();

    const topActs = el('div', 'eis-grid-2');
    topActs.append(
      btn('New Item', () => this.openItemEditorModal(null), { icon: Plus, className: 'eis-btn-primary eis-btn-sm' }),
      btn('Import / Export', () => this.openImportExportModal(), { icon: Download, className: 'eis-btn eis-btn-sm' }),
    );
    const manageGrpBtn = btn('Manage / Create Groups', () => {
      openSavedPreferencesModal(this.store, this.notify);
      // Refresh groups when dialog closes
      setTimeout(() => {
        const dlg = document.querySelector('dialog.eis-saved-prefs-dialog');
        dlg?.addEventListener('close', () => { void this.refresh(); }, { once: true });
      }, 40);
    }, { icon: Bookmark, className: 'eis-btn eis-btn-sm mt-1' });
    manageGrpBtn.style.width = '100%';
    body.append(topActs, manageGrpBtn);

    const searchInp = textInput(this.search, v => {
      clearTimeout(this.searchTimer);
      this.searchTimer = setTimeout(() => {
        this.search = v;
        this.page = 0;
        this.renderList(listHost);
      }, 150);
    }, 'Search name, SKU, barcode, tag...');
    searchInp.classList.add('mt-2');
    body.append(searchInp);

    const filterRow = el('div', 'eis-grid-2 mt-1');
    filterRow.append(
      selectInput(this.categoryFilter, [
        { value: 'all', label: 'All Categories' },
        ...this.categories.map(c => ({ value: c.id, label: c.name })),
      ], v => { this.categoryFilter = v; this.page = 0; this.renderList(listHost); }),
      selectInput(this.typeFilter, [
        { value: 'all', label: 'All Types' },
        ...ITEM_TYPES,
      ], v => { this.typeFilter = v as ItemType | 'all'; this.page = 0; this.renderList(listHost); }),
    );
    const sortRow = el('div', 'eis-grid-2 mt-1');
    sortRow.append(
      selectInput(this.statusFilter, [
        { value: 'active', label: 'Active' },
        { value: 'archived', label: 'Archived' },
        { value: 'all', label: 'All Status' },
      ], v => { this.statusFilter = v as typeof this.statusFilter; this.page = 0; this.renderList(listHost); }),
      selectInput(this.sortBy, [
        { value: 'updated', label: 'Recently Modified' },
        { value: 'created', label: 'Recently Added' },
        { value: 'name', label: 'Name (A–Z)' },
        { value: 'sku', label: 'SKU' },
        { value: 'price-asc', label: 'Price: Low–High' },
        { value: 'price-desc', label: 'Price: High–Low' },
      ], v => { this.sortBy = v as typeof this.sortBy; this.renderList(listHost); }),
    );

    const priceRow = el('div', 'eis-grid-2 mt-1');
    const minInp = textInput(this.minPrice, v => { this.minPrice = v; this.page = 0; this.renderList(listHost); }, 'Min price');
    const maxInp = textInput(this.maxPrice, v => { this.maxPrice = v; this.page = 0; this.renderList(listHost); }, 'Max price');
    priceRow.append(minInp, maxInp);

    const viewBar = el('div', 'eis-spread mt-2 mb-1');
    const addCatBtn = btn('+ Category', () => {
      void openPromptDialog({
        title: 'Add Category',
        label: 'Category Name',
        placeholder: 'e.g. Consulting, Hardware, Subscriptions',
        confirmLabel: 'Add Category',
        requiredMessage: 'Please enter a category name.',
      }).then(name => {
        if (!name) return;
        const cat: ItemCategoryRecord = { id: createId('cat'), name, color: '#334155', isDefault: false, createdAt: Date.now() };
        void saveItemCategory(cat).then(() => { this.notify(`Added category "${cat.name}"`); void this.refresh(); });
      });
    }, { className: 'eis-btn-xs' });
    const vBtns = el('div', 'eis-inline-row');
    vBtns.style.gap = '2px';
    vBtns.append(
      btn('', () => { this.viewMode = 'grid'; this.renderBody(body); }, { icon: LayoutGrid, className: 'eis-icon-btn' + (this.viewMode === 'grid' ? ' active' : ''), title: 'Grid view', size: 13 }),
      btn('', () => { this.viewMode = 'table'; this.renderBody(body); }, { icon: List, className: 'eis-icon-btn' + (this.viewMode === 'table' ? ' active' : ''), title: 'Table view', size: 13 }),
      btn('', () => { this.viewMode = 'compact'; this.renderBody(body); }, { icon: Rows3, className: 'eis-icon-btn' + (this.viewMode === 'compact' ? ' active' : ''), title: 'Compact list', size: 13 }),
    );
    viewBar.append(addCatBtn, vBtns);

    body.append(filterRow, sortRow, priceRow, viewBar);
    const listHost = el('div', 'eis-mgr-list');
    body.append(listHost);
    this.renderList(listHost);
  }

  private renderList(host: HTMLElement): void {
    host.replaceChildren();
    const filtered = this.getFiltered();
    const catMap = new Map(this.categories.map(c => [c.id, c.name]));

    if (filtered.length === 0) {
      host.append(el('p', 'eis-muted mt-2', this.items.length === 0
        ? 'No items in your catalogue yet. Add reusable products or services, or import CSV/JSON.'
        : 'No items match the current filters.'));
      return;
    }

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    this.page = Math.max(0, Math.min(totalPages - 1, this.page));
    const slice = filtered.slice(this.page * PAGE_SIZE, (this.page + 1) * PAGE_SIZE);

    const renderItemCard = (it: CatalogItemRecord, targetHost: HTMLElement) => {
      const card = el('div', 'eis-mgr-card' + (this.viewMode === 'compact' ? ' compact' : ''));
      const head = el('div', 'eis-item-card-head');
      const imgAsset = assetCache.get(it.imageAssetId);
      if (imgAsset && this.viewMode === 'grid') {
        const im = el('img', 'eis-item-thumb');
        im.src = imgAsset.dataUrl;
        im.alt = it.name;
        head.append(im);
      } else if (this.viewMode === 'grid') {
        const ph = el('div', 'eis-item-thumb placeholder');
        ph.append(lucideIcon(Package, 16));
        head.append(ph);
      }
      const meta = el('div');
      meta.style.minWidth = '0';
      meta.style.flex = '1';
      meta.append(
        el('strong', 'eis-truncate', it.name),
        el('div', 'eis-muted eis-truncate', `${it.sku || 'No SKU'} · ${catMap.get(it.categoryId) || 'Other'} · ${it.unit}`),
      );
      const price = el('strong', 'eis-num', formatMoney(it.unitPrice, it.currency));
      price.style.fontSize = '12px';
      head.append(meta, price);

      const acts = el('div', 'eis-inline-row mt-1');
      acts.style.gap = '3px';
      acts.append(
        btn('Insert', () => this.insertSnapshot(it), { icon: Plus, className: 'eis-btn-xs', size: 11 }),
        btn('', () => this.openItemEditorModal(it), { icon: Pencil, className: 'eis-icon-btn', title: 'Edit', size: 12 }),
        btn('', () => {
          const dup: CatalogItemRecord = {
            ...structuredClone(it),
            id: createId('citem'),
            sku: it.sku ? `${it.sku}-COPY` : '',
            name: `${it.name} Copy`,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          void saveCatalogItem(dup).then(() => { this.notify(`Duplicated "${it.name}"`); void this.refresh(); });
        }, { icon: Copy, className: 'eis-icon-btn', title: 'Duplicate', size: 12 }),
        btn('', () => {
          const nextStatus = it.status === 'archived' ? 'active' : 'archived';
          void saveCatalogItem({ ...it, status: nextStatus, updatedAt: Date.now() }).then(() => {
            this.notify(nextStatus === 'archived' ? 'Item archived' : 'Item restored');
            void this.refresh();
          });
        }, { icon: Archive, className: 'eis-icon-btn', title: it.status === 'archived' ? 'Restore' : 'Archive', size: 12 }),
        btn('', () => {
          void openConfirmDialog({
            title: 'Delete Item',
            message: `Delete "${it.name}" from Item Manager? Existing invoices will keep their historical snapshot.`,
            confirmLabel: 'Delete',
            danger: true,
          }).then(ok => {
            if (!ok) return;
            void deleteCatalogItem(it.id).then(() => { this.notify(`Deleted "${it.name}"`); void this.refresh(); });
          });
        }, { icon: Trash2, className: 'eis-icon-btn danger', title: 'Delete', size: 12 }),
      );
      card.append(head, acts);
      targetHost.append(card);
    };

    if (this.viewMode === 'table') {
      const wrap = el('div', 'eis-mgr-table-wrap');
      const tbl = el('table', 'eis-mgr-table');
      const trH = el('tr');
      ['Item', 'Price', ''].forEach(h => trH.append(el('th', '', h)));
      const thead = el('thead'); thead.append(trH);
      const tbody = el('tbody');
      slice.forEach(it => {
        const tr = el('tr');
        const td1 = el('td');
        td1.append(el('strong', '', it.name), el('div', 'eis-muted eis-truncate', `${it.sku || 'No SKU'} · ${catMap.get(it.categoryId) || 'Other'}`));
        const td2 = el('td', 'eis-num', formatMoney(it.unitPrice, it.currency));
        const td3 = el('td');
        td3.append(
          btn('', () => this.insertSnapshot(it), { icon: Plus, className: 'eis-icon-btn', title: 'Insert snapshot into invoice', size: 12 }),
          btn('', () => this.openItemEditorModal(it), { icon: Pencil, className: 'eis-icon-btn', title: 'Edit item', size: 12 }),
        );
        tr.append(td1, td2, td3);
        tbody.append(tr);
      });
      tbl.append(thead, tbody);
      wrap.append(tbl);
      host.append(wrap);
    } else if (this.savedGroups.length > 0 && !this.search.trim()) {
      // Grouped view: items inside saved groups appear inside their collapsible group block!
      const groupedItemIds = new Set<string>();
      const filteredMap = new Map(filtered.map(i => [i.id, i]));

      this.savedGroups.forEach(grp => {
        const gItems = this.groupLinks
          .filter(l => l.preferenceId === grp.id)
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map(l => filteredMap.get(l.itemId))
          .filter((x): x is CatalogItemRecord => Boolean(x));
        if (gItems.length === 0) return;
        gItems.forEach(i => groupedItemIds.add(i.id));

        const collapsed = this.collapsedGroups.has(grp.id);
        const block = el('div', 'eis-cat-group-block');
        const head = el('button', 'eis-collapsible-group-head');
        head.type = 'button';
        head.append(
          lucideIcon(collapsed ? ChevronRight : ChevronDown, 13),
          el('strong', 'eis-truncate', grp.name),
          el('span', 'eis-muted eis-num', `${gItems.length}`),
        );
        head.addEventListener('click', () => {
          if (this.collapsedGroups.has(grp.id)) this.collapsedGroups.delete(grp.id);
          else this.collapsedGroups.add(grp.id);
          this.renderList(host);
        });
        block.append(head);

        if (!collapsed) {
          const inner = el('div', 'eis-cat-group-inner');
          gItems.forEach(it => renderItemCard(it, inner));
          block.append(inner);
        }
        host.append(block);
      });

      const ungrouped = filtered.filter(i => !groupedItemIds.has(i.id));
      if (ungrouped.length > 0) {
        const label = el('div', 'eis-field-label mt-2', `Ungrouped Items (${ungrouped.length})`);
        host.append(label);
        ungrouped.forEach(it => renderItemCard(it, host));
      }
      return;
    } else {
      slice.forEach(it => renderItemCard(it, host));
    }

    if (totalPages > 1) {
      const pager = el('div', 'eis-spread mt-2');
      pager.append(
        btn('Prev', () => { this.page--; this.renderList(host); }, { className: 'eis-btn-xs', disabled: this.page === 0 }),
        el('span', 'eis-muted eis-num', `${this.page + 1} / ${totalPages}`),
        btn('Next', () => { this.page++; this.renderList(host); }, { className: 'eis-btn-xs', disabled: this.page >= totalPages - 1 }),
      );
      host.append(pager);
    }
  }

  private insertSnapshot(item: CatalogItemRecord): void {
    const snapshot = catalogItemToLineItemSnapshot(item, 1);
    this.onInsertLineItem(snapshot);
    this.notify(`Inserted "${item.name}" snapshot into invoice`);
  }

  public openItemEditorModal(existing: CatalogItemRecord | null, onSaved?: (item: CatalogItemRecord) => void): void {
    const draft: CatalogItemRecord = existing
      ? structuredClone(existing)
      : {
          id: createId('citem'),
          sku: '',
          name: '',
          description: '',
          categoryId: this.categories[0]?.id ?? 'cat-products',
          itemType: 'product',
          unit: 'pcs',
          unitPrice: 0,
          currency: this.store.state.invoice.settings.currency,
          taxRate: this.store.state.invoice.settings.taxRate,
          discount: 0,
          discountType: 'amount',
          imageAssetId: null,
          barcode: '',
          tags: [],
          notes: '',
          status: 'active',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };

    const dialog = el('dialog', 'eis-modal eis-modal-lg');
    const shell = el('div', 'eis-modal-shell');
    const header = el('div', 'eis-modal-header');
    header.append(
      el('h2', '', existing ? 'Edit Catalogue Item' : 'New Catalogue Item'),
      btn('', () => dialog.close(), { icon: X, className: 'eis-icon-btn', title: 'Close' }),
    );

    const body = el('div', 'eis-modal-body');
    const g1 = el('div', 'eis-grid-2');
    const nameInp = textInput(draft.name, v => { draft.name = v; }, 'Item or service name');
    const skuInp = textInput(draft.sku, v => { draft.sku = v; }, 'SKU-001');
    g1.append(fieldWrap('Item Name *', nameInp), fieldWrap('SKU', skuInp));

    const g2 = el('div', 'eis-grid-3');
    g2.append(
      fieldWrap('Category', selectInput(draft.categoryId, this.categories.map(c => ({ value: c.id, label: c.name })), v => { draft.categoryId = v; })),
      fieldWrap('Type', selectInput(draft.itemType, ITEM_TYPES, v => { draft.itemType = v; })),
      fieldWrap('Unit', textInput(draft.unit, v => { draft.unit = v; }, 'pcs / hrs / pkg')),
    );

    const g3 = el('div', 'eis-grid-3');
    g3.append(
      fieldWrap('Unit Price', numInput(draft.unitPrice, v => { draft.unitPrice = Math.max(0, v); }, { min: 0, step: 0.01 })),
      fieldWrap('Currency', selectInput<CurrencyCode>(draft.currency, CURRENCY_CODES.map(c => ({ value: c, label: c })), v => { draft.currency = v; })),
      fieldWrap('Tax Rate (%)', numInput(draft.taxRate ?? 0, v => { draft.taxRate = v; }, { min: 0, max: 100, step: 0.5 })),
    );

    const g4 = el('div', 'eis-grid-2');
    g4.append(
      fieldWrap('Barcode', textInput(draft.barcode, v => { draft.barcode = v; }, 'Optional barcode')),
      fieldWrap('Tags (comma separated)', textInput(draft.tags.join(', '), v => { draft.tags = v.split(',').map(s => s.trim()).filter(Boolean); }, 'consulting, web')),
    );

    const imgRow = el('div', 'eis-inline-row mt-2');
    const imgLbl = el('span', 'eis-muted', draft.imageAssetId ? 'Image attached' : 'No image');
    imgRow.append(
      btn('Upload Product Image', () => {
        const inp = el('input');
        inp.type = 'file';
        inp.hidden = true;
        inp.accept = '.png,.jpg,.jpeg,.webp,.svg';
        inp.addEventListener('change', () => {
          const f = inp.files?.[0];
          inp.remove();
          if (!f) return;
          void readFileAsSafeAsset(f, 'image', createId('img')).then(async rec => {
            assetCache.put(rec);
            draft.imageAssetId = rec.id;
            imgLbl.textContent = rec.name;
            try { await saveAsset(rec); } catch { /* surfaced via toast */ }
            this.notify(`Attached image "${rec.name}"`);
          }).catch(e => this.notify((e as Error).message));
        }, { once: true });
        document.body.append(inp);
        inp.click();
      }, { icon: ImageIcon, className: 'eis-btn-sm' }),
      imgLbl,
    );

    body.append(
      g1,
      fieldWrap('Description', textArea(draft.description, v => { draft.description = v; }, 2)),
      g2,
      g3,
      g4,
      fieldWrap('Internal Notes', textArea(draft.notes, v => { draft.notes = v; }, 2)),
      imgRow,
    );

    const footer = el('div', 'eis-modal-footer');
    footer.append(
      btn('Cancel', () => dialog.close(), { className: 'eis-btn' }),
      btn(existing ? 'Save Item' : 'Add to Catalogue', () => {
        if (!draft.name.trim()) {
          this.notify('Please enter an item name.');
          nameInp.focus();
          return;
        }
        draft.name = draft.name.trim();
        draft.sku = draft.sku.trim();
        draft.updatedAt = Date.now();
        void saveCatalogItem(draft).then(res => {
          if (!res.ok) { this.notify(res.message || 'Could not save item.'); return; }
          this.notify(existing ? `Updated "${draft.name}"` : `Added "${draft.name}" to Item Manager`);
          onSaved?.(draft);
          void this.refresh();
          dialog.close();
        });
      }, { className: 'eis-btn-primary' }),
    );
    shell.append(header, body, footer);
    dialog.append(shell);
    document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove());
    dialog.showModal();
  }

  private openImportExportModal(): void {
    const dialog = el('dialog', 'eis-modal eis-modal-lg');
    const shell = el('div', 'eis-modal-shell');
    const header = el('div', 'eis-modal-header');
    header.append(
      el('h2', '', 'Import & Export Item Catalogue'),
      btn('', () => dialog.close(), { icon: X, className: 'eis-icon-btn', title: 'Close' }),
    );
    const body = el('div', 'eis-modal-body');

    const expRow = el('div', 'eis-grid-2');
    expRow.append(
      btn('Export CSV (Excel)', () => {
        const csv = exportItemsToCsv(this.items, this.categories);
        downloadBlob(`items-catalogue-${new Date().toISOString().slice(0, 10)}.csv`, new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        this.notify(`Exported ${this.items.length} item(s) to CSV`);
      }, { icon: Download, className: 'eis-btn' }),
      btn('Export JSON', () => {
        downloadJson(`items-catalogue-${new Date().toISOString().slice(0, 10)}.json`, { items: this.items, categories: this.categories });
        this.notify(`Exported ${this.items.length} item(s) to JSON`);
      }, { icon: Download, className: 'eis-btn' }),
    );
    body.append(el('div', 'eis-field-label', 'Export Catalogue'), expRow);

    const impSec = el('div', 'eis-section-block mt-3');
    impSec.append(
      el('div', 'eis-field-label', 'Import Catalogue (CSV or JSON)'),
      el('p', 'eis-muted', 'Columns: sku, name, description, category, item_type, unit, unit_price, currency, tax_rate, barcode, tags'),
    );
    const previewHost = el('div', 'mt-2');
    let dupStrategy: DuplicateStrategy = 'skip';

    const fileInp = el('input');
    fileInp.type = 'file';
    fileInp.accept = '.csv,.json,text/csv,application/json';
    fileInp.hidden = true;
    fileInp.addEventListener('change', () => {
      const f = fileInp.files?.[0];
      fileInp.value = '';
      if (!f) return;
      void f.text().then(text => {
        let rawRows: Record<string, unknown>[] = [];
        try {
          if (f.name.toLowerCase().endsWith('.json') || text.trim().startsWith('[') || text.trim().startsWith('{')) {
            const parsed = JSON.parse(text) as unknown;
            if (Array.isArray(parsed)) rawRows = parsed as Record<string, unknown>[];
            else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)) {
              rawRows = (parsed as { items: Record<string, unknown>[] }).items;
            }
          } else {
            const grid = parseCsvText(text);
            if (grid.length < 2) { this.notify('CSV has no data rows.'); return; }
            const headers = grid[0]!.map(h => h.trim().toLowerCase());
            rawRows = grid.slice(1).map(cols => {
              const obj: Record<string, unknown> = {};
              headers.forEach((h, i) => { obj[h] = cols[i] ?? ''; });
              return obj;
            });
          }
        } catch {
          this.notify('Could not parse file. Check CSV/JSON format.');
          return;
        }

        const report = buildImportPreview(rawRows, this.items);
        previewHost.replaceChildren();
        const card = el('div', 'eis-mini-card');
        card.append(
          el('strong', '', `Preview: ${report.totalRows} row(s)`),
          el('div', 'eis-muted eis-num', `Valid: ${report.validRows.length} · Duplicate SKU: ${report.duplicateRows.length} · Invalid: ${report.invalidRows.length}`),
        );
        if (report.duplicateRows.length > 0) {
          card.append(fieldWrap('Duplicate SKU Handling', selectInput<DuplicateStrategy>(dupStrategy, [
            { value: 'skip', label: 'Skip duplicates (safe default)' },
            { value: 'update', label: 'Update existing items' },
            { value: 'create-copy', label: 'Import as new copy (-COPY)' },
          ], v => { dupStrategy = v; })));
        }
        if (report.invalidRows.length > 0) {
          const warn = el('div', 'eis-alert warn mt-1');
          warn.textContent = `Skipped invalid rows: ${report.invalidRows.slice(0, 4).map(r => `Row ${r.rowIndex} (${r.errors.join(', ')})`).join('; ')}`;
          card.append(warn);
        }
        card.append(btn('Confirm Import', () => {
          void commitItemImport(report, dupStrategy, this.categories, this.items).then(res => {
            this.notify(`Imported ${res.imported}, updated ${res.updated}, skipped ${res.skipped}, invalid ${res.failed}`);
            void this.refresh();
            dialog.close();
          });
        }, { className: 'eis-btn-primary eis-btn-sm mt-2' }));
        previewHost.append(card);
      });
    });

    impSec.append(
      fileInp,
      btn('Choose CSV / JSON File', () => fileInp.click(), { icon: Upload, className: 'eis-btn mt-1' }),
      previewHost,
    );
    body.append(impSec);

    const footer = el('div', 'eis-modal-footer');
    footer.append(btn('Close', () => dialog.close(), { className: 'eis-btn-primary' }));
    shell.append(header, body, footer);
    dialog.append(shell);
    document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove());
    dialog.showModal();
  }
}
