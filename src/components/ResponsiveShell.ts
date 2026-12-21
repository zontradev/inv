import {
  Bookmark,
  Database,
  Download,
  FilePlus2,
  FileText,
  FolderOpen,
  HardDrive,
  LayoutGrid,
  ListChecks,
  Maximize2,
  MoreHorizontal,
  Package,
  Palette,
  Printer,
  Ruler,
  Save,
  ScanEye,
  Shapes,
  SlidersHorizontal,
  Type,
  Upload,
  X,
} from 'lucide';
import type { SidebarTab } from './LeftSidebar.ts';
import { btn, el, lucideIcon } from './dom.ts';

export type LayoutMode = 'mobile' | 'tablet' | 'laptop' | 'desktop' | 'ultrawide';

export function computeLayoutMode(width: number): LayoutMode {
  if (width < 600) return 'mobile';
  if (width < 1024) return 'tablet';
  if (width < 1280) return 'laptop';
  if (width < 1920) return 'desktop';
  return 'ultrawide';
}

export interface ResponsiveActions {
  onSelectTab: (tab: SidebarTab) => void;
  onToggleProps: () => void;
  onCloseAllOverlays: () => void;
  onOpenSize: () => void;
  onOpenExport: () => void;
  onPrint: () => void;
  onSave: () => void;
  onImport: () => void;
  onNew: () => void;
  onFitPage: () => void;
  onFitWidth: () => void;
  onOpenStorage: () => void;
  onModeChange: (mode: LayoutMode, prev: LayoutMode | null, shell: ResponsiveShell) => void;
}

export class ResponsiveShell {
  public mode: LayoutMode = 'desktop';
  public backdrop: HTMLElement;
  public bottomNav: HTMLElement;
  private moreSheet: HTMLElement | null = null;
  private activeBottomKey: string = 'canvas';
  private navButtons = new Map<string, HTMLButtonElement>();
  private resizeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private appRoot: HTMLElement,
    workspaceEl: HTMLElement,
    private actions: ResponsiveActions,
  ) {
    this.backdrop = el('div', 'eis-overlay-backdrop no-print');
    this.backdrop.hidden = true;
    this.backdrop.addEventListener('click', () => {
      this.closeMoreSheet();
      this.actions.onCloseAllOverlays();
    });
    workspaceEl.append(this.backdrop);

    this.bottomNav = el('nav', 'eis-mobile-bottom-nav no-print');
    this.bottomNav.setAttribute('aria-label', 'Mobile navigation');
    this.buildBottomNav();
    this.appRoot.append(this.bottomNav);

    this.applyMode(true);
    window.addEventListener('resize', this.handleResize, { passive: true });
    window.addEventListener('keydown', this.handleKeydown);

    if (typeof window.visualViewport !== 'undefined' && window.visualViewport) {
      const updateVvh = () => {
        const vv = window.visualViewport;
        if (!vv) return;
        document.documentElement.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
      };
      updateVvh();
      window.visualViewport.addEventListener('resize', updateVvh, { passive: true });
    }
  }

  private handleResize = (): void => {
    clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => this.applyMode(false), 60);
  };

  private handleKeydown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.moreSheet) {
      this.closeMoreSheet();
    }
  };

  public applyMode(initial = false): void {
    const next = computeLayoutMode(window.innerWidth);
    const prev = initial ? null : this.mode;
    if (!initial && next === this.mode) return;
    this.mode = next;
    this.appRoot.dataset.layout = next;
    document.body.dataset.layout = next;
    if (next !== 'mobile') this.closeMoreSheet();
    this.actions.onModeChange(next, prev, this);
  }

  public isOverlayMode(): boolean {
    return this.mode === 'mobile' || this.mode === 'tablet';
  }

  public setBackdropVisible(visible: boolean): void {
    this.backdrop.hidden = !visible && !this.moreSheet;
    this.backdrop.classList.toggle('visible', visible || Boolean(this.moreSheet));
  }

  public setActiveNav(key: string): void {
    this.activeBottomKey = key;
    this.navButtons.forEach((b, k) => b.classList.toggle('active', k === key));
  }

  private buildBottomNav(): void {
    const items: [string, string, typeof LayoutGrid, () => void][] = [
      ['templates', 'Templates', LayoutGrid, () => { this.closeMoreSheet(); this.actions.onSelectTab('templates'); }],
      ['elements', 'Elements', Shapes, () => { this.closeMoreSheet(); this.actions.onSelectTab('elements'); }],
      ['data', 'Data', Database, () => { this.closeMoreSheet(); this.actions.onSelectTab('data'); }],
      ['props', 'Style', SlidersHorizontal, () => { this.closeMoreSheet(); this.actions.onToggleProps(); }],
      ['more', 'More', MoreHorizontal, () => this.toggleMoreSheet()],
    ];
    items.forEach(([key, label, ic, fn]) => {
      const b = el('button', 'eis-mob-nav-btn');
      b.type = 'button';
      b.append(lucideIcon(ic, 19), el('span', '', label));
      b.addEventListener('click', fn);
      this.navButtons.set(key, b);
      this.bottomNav.append(b);
    });
  }

  public closeMoreSheet(): void {
    if (!this.moreSheet) return;
    this.moreSheet.remove();
    this.moreSheet = null;
    this.backdrop.hidden = !this.appRoot.classList.contains('drawer-overlay-open');
    this.backdrop.classList.toggle('visible', this.appRoot.classList.contains('drawer-overlay-open'));
  }

  private toggleMoreSheet(): void {
    if (this.moreSheet) {
      this.closeMoreSheet();
      return;
    }
    this.actions.onCloseAllOverlays();
    const sheet = el('div', 'eis-more-sheet no-print');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-label', 'More tools and actions');

    const grab = el('div', 'eis-sheet-grab');
    const head = el('div', 'eis-sheet-head');
    head.append(
      el('strong', '', 'Studio Tools & Actions'),
      btn('', () => this.closeMoreSheet(), { icon: X, className: 'eis-icon-btn', title: 'Close' }),
    );

    const toolsSec = el('div', 'eis-more-section');
    toolsSec.append(el('div', 'eis-field-label', 'Panels'));
    const toolsGrid = el('div', 'eis-more-grid');
    const panelItems: [SidebarTab, string, typeof ListChecks][] = [
      ['invoices', 'Invoices', FileText],
      ['item-manager', 'Item Manager', Package],
      ['sections', 'Sections', ListChecks],
      ['fonts', 'Fonts', Type],
      ['uploads', 'Uploads', Upload],
      ['brand', 'Brand', Palette],
      ['saved', 'Saved', Bookmark],
    ];
    panelItems.forEach(([tab, label, ic]) => {
      toolsGrid.append(btn(label, () => {
        this.closeMoreSheet();
        this.actions.onSelectTab(tab);
      }, { icon: ic, className: 'eis-more-tile', size: 17 }));
    });
    toolsSec.append(toolsGrid);

    const docSec = el('div', 'eis-more-section');
    docSec.append(el('div', 'eis-field-label', 'Document & Export'));
    const docGrid = el('div', 'eis-more-grid');
    const docItems: [string, typeof Ruler, () => void][] = [
      ['Page Size', Ruler, this.actions.onOpenSize],
      ['DPI / Export', ScanEye, this.actions.onOpenExport],
      ['Fit Page', Maximize2, this.actions.onFitPage],
      ['Fit Width', Maximize2, this.actions.onFitWidth],
      ['Save', Save, this.actions.onSave],
      ['Print', Printer, this.actions.onPrint],
      ['Export', Download, this.actions.onOpenExport],
      ['Import', FolderOpen, this.actions.onImport],
      ['New', FilePlus2, this.actions.onNew],
      ['Storage', HardDrive, this.actions.onOpenStorage],
    ];
    docItems.forEach(([label, ic, fn]) => {
      docGrid.append(btn(label, () => {
        this.closeMoreSheet();
        fn();
      }, { icon: ic, className: 'eis-more-tile', size: 16 }));
    });
    docSec.append(docGrid);

    sheet.append(grab, head, toolsSec, docSec);
    this.appRoot.append(sheet);
    this.moreSheet = sheet;
    this.backdrop.hidden = false;
    this.backdrop.classList.add('visible');
    this.setActiveNav('more');
    void this.activeBottomKey;
  }

  destroy(): void {
    clearTimeout(this.resizeTimer);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeydown);
    this.closeMoreSheet();
  }
}
