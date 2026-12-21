import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Download, Printer, X } from 'lucide';
import type { StudioStore } from '../../state/studioStore.ts';
import type { ExportFormat, ResolutionPreset } from '../../types/document.ts';
import { RESOLUTION_PRESETS, computeExportPlan, computeMaxSafeDpi, formatUnit } from '../../engine/document/paperSizes.ts';
import { validateDocumentLayout } from '../../engine/document/layoutReflow.ts';
import { recordInvoiceExport } from '../../engine/storage/managersDb.ts';
import { exportStudioDocument, printStudioDocument, renderThumbnailDataUrl } from '../../engine/export/exportManager.ts';
import { paginateDocument } from '../../engine/canvas/paginateDocument.ts';
import { renderPageToCanvas } from '../../engine/canvas/renderer.ts';
import { btn, el, fieldWrap, lucideIcon, numInput, selectInput } from '../dom.ts';

export function openExportModal(store: StudioStore, activePage: number, notify: (msg: string) => void): void {
  const dialog = el('dialog', 'eis-modal eis-modal-xl');
  const shell = el('div', 'eis-modal-shell');

  const header = el('div', 'eis-modal-header');
  const titleWrap = el('div');
  titleWrap.append(
    el('h2', '', 'Export & Print Preview'),
    el('p', 'eis-muted', 'Configure resolution, pixel dimensions, safety caps, and output format.'),
  );
  header.append(titleWrap, btn('', () => dialog.close(), { icon: X, className: 'eis-icon-btn', title: 'Close' }));

  const layout = el('div', 'export-grid');
  const left = el('div', 'export-preview-pane');
  const right = el('div', 'export-controls-pane');
  layout.append(left, right);

  const pages = paginateDocument(store.state.document, store.state.elements, store.state.invoice, store.state.table);
  let previewPageIdx = Math.min(activePage, pages.length - 1);
  let busy = false;

  const previewImg = el('img', 'export-preview-img');
  const pager = el('div', 'export-pager');
  const pageInfo = el('span', 'eis-num', '');
  const renderPreview = () => {
    const s = store.state;
    const plan = pages[previewPageIdx] ?? pages[0]!;
    const canvas = document.createElement('canvas');
    const maxPx = 560;
    const sc = Math.min(maxPx / s.document.widthMm, maxPx / s.document.heightMm);
    canvas.width = Math.max(80, Math.round(s.document.widthMm * sc));
    canvas.height = Math.max(80, Math.round(s.document.heightMm * sc));
    const ctx = canvas.getContext('2d', { alpha: false });
    if (ctx) {
      renderPageToCanvas(ctx, s.document, s.elements, s.invoice, s.table, store.calculation, s.brand, {
        pxPerMm: sc, pagePlan: plan, showGuides: false, showSelection: false,
      });
      previewImg.src = canvas.toDataURL('image/png');
    }
    pageInfo.textContent = `Page ${previewPageIdx + 1} of ${pages.length}  ·  ${formatUnit(s.document.widthMm, s.document.unit)} × ${formatUnit(s.document.heightMm, s.document.unit)}`;
  };
  void renderThumbnailDataUrl;

  pager.append(
    btn('', () => { previewPageIdx = Math.max(0, previewPageIdx - 1); renderPreview(); }, { icon: ChevronLeft, className: 'eis-icon-btn' }),
    pageInfo,
    btn('', () => { previewPageIdx = Math.min(pages.length - 1, previewPageIdx + 1); renderPreview(); }, { icon: ChevronRight, className: 'eis-icon-btn' }),
  );
  left.append(previewImg, pager);

  const statsBox = el('div', 'export-stats-box');
  const warnBox = el('div', 'export-warn-box');
  const dpiRow = el('div', 'eis-field');
  const dimsRow = el('div', 'eis-grid-2');
  const progressLabel = el('div', 'eis-muted');
  const physHint = el('div', 'eis-muted eis-num');

  const set = store.state.document.exportSettings;
  const plan0 = computeExportPlan(store.state.document, set);

  const customDpiInp = numInput(set.dpi, v => {
    const safeDpi = Math.max(36, Math.min(1200, Math.round(v)));
    store.mutate(w => {
      w.document.exportSettings.resolutionPreset = 'custom';
      w.document.exportSettings.dpi = safeDpi;
      w.document.exportSettings.customPixelWidth = null;
      w.document.exportSettings.customPixelHeight = null;
    }, { scope: 'visual', recordUndo: false });
    const nextPlan = computeExportPlan(store.state.document, store.state.document.exportSettings);
    customPxW.value = String(nextPlan.widthPx);
    customPxH.value = String(nextPlan.heightPx);
    refreshStats();
  }, { min: 36, max: 1200, step: 1 });

  const customPxH = numInput(set.customPixelHeight ?? plan0.heightPx, v => {
    const aspect = store.state.document.widthMm / store.state.document.heightMm;
    store.mutate(w => {
      const ch = Math.max(100, Math.min(14000, Math.round(v)));
      w.document.exportSettings.resolutionPreset = 'custom';
      w.document.exportSettings.customPixelHeight = ch;
      if (w.document.exportSettings.lockAspectRatio) {
        const nextW = Math.max(100, Math.min(14000, Math.round(ch * aspect)));
        w.document.exportSettings.customPixelWidth = nextW;
        customPxW.value = String(nextW);
      }
    }, { scope: 'visual', recordUndo: false });
    refreshStats();
  }, { min: 100, max: 14000, step: 10 });

  const customPxW = numInput(set.customPixelWidth ?? plan0.widthPx, v => {
    const aspect = store.state.document.heightMm / store.state.document.widthMm;
    store.mutate(w => {
      const cw = Math.max(100, Math.min(14000, Math.round(v)));
      w.document.exportSettings.resolutionPreset = 'custom';
      w.document.exportSettings.customPixelWidth = cw;
      if (w.document.exportSettings.lockAspectRatio) {
        const nextH = Math.max(100, Math.min(14000, Math.round(cw * aspect)));
        w.document.exportSettings.customPixelHeight = nextH;
        customPxH.value = String(nextH);
      }
    }, { scope: 'visual', recordUndo: false });
    refreshStats();
  }, { min: 100, max: 14000, step: 10 });

  const presetSel = selectInput<string>(
    String(set.resolutionPreset),
    RESOLUTION_PRESETS.map(p => ({ value: String(p.value), label: `${p.label} — ${p.note}` })),
    v => {
      const parsed: ResolutionPreset = v === 'max' ? 'max' : v === 'custom' ? 'custom' : Number(v) as ResolutionPreset;
      store.mutate(w => {
        w.document.exportSettings.resolutionPreset = parsed;
        if (typeof parsed === 'number') {
          w.document.exportSettings.dpi = parsed;
        }
        w.document.exportSettings.customPixelWidth = null;
        w.document.exportSettings.customPixelHeight = null;
      }, { scope: 'visual', recordUndo: false });
      const nextPlan = computeExportPlan(store.state.document, store.state.document.exportSettings);
      customDpiInp.value = String(nextPlan.effectiveDpi);
      customPxW.value = String(nextPlan.widthPx);
      customPxH.value = String(nextPlan.heightPx);
      refreshStats();
    },
  );

  // Resolution dropdown -> DPI block -> side-by-side Height & Width
  dpiRow.append(
    el('span', 'eis-field-label', 'DPI'),
    customDpiInp,
  );
  // Row 2 — Document Dimensions (Height & Width strictly side-by-side)
  dimsRow.append(
    fieldWrap('Height (px)', customPxH),
    fieldWrap('Width (px)', customPxW),
  );

  const refreshStats = () => {
    const s = store.state;
    const plan = computeExportPlan(s.document, s.document.exportSettings);
    const maxSafe = computeMaxSafeDpi(s.document.widthMm, s.document.heightMm, s.document.exportSettings.limits);
    presetSel.value = String(s.document.exportSettings.resolutionPreset);

    physHint.textContent = `Print: ${s.document.widthMm.toFixed(1)}×${s.document.heightMm.toFixed(1)} mm  ·  ${(s.document.widthMm / 10).toFixed(2)}×${(s.document.heightMm / 10).toFixed(2)} cm  ·  ${(s.document.widthMm / 25.4).toFixed(2)}×${(s.document.heightMm / 25.4).toFixed(2)} in`;

    statsBox.replaceChildren(
      statRow('Physical Size', `${s.document.widthMm.toFixed(1)} × ${s.document.heightMm.toFixed(1)} mm`),
      statRow('Effective DPI', `${plan.effectiveDpi} DPI (max safe: ${maxSafe})`),
      statRow('Export Pixels', `${plan.widthPx.toLocaleString()} × ${plan.heightPx.toLocaleString()} px`),
      statRow('Total Pixels', `${(plan.totalPixels / 1_000_000).toFixed(2)} MP${plan.requiresTiling ? ' (Tiled)' : ''}`),
      statRow('Est. Buffer / File', `~${plan.estimatedMemoryMb} MB RAM  ·  ~${plan.estimatedPngMb} MB`),
    );

    const issues = validateDocumentLayout(s.document, s.elements, s.invoice, s.table);
    warnBox.replaceChildren();
    if (plan.capped && plan.capReason) {
      const row = el('div', 'eis-alert warn');
      row.append(lucideIcon(AlertTriangle, 14), el('span', '', plan.capReason));
      warnBox.append(row);
    }
    if (issues.length === 0 && !plan.capped) {
      const ok = el('div', 'eis-alert ok');
      ok.append(lucideIcon(CheckCircle2, 14), el('span', '', 'Layout validated — ready for print & digital export.'));
      warnBox.append(ok);
    } else {
      issues.slice(0, 3).forEach(iss => {
        const row = el('div', `eis-alert ${iss.severity === 'error' ? 'warn' : 'info'}`);
        row.append(lucideIcon(AlertTriangle, 14), el('span', '', iss.message));
        warnBox.append(row);
      });
    }
  };

  const statRow = (k: string, v: string) => {
    const r = el('div', 'export-stat-row');
    r.append(el('span', 'eis-muted', k), el('strong', 'eis-num', v));
    return r;
  };

  const formatSel = selectInput<ExportFormat>(set.format, [
    { value: 'pdf', label: 'PDF Document (.pdf)' },
    { value: 'png', label: 'High-Res PNG (.png)' },
    { value: 'jpeg', label: 'JPEG Image (.jpg)' },
    { value: 'svg', label: 'Vector SVG (.svg)' },
  ], v => {
    store.mutate(w => { w.document.exportSettings.format = v; }, { scope: 'visual', recordUndo: false });
    refreshStats();
  });

  const lockChk = el('input');
  lockChk.type = 'checkbox';
  lockChk.checked = set.lockAspectRatio;
  lockChk.addEventListener('change', () => {
    store.mutate(w => { w.document.exportSettings.lockAspectRatio = lockChk.checked; }, { scope: 'visual', recordUndo: false });
  });
  const lockWrap = el('label', 'eis-check-row');
  lockWrap.append(lockChk, el('span', '', 'Lock aspect ratio for custom dimensions'));

  const allChk = el('input');
  allChk.type = 'checkbox';
  allChk.checked = set.includeAllPages;
  allChk.addEventListener('change', () => {
    store.mutate(w => { w.document.exportSettings.includeAllPages = allChk.checked; }, { scope: 'visual', recordUndo: false });
  });
  const allWrap = el('label', 'eis-check-row');
  allWrap.append(allChk, el('span', '', `Export all ${pages.length} page${pages.length > 1 ? 's' : ''}`));

  const textChk = el('input');
  textChk.type = 'checkbox';
  textChk.checked = set.includeSearchableText;
  textChk.addEventListener('change', () => {
    store.mutate(w => { w.document.exportSettings.includeSearchableText = textChk.checked; }, { scope: 'visual', recordUndo: false });
  });
  const textWrap = el('label', 'eis-check-row');
  textWrap.append(textChk, el('span', '', 'Embed searchable/selectable text layer in PDF'));

  const qualInp = el('input', 'eis-range');
  qualInp.type = 'range';
  qualInp.min = '50';
  qualInp.max = '100';
  qualInp.value = String(Math.round(set.quality * 100));
  const qualLabel = el('span', 'eis-num', `${Math.round(set.quality * 100)}%`);
  qualInp.addEventListener('input', () => {
    const q = Number(qualInp.value) / 100;
    qualLabel.textContent = `${qualInp.value}%`;
    store.mutate(w => { w.document.exportSettings.quality = q; }, { scope: 'visual', recordUndo: false });
  });
  const qualWrap = el('div', 'eis-field');
  const qTop = el('div', 'eis-spread');
  qTop.append(el('span', 'eis-field-label', 'Quality (JPEG / PDF)'), qualLabel);
  qualWrap.append(qTop, qualInp);

  right.append(
    fieldWrap('Export Format', formatSel),
    fieldWrap('Resolution / DPI', presetSel),
    dpiRow,
    dimsRow,
    physHint,
    lockWrap,
    qualWrap,
    allWrap,
    textWrap,
    statsBox,
    warnBox,
    progressLabel,
  );

  const footer = el('div', 'eis-modal-footer');
  footer.append(
    btn('Print / System PDF', async () => {
      if (busy) return;
      busy = true;
      progressLabel.textContent = 'Preparing print sheets…';
      try {
        await printStudioDocument(store.state, store.calculation);
        notify('Print preview opened');
      } finally {
        busy = false;
        progressLabel.textContent = '';
      }
    }, { icon: Printer, className: 'eis-btn' }),
    btn('Download Export', async () => {
      if (busy) return;
      busy = true;
      try {
        const res = await exportStudioDocument(store.state, store.calculation, previewPageIdx, msg => {
          progressLabel.textContent = msg;
        });
        const maybeBlob = (res as { blob?: Blob }).blob;
        void recordInvoiceExport(
          store.state,
          store.calculation.grandTotal,
          store.state.document.exportSettings.format,
          res.filename,
          maybeBlob,
          store.state.document.exportSettings.dpi,
        ).catch(() => {});
        notify(`Exported ${res.filename} (${res.pagesExported} page${res.pagesExported > 1 ? 's' : ''}, ${(res.bytes / 1024).toFixed(0)} KB)`);
        dialog.close();
      } catch (err) {
        notify(`Export failed: ${(err as Error).message}`);
      } finally {
        busy = false;
        progressLabel.textContent = '';
      }
    }, { icon: Download, className: 'eis-btn-primary' }),
  );

  renderPreview();
  refreshStats();
  shell.append(header, layout, footer);
  dialog.append(shell);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
}
