import './styles.css';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Copy,
  Grid3X3,
  Infinity as InfinityIcon,
  LayoutGrid,
  Magnet,
  Maximize2,
  Ruler,
  Trash2,
  ZoomIn,
} from 'lucide';
import { StudioStore, createInitialWorkspace } from './state/studioStore.ts';
import {
  downloadJson,
  getStorageMeta,
  listApprovedFonts,
  listAssets,
  loadWorkspace,
  readLegacyWorkspace,
  saveUserTemplate,
  saveViewportState,
  saveWorkspaceWithStatus,
} from './engine/storage/indexedDb.ts';
import { collectReferencedAssetIds } from './engine/storage/backup.ts';
import { getStorageHealthReport, requestPersistentStorage } from './engine/storage/storageHealth.ts';
import { openStorageModal } from './components/modals/StorageModal.ts';
import { fontManager } from './engine/fonts/fontManager.ts';
import { assetCache } from './engine/storage/assetCache.ts';
import { EditorController } from './engine/canvas/editorController.ts';
import { printStudioDocument } from './engine/export/exportManager.ts';
import { renderPageToCanvas } from './engine/canvas/renderer.ts';
import { formatUnit } from './engine/document/paperSizes.ts';
import { sanitizeFilename } from './utils/formatters.ts';
import { createId, debounce } from './utils/id.ts';
import { TopBar } from './components/TopBar.ts';
import { LeftSidebar } from './components/LeftSidebar.ts';
import { RightInspector } from './components/RightInspector.ts';
import { PageManager } from './components/PageManager.ts';
import { ResponsiveShell } from './components/ResponsiveShell.ts';
import { btn, el, lucideIcon } from './components/dom.ts';
import { openDocumentSizeModal } from './components/modals/DocumentSizeModal.ts';
import { openExportModal } from './components/modals/ExportModal.ts';
import { openSaveChangesModal } from './components/modals/SaveModal.ts';
import { openConfirmDialog } from './components/modals/CustomDialog.ts';
import { openSignatureStudio } from './components/modals/SignatureModal.ts';
import { attachPanelResizers } from './components/panelResizers.ts';
import { ToolPalette } from './components/ToolPalette.ts';
import type { StudioWorkspace, TemplateDocument } from './types/template.ts';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('Application root #app missing.');

const toast = el('div', 'eis-toast no-print');
toast.setAttribute('role', 'status');
document.body.append(toast);
let toastTimer: ReturnType<typeof setTimeout> | undefined;
function notify(message: string): void {
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 3200);
}

const store = new StudioStore(createInitialWorkspace('tpl-corporate-slate'));

const fileInput = el('input');
fileInput.type = 'file';
fileInput.accept = '.json,application/json';
fileInput.hidden = true;
document.body.append(fileInput);

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  void file.text().then(async text => {
    const parsed = JSON.parse(text) as Partial<StudioWorkspace & TemplateDocument>;
    if (parsed.schemaVersion === 2 && 'metadata' in parsed && parsed.elements) {
      const tpl = parsed as TemplateDocument;
      tpl.metadata.id = createId('tpl');
      await saveUserTemplate(tpl);
      store.applyTemplate(tpl, true);
      await sidebar.refreshSavedTemplates();
      editor.fitToViewport();
      notify(`Imported template "${tpl.metadata.name}"`);
    } else if (parsed.schemaVersion === 2 && parsed.invoice && parsed.elements) {
      store.replaceDocument(parsed.document!, parsed.elements, parsed.table!, parsed.brand);
      store.mutate(w => {
        w.invoice = parsed.invoice!;
        w.activeTemplateName = parsed.activeTemplateName || 'Imported Workspace';
      }, { scope: 'data', recalc: true });
      editor.fitToViewport();
      notify('Imported workspace backup');
    } else {
      notify('Unrecognized JSON format.');
    }
  }).catch(() => notify('Failed to read JSON file.')).finally(() => { fileInput.value = ''; });
});

function formatShortTime(ts?: number): string {
  try {
    return new Date(ts ?? Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function handleSaveResult(res: { ok: boolean; error?: string; message?: string; savedAt?: number }): void {
  if (res.ok) {
    const t = formatShortTime(res.savedAt);
    topBar.setSaved(true, t ? `Saved locally · ${t}` : 'Saved locally', false);
  } else if (res.error === 'quota') {
    topBar.setSaved(false, 'Quota full — Backup!', true);
    notify(res.message || 'Storage quota exceeded. Click status to export a backup.');
  } else {
    topBar.setSaved(false, 'Storage unavailable', true);
    if (res.message) notify(res.message);
  }
}

function saveBackupNow(): void {
  openSaveChangesModal(store, downloadBackup => {
    store.markSavedCheckpoint();
    topBar.setSaving();
    void saveWorkspaceWithStatus(store.state).then(res => {
      handleSaveResult(res);
      if (downloadBackup) {
        const fname = `${sanitizeFilename(store.state.invoice.number || 'invoice')}-studio.json`;
        downloadJson(fname, store.state);
        notify(res.ok ? `Saved locally & exported ${fname}` : `Exported ${fname}`);
      } else if (res.ok) {
        notify('Changes saved locally');
      }
    });
  });
}

function createNewInvoice(): void {
  void openConfirmDialog({
    title: 'New Invoice',
    message: 'Start a new invoice using the current template design? Unsaved line items on this sheet will be reset.',
    confirmLabel: 'Create New',
  }).then(ok => {
    if (!ok) return;
    store.mutate(w => {
      const n = Number(w.invoice.number.match(/\d+$/)?.[0] ?? 1) + 1;
      w.invoice.number = `INV-${new Date().getFullYear()}-${String(n).padStart(4, '0')}`;
      w.invoice.po = '';
      w.invoice.reference = '';
      w.invoice.settings.amountPaid = 0;
      w.invoice.settings.discount = 0;
      w.invoice.settings.shipping = 0;
      w.invoice.items = [{
        id: createId('item'),
        description: 'New product or service',
        sku: '', barcode: '', unit: 'pcs', quantity: 1, price: 0, discount: 0, discountType: 'amount', tax: null, customValues: {},
      }];
    }, { scope: 'data', recalc: true });
    editor.setPage(0);
    notify('New invoice created with current design');
  });
}

const topBar = new TopBar(root, store, {
  onNew: createNewInvoice,
  onImport: () => fileInput.click(),
  onSave: saveBackupNow,
  onOpenSize: () => openDocumentSizeModal(store, notify),
  onOpenExport: () => openExportModal(store, editor.viewport.activePage, notify),
  onPrint: () => { void printStudioDocument(store.state, store.calculation); },
  onUndo: () => { if (store.undo()) notify('Undone'); },
  onRedo: () => { if (store.redo()) notify('Redone'); },
  onZoomChange: delta => editor.setZoom(editor.viewport.zoom + delta, false),
  onFit: () => editor.fitToViewport(),
  onToggleLock: () => {
    const next = !store.canvasLocked;
    store.setCanvasLocked(next);
    notify(next ? 'Canvas locked — pan and zoom still work' : 'Canvas unlocked — editing enabled');
  },
  onOpenStorage: () => {
    openStorageModal(store, notify, () => {
      editor.recomputePages();
      editor.fitToViewport();
      editor.requestRender();
      inspector.render();
      pageManager.render();
      sidebar.renderDrawer();
      refreshChrome();
    });
  },
  onToggleInspector: () => {
    const next = !inspector.panelOpen;
    if (responsive?.isOverlayMode() && next) {
      sidebar.setDrawerOpen(false);
    }
    inspector.setPanelOpen(next);
  },
  onOpenMenu: () => responsive?.openMenuDrawer(),
});

const workspace = el('main', 'eis-workspace');
const centerCol = el('section', 'eis-center-stage');
centerCol.setAttribute('aria-label', 'Invoice canvas editor');
const canvasArea = el('div', 'eis-canvas-area');
centerCol.append(canvasArea);

const statusBar = el('footer', 'eis-statusbar no-print');
const sbPage = el('span', 'eis-num', 'Page 1 of 1');
const sbSize = el('span', 'eis-num', '');
const sbCursor = el('span', 'eis-num', '0.0, 0.0 mm');
const sbStats = el('span', 'eis-num', '');
const sbEngine = el('span', 'eis-engine-badge', 'Decimal-Exact Engine');
const pagerLabel = el('button', 'eis-num eis-pager-label', '1 / 1');
pagerLabel.type = 'button';
pagerLabel.title = 'Click to cycle: Single Page → [Pages] → [∞ Infinity Canvas]';

type PageViewMode = 'single' | 'pages' | 'infinity';
let pageViewMode: PageViewMode = 'single';
let allPagesDir: 'row' | 'row-reverse' | 'column' | 'column-reverse' = 'row';
const allPagesOverlay = el('div', 'eis-all-pages-overlay hidden no-print');
const allPagesBar = el('div', 'eis-all-pages-bar');
const allPagesGrid = el('div', 'eis-all-pages-grid');
allPagesOverlay.append(allPagesBar, allPagesGrid);
canvasArea.append(allPagesOverlay);

// Compact top direction bar shown directly over the REAL live Infinity Canvas
const infinityTopBar = el('div', 'eis-infinity-topbar hidden no-print');
canvasArea.append(infinityTopBar);

const updatePagerLabel = (activeArg?: number, totalArg?: number) => {
  const active = activeArg ?? editor.viewport.activePage;
  const total = Math.max(1, totalArg ?? editor.pages.length);
  if (pageViewMode === 'single') {
    pagerLabel.textContent = `${active + 1} / ${total}`;
  } else if (pageViewMode === 'pages') {
    pagerLabel.replaceChildren(lucideIcon(LayoutGrid, 13), el('span', '', ` ${total}`));
  } else {
    pagerLabel.replaceChildren(lucideIcon(InfinityIcon, 14), el('span', '', ` ${total}`));
  }
};

const buildDirectionControls = (container: HTMLElement) => {
  container.replaceChildren();
  const dirBtn = (d: typeof allPagesDir, ic: typeof ArrowRight, tip: string) =>
    btn('', () => {
      allPagesDir = d;
      editor.setInfinityDir(d);
      allPagesGrid.style.flexDirection = d;
      renderAllPagesOverlay();
    }, { icon: ic, className: 'eis-icon-btn' + (allPagesDir === d ? ' active' : ''), title: tip, size: 14 });

  const modeBtn = (m: PageViewMode, ic: typeof LayoutGrid, tip: string) =>
    btn('', () => {
      pageViewMode = m;
      editor.setPageViewMode(m === 'infinity' ? 'infinity' : 'single');
      renderAllPagesOverlay();
    }, { icon: ic, className: 'eis-icon-btn' + (pageViewMode === m ? ' active' : ''), title: tip, size: 14 });

  container.append(
    dirBtn('row', ArrowRight, 'Flow right'),
    dirBtn('row-reverse', ArrowLeft, 'Flow left'),
    dirBtn('column', ArrowDown, 'Flow down'),
    dirBtn('column-reverse', ArrowUp, 'Flow up'),
    el('span', 'eis-vdiv'),
    modeBtn('pages', LayoutGrid, 'Pages grid'),
    modeBtn('infinity', InfinityIcon, 'Live infinity canvas'),
    btn('1/1', () => {
      pageViewMode = 'single';
      editor.setPageViewMode('single');
      renderAllPagesOverlay();
    }, { className: 'eis-btn-xs', title: 'Back to single page' }),
  );
};

const renderAllPagesOverlay = () => {
  updatePagerLabel();
  if (pageViewMode === 'single') {
    allPagesOverlay.classList.add('hidden');
    infinityTopBar.classList.add('hidden');
    return;
  }
  if (pageViewMode === 'infinity') {
    // REAL editable canvas — hide overlay, show sleek top direction bar only!
    allPagesOverlay.classList.add('hidden');
    infinityTopBar.classList.remove('hidden');
    buildDirectionControls(infinityTopBar);
    return;
  }

  // Pages grid overview mode
  infinityTopBar.classList.add('hidden');
  allPagesOverlay.classList.remove('hidden');
  buildDirectionControls(allPagesBar);

  allPagesGrid.replaceChildren();
  allPagesGrid.style.flexDirection = allPagesDir;
  const s = store.state;
  const total = Math.max(1, editor.pages.length);
  const scale = s.document.widthMm > 260 ? 1.25 : 1.6;

  for (let i = 0; i < total; i++) {
    const card = el('div', 'eis-all-page-card' + (i === editor.viewport.activePage ? ' active' : ''));
    const cvs = document.createElement('canvas');
    cvs.width = Math.max(120, Math.round(s.document.widthMm * scale));
    cvs.height = Math.max(120, Math.round(s.document.heightMm * scale));
    const ctx = cvs.getContext('2d');
    if (ctx) {
      renderPageToCanvas(ctx, s.document, s.elements, s.invoice, s.table, store.calculation, s.brand, {
        pxPerMm: scale,
        pagePlan: editor.pages[i]!,
        showGuides: false,
        showSelection: false,
      });
    }
    card.append(cvs, el('div', 'eis-all-page-cap', `${i + 1} / ${total}`));
    card.addEventListener('click', () => {
      editor.setPage(i);
      pageViewMode = 'single';
      editor.setPageViewMode('single');
      renderAllPagesOverlay();
      notify(`Switched to Page ${i + 1}`);
    });
    allPagesGrid.append(card);
  }
};

pagerLabel.addEventListener('click', () => {
  pageViewMode = pageViewMode === 'single' ? 'pages' : pageViewMode === 'pages' ? 'infinity' : 'single';
  editor.setPageViewMode(pageViewMode === 'infinity' ? 'infinity' : 'single');
  renderAllPagesOverlay();
});

let responsive: ResponsiveShell | null = null;

const sidebar = new LeftSidebar(
  workspace,
  store,
  notify,
  () => {
    if (responsive?.isOverlayMode()) sidebar.setDrawerOpen(false);
    editor.fitToViewport();
  },
  (wMm, hMm) => editor.getSmartInsertionPoint(wMm, hMm),
  onDone => inspector.openBackgroundSettings(onDone),
  open => {
    if (!responsive) return;
    if (responsive.mode === 'tablet') {
      if (open) inspector.setPanelOpen(false);
      root.classList.toggle('drawer-overlay-open', open || inspector.panelOpen);
      responsive.setBackdropVisible(open || inspector.panelOpen);
    } else if (responsive.mode === 'mobile') {
      if (open) inspector.setPanelOpen(false);
      root.classList.toggle('drawer-overlay-open', open);
      responsive.setBackdropVisible(open);
      if (!open) responsive.setActiveNav(inspector.panelOpen ? 'layers' : 'canvas');
    }
  },
  () => openExportModal(store, editor.viewport.activePage, notify),
  () => {
    editor.recomputePages();
    editor.setPage(0);
    editor.fitToViewport();
    editor.requestRender();
    inspector.render();
    pageManager.render();
    refreshChrome();
  },
);
workspace.append(centerCol);

let inspectorRef: RightInspector | null = null;
const editor = new EditorController(canvasArea, store, {
  onPageChange: (active, total) => {
    updatePagerLabel(active, total);
    sbPage.textContent = `Page ${active + 1} of ${total}`;
    inspectorRef?.render();
  },
  onZoomChange: zoom => topBar.setZoom(zoom),
  onCursorMove: (mx, my) => {
    const u = store.state.document.unit;
    sbCursor.textContent = `${formatUnit(mx, u)} , ${formatUnit(my, u)}`;
  },
  onNotify: notify,
  onEditElement: elem => {
    if (elem.kind === 'table') {
      sidebar.openDataSubTab('items');
      notify('Opened Invoice Items editor');
    } else if (elem.kind === 'totals') {
      sidebar.openDataSubTab('billing');
      notify('Opened Tax / Totals settings');
    } else if (elem.kind === 'logo') {
      sidebar.openDataSubTab('parties', 'logo');
    } else if (elem.kind === 'signature') {
      openSignatureStudio(store, notify, { initialTab: 'draw' });
    } else if (elem.kind === 'stamp') {
      openSignatureStudio(store, notify, { initialTab: 'stamp' });
    } else if (elem.kind === 'section') {
      const sec = elem.sectionId;
      if (sec === 'notes') {
        sidebar.openDataSubTab('billing', 'notes');
      } else if (sec === 'terms-conditions') {
        sidebar.openDataSubTab('billing', 'terms');
      } else if (sec === 'footer-info') {
        sidebar.openDataSubTab('billing', 'footer');
      } else if (sec === 'bank-details' || sec === 'swift-bic' || sec === 'iban' || sec === 'payment-instructions') {
        sidebar.openDataSubTab('billing', 'bank');
      } else if (sec === 'company-info') {
        sidebar.openDataSubTab('parties', 'company');
      } else if (sec === 'customer-info' || sec === 'billing-address' || sec === 'shipping-address') {
        sidebar.openDataSubTab('parties', 'customer');
      } else {
        sidebar.openDataSubTab('parties');
      }
    } else if (elem.kind === 'image') {
      sidebar.setTab('uploads', false);
      notify('Opened Upload & Media panel');
    }
  },
});

// Floating Canvas Context Bar
const floatBar = el('div', 'eis-float-bar no-print');
floatBar.append(
  btn('', () => editor.setPage(editor.viewport.activePage - 1), { icon: ChevronLeft, className: 'eis-icon-btn', title: 'Previous page', size: 14 }),
  pagerLabel,
  btn('', () => editor.setPage(editor.viewport.activePage + 1), { icon: ChevronRight, className: 'eis-icon-btn', title: 'Next page', size: 14 }),
  el('span', 'eis-vdiv'),
  btn('', () => editor.setZoom(editor.viewport.zoom + 0.18, false), { icon: ZoomIn, className: 'eis-icon-btn eis-float-mob-only', title: 'Zoom in', size: 15 }),
  btn('', () => {
    store.mutate(w => { w.document.grid.showGrid = !w.document.grid.showGrid; }, { scope: 'visual', recordUndo: false });
    notify(`Grid ${store.state.document.grid.showGrid ? 'on' : 'off'}`);
  }, { icon: Grid3X3, className: 'eis-icon-btn', title: 'Toggle grid', size: 14 }),
  btn('', () => {
    store.mutate(w => { w.document.grid.snapToGrid = !w.document.grid.snapToGrid; }, { scope: 'visual', recordUndo: false });
    notify(`Snap to grid ${store.state.document.grid.snapToGrid ? 'on' : 'off'}`);
  }, { icon: Magnet, className: 'eis-icon-btn eis-float-desk-only', title: 'Toggle snap to grid', size: 14 }),
  btn('', () => {
    store.mutate(w => { w.document.grid.showRulers = !w.document.grid.showRulers; }, { scope: 'visual', recordUndo: false });
  }, { icon: Ruler, className: 'eis-icon-btn eis-float-desk-only', title: 'Toggle rulers', size: 14 }),
  btn('', () => editor.fitToViewport(), { icon: Maximize2, className: 'eis-icon-btn eis-float-desk-only', title: 'Fit to screen', size: 14 }),
  el('span', 'eis-vdiv eis-float-desk-only'),
  btn('', () => editor.duplicateSelected(), { icon: Copy, className: 'eis-icon-btn eis-float-desk-only', title: 'Duplicate selected (Ctrl+D)', size: 14 }),
  btn('', () => editor.deleteSelected(), { icon: Trash2, className: 'eis-icon-btn danger eis-float-desk-only', title: 'Delete selected (Del)', size: 14 }),
);
canvasArea.append(floatBar);

const pageManager = new PageManager(
  centerCol,
  store,
  () => {
    editor.recomputePages();
    editor.setPage(0);
    editor.fitToViewport();
    editor.requestRender();
    inspector.render();
    refreshChrome();
  },
  notify,
);

const inspector = new RightInspector(
  workspace,
  store,
  editor,
  notify,
  fam => sidebar.openFontTesting(fam),
  open => {
    if (!responsive) return;
    if (responsive.mode === 'tablet') {
      if (open) sidebar.setDrawerOpen(false);
      root.classList.toggle('drawer-overlay-open', open || sidebar.isDrawerOpen());
      responsive.setBackdropVisible(open || sidebar.isDrawerOpen());
    } else if (responsive.mode === 'mobile') {
      if (open) sidebar.setDrawerOpen(false);
      root.classList.remove('drawer-overlay-open');
      responsive.setBackdropVisible(false);
      responsive.setActiveNav(open ? 'layers' : 'canvas');
      requestAnimationFrame(() => editor.fitToViewport());
    } else {
      requestAnimationFrame(() => editor.fitToViewport());
    }
  },
);

inspectorRef = inspector;
const toolPalette = new ToolPalette(centerCol, store, editor, notify, () => {
  editor.requestRender();
  inspector.render();
  pageManager.render();
});
void toolPalette;
attachPanelResizers(() => {
  editor.requestRender();
});

responsive = new ResponsiveShell(root, workspace, {
  onSelectTab: tab => {
    inspector.setPanelOpen(false);
    sidebar.setTab(tab, false);
    if (responsive?.mode === 'mobile') {
      const key = tab === 'templates' ? 'templates' : tab === 'elements' ? 'elements' : tab === 'brand' ? 'style' : tab === 'data' ? 'data' : 'layers';
      responsive.setActiveNav(key);
    }
  },
  onOpenLayers: () => {
    sidebar.setDrawerOpen(false);
    if (inspector.panelOpen && responsive?.mode === 'mobile') {
      inspector.setSheetDetent(inspector.sheetDetent === 'peek' ? 'expanded' : 'peek');
    } else {
      inspector.setSheetDetent('peek');
      inspector.setPanelOpen(true);
    }
    responsive?.setActiveNav('layers');
  },
  onCloseAllOverlays: () => {
    sidebar.setDrawerOpen(false);
    if (responsive?.mode !== 'mobile') {
      inspector.setPanelOpen(false);
    } else {
      inspector.setSheetDetent('peek');
    }
    root.classList.remove('drawer-overlay-open');
    responsive?.setBackdropVisible(false);
    if (responsive?.mode === 'mobile') responsive.setActiveNav('layers');
  },
  onOpenSize: () => openDocumentSizeModal(store, notify),
  onOpenExport: () => openExportModal(store, editor.viewport.activePage, notify),
  onPrint: () => { void printStudioDocument(store.state, store.calculation); },
  onSave: saveBackupNow,
  onImport: () => fileInput.click(),
  onNew: createNewInvoice,
  onFitPage: () => editor.fitToViewport(),
  onFitWidth: () => editor.fitWidthToViewport(),
  onOpenStorage: () => {
    openStorageModal(store, notify, () => {
      editor.recomputePages();
      editor.fitToViewport();
      editor.requestRender();
      inspector.render();
      pageManager.render();
      sidebar.renderDrawer();
      refreshChrome();
    });
  },
  onModeChange: (mode, _prev, shell) => {
    if (mode === 'mobile') {
      sidebar.setDrawerOpen(false);
      inspector.setSheetDetent('peek');
      inspector.setPanelOpen(true);
      root.classList.remove('drawer-overlay-open');
      shell.setBackdropVisible(false);
      shell.setActiveNav('layers');
    } else if (mode === 'tablet') {
      sidebar.setDrawerOpen(false);
      inspector.setPanelOpen(false);
      root.classList.remove('drawer-overlay-open');
      shell.setBackdropVisible(false);
    } else if (mode === 'laptop') {
      sidebar.setDrawerOpen(false);
      inspector.setPanelOpen(true);
      root.classList.remove('drawer-overlay-open');
      shell.setBackdropVisible(false);
    } else {
      sidebar.setDrawerOpen(true);
      inspector.setPanelOpen(true);
      root.classList.remove('drawer-overlay-open');
      shell.setBackdropVisible(false);
    }
    topBar.refresh();
    inspector.render();
    requestAnimationFrame(() => {
      editor.fitToViewport();
      editor.requestRender();
    });
    setTimeout(() => {
      editor.fitToViewport();
      editor.requestRender();
    }, 100);
  },
});

statusBar.append(sbPage, el('span', 'eis-vdiv-sm'), sbSize, el('span', 'eis-vdiv-sm'), sbStats, el('div', 'eis-spacer'), sbCursor, el('span', 'eis-vdiv-sm'), sbEngine);
root.append(workspace, statusBar);
// Ensure mobile bottom navigation always stays the last flex item at the very bottom
root.append(responsive.bottomNav);

function refreshChrome(): void {
  const s = store.state;
  topBar.refresh();
  sbSize.textContent = `${s.document.format}  ·  ${formatUnit(s.document.widthMm, s.document.unit)} × ${formatUnit(s.document.heightMm, s.document.unit)}`;
  sbStats.textContent = `${s.elements.length} layers  ·  ${s.invoice.items.length} items`;
  const c = store.calculation;
  sbEngine.textContent = `${c.computedBy === 'worker' ? 'Worker' : 'Decimal-Exact'}  ·  ${c.durationMs.toFixed(1)} ms`;
}

const debouncedSaveViewport = debounce(() => {
  void saveViewportState({
    zoom: editor.viewport.zoom,
    fitMode: editor.viewport.fitMode,
    panX: editor.viewport.panX,
    panY: editor.viewport.panY,
    activePage: editor.viewport.activePage,
    updatedAt: Date.now(),
  });
}, 800);

const debouncedPersist = debounce(() => {
  store.syncActivePageToList();
  void saveWorkspaceWithStatus(store.state).then(res => {
    handleSaveResult(res);
    debouncedSaveViewport();
  });
}, 1200);

store.subscribe((_state, scope) => {
  updatePagerLabel();
  refreshChrome();
  if (scope === 'selection' || scope === 'document') {
    const active = document.activeElement as HTMLElement | null;
    const typingInInspector =
      scope === 'document' &&
      Boolean(active && inspector.root.contains(active) && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT'));
    if (!typingInInspector) {
      inspector.render();
    } else {
      inspector.refreshSummary();
    }
  } else if (scope === 'calc' || scope === 'data') {
    inspector.refreshSummary();
  }
  if (scope === 'document') {
    pageManager.render();
  } else if (scope === 'visual' || scope === 'data' || scope === 'calc') {
    pageManager.scheduleActiveThumbRefresh();
  }
  sidebar.refreshIfNeeded(scope);
  topBar.setSaving();
  debouncedPersist();
});

// Global shortcuts (avoids altering primary browser shortcuts)
window.addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]')) return;
  const target = e.target as HTMLElement | null;
  const isTyping =
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    Boolean(target?.isContentEditable);

  const k = e.key.toLowerCase();
  const hasMod = e.ctrlKey || e.metaKey;

  if (hasMod && !e.altKey) {
    if (k === 'o') { e.preventDefault(); fileInput.click(); }
    else if (k === 's') { e.preventDefault(); saveBackupNow(); }
    else if (k === 'e') { e.preventDefault(); openExportModal(store, editor.viewport.activePage, notify); }
    else if (k === 'p') { e.preventDefault(); void printStudioDocument(store.state, store.calculation); }
    else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); if (!store.canvasLocked) store.redo(); }
    else if (k === 'z') { e.preventDefault(); if (!store.canvasLocked) store.undo(); }
    else if (k === 'i' && !e.shiftKey && !isTyping) {
      e.preventDefault();
      toggleSelectedVisibility();
    } else if (k === 'l' && e.shiftKey) {
      e.preventDefault();
      store.setCanvasLocked(!store.canvasLocked);
      notify(store.canvasLocked ? 'Canvas locked' : 'Canvas unlocked');
    } else if (
      e.key === 'ArrowUp' ||
      e.key === 'ArrowDown' ||
      e.key === 'ArrowLeft' ||
      e.key === 'ArrowRight'
    ) {
      e.preventDefault();
      e.stopPropagation();
      moveFocusWithArrows(e.key);
    }
    return;
  }

  if (e.altKey && (e.key === '-' || e.code === 'Minus' || k === 'h')) {
    e.preventDefault();
    toggleSelectedVisibility();
    return;
  }

  if (isTyping || hasMod) return;

  if (e.altKey && e.shiftKey && k === 'l') {
    e.preventDefault();
    toggleSelectedLock();
  } else if (!e.altKey && e.key === '-') {
    e.preventDefault();
    editor.setZoom(Math.max(0.25, editor.viewport.zoom / 1.15), false);
    refreshChrome();
  } else if (!e.altKey && (e.key === '+' || e.key === '=')) {
    e.preventDefault();
    editor.setZoom(Math.min(4, editor.viewport.zoom * 1.15), false);
    refreshChrome();
  } else if (!e.altKey && e.key === '0') {
    e.preventDefault();
    editor.fitToViewport();
    refreshChrome();
  } else if (!e.altKey && k === 'g') {
    e.preventDefault();
    store.mutate(w => { w.document.grid.showGrid = !w.document.grid.showGrid; }, { scope: 'document', recordUndo: false });
    notify(store.state.document.grid.showGrid ? 'Grid shown' : 'Grid hidden');
  } else if (!e.altKey && k === 'r') {
    e.preventDefault();
    store.mutate(w => { w.document.grid.showRulers = !w.document.grid.showRulers; }, { scope: 'document', recordUndo: false });
    notify(store.state.document.grid.showRulers ? 'Rulers shown' : 'Rulers hidden');
  } else if (!e.altKey && k === 'm') {
    e.preventDefault();
    store.mutate(w => { w.document.grid.snapToGrid = !w.document.grid.snapToGrid; }, { scope: 'document', recordUndo: false });
    notify(store.state.document.grid.snapToGrid ? 'Snap to grid enabled' : 'Snap to grid disabled');
  } else if (!e.altKey && e.key === '[') {
    e.preventDefault();
    if (!store.canvasLocked && store.selectedIds.length > 0) {
      const ids = new Set(store.selectedIds);
      store.mutate(w => {
        for (const item of w.elements) {
          if (ids.has(item.id)) item.zIndex = Math.max(0, (item.zIndex ?? 0) - 1);
        }
      }, { scope: 'visual' });
      notify('Sent block backward');
    }
  } else if (!e.altKey && e.key === ']') {
    e.preventDefault();
    if (!store.canvasLocked && store.selectedIds.length > 0) {
      const ids = new Set(store.selectedIds);
      store.mutate(w => {
        for (const item of w.elements) {
          if (ids.has(item.id)) item.zIndex = (item.zIndex ?? 0) + 1;
        }
      }, { scope: 'visual' });
      notify('Brought block forward');
    }
  }
}, true);

function toggleSelectedVisibility(): void {
  if (store.canvasLocked) {
    notify('Canvas is locked');
    return;
  }
  const ids = [...store.selectedIds];
  if (ids.length === 0) {
    notify('Select a block to hide or show');
    return;
  }
  const anyVisible = ids.some(id => store.state.elements.find(el => el.id === id)?.visible !== false);
  const nextVisible = !anyVisible;
  store.mutate(w => {
    for (const item of w.elements) {
      if (ids.includes(item.id)) item.visible = nextVisible;
    }
  }, { scope: 'visual' });
  notify(nextVisible ? `Shown ${ids.length} block${ids.length > 1 ? 's' : ''}` : `Hidden ${ids.length} block${ids.length > 1 ? 's' : ''}`);
}

function toggleSelectedLock(): void {
  if (store.canvasLocked) {
    notify('Canvas is locked');
    return;
  }
  const ids = [...store.selectedIds];
  if (ids.length === 0) {
    notify('Select a block to lock or unlock');
    return;
  }
  const anyUnlocked = ids.some(id => !store.state.elements.find(el => el.id === id)?.locked);
  const nextLocked = anyUnlocked;
  store.mutate(w => {
    for (const item of w.elements) {
      if (ids.includes(item.id)) item.locked = nextLocked;
    }
  }, { scope: 'visual' });
  notify(nextLocked ? `Locked ${ids.length} block${ids.length > 1 ? 's' : ''}` : `Unlocked ${ids.length} block${ids.length > 1 ? 's' : ''}`);
}

const FOCUSABLE_SEL = 'button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function getVisibleFocusables(container: Element | null): HTMLElement[] {
  if (!container) return [];
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE_SEL)].filter(el => {
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && el.offsetParent !== null;
  });
}

function moveFocusWithArrows(key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'): void {
  const candidates = getVisibleFocusables(document.body).filter(el => !el.closest('.eis-toast'));
  if (candidates.length === 0) return;

  const active = document.activeElement as HTMLElement | null;
  if (!active || !candidates.includes(active)) {
    let start: HTMLElement | null = null;
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      start =
        document.querySelector<HTMLElement>('.sidebar-rail button.active') ??
        document.querySelector<HTMLElement>('.sidebar-rail button') ??
        candidates[0] ?? null;
    } else {
      const headerBtns = getVisibleFocusables(document.querySelector('.eis-topbar'));
      start =
        (key === 'ArrowLeft' ? headerBtns[headerBtns.length - 1] : headerBtns[0]) ??
        candidates[0] ?? null;
    }
    start?.focus();
    start?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return;
  }

  const from = active.getBoundingClientRect();
  const fx = from.left + from.width / 2;
  const fy = from.top + from.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const cand of candidates) {
    if (cand === active) continue;
    const r = cand.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const dx = cx - fx;
    const dy = cy - fy;

    let primary = 0;
    let secondary = 0;
    if (key === 'ArrowRight') {
      if (dx <= 4) continue;
      primary = dx;
      secondary = Math.abs(dy);
    } else if (key === 'ArrowLeft') {
      if (dx >= -4) continue;
      primary = -dx;
      secondary = Math.abs(dy);
    } else if (key === 'ArrowDown') {
      if (dy <= 4) continue;
      primary = dy;
      secondary = Math.abs(dx);
    } else {
      if (dy >= -4) continue;
      primary = -dy;
      secondary = Math.abs(dx);
    }

    // Strongly prefer elements aligned on the same row/column, while still allowing jumps across panels
    const score = primary + secondary * 2.5;
    if (score < bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  if (best) {
    best.focus();
    best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

// Boot hydration from IndexedDB (with viewport recovery, asset reconnection & storage health)
void (async () => {
  const [assets, savedFonts, meta, saved] = await Promise.all([
    listAssets(),
    listApprovedFonts(),
    getStorageMeta(),
    loadWorkspace(),
  ]);

  if (assets.length > 0) assetCache.hydrate(assets);
  if (savedFonts.length > 0) fontManager.hydrateApprovedFonts(savedFonts);

  if (saved) {
    store.state = saved;
    store.ensurePages();
    store.calculation = store.workerClient.calculateSync(saved.invoice);
    editor.recomputePages();
    if (meta.viewport && !meta.viewport.fitMode && meta.viewport.zoom > 0.1) {
      editor.viewport.panX = meta.viewport.panX || 0;
      editor.viewport.panY = meta.viewport.panY || 0;
      editor.setPage(meta.viewport.activePage || 0);
      editor.setZoom(meta.viewport.zoom, false);
    } else {
      editor.fitToViewport();
    }
    editor.requestRender();
    inspector.render();
    pageManager.render();
    sidebar.renderDrawer();
    refreshChrome();
    handleSaveResult({ ok: true, savedAt: meta.lastSavedAt ?? saved.lastSavedAt });

    // Check referenced assets gracefully
    const refs = collectReferencedAssetIds(saved);
    const missing = [...refs].filter(id => !assetCache.get(id));
    if (missing.length > 0) {
      notify(`Restored workspace (${missing.length} referenced asset${missing.length > 1 ? 's' : ''} missing)`);
    } else {
      notify('Restored local workspace');
    }

    // Fresh browser session prompt: Retain previous project or Create new?
    const isFreshSession = (() => {
      try {
        if (sessionStorage.getItem('eis_session_active')) return false;
        sessionStorage.setItem('eis_session_active', '1');
        return true;
      } catch {
        return false;
      }
    })();

    if (isFreshSession) {
      const prevName = saved.activeTemplateName || saved.invoice.number || 'Previous Project';
      const pageCount = saved.pages?.length ?? 1;
      void openConfirmDialog({
        title: 'Continue Previous Project?',
        message: `You have a saved project "${prevName}" (${saved.document.format}, ${pageCount} page${pageCount > 1 ? 's' : ''}). Do you want to retain and continue editing it, or create a new project?`,
        confirmLabel: 'Retain Previous',
        cancelLabel: 'Create New',
      }).then(retain => {
        if (retain) return;
        const newId = createId('proj');
        const dateLabel = new Date().toLocaleDateString([], { month: 'short', day: 'numeric' });
        const fresh = createInitialWorkspace(saved.activeTemplateId || 'tpl-corporate-slate');
        fresh.projectId = newId;
        fresh.activeTemplateName = `New Project (${dateLabel})`;
        fresh.invoice.business = structuredClone(saved.invoice.business);
        fresh.lastModified = Date.now();
        store.state = fresh;
        store.ensurePages();
        store.calculation = store.workerClient.calculateSync(fresh.invoice);
        editor.recomputePages();
        editor.setPage(0);
        editor.fitToViewport();
        editor.requestRender();
        inspector.render();
        pageManager.render();
        refreshChrome();
        void saveWorkspaceWithStatus(fresh, newId).then(handleSaveResult);
        notify(`Started "${fresh.activeTemplateName}" (previous project saved)`);
      });
    }
  } else {
    try { sessionStorage.setItem('eis_session_active', '1'); } catch { /* ignore */ }
    const legacy = readLegacyWorkspace();
    if (legacy) {
      store.migrateLegacyWorkspace(legacy);
      editor.recomputePages();
      editor.requestRender();
      inspector.render();
      notify('Migrated saved data from previous version');
    }
    refreshChrome();
  }

  // Request persistent storage & check quota health
  void requestPersistentStorage();
  const health = await getStorageHealthReport();
  if (health.level === 'critical') {
    topBar.setSaved(false, `Storage full (${Math.round(health.percentUsed)}%)`, true);
    notify('Browser storage is almost full. Click the save status to back up.');
  } else if (health.level === 'warning') {
    notify(`Local storage is ${Math.round(health.percentUsed)}% full — consider exporting a backup.`);
  }
})();

// Register offline app-shell Service Worker safely (HTTP/HTTPS only, skips file://)
if (
  typeof navigator !== 'undefined' &&
  'serviceWorker' in navigator &&
  (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')
) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  });
}

window.addEventListener('pagehide', () => {
  store.syncActivePageToList();
  void saveWorkspaceWithStatus(store.state);
  void saveViewportState({
    zoom: editor.viewport.zoom,
    fitMode: editor.viewport.fitMode,
    panX: editor.viewport.panX,
    panY: editor.viewport.panY,
    activePage: editor.viewport.activePage,
    updatedAt: Date.now(),
  });
});

refreshChrome();
