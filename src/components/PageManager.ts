import {
  ArrowDownToLine,
  ArrowUpToLine,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Columns2,
  Copy,
  Image as ImageIcon,
  Plus,
  Rows2,
  Tag,
  Trash2,
} from 'lucide';
import type { StudioStore } from '../state/studioStore.ts';
import type { WorkspacePage } from '../types/template.ts';
import { paginateDocument } from '../engine/canvas/paginateDocument.ts';
import { renderPageToCanvas } from '../engine/canvas/renderer.ts';
import { btn, el, lucideIcon } from './dom.ts';

export type PmOrientation = 'horizontal' | 'vertical';
export type PmPosition = 'top' | 'bottom';
export type PmViewMode = 'view' | 'label';

interface PmPrefs {
  orientation: PmOrientation;
  position: PmPosition;
  viewMode: PmViewMode;
  minimized: boolean;
}

const PREFS_KEY = 'eis_page_manager_prefs_v1';

function loadPrefs(): PmPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<PmPrefs>;
      return {
        orientation: p.orientation === 'vertical' ? 'vertical' : 'horizontal',
        position: p.position === 'top' ? 'top' : 'bottom',
        viewMode: p.viewMode === 'label' ? 'label' : 'view',
        minimized: Boolean(p.minimized),
      };
    }
  } catch { /* ignore */ }
  return { orientation: 'horizontal', position: 'bottom', viewMode: 'view', minimized: false };
}

function savePrefs(prefs: PmPrefs): void {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
}

export class PageManager {
  public root: HTMLElement;
  private controls = el('div', 'eis-pm-controls');
  private strip = el('div', 'eis-pm-strip');
  private activeCanvasMap = new Map<string, HTMLCanvasElement>();
  private renderTimer: ReturnType<typeof setTimeout> | undefined;
  private prefs: PmPrefs;

  constructor(
    private hostContainer: HTMLElement,
    private store: StudioStore,
    private onSwitchPage: () => void,
    private notify: (msg: string) => void,
  ) {
    this.prefs = loadPrefs();
    this.root = el('div', 'eis-page-manager no-print');
    this.root.setAttribute('aria-label', 'Page manager');
    this.root.append(this.controls, this.strip);
    this.hostContainer.append(this.root);
    this.applyHostLayout();
    this.render();
  }

  private updatePrefs(patch: Partial<PmPrefs>): void {
    this.prefs = { ...this.prefs, ...patch };
    savePrefs(this.prefs);
    this.applyHostLayout();
    this.render();
  }

  private applyHostLayout(): void {
    const { orientation, position, viewMode, minimized } = this.prefs;
    this.hostContainer.dataset.pmOrientation = orientation;
    this.hostContainer.dataset.pmPosition = position;
    this.root.classList.toggle('is-vertical', orientation === 'vertical');
    this.root.classList.toggle('is-horizontal', orientation === 'horizontal');
    this.root.classList.toggle('is-top', position === 'top');
    this.root.classList.toggle('is-bottom', position === 'bottom');
    this.root.classList.toggle('is-label', viewMode === 'label');
    this.root.classList.toggle('is-minimized', minimized);
  }

  scheduleActiveThumbRefresh(): void {
    if (this.prefs.viewMode !== 'view' || this.prefs.minimized) return;
    if (this.store.ensurePages().length <= 1) return;
    clearTimeout(this.renderTimer);
    this.renderTimer = setTimeout(() => this.drawActiveThumbnail(), 90);
  }

  private drawThumbnail(canvas: HTMLCanvasElement, page: WorkspacePage, isActive: boolean): void {
    const doc = isActive ? this.store.state.document : page.document;
    const elements = isActive ? this.store.state.elements : page.elements;
    const invoice = isActive ? this.store.state.invoice : page.invoice;
    const table = isActive ? this.store.state.table : page.table;
    const brand = isActive ? this.store.state.brand : page.brand;
    const calc = isActive ? this.store.calculation : this.store.workerClient.calculateSync(invoice);

    const maxH = 52;
    const maxW = 52;
    const aspect = doc.widthMm / Math.max(1, doc.heightMm);
    let cssW = Math.round(maxH * aspect);
    let cssH = maxH;
    if (cssW > maxW) {
      cssW = maxW;
      cssH = Math.max(24, Math.round(maxW / Math.max(0.2, aspect)));
    }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    const bw = Math.max(1, Math.round(cssW * dpr));
    const bh = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const plan = paginateDocument(doc, elements, invoice, table)[0]!;
    renderPageToCanvas(ctx, doc, elements, invoice, table, calc, brand, {
      pxPerMm: bw / Math.max(1, doc.widthMm),
      pagePlan: plan,
      showGuides: false,
      showSelection: false,
    });
  }

  private drawActiveThumbnail(): void {
    const pages = this.store.ensurePages();
    const activeIdx = this.store.getActivePageIndex();
    const activePage = pages[activeIdx];
    if (!activePage) return;
    const c = this.activeCanvasMap.get(activePage.id);
    if (c) this.drawThumbnail(c, activePage, true);
  }

  private getCollapseIcon() {
    const { orientation, position, minimized } = this.prefs;
    if (orientation === 'horizontal') {
      if (position === 'bottom') return minimized ? ChevronUp : ChevronDown;
      return minimized ? ChevronDown : ChevronUp;
    }
    if (position === 'top') return minimized ? ChevronRight : ChevronLeft;
    return minimized ? ChevronLeft : ChevronRight;
  }

  private renderControls(totalPages: number, activeIdx: number): void {
    this.controls.replaceChildren();
    const { orientation, position, viewMode, minimized } = this.prefs;

    const collapseBtn = btn('', () => {
      this.updatePrefs({ minimized: !minimized });
    }, {
      icon: this.getCollapseIcon(),
      className: 'eis-pm-ctrl-btn',
      title: minimized ? 'Expand page manager' : 'Minimize page manager',
      size: 13,
    });

    const summary = el('span', 'eis-pm-summary eis-num', `${activeIdx + 1}/${totalPages}`);

    if (minimized) {
      this.controls.append(collapseBtn, summary);
      return;
    }

    const orientBtn = btn('', () => {
      this.updatePrefs({ orientation: orientation === 'horizontal' ? 'vertical' : 'horizontal' });
    }, {
      icon: orientation === 'horizontal' ? Columns2 : Rows2,
      className: 'eis-pm-ctrl-btn',
      title: orientation === 'horizontal' ? 'Switch to Vertical' : 'Switch to Horizontal',
      size: 12,
    });

    const posBtn = btn('', () => {
      this.updatePrefs({ position: position === 'bottom' ? 'top' : 'bottom' });
    }, {
      icon: position === 'bottom' ? ArrowUpToLine : ArrowDownToLine,
      className: 'eis-pm-ctrl-btn',
      title: orientation === 'horizontal'
        ? (position === 'bottom' ? 'Move to Top' : 'Move to Bottom')
        : (position === 'bottom' ? 'Move to Left' : 'Move to Right'),
      size: 12,
    });

    const modeBtn = btn('', () => {
      this.updatePrefs({ viewMode: viewMode === 'view' ? 'label' : 'view' });
    }, {
      icon: viewMode === 'view' ? Tag : ImageIcon,
      className: 'eis-pm-ctrl-btn' + (viewMode === 'label' ? ' active' : ''),
      title: viewMode === 'view' ? 'Switch to Label box (minimal page numbers)' : 'Switch to View box (thumbnails)',
      size: 12,
    });

    this.controls.append(collapseBtn, orientBtn, posBtn, modeBtn);
  }

  render(): void {
    const pages = this.store.ensurePages();
    const activeIdx = this.store.getActivePageIndex();

    // Default hidden when there is only 1 page
    if (pages.length <= 1) {
      this.root.hidden = true;
      return;
    }
    this.root.hidden = false;
    this.applyHostLayout();
    this.renderControls(pages.length, activeIdx);

    this.strip.replaceChildren();
    this.activeCanvasMap.clear();
    if (this.prefs.minimized) return;

    const isLabel = this.prefs.viewMode === 'label';

    pages.forEach((page, i) => {
      const isActive = i === activeIdx;
      const card = el('div', (isLabel ? 'eis-pm-label-box' : 'eis-pm-card') + (isActive ? ' active' : ''));
      card.title = `${page.activeTemplateName || page.name} (${page.document.format})`;

      if (isLabel) {
        card.append(el('span', 'eis-pm-label-num eis-num', String(i + 1)));
      } else {
        const thumb = el('canvas', 'eis-pm-thumb');
        this.activeCanvasMap.set(page.id, thumb);
        this.drawThumbnail(thumb, page, isActive);
        const badge = el('span', 'eis-pm-num eis-num', String(i + 1));
        card.append(thumb, badge);
      }

      const actions = el('div', 'eis-pm-actions');
      const dupBtn = btn('', () => {
        if (this.store.duplicatePage(i)) {
          this.onSwitchPage();
          this.notify(`Duplicated page ${i + 1}`);
        }
      }, { icon: Copy, className: 'eis-pm-act-btn', title: `Duplicate page ${i + 1}`, size: 10 });
      dupBtn.addEventListener('click', e => e.stopPropagation());
      actions.append(dupBtn);

      if (pages.length > 1) {
        const delBtn = btn('', () => {
          if (this.store.deletePage(i)) {
            this.onSwitchPage();
            this.notify(`Deleted page ${i + 1}`);
          }
        }, { icon: Trash2, className: 'eis-pm-act-btn danger', title: `Delete page ${i + 1}`, size: 10 });
        delBtn.addEventListener('click', e => e.stopPropagation());
        actions.append(delBtn);
      }

      card.addEventListener('click', () => {
        if (this.store.switchPage(i)) {
          this.onSwitchPage();
          this.notify(`Switched to page ${i + 1} of ${pages.length}`);
        }
      });

      card.append(actions);
      this.strip.append(card);
    });

    const addBtn = el('button', isLabel ? 'eis-pm-add-label' : 'eis-pm-add');
    addBtn.type = 'button';
    addBtn.title = 'Duplicate active page as a new page';
    addBtn.append(lucideIcon(Plus, isLabel ? 12 : 14));
    if (!isLabel) addBtn.append(el('span', '', 'Add'));
    addBtn.addEventListener('click', () => {
      if (this.store.duplicatePage(activeIdx)) {
        this.onSwitchPage();
        this.notify(`Added page ${this.store.ensurePages().length}`);
      }
    });
    this.strip.append(addBtn);
  }
}
