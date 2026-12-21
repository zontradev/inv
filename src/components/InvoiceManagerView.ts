import {
  Archive,
  Copy,
  Download,
  Eye,
  FilePlus2,
  FileText,
  FolderOpen,
  LayoutGrid,
  Link2,
  List,
  Pencil,
  RefreshCw,
  Trash2,
  X,
} from 'lucide';
import type { StudioStore } from '../state/studioStore.ts';
import type {
  ExportFileFormat,
  InvoiceExportRecord,
  InvoicePaymentStatus,
  ManagedInvoiceRecord,
} from '../types/managers.ts';
import {
  deleteManagedInvoice,
  getRetainedExportBlob,
  listAllInvoiceExports,
  listExportsForInvoice,
  listManagedInvoices,
  recordInvoiceExport,
  relinkExportFile,
  saveManagedInvoiceRecord,
  upsertManagedInvoice,
} from '../engine/storage/managersDb.ts';
import { downloadBlob } from '../engine/storage/indexedDb.ts';
import { formatBytes } from '../engine/storage/storageHealth.ts';
import { formatMoney, sanitizeFilename } from '../utils/formatters.ts';
import { createId } from '../utils/id.ts';
import { btn, el, fieldWrap, selectInput, textInput } from './dom.ts';
import { openConfirmDialog } from './modals/CustomDialog.ts';

const STATUS_LABELS: Record<InvoicePaymentStatus, string> = {
  paid: 'Paid',
  unpaid: 'Unpaid',
  'partially-paid': 'Partially Paid',
  overdue: 'Overdue',
  draft: 'Draft',
  void: 'Void',
  cancelled: 'Cancelled',
};

const PAGE_SIZE = 12;

export class InvoiceManagerView {
  private invoices: ManagedInvoiceRecord[] = [];
  private exports: InvoiceExportRecord[] = [];
  private search = '';
  private statusFilter: InvoicePaymentStatus | 'all' | 'archived' = 'all';
  private formatFilter: ExportFileFormat | 'all' = 'all';
  private currencyFilter = 'all';
  private viewMode: 'grid' | 'table' = 'grid';
  private page = 0;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private hostEl: HTMLElement | null = null;

  constructor(
    private store: StudioStore,
    private notify: (msg: string) => void,
    private onOpenInvoice: (rec: ManagedInvoiceRecord) => void,
    private onOpenExportModal: () => void,
  ) {}

  async refresh(): Promise<void> {
    const [invs, exps] = await Promise.all([listManagedInvoices(), listAllInvoiceExports()]);
    this.invoices = invs;
    this.exports = exps;
    if (this.hostEl) this.renderBody(this.hostEl);
  }

  render(container: HTMLElement): void {
    const body = el('div', 'eis-drawer-body');
    this.hostEl = body;
    container.append(body);
    this.renderBody(body);
    void this.refresh();
  }

  private getFiltered(): ManagedInvoiceRecord[] {
    const q = this.search.trim().toLowerCase();
    return this.invoices.filter(rec => {
      if (this.statusFilter === 'archived') {
        if (rec.lifecycleStatus !== 'archived') return false;
      } else {
        if (rec.lifecycleStatus === 'archived') return false;
        if (this.statusFilter !== 'all' && rec.paymentStatus !== this.statusFilter) return false;
      }
      if (this.formatFilter !== 'all' && rec.lastExportFormat !== this.formatFilter) return false;
      if (this.currencyFilter !== 'all' && rec.currency !== this.currencyFilter) return false;
      if (q && !rec.searchText.includes(q)) return false;
      return true;
    });
  }

  private renderBody(body: HTMLElement): void {
    body.replaceChildren();

    const saveCurrentBtn = btn('Save Current to Library', () => {
      void upsertManagedInvoice(this.store.state, this.store.calculation.grandTotal).then(({ result, record }) => {
        if (result.ok) {
          this.notify(`Saved "${record.invoiceNumber}" to Invoices`);
          void this.refresh();
        } else {
          this.notify(result.message || 'Could not save invoice.');
        }
      });
    }, { icon: FilePlus2, className: 'eis-btn-primary eis-btn-sm' });
    saveCurrentBtn.style.width = '100%';
    body.append(saveCurrentBtn);

    const searchInp = textInput(this.search, v => {
      clearTimeout(this.searchTimer);
      this.searchTimer = setTimeout(() => {
        this.search = v;
        this.page = 0;
        this.renderList(listHost);
      }, 150);
    }, 'Search #, customer, title, item...');
    searchInp.classList.add('mt-2');
    body.append(searchInp);

    // Filter row
    const currencies = [...new Set(this.invoices.map(i => i.currency))];
    const filterGrid = el('div', 'eis-grid-2 mt-1');
    filterGrid.append(
      selectInput(this.statusFilter, [
        { value: 'all', label: 'All Active' },
        { value: 'paid', label: 'Paid' },
        { value: 'unpaid', label: 'Unpaid' },
        { value: 'partially-paid', label: 'Partially Paid' },
        { value: 'overdue', label: 'Overdue' },
        { value: 'draft', label: 'Draft' },
        { value: 'void', label: 'Void' },
        { value: 'cancelled', label: 'Cancelled' },
        { value: 'archived', label: 'Archived' },
      ], v => { this.statusFilter = v as typeof this.statusFilter; this.page = 0; this.renderList(listHost); }),
      selectInput(this.formatFilter, [
        { value: 'all', label: 'Any Format' },
        { value: 'pdf', label: 'PDF' },
        { value: 'png', label: 'PNG' },
        { value: 'jpeg', label: 'JPEG' },
        { value: 'svg', label: 'SVG' },
      ], v => { this.formatFilter = v as typeof this.formatFilter; this.page = 0; this.renderList(listHost); }),
    );
    body.append(filterGrid);

    const bar = el('div', 'eis-spread mt-2 mb-1');
    const curSel = currencies.length > 1
      ? selectInput(this.currencyFilter, [{ value: 'all', label: 'All Currencies' }, ...currencies.map(c => ({ value: c, label: c }))], v => {
          this.currencyFilter = v;
          this.page = 0;
          this.renderList(listHost);
        })
      : el('span', 'eis-muted eis-num', `${this.invoices.length} saved · ${this.exports.length} exports`);
    const vToggle = el('div', 'eis-inline-row');
    vToggle.style.gap = '2px';
    vToggle.append(
      btn('', () => { this.viewMode = 'grid'; this.renderBody(body); }, { icon: LayoutGrid, className: 'eis-icon-btn' + (this.viewMode === 'grid' ? ' active' : ''), title: 'Card view', size: 13 }),
      btn('', () => { this.viewMode = 'table'; this.renderBody(body); }, { icon: List, className: 'eis-icon-btn' + (this.viewMode === 'table' ? ' active' : ''), title: 'Compact table view', size: 13 }),
    );
    bar.append(curSel, vToggle);
    body.append(bar);

    const listHost = el('div', 'eis-mgr-list');
    body.append(listHost);
    this.renderList(listHost);
  }

  private renderList(host: HTMLElement): void {
    host.replaceChildren();
    const filtered = this.getFiltered();
    if (filtered.length === 0) {
      host.append(el('p', 'eis-muted mt-2', this.invoices.length === 0
        ? 'No saved invoices yet. Click "Save Current to Library" above or export any invoice to index it here.'
        : 'No invoices match the current search or filters.'));
      return;
    }

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    this.page = Math.max(0, Math.min(totalPages - 1, this.page));
    const slice = filtered.slice(this.page * PAGE_SIZE, (this.page + 1) * PAGE_SIZE);

    if (this.viewMode === 'table') {
      const wrap = el('div', 'eis-mgr-table-wrap');
      const tbl = el('table', 'eis-mgr-table');
      const thead = el('thead');
      const hr = el('tr');
      ['Invoice', 'Total', 'Status', ''].forEach(h => hr.append(el('th', '', h)));
      thead.append(hr);
      const tbody = el('tbody');
      slice.forEach(rec => {
        const tr = el('tr');
        const c1 = el('td');
        c1.append(el('strong', '', rec.invoiceNumber), el('div', 'eis-muted eis-truncate', rec.customerName));
        const c2 = el('td', 'eis-num', formatMoney(rec.totalAmount, rec.currency));
        const c3 = el('td');
        c3.append(el('span', `eis-mgr-badge status-${rec.paymentStatus}`, STATUS_LABELS[rec.paymentStatus]));
        const c4 = el('td');
        c4.append(
          btn('', () => this.openInvoiceDetailModal(rec), { icon: Eye, className: 'eis-icon-btn', title: 'Details & exports', size: 12 }),
          btn('', () => this.onOpenInvoice(rec), { icon: FolderOpen, className: 'eis-icon-btn', title: 'Open in editor', size: 12 }),
        );
        tr.append(c1, c2, c3, c4);
        tbody.append(tr);
      });
      tbl.append(thead, tbody);
      wrap.append(tbl);
      host.append(wrap);
    } else {
      slice.forEach(rec => {
        const card = el('div', 'eis-mgr-card');
        const top = el('div', 'eis-spread');
        top.append(
          el('strong', 'eis-truncate', rec.invoiceNumber),
          el('span', `eis-mgr-badge status-${rec.lifecycleStatus === 'archived' ? 'archived' : rec.paymentStatus}`, rec.lifecycleStatus === 'archived' ? 'Archived' : STATUS_LABELS[rec.paymentStatus]),
        );
        const sub = el('div', 'eis-muted eis-truncate', `${rec.customerName} · ${rec.title}`);
        const meta = el('div', 'eis-spread mt-1');
        meta.append(
          el('span', 'eis-muted eis-num', `${rec.issueDate || 'No date'}${rec.lastExportFormat ? ` · ${rec.lastExportFormat.toUpperCase()}` : ''}`),
          el('strong', 'eis-num', formatMoney(rec.totalAmount, rec.currency)),
        );
        const acts = el('div', 'eis-inline-row mt-1');
        acts.style.gap = '3px';
        acts.append(
          btn('Open', () => this.onOpenInvoice(rec), { icon: FolderOpen, className: 'eis-btn-xs', size: 11 }),
          btn('Details', () => this.openInvoiceDetailModal(rec), { icon: Eye, className: 'eis-btn-xs', size: 11 }),
          btn('', () => {
            const copy: ManagedInvoiceRecord = {
              ...structuredClone(rec),
              id: createId('inv'),
              invoiceNumber: `${rec.invoiceNumber}-COPY`,
              lifecycleStatus: 'active',
              paymentStatus: 'draft',
              createdAt: Date.now(),
              updatedAt: Date.now(),
            };
            void saveManagedInvoiceRecord(copy).then(() => {
              this.notify(`Duplicated "${rec.invoiceNumber}"`);
              void this.refresh();
            });
          }, { icon: Copy, className: 'eis-icon-btn', title: 'Duplicate', size: 12 }),
          btn('', () => {
            const nextStatus = rec.lifecycleStatus === 'archived' ? 'active' : 'archived';
            void saveManagedInvoiceRecord({ ...rec, lifecycleStatus: nextStatus, updatedAt: Date.now() }).then(() => {
              this.notify(nextStatus === 'archived' ? 'Moved to archive' : 'Restored from archive');
              void this.refresh();
            });
          }, { icon: Archive, className: 'eis-icon-btn', title: rec.lifecycleStatus === 'archived' ? 'Restore' : 'Archive', size: 12 }),
          btn('', () => {
            void openConfirmDialog({
              title: 'Delete Invoice',
              message: `Delete invoice "${rec.invoiceNumber}" and its export history? This action cannot be undone.`,
              confirmLabel: 'Delete',
              danger: true,
            }).then(ok => {
              if (!ok) return;
              void deleteManagedInvoice(rec.id).then(() => {
                this.notify(`Deleted "${rec.invoiceNumber}"`);
                void this.refresh();
              });
            });
          }, { icon: Trash2, className: 'eis-icon-btn danger', title: 'Delete', size: 12 }),
        );
        card.append(top, sub, meta, acts);
        host.append(card);
      });
    }

    if (totalPages > 1) {
      const pager = el('div', 'eis-spread mt-2');
      const prev = btn('Prev', () => { this.page--; this.renderList(host); }, { className: 'eis-btn-xs', disabled: this.page === 0 });
      const next = btn('Next', () => { this.page++; this.renderList(host); }, { className: 'eis-btn-xs', disabled: this.page >= totalPages - 1 });
      pager.append(prev, el('span', 'eis-muted eis-num', `${this.page + 1} / ${totalPages}`), next);
      host.append(pager);
    }
  }

  private openInvoiceDetailModal(rec: ManagedInvoiceRecord): void {
    const dialog = el('dialog', 'eis-modal eis-modal-lg');
    const shell = el('div', 'eis-modal-shell');
    const header = el('div', 'eis-modal-header');
    const tw = el('div');
    tw.append(
      el('h2', '', `${rec.invoiceNumber} — ${rec.title}`),
      el('p', 'eis-muted', `${rec.customerName} · Created ${new Date(rec.createdAt).toLocaleString()}`),
    );
    header.append(tw, btn('', () => dialog.close(), { icon: X, className: 'eis-icon-btn', title: 'Close' }));

    const body = el('div', 'eis-modal-body');
    const topGrid = el('div', 'eis-grid-2');
    const nameInp = textInput(rec.invoiceNumber, () => {});
    const statusSel = selectInput<InvoicePaymentStatus>(rec.paymentStatus, Object.entries(STATUS_LABELS).map(([value, label]) => ({ value: value as InvoicePaymentStatus, label })), () => {});
    topGrid.append(fieldWrap('Invoice Number / Name', nameInp), fieldWrap('Payment Status', statusSel));
    body.append(
      topGrid,
      btn('Save Changes', () => {
        const updated: ManagedInvoiceRecord = {
          ...rec,
          invoiceNumber: nameInp.value.trim() || rec.invoiceNumber,
          paymentStatus: statusSel.value as InvoicePaymentStatus,
          updatedAt: Date.now(),
        };
        void saveManagedInvoiceRecord(updated).then(() => {
          this.notify('Invoice updated');
          void this.refresh();
          dialog.close();
        });
      }, { icon: Pencil, className: 'eis-btn-sm' }),
    );

    // Structured raw invoice data fallback (always accessible even if exported PDF is missing!)
    const inv = rec.invoiceSnapshot;
    const rawSec = el('div', 'eis-section-block mt-3');
    rawSec.append(el('div', 'eis-field-label', 'Saved Invoice Source Data (Independent of Exported Files)'));
    const infoCard = el('div', 'eis-mini-card');
    infoCard.append(
      el('div', '', `From: ${inv.business.name || '—'}  |  To: ${inv.client.name || inv.client.company || '—'}`),
      el('div', 'eis-muted eis-num', `Issued: ${inv.issueDate || '—'}  ·  Due: ${inv.dueDate || '—'}  ·  Items: ${inv.items.length}`),
    );
    const itemsTbl = el('table', 'eis-mgr-table mt-1');
    const th = el('tr');
    ['Description', 'Qty', 'Price', 'Tax'].forEach(h => th.append(el('th', '', h)));
    const tb = el('tbody');
    inv.items.slice(0, 15).forEach(it => {
      const tr = el('tr');
      tr.append(
        el('td', '', it.description || 'Item'),
        el('td', 'eis-num', String(it.quantity)),
        el('td', 'eis-num', formatMoney(it.price, rec.currency)),
        el('td', 'eis-num', `${it.tax ?? inv.settings.taxRate}%`),
      );
      tb.append(tr);
    });
    itemsTbl.append(el('thead'), tb);
    itemsTbl.querySelector('thead')!.append(th);
    infoCard.append(itemsTbl);
    if (inv.items.length > 15) infoCard.append(el('div', 'eis-muted mt-1', `…and ${inv.items.length - 15} more item(s).`));
    infoCard.append(el('div', 'eis-spread mt-2', `Grand Total: ${formatMoney(rec.totalAmount, rec.currency)}`));
    rawSec.append(infoCard);
    body.append(rawSec);

    // Export history + relink / regenerate
    const expSec = el('div', 'eis-section-block mt-3');
    expSec.append(el('div', 'eis-field-label', 'Export History'));
    const expHost = el('div');
    expSec.append(expHost);

    const renderExports = async () => {
      expHost.replaceChildren();
      const list = await listExportsForInvoice(rec.id);
      if (list.length === 0) {
        expHost.append(el('p', 'eis-muted', 'No exported files logged yet for this invoice.'));
        return;
      }
      list.forEach(ex => {
        const row = el('div', 'eis-mini-card');
        const top = el('div', 'eis-spread');
        top.append(
          el('strong', 'eis-truncate', ex.relinkedFileName || ex.filename),
          el('span', `eis-mgr-badge status-${ex.status === 'missing' ? 'overdue' : 'paid'}`, ex.status === 'relinked' ? 'Relinked' : ex.status === 'available' ? 'Available' : 'Missing File'),
        );
        row.append(
          top,
          el('div', 'eis-muted eis-num', `${ex.format.toUpperCase()} · ${formatBytes(ex.sizeBytes)} · ${new Date(ex.exportedAt).toLocaleString()}`),
        );
        const acts = el('div', 'eis-inline-row mt-1');
        if (ex.blobKey) {
          acts.append(btn('Download Again', () => {
            void getRetainedExportBlob(ex.blobKey).then(blob => {
              if (!blob) { this.notify('File blob is no longer available — use Regenerate.'); return; }
              downloadBlob(ex.relinkedFileName || ex.filename, blob);
            });
          }, { icon: Download, className: 'eis-btn-xs' }));
        }
        acts.append(
          btn('Locate / Relink', () => {
            const inp = el('input');
            inp.type = 'file';
            inp.hidden = true;
            inp.accept = '.pdf,.png,.jpg,.jpeg,.svg';
            inp.addEventListener('change', () => {
              const f = inp.files?.[0];
              inp.remove();
              if (!f) return;
              void relinkExportFile(ex.id, f).then(res => {
                if (res.ok) {
                  this.notify(`Relinked "${f.name}"`);
                  void renderExports();
                } else {
                  this.notify(res.message || 'Relink failed.');
                }
              });
            }, { once: true });
            document.body.append(inp);
            inp.click();
          }, { icon: Link2, className: 'eis-btn-xs' }),
          btn('Regenerate', () => {
            dialog.close();
            this.onOpenInvoice(rec);
            this.onOpenExportModal();
          }, { icon: RefreshCw, className: 'eis-btn-xs' }),
        );
        row.append(acts);
        expHost.append(row);
      });
    };
    void renderExports();
    body.append(expSec);

    const footer = el('div', 'eis-modal-footer');
    footer.append(
      btn('Open in Editor', () => { dialog.close(); this.onOpenInvoice(rec); }, { icon: FolderOpen, className: 'eis-btn' }),
      btn('Export JSON Record', () => {
        const blob = new Blob([JSON.stringify(rec, null, 2)], { type: 'application/json' });
        const fn = `${sanitizeFilename(rec.invoiceNumber)}.invoice.json`;
        void recordInvoiceExport(rec.workspaceSnapshot ?? this.store.state, rec.totalAmount, 'svg', fn).catch(() => {});
        downloadBlob(fn, blob);
      }, { icon: FileText, className: 'eis-btn' }),
      btn('Close', () => dialog.close(), { className: 'eis-btn-primary' }),
    );
    shell.append(header, body, footer);
    dialog.append(shell);
    document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove());
    dialog.showModal();
  }
}
