import type { CanvasElement } from '../../types/canvas.ts';
import type { DocumentConfig } from '../../types/document.ts';
import type { CalculationResult, InvoiceData, TableConfig } from '../../types/invoice.ts';
import type { BrandConfig } from '../../types/template.ts';
import type { PagePlan } from '../canvas/paginateDocument.ts';
import { assetCache } from '../storage/assetCache.ts';
import { getQrDataUrl } from '../canvas/qrCache.ts';
import { formatMoney, formatNumber } from '../../utils/formatters.ts';
import { VECTOR_ICON_PATHS } from '../canvas/vectorIcons.ts';

const PT_TO_MM = 0.3527777778;

function esc(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wrapApprox(text: string, widthMm: number, fontSizePt: number): string[] {
  const charMm = Math.max(0.85, fontSizePt * 0.19);
  const maxChars = Math.max(4, Math.floor(widthMm / charMm));
  const out: string[] = [];
  for (const para of String(text ?? '').split(/\r?\n/)) {
    if (!para) { out.push(''); continue; }
    let line = '';
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (next.length <= maxChars || !line) line = next;
      else { out.push(line); line = word; }
    }
    if (line) out.push(line);
  }
  return out;
}

/**
 * Generates a clean standalone vector SVG with exact physical dimensions in mm.
 */
export function buildPageSvg(
  doc: DocumentConfig,
  elements: CanvasElement[],
  invoice: InvoiceData,
  table: TableConfig,
  calc: CalculationResult,
  brand: BrandConfig,
  pagePlan: PagePlan,
): string {
  const w = doc.widthMm;
  const h = doc.heightMm;
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">`,
    `<rect width="${w}" height="${h}" fill="${esc(doc.backgroundColor || '#ffffff')}"/>`,
  );

  if (doc.watermark.enabled && doc.watermark.text.trim()) {
    parts.push(
      `<text x="${w / 2}" y="${h / 2}" text-anchor="middle" dominant-baseline="middle"` +
      ` transform="rotate(${doc.watermark.angle} ${w / 2} ${h / 2})"` +
      ` font-family="Segoe UI, sans-serif" font-size="${doc.watermark.fontSizePt * PT_TO_MM}" font-weight="800"` +
      ` fill="${esc(doc.watermark.color)}" opacity="${doc.watermark.opacity}">${esc(doc.watermark.text)}</text>`,
    );
  }

  const sorted = [...elements].sort((a, b) => a.zIndex - b.zIndex);

  for (const el of sorted) {
    if (!el.visible) continue;
    if (el.pageMode === 'first' && pagePlan.pageIndex !== 0) continue;
    if (el.pageMode === 'last' && pagePlan.pageIndex !== pagePlan.totalPages - 1) continue;
    if (el.kind === 'table' && !pagePlan.tableSlice) continue;
    const dy = el.pageMode === 'last' ? pagePlan.lastPageOffsetY : 0;
    const y = el.y + dy;
    const rotAttr = el.rotation ? ` transform="rotate(${el.rotation} ${el.x + el.w / 2} ${y + el.h / 2})"` : '';
    const opAttr = el.style.opacity < 1 ? ` opacity="${el.style.opacity}"` : '';

    if (el.kind === 'rect' || el.kind === 'info-box') {
      const fill = el.style.fill && el.style.fill !== 'transparent' ? el.style.fill : 'none';
      const stroke = el.style.stroke && el.style.stroke !== 'transparent' ? el.style.stroke : 'none';
      parts.push(`<rect x="${el.x}" y="${y}" width="${el.w}" height="${el.h}" rx="${el.style.radiusMm}" fill="${esc(fill)}" stroke="${esc(stroke)}" stroke-width="${el.style.strokeWidthMm}"${opAttr}${rotAttr}/>`);
      if (el.kind === 'info-box' && (el.headingLabel || el.text)) {
        const fs = el.style.text.fontSizePt * PT_TO_MM;
        const px = el.x + el.style.paddingMm;
        let py = y + el.style.paddingMm + fs;
        if (el.headingLabel) {
          parts.push(`<text x="${px}" y="${py}" font-family="Segoe UI, sans-serif" font-size="${fs * 0.9}" font-weight="700" fill="${esc(brand.accent)}">${esc(el.headingLabel.toUpperCase())}</text>`);
          py += fs * 1.4;
        }
        wrapApprox(el.text ?? '', el.w - el.style.paddingMm * 2, el.style.text.fontSizePt).forEach(ln => {
          parts.push(`<text x="${px}" y="${py}" font-family="Segoe UI, sans-serif" font-size="${fs}" fill="${esc(el.style.text.color)}">${esc(ln)}</text>`);
          py += fs * 1.38;
        });
      }
      continue;
    }

    if (el.kind === 'ellipse') {
      parts.push(`<ellipse cx="${el.x + el.w / 2}" cy="${y + el.h / 2}" rx="${el.w / 2}" ry="${el.h / 2}" fill="${esc(el.style.fill || 'none')}" stroke="${esc(el.style.stroke || 'none')}" stroke-width="${el.style.strokeWidthMm}"${opAttr}${rotAttr}/>`);
      continue;
    }

    if (el.kind === 'line' || el.kind === 'divider') {
      const stroke = el.style.stroke !== 'transparent' ? el.style.stroke : brand.border;
      const dash = el.style.strokeDash === 'dashed' ? ' stroke-dasharray="1.8 1.2"' : el.style.strokeDash === 'dotted' ? ' stroke-dasharray="0.5 1"' : '';
      const [x1, y1, x2, y2] = el.lineDirection === 'vertical'
        ? [el.x + el.w / 2, y, el.x + el.w / 2, y + el.h]
        : [el.x, y + el.h / 2, el.x + el.w, y + el.h / 2];
      parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${esc(stroke)}" stroke-width="${el.style.strokeWidthMm || 0.3}"${dash}${opAttr}/>`);
      continue;
    }

    if (el.kind === 'icon' && el.iconName) {
      const def = VECTOR_ICON_PATHS[el.iconName] ?? VECTOR_ICON_PATHS.shield;
      const sz = Math.min(el.w, el.h);
      const sc = sz / 24;
      const col = el.style.stroke !== 'transparent' ? el.style.stroke : brand.accent;
      parts.push(`<g transform="translate(${el.x + (el.w - sz) / 2} ${y + (el.h - sz) / 2}) scale(${sc})" fill="none" stroke="${esc(col)}" stroke-width="${Math.max(1.2, (el.style.strokeWidthMm || 0.45) / sc)}" stroke-linecap="round" stroke-linejoin="round"${opAttr}>`);
      def.paths.forEach(d => parts.push(`<path d="${d}"/>`));
      (def.circles ?? []).forEach(([cx, cy, r]) => parts.push(`<circle cx="${cx}" cy="${cy}" r="${r}"/>`));
      parts.push('</g>');
      continue;
    }

    if (el.kind === 'heading' || el.kind === 'text') {
      const fs = el.style.text.fontSizePt * PT_TO_MM;
      const anchor = el.style.text.align === 'right' ? 'end' : el.style.text.align === 'center' ? 'middle' : 'start';
      const tx = el.style.text.align === 'right' ? el.x + el.w : el.style.text.align === 'center' ? el.x + el.w / 2 : el.x;
      const content = el.kind === 'heading' ? (el.text || invoice.title || 'INVOICE') : (el.text || '');
      let py = y + fs;
      wrapApprox(content, el.w, el.style.text.fontSizePt).forEach(ln => {
        parts.push(`<text x="${tx}" y="${py}" text-anchor="${anchor}" font-family="Segoe UI, sans-serif" font-size="${fs}" font-weight="${el.style.text.fontWeight}" fill="${esc(el.style.text.color)}"${opAttr}>${esc(ln)}</text>`);
        py += fs * (el.style.text.lineHeight || 1.35);
      });
      continue;
    }

    if (el.kind === 'image' || el.kind === 'logo') {
      const asset = assetCache.get(el.assetId ?? (el.kind === 'logo' ? invoice.business.logoAssetId : null));
      if (asset) {
        parts.push(`<image href="${esc(asset.dataUrl)}" x="${el.x}" y="${y}" width="${el.w}" height="${el.h}" preserveAspectRatio="xMidYMid meet"${opAttr}/>`);
      } else if (el.kind === 'logo' && invoice.sections['logo'].visible) {
        const markSz = Math.min(el.h, 11);
        const ry = y + (el.h - markSz) / 2;
        const init = (invoice.business.name || 'EI').split(/\s+/).slice(0, 2).map(t => t[0]?.toUpperCase() ?? '').join('') || 'EI';
        parts.push(
          `<rect x="${el.x}" y="${ry}" width="${markSz}" height="${markSz}" rx="1.6" fill="${esc(el.style.text.color === '#ffffff' ? '#334155' : brand.primary)}"/>`,
          `<text x="${el.x + markSz / 2}" y="${ry + markSz / 2}" text-anchor="middle" dominant-baseline="middle" font-family="Segoe UI, sans-serif" font-size="${markSz * 0.45}" font-weight="800" fill="#ffffff">${esc(init)}</text>`,
          `<text x="${el.x + markSz + 2.4}" y="${ry + markSz / 2}" dominant-baseline="middle" font-family="Segoe UI, sans-serif" font-size="${(el.style.text.fontSizePt + 1.5) * PT_TO_MM}" font-weight="750" fill="${esc(el.style.text.color)}">${esc(invoice.business.name)}</text>`,
        );
      }
      continue;
    }

    if (el.kind === 'qr') {
      const payload = (el.qrPayloadOverride || invoice.business.paymentQr || '').trim();
      const url = payload ? getQrDataUrl(payload, brand.primary) : null;
      if (url && invoice.sections['qr-code'].visible) {
        const qSize = Math.min(el.w, el.h * 0.85);
        parts.push(`<image href="${esc(url)}" x="${el.x + (el.w - qSize) / 2}" y="${y}" width="${qSize}" height="${qSize}"/>`);
      }
      continue;
    }

    if (el.kind === 'table' && pagePlan.tableSlice) {
      const sl = pagePlan.tableSlice;
      const cols = table.columns.filter(c => c.visible);
      const totalR = cols.reduce((a, c) => a + Math.max(0.2, c.widthRatio), 0) || 1;
      const colW = cols.map(c => (Math.max(0.2, c.widthRatio) / totalR) * sl.tableW);
      let ty = sl.tableY;
      const st = table.style;
      if (sl.showHeader) {
        parts.push(`<rect x="${sl.tableX}" y="${ty}" width="${sl.tableW}" height="${sl.headerH}" rx="${st.headerRadiusMm}" fill="${esc(st.headerBg)}"/>`);
        let cx = sl.tableX;
        const hfs = st.headerFontSizePt * PT_TO_MM;
        cols.forEach((col, ci) => {
          const cw = colW[ci]!;
          const anc = col.align === 'right' ? 'end' : col.align === 'center' ? 'middle' : 'start';
          const tx = col.align === 'right' ? cx + cw - st.cellPaddingMm : col.align === 'center' ? cx + cw / 2 : cx + st.cellPaddingMm;
          parts.push(`<text x="${tx}" y="${ty + sl.headerH / 2}" text-anchor="${anc}" dominant-baseline="middle" font-family="Segoe UI, sans-serif" font-size="${hfs}" font-weight="700" fill="${esc(st.headerText)}">${esc(st.headerUppercase ? col.label.toUpperCase() : col.label)}</text>`);
          cx += cw;
        });
        ty += sl.headerH;
      }
      const bfs = st.fontSizePt * PT_TO_MM;
      for (let i = sl.startRow; i < sl.endRow; i++) {
        const it = invoice.items[i];
        const cl = calc.lines[i];
        if (!it || !cl) continue;
        const rh = sl.rowHeights[i - sl.startRow] ?? st.rowHeightMm;
        const bg = st.useAltRows && (i - sl.startRow) % 2 === 1 ? st.altRowBg : st.rowBg;
        parts.push(`<rect x="${sl.tableX}" y="${ty}" width="${sl.tableW}" height="${rh}" fill="${esc(bg)}"/>`);
        let cx = sl.tableX;
        cols.forEach((col, ci) => {
          const cw = colW[ci]!;
          const txt = col.key === 'description' ? it.description : col.key === 'sku' ? it.sku : col.key === 'barcode' ? it.barcode : col.key === 'unit' ? it.unit : col.key === 'quantity' ? formatNumber(it.quantity, 3) : col.key === 'price' ? formatMoney(it.price, invoice.settings.currency, invoice.settings.decimals) : col.key === 'tax' ? `${formatNumber(cl.taxRate, 2)}%` : col.key === 'total' ? formatMoney(cl.total, invoice.settings.currency, invoice.settings.decimals) : col.key === 'index' ? String(i + 1) : col.key === 'discount' ? (it.discount ? `${it.discount}` : '—') : (it.customValues[col.id] ?? '');
          const anc = col.align === 'right' ? 'end' : col.align === 'center' ? 'middle' : 'start';
          const tx = col.align === 'right' ? cx + cw - st.cellPaddingMm : col.align === 'center' ? cx + cw / 2 : cx + st.cellPaddingMm;
          parts.push(`<text x="${tx}" y="${ty + rh / 2}" text-anchor="${anc}" dominant-baseline="middle" font-family="Segoe UI, sans-serif" font-size="${bfs}" fill="${esc(st.textColor)}">${esc(txt)}</text>`);
          cx += cw;
        });
        if (st.borderStyle !== 'none') {
          parts.push(`<line x1="${sl.tableX}" y1="${ty + rh}" x2="${sl.tableX + sl.tableW}" y2="${ty + rh}" stroke="${esc(st.borderColor)}" stroke-width="${st.borderWidthMm}"/>`);
        }
        ty += rh;
      }
      continue;
    }

    if (el.kind === 'totals') {
      const c = invoice.settings.currency;
      const d = invoice.settings.decimals;
      const fs = el.style.text.fontSizePt * PT_TO_MM;
      const rows: [string, string, boolean][] = [];
      if (invoice.sections['subtotal'].visible) rows.push(['Subtotal', formatMoney(calc.subtotal, c, d), false]);
      if (invoice.sections['discounts'].visible && (calc.invoiceDiscount > 0 || invoice.settings.showZeroDiscount)) rows.push(['Discount', `-${formatMoney(calc.invoiceDiscount, c, d)}`, false]);
      if (invoice.sections['tax-vat'].visible) rows.push([invoice.settings.taxLabel || 'Tax', formatMoney(calc.taxTotal, c, d), false]);
      if (invoice.sections['grand-total'].visible) rows.push(['Grand Total', formatMoney(calc.grandTotal, c, d), true]);
      if (el.style.fill && el.style.fill !== 'transparent') {
        parts.push(`<rect x="${el.x}" y="${y}" width="${el.w}" height="${el.h}" rx="${el.style.radiusMm}" fill="${esc(el.style.fill)}"/>`);
      }
      let ry = y + el.style.paddingMm + fs * 1.1;
      rows.forEach(([lbl, val, bold]) => {
        parts.push(
          `<text x="${el.x + el.style.paddingMm}" y="${ry}" font-family="Segoe UI, sans-serif" font-size="${bold ? fs * 1.25 : fs}" font-weight="${bold ? 750 : 400}" fill="${esc(bold ? brand.primary : brand.muted)}">${esc(lbl)}</text>`,
          `<text x="${el.x + el.w - el.style.paddingMm}" y="${ry}" text-anchor="end" font-family="Segoe UI, sans-serif" font-size="${bold ? fs * 1.25 : fs}" font-weight="${bold ? 750 : 500}" fill="${esc(bold ? brand.primary : brand.text)}">${esc(val)}</text>`,
        );
        ry += fs * 2;
      });
    }
  }

  parts.push('</svg>');
  return parts.join('\n');
}
