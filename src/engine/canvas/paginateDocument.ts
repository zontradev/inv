import type { CanvasElement } from '../../types/canvas.ts';
import type { DocumentConfig } from '../../types/document.ts';
import type { InvoiceData, TableConfig } from '../../types/invoice.ts';

export interface TableSlice {
  startRow: number;
  endRow: number;
  tableX: number;
  tableY: number;
  tableW: number;
  maxH: number;
  usedH: number;
  rowHeights: number[];
  showHeader: boolean;
  headerH: number;
}

export interface PagePlan {
  pageIndex: number;
  totalPages: number;
  tableSlice: TableSlice | null;
  lastPageOffsetY: number;
  isSummaryOnlyPage: boolean;
}

export function estimateWrappedLines(text: string, maxWidthMm: number, fontSizePt: number): number {
  const safe = String(text ?? '');
  if (!safe) return 1;
  // Average glyph width ≈ 0.50 * fontSizePt (in mm: fontSizePt * 0.352778 * 0.52)
  const charWidthMm = Math.max(0.9, fontSizePt * 0.19);
  const charsPerLine = Math.max(4, Math.floor(maxWidthMm / charWidthMm));
  const paragraphs = safe.split(/\r?\n/);
  let lines = 0;
  for (const para of paragraphs) {
    if (!para.length) {
      lines += 1;
      continue;
    }
    const words = para.split(/\s+/);
    let cur = 0;
    let paraLines = 1;
    for (const word of words) {
      const len = word.length;
      if (cur === 0) {
        if (len > charsPerLine) {
          paraLines += Math.floor((len - 1) / charsPerLine);
          cur = len % charsPerLine || charsPerLine;
        } else {
          cur = len;
        }
      } else if (cur + 1 + len <= charsPerLine) {
        cur += 1 + len;
      } else {
        paraLines += 1;
        if (len > charsPerLine) {
          paraLines += Math.floor((len - 1) / charsPerLine);
          cur = len % charsPerLine || charsPerLine;
        } else {
          cur = len;
        }
      }
    }
    lines += paraLines;
  }
  return Math.max(1, lines);
}

/**
 * Deterministic multi-page pagination engine.
 * Supports repeating table headers, variable wrapped row heights,
 * and automatic continuation/summary pages for 500+ line items.
 */
export function paginateDocument(
  doc: DocumentConfig,
  elements: CanvasElement[],
  invoice: InvoiceData,
  table: TableConfig,
): PagePlan[] {
  const tableEl = elements.find(e => e.kind === 'table' && e.visible);
  const items = invoice.items;

  if (!tableEl) {
    return [{ pageIndex: 0, totalPages: 1, tableSlice: null, lastPageOffsetY: 0, isSummaryOnlyPage: false }];
  }

  const visibleCols = table.columns.filter(c => c.visible);
  const totalRatio = visibleCols.reduce((acc, c) => acc + Math.max(0.2, c.widthRatio), 0) || 1;
  const colWidths = visibleCols.map(c => (Math.max(0.2, c.widthRatio) / totalRatio) * tableEl.w);

  const padX = table.style.cellPaddingXMm ?? table.style.cellPaddingMm;
  const padY = table.style.cellPaddingYMm ?? table.style.cellPaddingMm;
  const hdrPadY = table.style.headerPaddingYMm ?? 0;
  const rowGap = Math.max(0, table.style.rowGapMm ?? 0);

  const maxHdrPt = visibleCols.reduce((m, c) => Math.max(m, c.headerFontSizePt ?? table.style.headerFontSizePt), table.style.headerFontSizePt);
  const headerH = Math.max(6.2, maxHdrPt * 0.352778 * 1.4 + padY * 1.6 + hdrPadY * 2, table.style.rowHeightMm * 0.92 + hdrPadY * 2);

  // Keep table header visible even when there are 0 line items
  if (items.length === 0) {
    return [{
      pageIndex: 0,
      totalPages: 1,
      tableSlice: {
        startRow: 0,
        endRow: 0,
        tableX: tableEl.x,
        tableY: tableEl.y,
        tableW: tableEl.w,
        maxH: tableEl.h,
        usedH: headerH,
        rowHeights: [],
        showHeader: true,
        headerH,
      },
      lastPageOffsetY: 0,
      isSummaryOnlyPage: false,
    }];
  }

  const groupBannerH = 5.6;
  const rowHeights: number[] = items.map((item, idx) => {
    let maxTextH = 0;
    visibleCols.forEach((col, ci) => {
      const colFontPt = col.fontSizePt ?? table.style.fontSizePt;
      const colLineH = Math.max(2.6, colFontPt * 0.352778 * 1.35);
      if (!col.wrap && col.key !== 'description') {
        if (colLineH > maxTextH) maxTextH = colLineH;
        return;
      }
      const val = col.key === 'description'
        ? item.description
        : col.key === 'custom'
          ? (item.customValues[col.id] ?? '')
          : '';
      const availW = Math.max(8, (colWidths[ci] ?? 20) - padX * 2);
      const count = val ? estimateWrappedLines(val, availW, colFontPt) : 1;
      const h = count * colLineH;
      if (h > maxTextH) maxTextH = h;
    });
    const textH = maxTextH + padY * 2;
    const prevGroup = idx > 0 ? (items[idx - 1]?.groupName || '') : '';
    const curGroup = item.groupName || '';
    const needsGroupBanner = Boolean(curGroup && curGroup !== prevGroup);
    return Math.max(table.style.rowHeightMm, textH) + (needsGroupBanner ? groupBannerH : 0);
  });

  // Compute lowest Y among 'last' page content elements so we know if they fit on the final table page
  const lastEls = elements.filter(
    e => e.visible && e.pageMode === 'last' && e.kind !== 'rect' && e.kind !== 'line' && e.kind !== 'divider',
  );
  const minLastY = lastEls.length > 0 ? Math.min(...lastEls.map(e => e.y)) : doc.heightMm;
  const maxLastY = lastEls.length > 0 ? Math.max(...lastEls.map(e => e.y + e.h)) : doc.heightMm;
  const lastBlockHeight = Math.max(0, maxLastY - minLastY);

  // Page 1 uses exact designed table box when all rows fit; when overflowing, expands cleanly down to safe footer margin
  const totalNaturalH = headerH + rowHeights.reduce((a, b) => a + b, 0) + Math.max(0, items.length - 1) * rowGap;
  if (totalNaturalH <= tableEl.h + 0.5) {
    return [{
      pageIndex: 0,
      totalPages: 1,
      tableSlice: {
        startRow: 0,
        endRow: items.length,
        tableX: tableEl.x,
        tableY: tableEl.y,
        tableW: tableEl.w,
        maxH: tableEl.h,
        usedH: totalNaturalH,
        rowHeights,
        showHeader: true,
        headerH,
      },
      lastPageOffsetY: 0,
      isSummaryOnlyPage: false,
    }];
  }

  const footerReservedMm = 14;
  const safeBottom = doc.heightMm - doc.margins.bottom - footerReservedMm;
  const page1MaxH = Math.max(tableEl.h, safeBottom - tableEl.y);
  const contTableY = doc.margins.top + 6;
  const contMaxH = Math.max(40, safeBottom - contTableY);

  const slices: TableSlice[] = [];
  let rowIdx = 0;
  let pageIdx = 0;

  while (rowIdx < items.length) {
    const isFirst = pageIdx === 0;
    const showHeader = isFirst || table.style.repeatHeader;
    const hHdr = showHeader ? headerH : 0;
    const maxH = isFirst ? page1MaxH : contMaxH;
    const tY = isFirst ? tableEl.y : contTableY;
    let used = hHdr;
    const start = rowIdx;
    while (rowIdx < items.length) {
      const rh = rowHeights[rowIdx]!;
      const gap = rowIdx > start ? rowGap : 0;
      if (rowIdx > start && used + gap + rh > maxH) break;
      used += gap + rh;
      rowIdx++;
    }
    slices.push({
      startRow: start,
      endRow: rowIdx,
      tableX: tableEl.x,
      tableY: tY,
      tableW: tableEl.w,
      maxH,
      usedH: used,
      rowHeights: rowHeights.slice(start, rowIdx),
      showHeader,
      headerH: hHdr,
    });
    pageIdx++;
  }

  const plans: PagePlan[] = [];
  const lastSlice = slices[slices.length - 1]!;
  const lastTableEndY = lastSlice.tableY + lastSlice.usedH;
  const canFitSummaryOnLastTablePage = lastEls.length === 0 || (lastTableEndY + 6 + lastBlockHeight <= doc.heightMm - doc.margins.bottom - 10);

  if (canFitSummaryOnLastTablePage) {
    const offset = lastEls.length > 0 && lastTableEndY + 5 > minLastY
      ? (lastTableEndY + 6) - minLastY
      : 0;
    slices.forEach((sl, i) => {
      plans.push({
        pageIndex: i,
        totalPages: slices.length,
        tableSlice: sl,
        lastPageOffsetY: i === slices.length - 1 ? offset : 0,
        isSummaryOnlyPage: false,
      });
    });
  } else {
    const totalPages = slices.length + 1;
    slices.forEach((sl, i) => {
      plans.push({ pageIndex: i, totalPages, tableSlice: sl, lastPageOffsetY: 0, isSummaryOnlyPage: false });
    });
    // Place summary elements near the top of the clean continuation page
    const shiftToTop = (doc.margins.top + 8) - minLastY;
    plans.push({
      pageIndex: slices.length,
      totalPages,
      tableSlice: null,
      lastPageOffsetY: shiftToTop,
      isSummaryOnlyPage: true,
    });
  }

  return plans;
}
