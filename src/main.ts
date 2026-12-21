import './styles.css';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Grid3X3,
  Magnet,
  Maximize2,
  Ruler,
  Trash2,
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
import { formatUnit } from './engine/document/paperSizes.ts';
import { sanitizeFilename } from './utils/formatters.ts';
import { createId, debounce } from './utils/id.ts';
import { TopBar } from './components/TopBar.ts';
import { LeftSidebar } from './components/LeftSidebar.ts';
import { RightInspector } from './components/RightInspector.ts';
import { PageManager } from './components/PageManager.ts';
import { ResponsiveShell } from './components/ResponsiveShell.ts';
import { btn, el } from './components/dom.ts';
import { openDocumentSizeModal } from './components/modals/DocumentSizeModal.ts';
import { openExportModal } from './components/modals/ExportModal.ts';
import { openSaveChangesModal } from './components/modals/SaveModal.ts';
import { openConfirmDialog } from './components/modals/CustomDialog.ts';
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
const pagerLabel = el('span', 'eis-num eis-pager-label', '1 / 1');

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
    if (responsive.isOverlayMode()) {
      if (open) inspector.setPanelOpen(false);
      root.classList.toggle('drawer-overlay-open', open || inspector.panelOpen);
      responsive.setBackdropVisible(open || inspector.panelOpen);
    }
    if (!open && responsive.mode === 'mobile') responsive.setActiveNav('canvas');
  },
  () => openExportModal(store, editor.viewport.activePage, notify),
);
workspace.append(centerCol);

const editor = new EditorController(canvasArea, store, {
  onPageChange: (active, total) => {
    pagerLabel.textContent = `${active + 1} / ${total}`;
    sbPage.textContent = `Page ${active + 1} of ${total}`;
  },
  onZoomChange: zoom => topBar.setZoom(zoom),
  onCursorMove: (mx, my) => {
    const u = store.state.document.unit;
    sbCursor.textContent = `${formatUnit(mx, u)} , ${formatUnit(my, u)}`;
  },
  onNotify: notify,
});

// Floating Canvas Context Bar
const floatBar = el('div', 'eis-float-bar no-print');
floatBar.append(
  btn('', () => editor.setPage(editor.viewport.activePage - 1), { icon: ChevronLeft, className: 'eis-icon-btn', title: 'Previous page', size: 14 }),
  pagerLabel,
  btn('', () => editor.setPage(editor.viewport.activePage + 1), { icon: ChevronRight, className: 'eis-icon-btn', title: 'Next page', size: 14 }),
  el('span', 'eis-vdiv'),
  btn('', () => {
    store.mutate(w => { w.document.grid.showGrid = !w.document.grid.showGrid; }, { scope: 'visual', recordUndo: false });
    notify(`Grid ${store.state.document.grid.showGrid ? 'on' : 'off'}`);
  }, { icon: Grid3X3, className: 'eis-icon-btn', title: 'Toggle grid', size: 14 }),
  btn('', () => {
    store.mutate(w => { w.document.grid.snapToGrid = !w.document.grid.snapToGrid; }, { scope: 'visual', recordUndo: false });
    notify(`Snap to grid ${store.state.document.grid.snapToGrid ? 'on' : 'off'}`);
  }, { icon: Magnet, className: 'eis-icon-btn', title: 'Toggle snap to grid', size: 14 }),
  btn('', () => {
    store.mutate(w => { w.document.grid.showRulers = !w.document.grid.showRulers; }, { scope: 'visual', recordUndo: false });
  }, { icon: Ruler, className: 'eis-icon-btn', title: 'Toggle rulers', size: 14 }),
  btn('', () => editor.fitToViewport(), { icon: Maximize2, className: 'eis-icon-btn', title: 'Fit to screen', size: 14 }),
  el('span', 'eis-vdiv'),
  btn('', () => editor.duplicateSelected(), { icon: Copy, className: 'eis-icon-btn', title: 'Duplicate selected (Ctrl+D)', size: 14 }),
  btn('', () => editor.deleteSelected(), { icon: Trash2, className: 'eis-icon-btn danger', title: 'Delete selected (Del)', size: 14 }),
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
    if (responsive.isOverlayMode()) {
      if (open) sidebar.setDrawerOpen(false);
      root.classList.toggle('drawer-overlay-open', open || sidebar.isDrawerOpen());
      responsive.setBackdropVisible(open || sidebar.isDrawerOpen());
      if (responsive.mode === 'mobile') responsive.setActiveNav(open ? 'props' : 'canvas');
    } else {
      requestAnimationFrame(() => editor.fitToViewport());
    }
  },
);

responsive = new ResponsiveShell(root, workspace, {
  onSelectTab: tab => {
    inspector.setPanelOpen(false);
    sidebar.setTab(tab, false);
    if (responsive?.mode === 'mobile') {
      const key = ['templates', 'elements', 'data'].includes(tab) ? tab : 'more';
      responsive.setActiveNav(key);
    }
  },
  onToggleProps: () => {
    const next = !inspector.panelOpen;
    if (next) sidebar.setDrawerOpen(false);
    inspector.setPanelOpen(next);
  },
  onCloseAllOverlays: () => {
    sidebar.setDrawerOpen(false);
    inspector.setPanelOpen(false);
    root.classList.remove('drawer-overlay-open');
    responsive?.setBackdropVisible(false);
    if (responsive?.mode === 'mobile') responsive.setActiveNav('canvas');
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
    if (mode === 'mobile' || mode === 'tablet') {
      sidebar.setDrawerOpen(false);
      inspector.setPanelOpen(false);
      root.classList.remove('drawer-overlay-open');
      shell.setBackdropVisible(false);
      if (mode === 'mobile') shell.setActiveNav('canvas');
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
    requestAnimationFrame(() => editor.fitToViewport());
  },
});

statusBar.append(sbPage, el('span', 'eis-vdiv-sm'), sbSize, el('span', 'eis-vdiv-sm'), sbStats, el('div', 'eis-spacer'), sbCursor, el('span', 'eis-vdiv-sm'), sbEngine);
root.append(workspace, statusBar);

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
  refreshChrome();
  if (scope === 'selection' || scope === 'document') {
    inspector.render();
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

// Global shortcuts
window.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  if (document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase();
  if (k === 'n') { e.preventDefault(); createNewInvoice(); }
  else if (k === 'o') { e.preventDefault(); fileInput.click(); }
  else if (k === 's') { e.preventDefault(); saveBackupNow(); }
  else if (k === 'e') { e.preventDefault(); openExportModal(store, editor.viewport.activePage, notify); }
  else if (k === 'p') { e.preventDefault(); void printStudioDocument(store.state, store.calculation); }
  else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); if (!store.canvasLocked) store.redo(); }
  else if (k === 'z') { e.preventDefault(); if (!store.canvasLocked) store.undo(); }
});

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
  } else {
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
