import {
  Download,
  FilePlus2,
  FolderOpen,
  Lock,
  Maximize2,
  Menu,
  Minus,
  Plus,
  Printer,
  Redo2,
  Ruler,
  Save,
  ScanEye,
  SlidersHorizontal,
  Undo2,
  Unlock,
} from 'lucide';
import type { StudioStore } from '../state/studioStore.ts';
import { computeExportPlan } from '../engine/document/paperSizes.ts';
import { btn, createBrandLogoSvg, el, lucideIcon } from './dom.ts';

export interface TopBarActions {
  onNew: () => void;
  onImport: () => void;
  onSave: () => void;
  onOpenSize: () => void;
  onOpenExport: () => void;
  onPrint: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onZoomChange: (delta: number) => void;
  onFit: () => void;
  onToggleLock: () => void;
  onOpenStorage?: () => void;
  onToggleInspector?: () => void;
  onOpenMenu?: () => void;
}

export class TopBar {
  public root: HTMLElement;
  public mobUtilStrip: HTMLElement;
  private brandTitleEl = el('strong', '', 'Elite Invoice Studio');
  private statusEl = el('button', 'eis-status-pill', 'Saved locally');
  private sizeBtn: HTMLButtonElement;
  private dpiBtn: HTMLButtonElement;
  private mobSizeBtn: HTMLButtonElement;
  private mobDpiBtn: HTMLButtonElement;
  private mobZoomVal = el('button', 'eis-mob-zoom-val eis-num', '78%');
  private mobLockBtn: HTMLButtonElement;
  private zoomReadout = el('span', 'eis-zoom-val eis-num', '78%');
  private undoBtn: HTMLButtonElement;
  private redoBtn: HTMLButtonElement;
  private mobUndoBtn: HTMLButtonElement;
  private mobRedoBtn: HTMLButtonElement;
  private lockBtn: HTMLButtonElement;

  constructor(parent: HTMLElement, private store: StudioStore, actions: TopBarActions) {
    this.root = el('header', 'eis-topbar no-print');

    const brand = el('div', 'eis-brand');
    const menuBtn = btn('', () => actions.onOpenMenu?.(), {
      icon: Menu,
      className: 'eis-icon-btn eis-tb-mob-only eis-mob-menu-btn',
      title: 'Open studio menu',
      size: 20,
    });
    const logo = el('div', 'eis-brand-mark');
    logo.append(createBrandLogoSvg(26));
    const names = el('div', 'eis-brand-text');
    this.statusEl.type = 'button';
    this.statusEl.title = 'Open local storage health, projects & backup manager';
    if (actions.onOpenStorage) {
      this.statusEl.addEventListener('click', actions.onOpenStorage);
    }
    names.append(this.brandTitleEl, this.statusEl);
    brand.append(menuBtn, logo, names);

    const middle = el('div', 'eis-topbar-center');
    this.sizeBtn = btn('A4', actions.onOpenSize, { icon: Ruler, className: 'eis-pill-btn', title: 'Document size, orientation & margins' });
    this.dpiBtn = btn('300 DPI', actions.onOpenExport, { icon: ScanEye, className: 'eis-pill-btn', title: 'Resolution & export settings' });
    this.undoBtn = btn('', actions.onUndo, { icon: Undo2, className: 'eis-icon-btn', title: 'Undo (Ctrl+Z)' });
    this.redoBtn = btn('', actions.onRedo, { icon: Redo2, className: 'eis-icon-btn', title: 'Redo (Ctrl+Shift+Z)' });

    const zoomGroup = el('div', 'eis-zoom-group');
    zoomGroup.append(
      btn('', () => actions.onZoomChange(-0.12), { icon: Minus, className: 'eis-icon-btn', title: 'Zoom out' }),
      this.zoomReadout,
      btn('', () => actions.onZoomChange(0.12), { icon: Plus, className: 'eis-icon-btn', title: 'Zoom in' }),
      btn('Fit', actions.onFit, { icon: Maximize2, className: 'eis-btn-xs', title: 'Fit page to viewport' }),
    );

    middle.append(
      this.sizeBtn,
      this.dpiBtn,
      el('span', 'eis-vdiv'),
      this.undoBtn,
      this.redoBtn,
      el('span', 'eis-vdiv'),
      zoomGroup,
    );

    const right = el('div', 'eis-topbar-right');
    this.mobUndoBtn = btn('', actions.onUndo, { icon: Undo2, className: 'eis-icon-btn eis-tb-mob-only', title: 'Undo (Ctrl+Z)', size: 15 });
    this.mobRedoBtn = btn('', actions.onRedo, { icon: Redo2, className: 'eis-icon-btn eis-tb-mob-only', title: 'Redo (Ctrl+Shift+Z)', size: 15 });
    this.lockBtn = btn('Unlocked', actions.onToggleLock, {
      icon: Unlock,
      className: 'eis-lock-btn',
      title: 'Lock canvas layout to prevent accidental edits (default unlocked)',
    });
    const inspToggleBtn = btn('', () => actions.onToggleInspector?.(), {
      icon: SlidersHorizontal,
      className: 'eis-icon-btn eis-topbar-insp-btn',
      title: 'Toggle properties panel',
      size: 16,
    });
    right.append(
      this.mobUndoBtn,
      this.mobRedoBtn,
      this.lockBtn,
      inspToggleBtn,
      btn('New', actions.onNew, { icon: FilePlus2, className: 'eis-btn-ghost eis-tb-desktop', title: 'New invoice (Ctrl+N)' }),
      btn('Import', actions.onImport, { icon: FolderOpen, className: 'eis-btn-ghost eis-tb-desktop', title: 'Import JSON backup or template (Ctrl+O)' }),
      btn('Save', actions.onSave, { icon: Save, className: 'eis-btn eis-tb-laptop', title: 'Save workspace & backup (Ctrl+S)' }),
      btn('Print', actions.onPrint, { icon: Printer, className: 'eis-btn eis-tb-desktop', title: 'Print preview (Ctrl+P)' }),
      btn('Export', actions.onOpenExport, { icon: Download, className: 'eis-btn-primary eis-tb-export', title: 'Export PDF, PNG, JPEG or SVG (Ctrl+E)' }),
    );

    this.root.append(brand, middle, right);
    parent.append(this.root);

    // Slim mobile secondary utility strip (hidden on desktop/laptop/tablet)
    this.mobUtilStrip = el('div', 'eis-mob-util-strip no-print');
    const utilLeft = el('div', 'eis-mob-util-left');
    this.mobSizeBtn = btn('A4 · 210×297mm', actions.onOpenSize, { className: 'eis-mob-chip eis-num', title: 'Document size & margins' });
    this.mobDpiBtn = btn('300 DPI', actions.onOpenExport, { className: 'eis-mob-chip eis-num', title: 'Resolution & export settings' });
    utilLeft.append(this.mobSizeBtn, this.mobDpiBtn);

    const utilRight = el('div', 'eis-mob-util-right');
    const mobZoomPill = el('div', 'eis-mob-zoom-pill');
    this.mobZoomVal.type = 'button';
    this.mobZoomVal.title = 'Tap to zoom in';
    this.mobZoomVal.addEventListener('click', () => actions.onZoomChange(0.15));
    const mobFitBtn = btn('Fit', actions.onFit, { className: 'eis-mob-fit-btn', title: 'Fit page to screen' });
    mobZoomPill.append(this.mobZoomVal, el('span', 'eis-mob-pill-sep'), mobFitBtn);
    this.mobLockBtn = btn('', actions.onToggleLock, { icon: Unlock, className: 'eis-icon-btn eis-mob-lock-ic', title: 'Toggle canvas lock', size: 16 });
    utilRight.append(mobZoomPill, this.mobLockBtn);

    this.mobUtilStrip.append(utilLeft, utilRight);
    parent.append(this.mobUtilStrip);
    this.refresh();
  }

  setSaving(): void {
    this.statusEl.textContent = 'Saving...';
    this.statusEl.classList.add('saving');
    this.statusEl.classList.remove('warn');
  }

  setSaved(ok: boolean, label?: string, isWarning = false): void {
    this.statusEl.textContent = label ?? (ok ? 'Saved locally' : 'Storage unavailable');
    this.statusEl.classList.toggle('saving', !ok);
    this.statusEl.classList.toggle('warn', isWarning);
  }

  setZoom(zoom: number): void {
    const label = `${Math.round(zoom * 100)}%`;
    this.zoomReadout.textContent = label;
    this.mobZoomVal.textContent = label;
  }

  refresh(): void {
    const doc = this.store.state.document;
    const plan = computeExportPlan(doc, doc.exportSettings);
    const sizeLabel = `${doc.format} · ${Math.round(doc.widthMm)}×${Math.round(doc.heightMm)}mm`;
    const sizeSpan = this.sizeBtn.querySelector('span');
    if (sizeSpan) sizeSpan.textContent = sizeLabel;
    const mobSizeSpan = this.mobSizeBtn.querySelector('span');
    if (mobSizeSpan) mobSizeSpan.textContent = sizeLabel;

    const dpiLabel = `${plan.effectiveDpi} DPI${plan.capped ? ' (Cap)' : ''}`;
    const dpiSpan = this.dpiBtn.querySelector('span');
    if (dpiSpan) dpiSpan.textContent = dpiLabel;
    const mobDpiSpan = this.mobDpiBtn.querySelector('span');
    if (mobDpiSpan) mobDpiSpan.textContent = `${plan.effectiveDpi} DPI`;

    // Show clean document title on mobile, full studio name on desktop
    const rawTitle = (this.store.state.invoice.title || 'Invoice').trim();
    const prettyTitle = rawTitle
      .toLowerCase()
      .replace(/\b\w/g, ch => ch.toUpperCase());
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 600;
    this.brandTitleEl.textContent = isMobile ? prettyTitle : 'Elite Invoice Studio';

    const undoDisabled = !this.store.canUndo || this.store.canvasLocked;
    const redoDisabled = !this.store.canRedo || this.store.canvasLocked;
    this.undoBtn.disabled = undoDisabled;
    this.redoBtn.disabled = redoDisabled;
    this.mobUndoBtn.disabled = undoDisabled;
    this.mobRedoBtn.disabled = redoDisabled;

    const locked = this.store.canvasLocked;
    this.lockBtn.classList.toggle('locked', locked);
    this.lockBtn.setAttribute('aria-pressed', String(locked));
    this.lockBtn.title = locked
      ? 'Canvas is locked — click to unlock editing (pan & zoom still work)'
      : 'Click to lock canvas layout and prevent accidental edits';
    this.lockBtn.replaceChildren(
      lucideIcon(locked ? Lock : Unlock, 14),
      el('span', '', locked ? 'Locked' : 'Unlocked'),
    );
    this.mobLockBtn.classList.toggle('locked', locked);
    this.mobLockBtn.setAttribute('aria-pressed', String(locked));
    this.mobLockBtn.replaceChildren(lucideIcon(locked ? Lock : Unlock, 16));
  }
}
