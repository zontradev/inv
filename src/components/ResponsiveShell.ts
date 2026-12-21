import {
  Bookmark,
  Download,
  FilePlus2,
  FileText,
  FolderKanban,
  FolderOpen,
  HardDrive,
  Layers,
  LayoutGrid,
  ListChecks,
  Maximize2,
  Package,
  Palette,
  Printer,
  Ruler,
  Save,
  ScanEye,
  Shapes,
  Table2,
  Type,
  Upload,
  X,
} from 'lucide';
import type { SidebarTab } from './LeftSidebar.ts';
import { btn, createBrandLogoSvg, el, lucideIcon } from './dom.ts';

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
  onOpenLayers: () => void;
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
  private menuDrawer: HTMLElement | null = null;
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
      this.closeMenuDrawer();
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
    if (e.key === 'Escape' && this.menuDrawer) {
      this.closeMenuDrawer();
    }
  };

  public applyMode(initial = false): void {
    const next = computeLayoutMode(window.innerWidth);
    const prev = initial ? null : this.mode;
    if (!initial && next === this.mode) return;
    this.mode = next;
    this.appRoot.dataset.layout = next;
    document.body.dataset.layout = next;
    if (next !== 'mobile') this.closeMenuDrawer();
    this.actions.onModeChange(next, prev, this);
  }

  public isOverlayMode(): boolean {
    return this.mode === 'mobile' || this.mode === 'tablet';
  }

  public setBackdropVisible(visible: boolean): void {
    const show = visible || Boolean(this.menuDrawer);
    this.backdrop.hidden = !show;
    this.backdrop.classList.toggle('visible', show);
  }

  public setActiveNav(key: string): void {
    this.navButtons.forEach((b, k) => b.classList.toggle('active', k === key));
  }

  private buildBottomNav(): void {
    const items: [string, string, typeof LayoutGrid, () => void][] = [
      ['templates', 'Templates', LayoutGrid, () => { this.closeMenuDrawer(); this.actions.onSelectTab('templates'); }],
      ['elements', 'Elements', Shapes, () => { this.closeMenuDrawer(); this.actions.onSelectTab('elements'); }],
      ['layers', 'Layers', Layers, () => { this.closeMenuDrawer(); this.actions.onOpenLayers(); }],
      ['style', 'Style', Palette, () => { this.closeMenuDrawer(); this.actions.onSelectTab('brand'); }],
      ['data', 'Data', Table2, () => { this.closeMenuDrawer(); this.actions.onSelectTab('data'); }],
    ];
    items.forEach(([key, label, ic, fn]) => {
      const b = el('button', 'eis-mob-nav-btn');
      b.type = 'button';
      b.append(lucideIcon(ic, 20), el('span', '', label));
      b.addEventListener('click', fn);
      this.navButtons.set(key, b);
      this.bottomNav.append(b);
    });
  }

  public closeMenuDrawer(): void {
    if (!this.menuDrawer) return;
    this.menuDrawer.remove();
    this.menuDrawer = null;
    const open = this.appRoot.classList.contains('drawer-overlay-open');
    this.backdrop.hidden = !open;
    this.backdrop.classList.toggle('visible', open);
  }

  public openMenuDrawer(): void {
    if (this.menuDrawer) {
      this.closeMenuDrawer();
      return;
    }
    this.actions.onCloseAllOverlays();

    const drawer = el('aside', 'eis-menu-drawer no-print');
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-label', 'Studio navigation menu');

    const head = el('div', 'eis-menu-drawer-head');
    const brandRow = el('div', 'eis-inline-row');
    brandRow.style.gap = '8px';
    brandRow.append(createBrandLogoSvg(24), el('strong', '', 'Elite Invoice Studio'));
    head.append(brandRow, btn('', () => this.closeMenuDrawer(), { icon: X, className: 'eis-icon-btn', title: 'Close menu' }));

    const body = el('div', 'eis-menu-drawer-body');

    const mkGroup = (label: string, entries: [string, typeof LayoutGrid, () => void][]) => {
      const sec = el('div', 'eis-menu-group');
      sec.append(el('div', 'eis-field-label', label));
      entries.forEach(([title, ic, fn]) => {
        const row = el('button', 'eis-menu-item');
        row.type = 'button';
        row.append(lucideIcon(ic, 17), el('span', '', title));
        row.addEventListener('click', () => {
          this.closeMenuDrawer();
          fn();
        });
        sec.append(row);
      });
      return sec;
    };

    body.append(
      mkGroup('Workspace', [
        ['Projects', FolderKanban, () => this.actions.onSelectTab('projects')],
        ['Templates', LayoutGrid, () => this.actions.onSelectTab('templates')],
        ['Elements', Shapes, () => this.actions.onSelectTab('elements')],
        ['Sections', ListChecks, () => this.actions.onSelectTab('sections')],
        ['Invoice Data & Table', Table2, () => this.actions.onSelectTab('data')],
        ['Item Manager', Package, () => this.actions.onSelectTab('item-manager')],
        ['Invoices', FileText, () => this.actions.onSelectTab('invoices')],
      ]),
      mkGroup('Design & Assets', [
        ['Font Manager', Type, () => this.actions.onSelectTab('fonts')],
        ['Upload & Media', Upload, () => this.actions.onSelectTab('uploads')],
        ['Brand & Style', Palette, () => this.actions.onSelectTab('brand')],
        ['Saved Designs', Bookmark, () => this.actions.onSelectTab('saved')],
      ]),
      mkGroup('Document & Backup', [
        ['Page Size & Margins', Ruler, this.actions.onOpenSize],
        ['Resolution / Export', ScanEye, this.actions.onOpenExport],
        ['Fit Page', Maximize2, this.actions.onFitPage],
        ['Fit Width', Maximize2, this.actions.onFitWidth],
        ['Save Changes', Save, this.actions.onSave],
        ['Local Storage & Backup', HardDrive, this.actions.onOpenStorage],
        ['Print Preview', Printer, this.actions.onPrint],
        ['Import JSON', FolderOpen, this.actions.onImport],
        ['New Invoice', FilePlus2, this.actions.onNew],
        ['Export PDF / PNG', Download, this.actions.onOpenExport],
      ]),
    );

    drawer.append(head, body);
    this.appRoot.append(drawer);
    this.menuDrawer = drawer;
    this.backdrop.hidden = false;
    this.backdrop.classList.add('visible');
  }

  destroy(): void {
    clearTimeout(this.resizeTimer);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeydown);
    this.closeMenuDrawer();
  }
}
