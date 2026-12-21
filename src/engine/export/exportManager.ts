import type { StudioWorkspace } from '../../types/template.ts';
import type { CalculationResult } from '../../types/invoice.ts';
import { computeExportPlan, type ComputedExportPlan } from '../document/paperSizes.ts';
import { paginateDocument, type PagePlan } from '../canvas/paginateDocument.ts';
import { renderPageToCanvas, type SearchableTextSpan } from '../canvas/renderer.ts';
import { ensureQrCanvas } from '../canvas/qrCache.ts';
import { buildPdfDocument, type PdfPageInput } from './pdfWriter.ts';
import { buildPageSvg } from './svgWriter.ts';
import { downloadBlob } from '../storage/indexedDb.ts';
import { sanitizeFilename } from '../../utils/formatters.ts';

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error('Export encoding failed.'))),
      mime,
      quality,
    );
  });
}

async function blobToUint8(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Renders one page at exact physical DPI using tiled offscreen rendering
 * whenever pixel dimensions exceed browser GPU safety thresholds.
 */
export async function renderExportPageCanvas(
  ws: StudioWorkspace,
  calc: CalculationResult,
  pagePlan: PagePlan,
  plan: ComputedExportPlan,
  collectText = false,
): Promise<{ canvas: HTMLCanvasElement; textSpans: SearchableTextSpan[] }> {
  // Pre-warm QR code canvas so export never misses the QR image
  if (ws.invoice.business.paymentQr.trim()) {
    await ensureQrCanvas(ws.invoice.business.paymentQr, ws.brand.primary);
  }

  const pxPerMm = plan.effectiveDpi / 25.4;
  const textSpans: SearchableTextSpan[] = [];
  const canvas = document.createElement('canvas');
  canvas.width = plan.widthPx;
  canvas.height = plan.heightPx;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Unable to allocate export canvas (reduce DPI or paper size).');

  if (!plan.requiresTiling) {
    renderPageToCanvas(ctx, ws.document, ws.elements, ws.invoice, ws.table, calc, ws.brand, {
      pxPerMm,
      pagePlan,
      showGuides: false,
      showSelection: false,
      textCollector: collectText ? textSpans : undefined,
    });
    return { canvas, textSpans };
  }

  // Tiled strip rendering to avoid GPU allocation spikes on A0/A1/480 DPI sheets
  const tileH = plan.tileHeightPx;
  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = plan.widthPx;
  tileCanvas.height = Math.min(tileH, plan.heightPx);
  const tctx = tileCanvas.getContext('2d', { alpha: false });
  if (!tctx) throw new Error('Unable to allocate tile buffer.');

  for (let startY = 0; startY < plan.heightPx; startY += tileH) {
    const curH = Math.min(tileH, plan.heightPx - startY);
    if (tileCanvas.height !== curH) tileCanvas.height = curH;
    tctx.save();
    tctx.setTransform(1, 0, 0, 1, 0, 0);
    tctx.translate(0, -startY);
    renderPageToCanvas(tctx, ws.document, ws.elements, ws.invoice, ws.table, calc, ws.brand, {
      pxPerMm,
      pagePlan,
      showGuides: false,
      showSelection: false,
      clipRectMm: {
        x: 0,
        y: startY / pxPerMm,
        w: ws.document.widthMm,
        h: curH / pxPerMm,
      },
      textCollector: collectText && startY === 0 ? textSpans : undefined,
    });
    tctx.restore();
    ctx.drawImage(tileCanvas, 0, startY);
    // Yield briefly to keep UI responsive during huge tiled exports
    await new Promise(r => setTimeout(r, 0));
  }
  tileCanvas.width = 0;
  tileCanvas.height = 0;

  return { canvas, textSpans };
}

export async function exportStudioDocument(
  ws: StudioWorkspace,
  calc: CalculationResult,
  activePage: number,
  onProgress?: (label: string) => void,
): Promise<{ filename: string; bytes: number; pagesExported: number; plan: ComputedExportPlan; blob?: Blob }> {
  const settings = ws.document.exportSettings;
  const plan = computeExportPlan(ws.document, settings);
  const pages = paginateDocument(ws.document, ws.elements, ws.invoice, ws.table);
  const baseName = sanitizeFilename(ws.invoice.number || ws.activeTemplateName || 'invoice');

  if (settings.format === 'svg') {
    const p = pages[Math.min(activePage, pages.length - 1)] ?? pages[0]!;
    if (ws.invoice.business.paymentQr.trim()) {
      await ensureQrCanvas(ws.invoice.business.paymentQr, ws.brand.primary);
    }
    const svg = buildPageSvg(ws.document, ws.elements, ws.invoice, ws.table, calc, ws.brand, p);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const filename = `${baseName}-p${p.pageIndex + 1}.svg`;
    downloadBlob(filename, blob);
    return { filename, bytes: blob.size, pagesExported: 1, plan, blob };
  }

  if (settings.format === 'png' || settings.format === 'jpeg') {
    const mime = settings.format === 'png' ? 'image/png' : 'image/jpeg';
    const ext = settings.format === 'png' ? 'png' : 'jpg';
    const targetPages = settings.includeAllPages ? pages : [pages[Math.min(activePage, pages.length - 1)] ?? pages[0]!];
    let totalBytes = 0;
    let lastFilename = '';
    for (let i = 0; i < targetPages.length; i++) {
      const p = targetPages[i]!;
      onProgress?.(`Rendering ${ext.toUpperCase()} page ${i + 1} of ${targetPages.length} (${plan.widthPx}×${plan.heightPx} px)…`);
      const { canvas } = await renderExportPageCanvas(ws, calc, p, plan, false);
      const blob = await canvasToBlob(canvas, mime, settings.quality);
      canvas.width = 0;
      canvas.height = 0;
      lastFilename = targetPages.length === 1 ? `${baseName}.${ext}` : `${baseName}-page-${i + 1}.${ext}`;
      downloadBlob(lastFilename, blob);
      totalBytes += blob.size;
    }
    return { filename: lastFilename, bytes: totalBytes, pagesExported: targetPages.length, plan };
  }

  // Real PDF 1.4 export
  const targetPages = settings.includeAllPages ? pages : [pages[Math.min(activePage, pages.length - 1)] ?? pages[0]!];
  const pdfInputs: PdfPageInput[] = [];
  for (let i = 0; i < targetPages.length; i++) {
    const p = targetPages[i]!;
    onProgress?.(`Building PDF page ${i + 1} of ${targetPages.length} at ${plan.effectiveDpi} DPI…`);
    const { canvas, textSpans } = await renderExportPageCanvas(ws, calc, p, plan, settings.includeSearchableText);
    const blob = await canvasToBlob(canvas, 'image/jpeg', Math.max(0.6, Math.min(0.98, settings.quality)));
    const jpegBytes = await blobToUint8(blob);
    pdfInputs.push({
      widthMm: ws.document.widthMm,
      heightMm: ws.document.heightMm,
      jpegBytes,
      imageWidthPx: plan.widthPx,
      imageHeightPx: plan.heightPx,
      textSpans: settings.includeSearchableText ? textSpans : undefined,
    });
    canvas.width = 0;
    canvas.height = 0;
  }

  const pdfBytes = buildPdfDocument(pdfInputs, `${ws.invoice.title} ${ws.invoice.number}`);
  const pdfBlob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
  const filename = `${baseName}.pdf`;
  downloadBlob(filename, pdfBlob);
  return { filename, bytes: pdfBlob.size, pagesExported: targetPages.length, plan, blob: pdfBlob };
}

export async function printStudioDocument(ws: StudioWorkspace, calc: CalculationResult): Promise<void> {
  const pages = paginateDocument(ws.document, ws.elements, ws.invoice, ws.table);
  const printPlan = computeExportPlan(ws.document, {
    ...ws.document.exportSettings,
    resolutionPreset: 'custom',
    dpi: Math.min(240, ws.document.exportSettings.dpi || 200),
  });

  // Dynamically set @page to exact physical sheet dimensions
  let styleTag = document.getElementById('eis-dynamic-print-style') as HTMLStyleElement | null;
  if (!styleTag) {
    styleTag = document.createElement('style');
    styleTag.id = 'eis-dynamic-print-style';
    document.head.append(styleTag);
  }
  styleTag.textContent = `
    @page { size: ${ws.document.widthMm}mm ${ws.document.heightMm}mm; margin: 0; }
    @media print {
      .eis-print-container img { width: ${ws.document.widthMm}mm !important; height: ${ws.document.heightMm}mm !important; page-break-after: always; break-after: page; display: block; }
      .eis-print-container img:last-child { page-break-after: auto; break-after: auto; }
    }
  `;

  let container = document.getElementById('eis-print-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'eis-print-container';
    container.className = 'eis-print-container';
    document.body.append(container);
  }
  container.replaceChildren();

  for (const p of pages) {
    const { canvas } = await renderExportPageCanvas(ws, calc, p, printPlan, false);
    const img = document.createElement('img');
    img.src = canvas.toDataURL('image/png');
    img.alt = `Invoice page ${p.pageIndex + 1}`;
    container.append(img);
    canvas.width = 0;
    canvas.height = 0;
  }

  await new Promise<void>(resolve => setTimeout(() => resolve(), 80));
  window.print();
}

export function renderThumbnailDataUrl(
  doc: StudioWorkspace['document'],
  elements: StudioWorkspace['elements'],
  invoice: StudioWorkspace['invoice'],
  table: StudioWorkspace['table'],
  calc: CalculationResult,
  brand: StudioWorkspace['brand'],
  maxW = 240,
  maxH = 260,
): string {
  const scale = Math.min(maxW / doc.widthMm, maxH / doc.heightMm);
  const w = Math.max(40, Math.round(doc.widthMm * scale));
  const h = Math.max(40, Math.round(doc.heightMm * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return '';
  const pages = paginateDocument(doc, elements, invoice, table);
  renderPageToCanvas(ctx, doc, elements, invoice, table, calc, brand, {
    pxPerMm: scale,
    pagePlan: pages[0]!,
    showGuides: false,
    showSelection: false,
  });
  return canvas.toDataURL('image/png');
}
