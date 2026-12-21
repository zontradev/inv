import type { CanvasElement, LayoutIssue } from '../../types/canvas.ts';
import type { DocumentConfig } from '../../types/document.ts';
import type { InvoiceData, TableConfig } from '../../types/invoice.ts';
import { computeExportPlan, defaultMarginsForSize } from './paperSizes.ts';
import { getDocumentType } from './documentTypes.ts';

/**
 * Dynamic layout reflow engine.
 * Unlike naive scaling, this adapts typography, margins, column proportions,
 * and single-column vs multi-column structure to the target physical page size.
 */
export function reflowLayoutToDocument(
  elements: CanvasElement[],
  oldDoc: DocumentConfig,
  newDoc: DocumentConfig,
  table: TableConfig,
  adaptMargins = true,
): { elements: CanvasElement[]; table: TableConfig; document: DocumentConfig } {
  const nextDoc: DocumentConfig = {
    ...newDoc,
    margins: adaptMargins ? defaultMarginsForSize(newDoc.widthMm, newDoc.heightMm) : { ...newDoc.margins },
  };

  const w = nextDoc.widthMm;
  const h = nextDoc.heightMm;
  const m = nextDoc.margins;
  const contentX = m.left;
  const contentY = m.top;
  const contentW = Math.max(30, w - m.left - m.right);
  const contentH = Math.max(40, h - m.top - m.bottom);

  const oldContentW = Math.max(30, oldDoc.widthMm - oldDoc.margins.left - oldDoc.margins.right);
  const oldContentH = Math.max(40, oldDoc.heightMm - oldDoc.margins.top - oldDoc.margins.bottom);

  // Typography scale adapts smoothly with sheet width, clamped for readability
  const isReceipt = w <= 102;
  const isCompact = w > 102 && w <= 155;
  const fontScale = isReceipt
    ? 0.68
    : isCompact
      ? 0.80
      : w >= 360
        ? 1.24
        : w >= 260
          ? 1.12
          : Math.max(0.75, Math.min(1.18, Math.pow(contentW / 182, 0.45)));

  const sx = contentW / oldContentW;
  const sy = contentH / oldContentH;

  // Determine structural mode: narrow pages stack header/parties/totals vertically
  const nextElements = elements.map(el => structuredClone(el));
  const nextTable: TableConfig = structuredClone(table);

  // Adapt table metrics dynamically
  nextTable.style.fontSizePt = Number((isReceipt ? 6.5 : isCompact ? 7.6 : Math.min(11.5, Math.max(7.2, 8.8 * fontScale))).toFixed(1));
  nextTable.style.headerFontSizePt = Number((isReceipt ? 6.3 : isCompact ? 7.2 : Math.min(11, Math.max(6.8, 8.1 * fontScale))).toFixed(1));
  nextTable.style.rowHeightMm = Number((isReceipt ? 5.8 : isCompact ? 6.8 : Math.min(12, Math.max(6.8, 8.2 * fontScale))).toFixed(1));
  nextTable.style.cellPaddingMm = Number((isReceipt ? 1.1 : isCompact ? 1.6 : Math.min(3.5, Math.max(1.5, 2.2 * fontScale))).toFixed(1));

  // If moving to a thermal/DL narrow width, auto-hide secondary wide columns (keep desc, qty, price, total)
  if (isReceipt) {
    nextTable.columns.forEach(c => {
      if (['sku', 'barcode', 'unit', 'index', 'discount'].includes(c.key)) c.visible = false;
    });
  }

  if (isReceipt) {
    // Intelligent vertical reflow stack for DL / 80mm / 58mm receipts
    let cursorY = contentY;
    const gap = w <= 65 ? 2.5 : 3.2;
    const sorted = [...nextElements].sort((a, b) => a.y - b.y || a.x - b.x);
    for (const el of sorted) {
      if (!el.visible) continue;
      if (el.kind === 'rect' || el.kind === 'divider' || el.kind === 'line') {
        if (el.w >= oldContentW * 0.75) {
          el.x = contentX;
          el.w = contentW;
          el.y = el.y < oldDoc.margins.top + 4 ? 0 : cursorY;
          if (el.kind === 'rect' && el.y === 0) {
            el.x = 0;
            el.w = w;
            el.h = Math.max(3, Math.min(el.h * sy, 14));
          } else {
            cursorY += Math.max(0.6, el.h) + 1.5;
          }
          continue;
        }
        el.x = contentX;
        el.w = Math.min(contentW, el.w * sx);
        el.y = cursorY;
        continue;
      }
      if (el.kind === 'watermark') {
        el.x = contentX;
        el.w = contentW;
        el.y = contentY + contentH * 0.35;
        continue;
      }
      el.x = contentX;
      el.w = contentW;
      el.y = cursorY;
      el.style.text.fontSizePt = Math.max(6, Number((el.style.text.fontSizePt * 0.72).toFixed(1)));
      if (el.kind === 'table') {
        el.h = Math.max(36, contentH * 0.34);
      } else if (el.kind === 'logo') {
        el.h = 11;
      } else if (el.kind === 'qr') {
        el.w = Math.min(20, contentW * 0.38);
        el.h = el.w;
        el.x = contentX + (contentW - el.w) / 2;
      } else if (el.kind === 'signature') {
        el.h = 15;
      } else if (el.kind === 'totals') {
        el.h = 26;
      } else if (el.kind === 'heading') {
        el.h = 8;
        el.style.text.fontSizePt = Math.min(13, Math.max(9.5, el.style.text.fontSizePt));
      } else {
        el.h = Math.max(8, Math.min(24, el.h * 0.78));
      }
      cursorY += el.h + gap;
    }
    return { elements: nextElements, table: nextTable, document: nextDoc };
  }

  // Standard / Compact / Large multi-column proportional reflow with crisp margin clamping
  for (const el of nextElements) {
    const isFullBleedLeft = el.x <= 0.5 && el.w >= oldDoc.widthMm - 1;
    const isLeftAccentStripe = el.x <= 0.5 && el.w <= 12 && el.h >= oldDoc.heightMm * 0.6;
    const isFullBleedTop = el.y <= 0.5 && el.w >= oldDoc.widthMm - 1;

    if (isFullBleedLeft) {
      el.x = 0;
      el.w = w;
      el.y = (el.y / oldDoc.heightMm) * h;
      el.h = Math.max(1, el.h * Math.min(1.5, sy));
    } else if (isLeftAccentStripe) {
      el.x = 0;
      el.y = 0;
      el.w = Math.max(2.5, Math.min(8, el.w * sx));
      el.h = h;
    } else if (isFullBleedTop) {
      el.x = 0;
      el.y = 0;
      el.w = w;
      el.h = Math.max(4, Math.min(60, el.h * sy));
    } else {
      const relX = (el.x - oldDoc.margins.left) / oldContentW;
      const relY = (el.y - oldDoc.margins.top) / oldContentH;
      const relW = el.w / oldContentW;
      const relH = el.h / oldContentH;

      el.x = Number((contentX + relX * contentW).toFixed(2));
      el.y = Number((contentY + relY * contentH).toFixed(2));
      el.w = Number(Math.max(el.kind === 'qr' || el.kind === 'stamp' ? 14 : 8, relW * contentW).toFixed(2));
      el.h = Number(Math.max(el.kind === 'line' || el.kind === 'divider' ? 0.5 : 5, relH * contentH).toFixed(2));

      // Preserve aspect ratio on square visual elements
      if (el.kind === 'qr' || el.kind === 'stamp') {
        const size = Math.min(el.w, el.h, contentW * 0.24);
        el.w = Number(Math.max(14, size).toFixed(2));
        el.h = el.w;
      }

      // Clamp cleanly inside printable bounds
      if (el.x + el.w > w - m.right + 0.1) el.w = Math.max(6, w - m.right - el.x);
      if (el.y + el.h > h - m.bottom + 0.1) el.y = Math.max(m.top, h - m.bottom - el.h);
    }

    // Smooth typography scaling relative to previous document size ratio
    const prevFontRatio = Math.max(0.75, Math.min(1.4, Math.pow(contentW / oldContentW, 0.35)));
    if (el.kind !== 'table') {
      el.style.text.fontSizePt = Number(Math.max(5.8, Math.min(48, el.style.text.fontSizePt * prevFontRatio)).toFixed(1));
    }
    el.style.paddingMm = Number(Math.max(0, Math.min(10, el.style.paddingMm * prevFontRatio)).toFixed(2));
  }

  return { elements: nextElements, table: nextTable, document: nextDoc };
}

/**
 * Validates the current document for common layout, print, and billing issues.
 */
export function validateDocumentLayout(
  doc: DocumentConfig,
  elements: CanvasElement[],
  invoice: InvoiceData,
  table: TableConfig,
): LayoutIssue[] {
  const issues: LayoutIssue[] = [];
  const plan = computeExportPlan(doc, doc.exportSettings);

  if (plan.capped && plan.capReason) {
    issues.push({
      severity: 'warning',
      message: `Export resolution auto-capped to ${plan.effectiveDpi} DPI`,
      suggestion: plan.capReason,
    });
  } else if (plan.effectiveDpi < 150 && doc.exportSettings.format === 'pdf') {
    issues.push({
      severity: 'info',
      message: `Low export resolution (${plan.effectiveDpi} DPI)`,
      suggestion: 'Choose 200–300 DPI for sharp corporate printing.',
      fixAction: 'bump-dpi',
    });
  }

  const docType = getDocumentType(invoice.documentType);

  if (!invoice.number.trim()) {
    issues.push({
      severity: 'warning',
      message: `${docType.numberLabel} is empty`,
      suggestion: 'Add a unique document number in Data for compliance.',
      fixAction: 'add-invoice-no',
    });
  }

  if (docType.requiresTaxId && !invoice.business.taxId.trim()) {
    issues.push({
      severity: 'warning',
      message: `Tax ID / VAT required for ${docType.label}`,
      suggestion: 'Enter your Tax ID / BIN / VAT registration in Data -> Parties.',
    });
  }

  if (docType.requiresBankSwift && (!invoice.business.swiftBic.trim() || !invoice.business.iban.trim())) {
    issues.push({
      severity: 'info',
      message: `${docType.label} is missing SWIFT/BIC or IBAN`,
      suggestion: 'Add international wire details in Data -> Tax/Wire.',
      fixAction: 'show-bank',
    });
  }

  if (docType.requiresDueDate && !invoice.dueDate.trim()) {
    issues.push({
      severity: 'info',
      message: `Due date is missing for ${docType.label}`,
      suggestion: 'Set a due date or net term in Data -> Parties.',
    });
  }

  if (invoice.items.length === 0) {
    issues.push({
      severity: 'warning',
      message: 'No line items on invoice',
      suggestion: 'Add at least one product or service row.',
    });
  }

  const visibleCols = table.columns.filter(c => c.visible);
  if (visibleCols.length === 0) {
    issues.push({
      severity: 'error',
      message: 'All product table columns are hidden',
      suggestion: 'Enable at least Description and Total in Column Designer.',
      fixAction: 'enable-columns',
    });
  }

  if (invoice.items.some(it => !Number.isFinite(it.quantity) || it.quantity < 0 || !Number.isFinite(it.price) || it.price < 0)) {
    issues.push({
      severity: 'error',
      message: 'One or more line items contain invalid negative/NaN values',
      suggestion: 'Check quantities and prices in Data -> Items.',
    });
  }

  for (const el of elements) {
    if (!el.visible || el.kind === 'watermark') continue;
    const isFullBleedDecor = (el.kind === 'rect' || el.kind === 'line' || el.kind === 'divider') && (el.x <= 0.5 || el.y <= 0.5);
    if (isFullBleedDecor) continue;

    if (el.x < -1 || el.y < -1 || el.x + el.w > doc.widthMm + 1 || el.y + el.h > doc.heightMm + 1) {
      issues.push({
        severity: 'warning',
        elementId: el.id,
        message: `"${el.name}" extends outside the page edge`,
        suggestion: 'Move it inside the page or run Auto-Fit inside margins.',
        fixAction: 'auto-fit',
      });
    } else if (
      el.x < doc.margins.left - 0.5 ||
      el.y < doc.margins.top - 0.5 ||
      el.x + el.w > doc.widthMm - doc.margins.right + 0.5 ||
      el.y + el.h > doc.heightMm - doc.margins.bottom + 0.5
    ) {
      issues.push({
        severity: 'info',
        elementId: el.id,
        message: `"${el.name}" crosses the safe margin guide`,
        suggestion: 'Keep essential text inside margins to prevent printer clipping.',
      });
    }
  }

  // Check pairwise overlaps among key content blocks on same pageMode
  const contentEls = elements.filter(
    e =>
      e.visible &&
      ['table', 'totals', 'section', 'signature', 'qr'].includes(e.kind) &&
      e.w > 4 &&
      e.h > 4,
  );
  for (let i = 0; i < contentEls.length; i++) {
    for (let j = i + 1; j < contentEls.length; j++) {
      const a = contentEls[i]!;
      const b = contentEls[j]!;
      if (a.pageMode !== 'all' && b.pageMode !== 'all' && a.pageMode !== b.pageMode) continue;
      // Avoid warning when section sits neatly next to another section with tiny touch tolerance
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > 3 && oy > 3) {
        issues.push({
          severity: 'warning',
          elementId: a.id,
          message: `"${a.name}" overlaps "${b.name}"`,
          suggestion: 'Drag one block away or run Auto-Tidy layout.',
        });
      }
    }
  }

  return issues;
}
