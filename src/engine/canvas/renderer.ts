import type { AlignmentGuide, CanvasElement, ElementStyle } from '../../types/canvas.ts';
import type { DocumentConfig } from '../../types/document.ts';
import type { CalculationResult, InvoiceData, TableColumnDef, TableConfig } from '../../types/invoice.ts';
import type { BrandConfig } from '../../types/template.ts';
import { assetCache } from '../storage/assetCache.ts';
import { formatMoney, formatNumber } from '../../utils/formatters.ts';
import { getLocale, localizeDigits, localizeDate } from '../i18n/locales.ts';
import { amountInWords } from '../i18n/amountInWords.ts';
import { drawVectorIcon } from './vectorIcons.ts';
import { getQrCanvas } from './qrCache.ts';
import type { PagePlan, TableSlice } from './paginateDocument.ts';

const PT_TO_MM = 0.3527777778;

let defaultBrandLogoImg: HTMLImageElement | null = null;
function getDefaultBrandLogo(): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;
  if (!defaultBrandLogoImg) {
    defaultBrandLogoImg = new Image();
    defaultBrandLogoImg.decoding = 'async';
    defaultBrandLogoImg.src = './EliteStartLogo.svg';
  }
  return defaultBrandLogoImg.complete && defaultBrandLogoImg.naturalWidth > 0 ? defaultBrandLogoImg : null;
}

export interface SearchableTextSpan {
  text: string;
  xMm: number;
  yMm: number;
  fontSizePt: number;
}

export interface RenderOptions {
  pxPerMm: number;
  pagePlan: PagePlan;
  showGuides?: boolean;
  showSelection?: boolean;
  selectedIds?: string[];
  alignmentGuides?: AlignmentGuide[];
  marqueeRect?: { x: number; y: number; w: number; h: number } | null;
  clipRectMm?: { x: number; y: number; w: number; h: number } | null;
  textCollector?: SearchableTextSpan[];
}

function isSectionEffectivelyHidden(el: CanvasElement, invoice: InvoiceData): boolean {
  if (el.customSectionId) {
    const cs = invoice.customSections.find(c => c.id === el.customSectionId);
    return !cs || !cs.visible;
  }
  if (!el.sectionId) return false;
  const sec = invoice.sections[el.sectionId];
  if (!sec || !sec.visible) return true;
  if (el.sectionId === 'shipping-address' && !invoice.client.shippingAddress.trim()) return true;
  if (el.sectionId === 'terms-conditions' && !invoice.settings.terms.trim()) return true;
  if (el.sectionId === 'notes' && !invoice.settings.notes.trim() && !(invoice.sections['terms-conditions'].visible && invoice.settings.terms.trim())) return true;
  if (el.sectionId === 'bank-details') {
    const anyPayment =
      invoice.sections['bank-details'].visible ||
      invoice.sections['swift-bic'].visible ||
      invoice.sections['iban'].visible ||
      invoice.sections['payment-instructions'].visible;
    return !anyPayment;
  }
  return false;
}

function truncateTextWithEllipsis(ctx: CanvasRenderingContext2D, text: string, maxWidthPx: number): string {
  if (maxWidthPx <= 4) return '';
  if (ctx.measureText(text).width <= maxWidthPx) return text;
  const ellipsis = '…';
  let out = text;
  while (out.length > 1 && ctx.measureText(out + ellipsis).width > maxWidthPx) {
    out = out.slice(0, -1);
  }
  return out + ellipsis;
}

function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (radius <= 0.1) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function makeFont(fontFamily: string, sizePx: number, weight = 400, italic = false): string {
  return `${italic ? 'italic ' : ''}${weight} ${Math.max(1, sizePx).toFixed(2)}px ${fontFamily}`;
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidthPx: number): string[] {
  const raw = String(text ?? '');
  if (!raw) return [];
  const out: string[] = [];
  const paragraphs = raw.split(/\r?\n/);
  for (const para of paragraphs) {
    if (!para) {
      out.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidthPx || !line) {
        line = candidate;
      } else {
        out.push(line);
        line = word;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

function fillBackground(ctx: CanvasRenderingContext2D, doc: DocumentConfig, s: number): void {
  const w = doc.widthMm * s;
  const h = doc.heightMm * s;
  if (doc.backgroundGradient && doc.backgroundGradient.stops.length >= 2) {
    const g = doc.backgroundGradient;
    let grad: CanvasGradient;
    if (g.type === 'radial') {
      grad = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.7);
    } else {
      const rad = (g.angle * Math.PI) / 180;
      const dx = Math.cos(rad) * w * 0.5;
      const dy = Math.sin(rad) * h * 0.5;
      grad = ctx.createLinearGradient(w / 2 - dx, h / 2 - dy, w / 2 + dx, h / 2 + dy);
    }
    g.stops.forEach(st => grad.addColorStop(Math.max(0, Math.min(1, st.offset)), st.color));
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = doc.backgroundColor || '#ffffff';
  }
  ctx.fillRect(0, 0, w, h);

  if (doc.backgroundImageAssetId) {
    const img = assetCache.getImage(doc.backgroundImageAssetId);
    if (img) {
      const userScale = Math.max(0.1, Math.min(4, doc.backgroundImageScale ?? 1));
      const offX = (doc.backgroundImageOffsetX ?? 0) * s;
      const offY = (doc.backgroundImageOffsetY ?? 0) * s;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.clip();
      ctx.globalAlpha = Math.max(0, Math.min(1, doc.backgroundImageOpacity));
      if (doc.backgroundImageFit === 'tile') {
        const pat = ctx.createPattern(img, 'repeat');
        if (pat) {
          ctx.translate(offX, offY);
          if (userScale !== 1 && typeof DOMMatrix !== 'undefined') {
            pat.setTransform(new DOMMatrix().scale(userScale, userScale));
          }
          ctx.fillStyle = pat;
          ctx.fillRect(-offX, -offY, w, h);
        }
      } else if (doc.backgroundImageFit === 'contain') {
        const scale = Math.min(w / img.naturalWidth, h / img.naturalHeight) * userScale;
        const dw = img.naturalWidth * scale;
        const dh = img.naturalHeight * scale;
        ctx.drawImage(img, (w - dw) / 2 + offX, (h - dh) / 2 + offY, dw, dh);
      } else {
        const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight) * userScale;
        const dw = img.naturalWidth * scale;
        const dh = img.naturalHeight * scale;
        ctx.drawImage(img, (w - dw) / 2 + offX, (h - dh) / 2 + offY, dw, dh);
      }
      ctx.restore();
    }
  }
}

function drawWatermark(ctx: CanvasRenderingContext2D, doc: DocumentConfig, s: number): void {
  const wm = doc.watermark;
  if (!wm.enabled || !wm.text.trim()) return;
  ctx.save();
  ctx.translate((doc.widthMm * s) / 2, (doc.heightMm * s) / 2);
  ctx.rotate((wm.angle * Math.PI) / 180);
  ctx.globalAlpha = Math.max(0, Math.min(1, wm.opacity));
  ctx.fillStyle = wm.color || '#94a3b8';
  ctx.font = makeFont('"Segoe UI", system-ui, sans-serif', wm.fontSizePt * PT_TO_MM * s, 800);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(wm.text, 0, 0);
  ctx.restore();
}

function applyBoxStyle(ctx: CanvasRenderingContext2D, style: ElementStyle, x: number, y: number, w: number, h: number, s: number): void {
  const r = style.radiusMm * s;
  const hasFill = (style.fill && style.fill !== 'transparent') || (style.gradient && style.gradient.stops.length >= 2);
  const hasStroke = style.stroke && style.stroke !== 'transparent' && style.strokeWidthMm > 0;
  if (!hasFill && !hasStroke) return;

  ctx.save();
  if (style.shadow.enabled) {
    ctx.shadowColor = style.shadow.color;
    ctx.shadowBlur = style.shadow.blurMm * s;
    ctx.shadowOffsetX = style.shadow.offsetXMm * s;
    ctx.shadowOffsetY = style.shadow.offsetYMm * s;
  }

  roundedRectPath(ctx, x, y, w, h, r);
  if (hasFill) {
    if (style.gradient && style.gradient.stops.length >= 2) {
      const g = style.gradient;
      const rad = (g.angle * Math.PI) / 180;
      const grad = g.type === 'radial'
        ? ctx.createRadialGradient(x + w / 2, y + h / 2, 0, x + w / 2, y + h / 2, Math.max(w, h) * 0.65)
        : ctx.createLinearGradient(
          x + w / 2 - Math.cos(rad) * w * 0.5,
          y + h / 2 - Math.sin(rad) * h * 0.5,
          x + w / 2 + Math.cos(rad) * w * 0.5,
          y + h / 2 + Math.sin(rad) * h * 0.5,
        );
      g.stops.forEach(st => grad.addColorStop(Math.max(0, Math.min(1, st.offset)), st.color));
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = style.fill;
    }
    ctx.fill();
  }

  // Turn off shadow before stroke
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;

  if (hasStroke) {
    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = Math.max(0.5, style.strokeWidthMm * s);
    if (style.strokeDash === 'dashed') ctx.setLineDash([4 * s * 0.35, 2.5 * s * 0.35]);
    else if (style.strokeDash === 'dotted') ctx.setLineDash([1 * s * 0.4, 2 * s * 0.4]);
    ctx.stroke();
  }
  ctx.restore();
}

function drawTextLines(
  ctx: CanvasRenderingContext2D,
  lines: { text: string; weight?: number; color?: string; sizePt?: number; italic?: boolean; gapAfter?: number; align?: 'left' | 'center' | 'right'; fontFamily?: string }[],
  box: { x: number; y: number; w: number; h: number },
  baseStyle: ElementStyle,
  s: number,
  collector?: SearchableTextSpan[],
  originMm?: { x: number; y: number },
): void {
  const pad = baseStyle.paddingMm * s;
  const ix = box.x + pad;
  const iw = Math.max(4, box.w - pad * 2);
  let curY = box.y + pad;
  ctx.textBaseline = 'top';

  for (const seg of lines) {
    const sizePt = seg.sizePt ?? baseStyle.text.fontSizePt;
    const sizePx = sizePt * PT_TO_MM * s;
    const lineH = sizePx * (baseStyle.text.lineHeight || 1.38);
    ctx.font = makeFont(seg.fontFamily ?? baseStyle.text.fontFamily, sizePx, seg.weight ?? baseStyle.text.fontWeight, seg.italic ?? baseStyle.text.italic);
    ctx.fillStyle = seg.color ?? baseStyle.text.color;
    const align = seg.align ?? baseStyle.text.align;
    ctx.textAlign = align;
    const tx = align === 'right' ? ix + iw : align === 'center' ? ix + iw / 2 : ix;

    const wrapped = wrapTextLines(ctx, baseStyle.text.uppercase ? seg.text.toUpperCase() : seg.text, iw);
    for (const ln of wrapped) {
      if (curY > box.y + box.h + sizePx * 0.5) return;
      ctx.fillText(ln, tx, curY);
      if (collector && ln.trim()) {
        collector.push({
          text: ln,
          xMm: (originMm?.x ?? 0) + (ix - box.x) / s,
          yMm: (originMm?.y ?? 0) + (curY - box.y) / s,
          fontSizePt: sizePt,
        });
      }
      if (baseStyle.text.underline && ln) {
        const tw = ctx.measureText(ln).width;
        const ux = align === 'right' ? tx - tw : align === 'center' ? tx - tw / 2 : tx;
        ctx.fillRect(ux, curY + sizePx * 1.05, tw, Math.max(0.6, sizePx * 0.06));
      }
      curY += lineH;
    }
    if (seg.gapAfter) curY += seg.gapAfter * s;
  }
}

function drawImageFitted(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  nw: number,
  nh: number,
  x: number,
  y: number,
  w: number,
  h: number,
  fit: 'contain' | 'cover' | 'fill' = 'contain',
  crop?: { x: number; y: number; w: number; h: number },
): void {
  if (nw <= 0 || nh <= 0) return;
  const cx = crop ? Math.max(0, Math.min(0.95, crop.x)) : 0;
  const cy = crop ? Math.max(0, Math.min(0.95, crop.y)) : 0;
  const cw = crop ? Math.max(0.05, Math.min(1 - cx, crop.w)) : 1;
  const ch = crop ? Math.max(0.05, Math.min(1 - cy, crop.h)) : 1;
  const sx = cx * nw;
  const sy = cy * nh;
  const sw = cw * nw;
  const sh = ch * nh;

  if (fit === 'fill') {
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
    return;
  }
  const scale = fit === 'cover' ? Math.max(w / sw, h / sh) : Math.min(w / sw, h / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.drawImage(img, sx, sy, sw, sh, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  ctx.restore();
}

function drawImageOverlay(
  ctx: CanvasRenderingContext2D,
  el: CanvasElement,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  s: number,
): void {
  const tintOp = Math.max(0, Math.min(1, el.imageTintOpacity ?? 0));
  if (el.kind !== 'logo' && el.imageTint && el.imageTint !== 'transparent' && tintOp > 0.001) {
    ctx.save();
    roundedRectPath(ctx, bx, by, bw, bh, el.style.radiusMm * s);
    ctx.clip();
    ctx.globalAlpha = tintOp;
    ctx.fillStyle = el.imageTint;
    ctx.fillRect(bx, by, bw, bh);
    ctx.restore();
  }
  const text = (el.overlayText ?? '').trim();
  if (!text) return;
  const pos = el.overlayTextPosition ?? 'center';
  const sizePt = el.overlayTextSizePt ?? el.style.text.fontSizePt ?? 10;
  const weight = el.overlayTextWeight ?? el.style.text.fontWeight ?? 700;
  const color = el.overlayTextColor || el.style.text.color || '#ffffff';
  const pad = Math.max(1.5, el.style.paddingMm || 1.5) * s;

  ctx.save();
  roundedRectPath(ctx, bx, by, bw, bh, el.style.radiusMm * s);
  ctx.clip();
  ctx.font = makeFont(el.style.text.fontFamily, sizePt * PT_TO_MM * s, weight, el.style.text.italic);
  ctx.fillStyle = color;
  ctx.textAlign = el.style.text.align || 'center';
  ctx.textBaseline = pos === 'top' ? 'top' : pos === 'bottom' ? 'bottom' : 'middle';
  const tx = ctx.textAlign === 'left' ? bx + pad : ctx.textAlign === 'right' ? bx + bw - pad : bx + bw / 2;
  const ty = pos === 'top' ? by + pad : pos === 'bottom' ? by + bh - pad : by + bh / 2;
  const maxW = Math.max(8, bw - pad * 2);
  ctx.fillText(el.style.text.uppercase ? text.toUpperCase() : text, tx, ty, maxW);
  ctx.restore();
}

function getColumnCellText(
  col: TableColumnDef,
  rowIndex: number,
  item: InvoiceData['items'][number],
  calcLine: CalculationResult['lines'][number],
  invoice: InvoiceData,
): string {
  // Order Sheet rendering: show any real value the user typed immediately; keep empty fields genuinely blank!
  if (invoice.documentMode === 'order_sheet') {
    const c = invoice.settings.currency;
    const d = invoice.settings.decimals;
    switch (col.key) {
      case 'index': return item.description || item.sku || item.quantity > 0 ? String(rowIndex + 1) : '';
      case 'sku': return item.sku || col.defaultValue || '';
      case 'barcode': return item.barcode || col.defaultValue || '';
      case 'description': return item.description || col.defaultValue || '';
      case 'unit': return item.unit || col.defaultValue || '';
      case 'quantity': return (!item.quantityBlank && item.quantity !== 0) ? formatNumber(item.quantity, 3) : (col.defaultValue ?? '');
      case 'price': return (!item.priceBlank && item.price !== 0) ? formatMoney(item.price, c, d) : (col.defaultValue ?? '');
      case 'discount':
        if (!item.discount) return col.defaultValue ?? '';
        return item.discountType === 'percent' ? `${formatNumber(item.discount, 2)}%` : formatMoney(item.discount, c, d);
      case 'tax': return item.tax ? `${formatNumber(item.tax, 2)}%` : (col.defaultValue ?? '');
      case 'total':
        return (item.quantity > 0 && item.price > 0) ? formatMoney(calcLine.total, c, d) : (col.defaultValue ?? '');
      case 'remarks': return item.remarks ?? col.defaultValue ?? '';
      case 'delivery_status': return item.deliveryStatus ?? col.defaultValue ?? '';
      case 'custom': return item.customValues[col.id] ?? col.defaultValue ?? '';
    }
  }

  const c = invoice.settings.currency;
  const d = invoice.settings.decimals;
  switch (col.key) {
    case 'index': return String(rowIndex + 1);
    case 'sku': return item.sku || '';
    case 'barcode': return item.barcode || '';
    case 'description': return item.description || 'Item';
    case 'unit': return item.unit || '';
    case 'quantity': return item.quantityBlank ? '' : formatNumber(item.quantity, 3);
    case 'price': return item.priceBlank ? '' : formatMoney(item.price, c, d);
    case 'discount':
      if (!item.discount) return '—';
      return item.discountType === 'percent' ? `${formatNumber(item.discount, 2)}%` : formatMoney(item.discount, c, d);
    case 'tax': return `${formatNumber(calcLine.taxRate, 2)}%`;
    case 'total': return formatMoney(calcLine.total, c, d);
    case 'remarks': return item.remarks ?? col.defaultValue ?? '';
    case 'delivery_status': return item.deliveryStatus ?? col.defaultValue ?? '';
    case 'custom': return item.customValues[col.id] ?? col.defaultValue ?? '';
  }
}

function drawTable(
  ctx: CanvasRenderingContext2D,
  slice: TableSlice,
  table: TableConfig,
  invoice: InvoiceData,
  calc: CalculationResult,
  s: number,
  collector?: SearchableTextSpan[],
): void {
  const cols = table.columns.filter(c => c.visible);
  if (cols.length === 0) return;

  const st = table.style;
  const x0 = slice.tableX * s;
  let y = slice.tableY * s;
  const wTotal = slice.tableW * s;
  const totalRatio = cols.reduce((a, c) => a + Math.max(0.2, c.widthRatio), 0) || 1;
  const colW = cols.map(c => (Math.max(0.2, c.widthRatio) / totalRatio) * wTotal);
  const padX = (st.cellPaddingXMm ?? st.cellPaddingMm) * s;
  const padY = (st.cellPaddingYMm ?? st.cellPaddingMm) * s;
  const rowGap = Math.max(0, st.rowGapMm ?? 0) * s;
  const hdrFontFamily = st.headerFontFamily || st.fontFamily || '"Segoe UI", system-ui, sans-serif';
  const hdrFontWeight = st.headerFontWeight ?? 700;
  const bodyFontFamily = st.fontFamily || '"Segoe UI", system-ui, sans-serif';
  const bodyFontWeight = st.bodyFontWeight ?? 400;

  // Header
  if (slice.showHeader) {
    const hdrH = slice.headerH * s;
    ctx.save();
    roundedRectPath(ctx, x0, y, wTotal, hdrH, st.headerRadiusMm * s);
    ctx.fillStyle = st.headerBg;
    ctx.fill();
    if (st.headerBg === '#ffffff' || st.borderStyle === 'grid' || st.borderStyle === 'outer') {
      ctx.strokeStyle = st.headerBorderColor || st.borderColor;
      ctx.lineWidth = Math.max(0.8, st.borderWidthMm * s * 1.6);
      ctx.beginPath();
      ctx.moveTo(x0, y + hdrH);
      ctx.lineTo(x0 + wTotal, y + hdrH);
      ctx.stroke();
    }
    ctx.restore();

    ctx.textBaseline = 'middle';

    let cx = x0;
    cols.forEach((col, ci) => {
      const cw = colW[ci]!;
      const colHdrSizePx = (col.headerFontSizePt ?? st.headerFontSizePt) * PT_TO_MM * s;
      ctx.font = makeFont(col.fontFamily || hdrFontFamily, colHdrSizePx, hdrFontWeight);
      ctx.fillStyle = col.headerColor || st.headerText;
      ctx.textAlign = col.align;
      const tx = col.align === 'right' ? cx + cw - padX : col.align === 'center' ? cx + cw / 2 : cx + padX;
      const label = st.headerUppercase ? col.label.toUpperCase() : col.label;
      ctx.fillText(label, tx, y + hdrH / 2, Math.max(4, cw - padX * 2));
      cx += cw;
    });
    y += hdrH;
  }

  // Rows
  const bw = Math.max(0.5, st.borderWidthMm * s);
  const showH = st.showHorizontalLines ?? (st.borderStyle === 'horizontal' || st.borderStyle === 'grid');
  const showV = st.showVerticalLines ?? (st.borderStyle === 'grid');
  const hColor = st.horizontalLineColor || st.borderColor;
  const hWidth = Math.max(0.4, (st.horizontalLineWidthMm ?? st.borderWidthMm) * s);
  const vColor = st.verticalLineColor || st.borderColor;
  const vWidth = Math.max(0.4, (st.verticalLineWidthMm ?? st.borderWidthMm) * s);
  const tableRadiusPx = Math.max(0, (st.tableRadiusMm ?? 0) * s);
  const groupBannerH = 5.6 * s;

  for (let i = slice.startRow; i < slice.endRow; i++) {
    const item = invoice.items[i];
    const calcLine = calc.lines[i];
    if (!item || !calcLine) continue;
    const prevGroup = i > slice.startRow ? (invoice.items[i - 1]?.groupName || '') : '';
    const curGroup = item.groupName || '';
    const needsGroupBanner = Boolean(curGroup && curGroup !== prevGroup);

    if (needsGroupBanner) {
      ctx.save();
      ctx.fillStyle = st.altRowBg && st.altRowBg !== '#ffffff' ? st.altRowBg : '#f1f5f9';
      ctx.fillRect(x0, y, wTotal, groupBannerH);
      ctx.strokeStyle = st.borderColor;
      ctx.lineWidth = bw;
      ctx.beginPath();
      ctx.moveTo(x0, y + groupBannerH);
      ctx.lineTo(x0 + wTotal, y + groupBannerH);
      ctx.stroke();
      ctx.fillStyle = st.headerBg && st.headerBg !== '#ffffff' ? st.headerBg : st.textColor;
      ctx.font = makeFont(hdrFontFamily, Math.max(6, st.headerFontSizePt) * PT_TO_MM * s, 700);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(curGroup.toUpperCase(), x0 + padX, y + groupBannerH / 2, Math.max(10, wTotal - padX * 2));
      ctx.restore();
      if (collector) {
        collector.push({ text: curGroup, xMm: x0 / s + (st.cellPaddingXMm ?? st.cellPaddingMm), yMm: y / s + 1, fontSizePt: st.headerFontSizePt });
      }
      y += groupBannerH;
    }

    const totalRhMm = slice.rowHeights[i - slice.startRow] ?? st.rowHeightMm;
    const rhMm = Math.max(st.rowHeightMm, totalRhMm - (needsGroupBanner ? 5.6 : 0));
    const rh = rhMm * s;

    ctx.fillStyle = st.useAltRows && (i - slice.startRow) % 2 === 1 ? st.altRowBg : st.rowBg;
    ctx.fillRect(x0, y, wTotal, rh);

    ctx.textBaseline = 'top';

    let cx = x0;
    cols.forEach((col, ci) => {
      const cw = colW[ci]!;
      const colPt = col.fontSizePt ?? st.fontSizePt;
      const colSizePx = colPt * PT_TO_MM * s;
      const colLineH = colSizePx * 1.32;
      const rawText = getColumnCellText(col, i, item, calcLine, invoice);
      const text = col.uppercase ? rawText.toUpperCase() : rawText;
      const isTotalCol = col.key === 'total';
      const weight = col.fontWeight ?? (isTotalCol ? Math.max(600, bodyFontWeight) : bodyFontWeight);
      const family = col.fontFamily || bodyFontFamily;
      ctx.font = makeFont(family, colSizePx, weight, Boolean(col.italic));
      ctx.fillStyle = col.textColor || st.textColor;
      ctx.textAlign = col.align;
      const tx = col.align === 'right' ? cx + cw - padX : col.align === 'center' ? cx + cw / 2 : cx + padX;
      const maxTW = Math.max(4, cw - padX * 2);
      const wrapped = col.wrap || col.key === 'description' ? wrapTextLines(ctx, text, maxTW) : [text];
      const topPad = Math.max(padY * 0.5, (rh - wrapped.length * colLineH) / 2);

      wrapped.forEach((ln, li) => {
        const ly = y + topPad + li * colLineH;
        if (ly > y + rh - colSizePx * 0.25) return;
        ctx.fillText(ln, tx, ly, maxTW);
        if (collector && ln.trim()) {
          collector.push({ text: ln, xMm: cx / s + (st.cellPaddingXMm ?? st.cellPaddingMm), yMm: ly / s, fontSizePt: colPt });
        }
      });

      if (showV && ci < cols.length - 1) {
        ctx.strokeStyle = vColor;
        ctx.lineWidth = vWidth;
        ctx.beginPath();
        ctx.moveTo(cx + cw, y);
        ctx.lineTo(cx + cw, y + rh);
        ctx.stroke();
      }
      cx += cw;
    });

    if (showH) {
      ctx.strokeStyle = hColor;
      ctx.lineWidth = hWidth;
      ctx.beginPath();
      ctx.moveTo(x0, y + rh);
      ctx.lineTo(x0 + wTotal, y + rh);
      ctx.stroke();
    }
    y += rh + (i < slice.endRow - 1 ? rowGap : 0);
  }

  if (st.borderStyle === 'outer' || st.borderStyle === 'grid' || tableRadiusPx > 0.2) {
    ctx.save();
    ctx.strokeStyle = st.borderColor;
    ctx.lineWidth = bw;
    roundedRectPath(ctx, x0, slice.tableY * s, wTotal, y - slice.tableY * s, tableRadiusPx);
    ctx.stroke();
    ctx.restore();
  }
}

function drawTotals(
  ctx: CanvasRenderingContext2D,
  el: CanvasElement,
  box: { x: number; y: number; w: number; h: number },
  invoice: InvoiceData,
  calc: CalculationResult,
  brand: BrandConfig,
  s: number,
  collector?: SearchableTextSpan[],
): void {
  const sec = invoice.sections;
  const set = invoice.settings;
  const loc = getLocale(set.locale);
  const c = set.currency;
  const d = set.decimals;
  const allowed = el.totalsFields ?? ['subtotal', 'discounts', 'tax-vat', 'shipping-charges', 'grand-total', 'amount-paid', 'outstanding-balance'];
  const rows: { label: string; value: string; bold?: boolean; accent?: boolean; separator?: boolean }[] = [];

  if (allowed.includes('subtotal') && sec['subtotal'].visible) {
    rows.push({ label: set.locale === 'bn' ? loc.labels.subtotal : (sec['subtotal'].label || loc.labels.subtotal), value: localizeDigits(formatMoney(calc.subtotal, c, d), loc.code) });
  }
  if (allowed.includes('discounts') && sec['discounts'].visible) {
    const totalDisc = calc.invoiceDiscount + calc.itemDiscountTotal;
    if (totalDisc > 0 || set.showZeroDiscount) {
      rows.push({ label: set.locale === 'bn' ? loc.labels.discount : (set.discountLabel || sec['discounts'].label || loc.labels.discount), value: `-${localizeDigits(formatMoney(calc.invoiceDiscount || totalDisc, c, d), loc.code)}` });
    }
  }
  if (allowed.includes('tax-vat') && sec['tax-vat'].visible) {
    const taxLbl = set.locale === 'bn' ? loc.labels.tax : (set.taxLabel || loc.labels.tax);
    if (calc.taxes.length === 0 && set.showZeroTax) {
      rows.push({ label: `${taxLbl} (${localizeDigits(formatNumber(set.taxRate, 2), loc.code)}%)`, value: localizeDigits(formatMoney(0, c, d), loc.code) });
    } else if (calc.taxes.length <= 3) {
      calc.taxes.forEach(t => {
        rows.push({
          label: `${taxLbl} (${localizeDigits(formatNumber(t.rate, 2), loc.code)}%${set.taxInclusive ? ' incl.' : ''})`,
          value: localizeDigits(formatMoney(t.amount, c, d), loc.code),
        });
      });
    } else {
      rows.push({ label: `${taxLbl} (Multiple)`, value: localizeDigits(formatMoney(calc.taxTotal, c, d), loc.code) });
    }
  }
  if (calc.withholdingTaxAmount !== 0) {
    rows.push({ label: `${loc.labels.withholdingTax} (${localizeDigits(set.withholdingTaxRate ?? 0, loc.code)}%)`, value: `-${localizeDigits(formatMoney(Math.abs(calc.withholdingTaxAmount), c, d), loc.code)}` });
  }
  if (allowed.includes('shipping-charges') && sec['shipping-charges'].visible) {
    if (calc.shipping > 0 || set.showZeroShipping) {
      rows.push({ label: loc.labels.shipping, value: localizeDigits(formatMoney(calc.shipping, c, d), loc.code) });
    }
    set.additionalFees.forEach(fee => {
      if (fee.amount > 0) rows.push({ label: fee.label || 'Fee', value: localizeDigits(formatMoney(fee.amount, c, d), loc.code) });
    });
  }
  if (allowed.includes('grand-total') && sec['grand-total'].visible) {
    rows.push({
      label: set.isCreditNote ? loc.labels.creditTotal : (set.locale === 'bn' ? loc.labels.grandTotal : (sec['grand-total'].label || loc.labels.grandTotal)),
      value: localizeDigits(formatMoney(calc.grandTotal, c, d), loc.code),
      bold: true,
      accent: true,
      separator: true,
    });
  }
  if (calc.fxConvertedTotal !== null && set.fxTargetCurrency) {
    rows.push({
      label: `FX (${set.fxTargetCurrency} @ ${set.fxRate})`,
      value: formatMoney(calc.fxConvertedTotal, set.fxTargetCurrency, d),
    });
  }
  if (calc.depositAmount > 0) {
    rows.push({ label: loc.labels.deposit, value: `-${localizeDigits(formatMoney(calc.depositAmount, c, d), loc.code)}` });
  }
  if (allowed.includes('amount-paid') && sec['amount-paid'].visible && calc.amountPaid > 0) {
    rows.push({ label: set.locale === 'bn' ? loc.labels.amountPaid : (sec['amount-paid'].label || loc.labels.amountPaid), value: localizeDigits(formatMoney(calc.amountPaid, c, d), loc.code) });
  }
  if (allowed.includes('outstanding-balance') && sec['outstanding-balance'].visible && (calc.amountPaid > 0 || calc.depositAmount > 0)) {
    rows.push({
      label: set.locale === 'bn' ? loc.labels.balanceDue : (sec['outstanding-balance'].label || loc.labels.balanceDue),
      value: localizeDigits(formatMoney(calc.outstandingBalance, c, d), loc.code),
      bold: true,
      separator: true,
    });
  }

  const fontStack = set.locale === 'bn' ? loc.fontStack : el.style.text.fontFamily;
  const pad = el.style.paddingMm * s;
  const ix = box.x + pad;
  const iw = Math.max(10, box.w - pad * 2);
  let y = box.y + pad;
  const basePt = el.style.text.fontSizePt;
  const rowCount = Math.max(1, rows.length) + (set.showAmountInWords ? 1 : 0);
  const availH = Math.max(10, box.h - pad * 2);
  const stepH = Math.min(availH / rowCount, Math.max(basePt * PT_TO_MM * s * 1.9, el.totalsCompact ? 4.2 * s : 5.8 * s));

  rows.forEach(row => {
    if (row.separator) {
      ctx.strokeStyle = row.accent ? brand.primary : brand.border;
      ctx.lineWidth = Math.max(0.8, (row.accent ? 0.45 : 0.25) * s);
      ctx.beginPath();
      ctx.moveTo(ix, y - stepH * 0.14);
      ctx.lineTo(ix + iw, y - stepH * 0.14);
      ctx.stroke();
      y += stepH * 0.16;
    }
    const sizePt = row.accent ? basePt + 2.0 : basePt;
    const sizePx = sizePt * PT_TO_MM * s;
    ctx.font = makeFont(fontStack, sizePx, row.bold ? 750 : 400);
    ctx.fillStyle = row.accent ? brand.primary : row.bold ? brand.text : brand.muted;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(row.label, ix, y, iw * 0.60);
    ctx.fillStyle = row.accent ? brand.primary : brand.text;
    ctx.font = makeFont(fontStack, sizePx, row.bold ? 750 : 500);
    ctx.textAlign = 'right';
    ctx.fillText(row.value, ix + iw, y, iw * 0.48);

    if (collector) {
      collector.push({ text: `${row.label} ${row.value}`, xMm: ix / s, yMm: y / s, fontSizePt: sizePt });
    }
    y += stepH;
  });

  if (set.showAmountInWords) {
    const words = amountInWords(calc.grandTotal, c, loc.code, d);
    const wPt = Math.max(5.5, basePt - 1.6);
    ctx.font = makeFont(fontStack, wPt * PT_TO_MM * s, 500, true);
    ctx.fillStyle = brand.muted;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const wrapped = wrapTextLines(ctx, `${loc.labels.amountInWords}: ${words}`, iw);
    wrapped.slice(0, 2).forEach(ln => {
      ctx.fillText(ln, ix, y + 0.6 * s, iw);
      y += wPt * PT_TO_MM * s * 1.3;
    });
  }
}

function drawSection(
  ctx: CanvasRenderingContext2D,
  el: CanvasElement,
  box: { x: number; y: number; w: number; h: number },
  invoice: InvoiceData,
  brand: BrandConfig,
  pagePlan: PagePlan,
  s: number,
  collector?: SearchableTextSpan[],
): void {
  const secId = el.sectionId;
  if (el.customSectionId) {
    const custom = invoice.customSections.find(cs => cs.id === el.customSectionId);
    if (!custom || !custom.visible) return;
    drawTextLines(ctx, [
      { text: custom.title.toUpperCase(), weight: 700, sizePt: Math.max(6, el.style.text.fontSizePt - 0.8), color: brand.accent, gapAfter: 0.9 },
      { text: custom.body },
    ], box, el.style, s, collector, { x: el.x, y: el.y });
    return;
  }
  if (!secId) return;
  const sec = invoice.sections[secId];
  if (!sec || !sec.visible) return;
  const b = invoice.business;
  const c = invoice.client;
  const set = invoice.settings;
  const loc = getLocale(set.locale);
  const pt = el.style.text.fontSizePt;
  const effectiveStyle = set.locale === 'bn'
    ? { ...el.style, text: { ...el.style.text, fontFamily: loc.fontStack } }
    : el.style;
  const lines: Parameters<typeof drawTextLines>[1] = [];

  if (secId === 'company-info') {
    if (b.name) lines.push({ text: b.name, weight: 700, sizePt: pt + 2.2, color: brand.primary, gapAfter: 0.4 });
    if (b.tagline) lines.push({ text: b.tagline, sizePt: Math.max(5.5, pt - 0.8), color: brand.muted, gapAfter: 0.7 });
    const addr = [b.address, b.city, b.country].filter(Boolean).join(', ');
    if (addr) lines.push({ text: addr, color: brand.secondary });
    const contact = [b.email, b.phone, b.website].filter(Boolean).join('  |  ');
    if (contact) lines.push({ text: contact, sizePt: Math.max(5.5, pt - 0.5), color: brand.muted });
    const ids = [b.taxId ? `${loc.labels.taxId}: ${b.taxId}` : '', b.registrationNo ? `${loc.labels.regNo}: ${b.registrationNo}` : ''].filter(Boolean).join('  |  ');
    if (ids) lines.push({ text: ids, sizePt: Math.max(5.5, pt - 0.6), color: brand.muted });
  } else if (secId === 'customer-info' || secId === 'billing-address') {
    const lbl = set.locale === 'bn' ? loc.labels.billTo : (sec.label || loc.labels.billTo);
    lines.push({ text: lbl.toUpperCase(), weight: 700, sizePt: Math.max(5.5, pt - 1.1), color: brand.accent, gapAfter: 0.8 });
    if (c.name) lines.push({ text: c.name, weight: 700, sizePt: pt + 0.9, color: brand.primary });
    if (c.company && c.company !== c.name) lines.push({ text: c.company, color: brand.secondary });
    if (c.address) lines.push({ text: c.address, color: brand.secondary });
    if (c.taxId) lines.push({ text: `${loc.labels.taxId}: ${c.taxId}`, sizePt: Math.max(5.5, pt - 0.6), color: brand.muted });
    const cc = [c.contact, c.email, c.phone].filter(Boolean).join('  |  ');
    if (cc) lines.push({ text: cc, sizePt: Math.max(5.5, pt - 0.6), color: brand.muted });
  } else if (secId === 'shipping-address') {
    if (!c.shippingAddress.trim()) return;
    const lbl = set.locale === 'bn' ? loc.labels.shipTo : (sec.label || loc.labels.shipTo);
    lines.push({ text: lbl.toUpperCase(), weight: 700, sizePt: Math.max(5.5, pt - 1.1), color: brand.accent, gapAfter: 0.8 });
    lines.push({ text: c.shippingAddress, color: brand.secondary });
    if (set.incoterms) lines.push({ text: `${loc.labels.incoterms}: ${set.incoterms}`, sizePt: Math.max(5.5, pt - 0.6), color: brand.muted });
  } else if (secId === 'invoice-number' || secId === 'payment-terms') {
    const fields = el.metaFields ?? ['invoice-number', 'po', 'issue-date', 'due-date', 'payment-terms'];
    const pairs: [string, string, boolean][] = [];
    if (fields.includes('invoice-number') && invoice.sections['invoice-number'].visible && invoice.number) pairs.push([set.locale === 'bn' ? loc.labels.invoiceNo : (invoice.sections['invoice-number'].label || loc.labels.invoiceNo), invoice.number, true]);
    if (fields.includes('po') && invoice.po) pairs.push([loc.labels.poNumber, invoice.po, false]);
    if (fields.includes('reference') && invoice.reference) pairs.push([loc.labels.reference, invoice.reference, false]);
    if (fields.includes('issue-date') && invoice.sections['issue-date'].visible && invoice.issueDate) pairs.push([set.locale === 'bn' ? loc.labels.issueDate : (invoice.sections['issue-date'].label || loc.labels.issueDate), localizeDate(invoice.issueDate, loc.code), false]);
    if (fields.includes('due-date') && invoice.sections['due-date'].visible && invoice.dueDate) pairs.push([set.locale === 'bn' ? loc.labels.dueDate : (invoice.sections['due-date'].label || loc.labels.dueDate), localizeDate(invoice.dueDate, loc.code), false]);
    if (fields.includes('payment-terms') && invoice.sections['payment-terms'].visible && set.paymentTerms) pairs.push([loc.labels.terms, set.paymentTerms, false]);
    pairs.forEach(([k, v, bold]) => {
      lines.push({ text: `${k}: ${v}`, weight: bold ? 700 : 400 });
    });
    invoice.customFields.forEach(cf => {
      if (cf.label || cf.value) lines.push({ text: `${cf.label}: ${cf.value}`, weight: 400 });
    });
  } else if (secId === 'bank-details' || secId === 'swift-bic' || secId === 'iban' || secId === 'payment-instructions') {
    const showBank = invoice.sections['bank-details'].visible;
    const showSwift = invoice.sections['swift-bic'].visible;
    const showIban = invoice.sections['iban'].visible;
    const showInstr = invoice.sections['payment-instructions'].visible;
    if (!showBank && !showSwift && !showIban && !showInstr) return;
    lines.push({ text: (set.locale === 'bn' ? loc.labels.bankDetails : (sec.label || loc.labels.bankDetails)).toUpperCase(), weight: 700, sizePt: Math.max(5.5, pt - 0.8), color: brand.accent, gapAfter: 0.7 });
    if (showBank) {
      if (b.bankName) lines.push({ text: `${loc.labels.bank}: ${b.bankName}`, weight: 600 });
      if (b.accountName) lines.push({ text: `${loc.labels.accountName}: ${b.accountName}` });
      if (b.accountNumber) lines.push({ text: `${loc.labels.accountNo}: ${b.accountNumber}` });
      if (b.routingNumber) lines.push({ text: `${loc.labels.routing}: ${b.routingNumber}` });
      if (!b.bankName && !b.accountNumber && b.bank) lines.push({ text: b.bank });
    }
    if (showSwift && b.swiftBic) lines.push({ text: `${loc.labels.swift}: ${b.swiftBic}`, weight: 600, fontFamily: brand.monoFont });
    if (showIban && b.iban) lines.push({ text: `${loc.labels.iban}: ${b.iban}`, weight: 600, fontFamily: brand.monoFont });
    if (showInstr && b.paymentInstructions) lines.push({ text: b.paymentInstructions, color: brand.muted, gapAfter: 0 });
    if (set.exchangeNote) lines.push({ text: set.exchangeNote, color: brand.muted });
  } else if (secId === 'notes') {
    const showNotes = invoice.sections['notes'].visible && set.notes.trim();
    const showTerms = invoice.sections['terms-conditions'].visible && set.terms.trim();
    if (showNotes) {
      lines.push({ text: (set.locale === 'bn' ? loc.labels.notes : (invoice.sections['notes'].label || loc.labels.notes)).toUpperCase(), weight: 700, sizePt: Math.max(5.5, pt - 0.6), color: brand.secondary, gapAfter: 0.5 });
      lines.push({ text: set.notes, gapAfter: 1.5 });
    }
    if (showTerms) {
      lines.push({ text: (set.locale === 'bn' ? loc.labels.termsConditions : (invoice.sections['terms-conditions'].label || loc.labels.termsConditions)).toUpperCase(), weight: 700, sizePt: Math.max(5.5, pt - 0.6), color: brand.secondary, gapAfter: 0.5 });
      lines.push({ text: set.terms });
    }
  } else if (secId === 'terms-conditions') {
    if (!set.terms.trim()) return;
    lines.push({ text: (set.locale === 'bn' ? loc.labels.termsConditions : (sec.label || loc.labels.termsConditions)).toUpperCase(), weight: 700, sizePt: Math.max(5.5, pt - 0.6), color: brand.secondary, gapAfter: 0.5 });
    lines.push({ text: set.terms });
  } else if (secId === 'footer-info') {
    const footerStr = [set.footerText.trim(), loc.labels.pageOf(pagePlan.pageIndex + 1, pagePlan.totalPages)].filter(Boolean).join('   |   ');
    lines.push({ text: footerStr, align: el.style.text.align });
  } else if (secId === 'invoice-title') {
    lines.push({ text: invoice.title || 'INVOICE', weight: 750, sizePt: pt });
  }

  if (lines.length > 0) {
    drawTextLines(ctx, lines, box, effectiveStyle, s, collector, { x: el.x, y: el.y });
  }
}

function drawSignature(
  ctx: CanvasRenderingContext2D,
  el: CanvasElement,
  box: { x: number; y: number; w: number; h: number },
  invoice: InvoiceData,
  brand: BrandConfig,
  s: number,
): void {
  if (!invoice.sections['signature'].visible) return;
  const sig = el.signatureId
    ? invoice.signatures.find(sg => sg.id === el.signatureId) ?? invoice.signatures[0]
    : invoice.signatures[0];
  if (!sig) return;

  const pad = el.style.paddingMm * s;
  const ix = box.x + pad;
  const iw = Math.max(10, box.w - pad * 2);
  const sigAreaH = Math.max(8, box.h * 0.60 - pad);
  const lineY = box.y + sigAreaH + pad;

  ctx.save();
  ctx.globalAlpha = Math.max(0.05, Math.min(1, el.style.opacity * sig.opacity));
  if ((sig.mode === 'drawn' || sig.mode === 'uploaded') && sig.assetId) {
    const img = assetCache.getImage(sig.assetId);
    if (img) drawImageFitted(ctx, img, img.naturalWidth, img.naturalHeight, ix, box.y + pad, iw, sigAreaH, 'contain');
  } else if (sig.typedText.trim()) {
    ctx.fillStyle = sig.color || brand.primary;
    ctx.font = makeFont(sig.typedFont || '"Brush Script MT", Georgia, cursive', Math.min(sigAreaH * 0.72, 16 * PT_TO_MM * s), 400, true);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(sig.typedText, ix + iw / 2, lineY - 1.0 * s, iw);
  }
  ctx.restore();

  ctx.strokeStyle = brand.border;
  ctx.lineWidth = Math.max(0.7, 0.3 * s);
  ctx.beginPath();
  ctx.moveTo(ix, lineY);
  ctx.lineTo(ix + iw, lineY);
  ctx.stroke();

  const labelPt = Math.max(5.5, el.style.text.fontSizePt);
  ctx.font = makeFont(el.style.text.fontFamily, labelPt * PT_TO_MM * s, 600);
  ctx.fillStyle = brand.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  if (sig.personName) ctx.fillText(sig.personName, ix + iw / 2, lineY + 1.1 * s, iw);
  const sub = [sig.title, sig.date].filter(Boolean).join(' · ');
  ctx.font = makeFont(el.style.text.fontFamily, Math.max(5, labelPt - 0.8) * PT_TO_MM * s, 400);
  ctx.fillStyle = brand.muted;
  ctx.fillText(sub || sig.label || 'Authorized Signatory', ix + iw / 2, lineY + (sig.personName ? 4.4 : 1.1) * s, iw);
}

function drawStamp(
  ctx: CanvasRenderingContext2D,
  el: CanvasElement,
  box: { x: number; y: number; w: number; h: number },
  invoice: InvoiceData,
  brand: BrandConfig,
  s: number,
): void {
  if (!invoice.sections['company-stamp'].visible && !el.assetId && !el.stampTitle) return;
  if (el.assetId || invoice.business.stampAssetId) {
    const img = assetCache.getImage(el.assetId ?? invoice.business.stampAssetId);
    if (img) {
      drawImageFitted(ctx, img, img.naturalWidth, img.naturalHeight, box.x, box.y, box.w, box.h, 'contain');
      return;
    }
  }
  const color = el.style.stroke !== 'transparent' ? el.style.stroke : brand.accent;
  const title = (el.stampTitle || 'APPROVED').toUpperCase();
  const sub = (el.stampSubtitle || invoice.business.name.slice(0, 14) || 'AUTHORIZED').toUpperCase();
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  const lw = Math.max(1, (el.style.strokeWidthMm || 0.55) * s);
  if (el.stampShape === 'rect') {
    ctx.lineWidth = lw;
    roundedRectPath(ctx, box.x + lw, box.y + lw, box.w - lw * 2, box.h - lw * 2, 2 * s);
    ctx.stroke();
    ctx.lineWidth = lw * 0.45;
    roundedRectPath(ctx, box.x + lw * 2.5, box.y + lw * 2.5, box.w - lw * 5, box.h - lw * 5, 1.2 * s);
    ctx.stroke();
  } else {
    const r = Math.min(box.w, box.h) / 2 - lw;
    ctx.lineWidth = lw;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = lw * 0.4;
    ctx.beginPath(); ctx.arc(cx, cy, Math.max(2, r - lw * 2.2), 0, Math.PI * 2); ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = makeFont('"Segoe UI", sans-serif', Math.max(5.5, el.style.text.fontSizePt) * PT_TO_MM * s, 800);
  ctx.fillText(title, cx, cy - box.h * 0.08, box.w * 0.78);
  ctx.font = makeFont('"Segoe UI", sans-serif', Math.max(4.5, el.style.text.fontSizePt * 0.68) * PT_TO_MM * s, 600);
  ctx.fillText(sub, cx, cy + box.h * 0.16, box.w * 0.72);
  ctx.restore();
}

function drawPolygon(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, sides: number, isStar: boolean): void {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rx = w / 2;
  const ry = h / 2;
  const n = Math.max(3, Math.min(16, Math.round(sides)));
  ctx.beginPath();
  const totalPts = isStar ? n * 2 : n;
  for (let i = 0; i < totalPts; i++) {
    const angle = (Math.PI * 2 * i) / totalPts - Math.PI / 2;
    const radScale = isStar && i % 2 === 1 ? 0.46 : 1;
    const px = cx + Math.cos(angle) * rx * radScale;
    const py = cy + Math.sin(angle) * ry * radScale;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawGuidesAndGrid(ctx: CanvasRenderingContext2D, doc: DocumentConfig, s: number): void {
  const w = doc.widthMm * s;
  const h = doc.heightMm * s;

  if (doc.grid.showGrid && doc.grid.gridSizeMm >= 1) {
    const step = doc.grid.gridSizeMm * s;
    ctx.save();
    ctx.strokeStyle = 'rgba(100,116,139,0.16)';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    for (let x = step; x < w; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = step; y < h; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  if (doc.grid.showMargins || doc.grid.showPrintableArea) {
    const m = doc.margins;
    ctx.save();
    ctx.strokeStyle = doc.grid.showPrintableArea ? 'rgba(37,99,235,0.42)' : 'rgba(148,163,184,0.45)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(m.left * s, m.top * s, (doc.widthMm - m.left - m.right) * s, (doc.heightMm - m.top - m.bottom) * s);
    ctx.restore();
  }
}

export function getHandlePositions(el: CanvasElement, s: number): { id: string; x: number; y: number; cursor: string }[] {
  const x = el.x * s;
  const y = el.y * s;
  const w = el.w * s;
  const h = el.h * s;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rad = (el.rotation * Math.PI) / 180;
  const rot = (px: number, py: number) => ({
    x: cx + (px - cx) * Math.cos(rad) - (py - cy) * Math.sin(rad),
    y: cy + (px - cx) * Math.sin(rad) + (py - cy) * Math.cos(rad),
  });
  return [
    { id: 'nw', ...rot(x, y), cursor: 'nwse-resize' },
    { id: 'n', ...rot(cx, y), cursor: 'ns-resize' },
    { id: 'ne', ...rot(x + w, y), cursor: 'nesw-resize' },
    { id: 'e', ...rot(x + w, cy), cursor: 'ew-resize' },
    { id: 'se', ...rot(x + w, y + h), cursor: 'nwse-resize' },
    { id: 's', ...rot(cx, y + h), cursor: 'ns-resize' },
    { id: 'sw', ...rot(x, y + h), cursor: 'nesw-resize' },
    { id: 'w', ...rot(x, cy), cursor: 'ew-resize' },
    { id: 'rot', ...rot(cx, y - 22), cursor: 'grab' },
  ];
}

export function renderPageToCanvas(
  ctx: CanvasRenderingContext2D,
  doc: DocumentConfig,
  elements: CanvasElement[],
  invoice: InvoiceData,
  table: TableConfig,
  calc: CalculationResult,
  brand: BrandConfig,
  options: RenderOptions,
): void {
  const s = options.pxPerMm;
  const { pagePlan, showGuides = false, showSelection = false, selectedIds = [], alignmentGuides = [], marqueeRect = null, textCollector } = options;

  fillBackground(ctx, doc, s);
  drawWatermark(ctx, doc, s);
  if (showGuides) drawGuidesAndGrid(ctx, doc, s);

  const sorted = [...elements].sort((a, b) => a.zIndex - b.zIndex);
  const clip = options.clipRectMm;

  for (const el of sorted) {
    if (!el.visible) continue;
    // Page-mode filtering
    if (el.targetPage !== undefined) {
      if (el.targetPage !== pagePlan.pageIndex) continue;
    } else {
      if (el.pageMode === 'first' && pagePlan.pageIndex !== 0) continue;
      if (el.pageMode === 'last' && pagePlan.pageIndex !== pagePlan.totalPages - 1) continue;
    }
    if (el.kind === 'table' && !pagePlan.tableSlice) continue;
    if (pagePlan.isSummaryOnlyPage && el.kind === 'section' && el.sectionId !== 'footer-info' && el.pageMode !== 'last' && el.pageMode !== 'all') continue;

    const shiftY = el.pageMode === 'last' ? pagePlan.lastPageOffsetY : 0;
    const drawY = el.y + shiftY;

    // Viewport/tile culling
    if (clip && el.kind !== 'table') {
      const pad = 8;
      if (el.x + el.w < clip.x - pad || el.x > clip.x + clip.w + pad || drawY + el.h < clip.y - pad || drawY > clip.y + clip.h + pad) {
        continue;
      }
    }

    if (el.kind === 'table') {
      if (pagePlan.tableSlice) {
        const liveSlice: TableSlice = {
          ...pagePlan.tableSlice,
          tableX: el.x,
          tableW: el.w,
          tableY: pagePlan.pageIndex === 0 ? el.y : pagePlan.tableSlice.tableY,
        };
        drawTable(ctx, liveSlice, table, invoice, calc, s, textCollector);
      }
      continue;
    }

    const bx = el.x * s;
    const by = drawY * s;
    const bw = Math.max(1, el.w * s);
    const bh = Math.max(0.5, el.h * s);

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, el.style.opacity));
    if (el.rotation) {
      ctx.translate(bx + bw / 2, by + bh / 2);
      ctx.rotate((el.rotation * Math.PI) / 180);
      ctx.translate(-(bx + bw / 2), -(by + bh / 2));
    }

    const box = { x: bx, y: by, w: bw, h: bh };

    switch (el.kind) {
      case 'rect':
      case 'info-box':
        applyBoxStyle(ctx, el.style, bx, by, bw, bh, s);
        if (el.kind === 'info-box' && (el.headingLabel || el.text)) {
          const segs = [];
          if (el.headingLabel) segs.push({ text: el.headingLabel.toUpperCase(), weight: 700, sizePt: Math.max(6, el.style.text.fontSizePt - 1), color: brand.accent, gapAfter: 0.7 });
          if (el.text) segs.push({ text: el.text });
          drawTextLines(ctx, segs, box, el.style, s, textCollector, { x: el.x, y: drawY });
        }
        break;
      case 'ellipse':
        ctx.beginPath();
        ctx.ellipse(bx + bw / 2, by + bh / 2, bw / 2, bh / 2, 0, 0, Math.PI * 2);
        if (el.style.fill && el.style.fill !== 'transparent') {
          ctx.fillStyle = el.style.fill;
          ctx.fill();
        }
        if (el.style.stroke && el.style.stroke !== 'transparent' && el.style.strokeWidthMm > 0) {
          ctx.strokeStyle = el.style.stroke;
          ctx.lineWidth = Math.max(0.5, el.style.strokeWidthMm * s);
          ctx.stroke();
        }
        break;
      case 'polygon':
      case 'star':
        drawPolygon(ctx, bx, by, bw, bh, el.sides ?? (el.kind === 'star' ? 5 : 6), el.kind === 'star');
        if (el.style.fill && el.style.fill !== 'transparent') {
          ctx.fillStyle = el.style.fill;
          ctx.fill();
        }
        if (el.style.stroke && el.style.stroke !== 'transparent' && el.style.strokeWidthMm > 0) {
          ctx.strokeStyle = el.style.stroke;
          ctx.lineWidth = Math.max(0.5, el.style.strokeWidthMm * s);
          ctx.stroke();
        }
        break;
      case 'line':
      case 'divider':
        ctx.strokeStyle = el.style.stroke !== 'transparent' ? el.style.stroke : brand.border;
        ctx.lineWidth = Math.max(0.7, (el.style.strokeWidthMm || 0.35) * s);
        if (el.style.strokeDash === 'dashed') ctx.setLineDash([4 * s * 0.4, 2.5 * s * 0.4]);
        else if (el.style.strokeDash === 'dotted') ctx.setLineDash([1 * s * 0.4, 2 * s * 0.4]);
        ctx.beginPath();
        if (el.lineDirection === 'vertical') {
          ctx.moveTo(bx + bw / 2, by); ctx.lineTo(bx + bw / 2, by + bh);
        } else if (el.lineDirection === 'diag-down') {
          ctx.moveTo(bx, by); ctx.lineTo(bx + bw, by + bh);
        } else if (el.lineDirection === 'diag-up') {
          ctx.moveTo(bx, by + bh); ctx.lineTo(bx + bw, by);
        } else {
          ctx.moveTo(bx, by + bh / 2); ctx.lineTo(bx + bw, by + bh / 2);
        }
        ctx.stroke();
        break;
      case 'badge':
        applyBoxStyle(ctx, { ...el.style, radiusMm: el.style.radiusMm || el.h / 2 }, bx, by, bw, bh, s);
        ctx.font = makeFont(el.style.text.fontFamily, el.style.text.fontSizePt * PT_TO_MM * s, el.style.text.fontWeight || 700);
        ctx.fillStyle = el.style.text.color || '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(el.text || 'PAID', bx + bw / 2, by + bh / 2, bw - 2 * s);
        break;
      case 'heading': {
        applyBoxStyle(ctx, el.style, bx, by, bw, bh, s);
        const hText = el.text || invoice.title || 'INVOICE';
        const padPx = el.style.paddingMm * s;
        const availW = Math.max(10, bw - padPx * 2);
        let fitPt = el.style.text.fontSizePt;
        if (!hText.includes('\n')) {
          const probeStr = el.style.text.uppercase ? hText.toUpperCase() : hText;
          ctx.font = makeFont(el.style.text.fontFamily, fitPt * PT_TO_MM * s, el.style.text.fontWeight, el.style.text.italic);
          const measured = ctx.measureText(probeStr).width;
          if (measured > availW && measured > 0) {
            fitPt = Math.max(7, fitPt * (availW / measured) * 0.96);
          }
        }
        drawTextLines(ctx, [{ text: hText, sizePt: fitPt }], box, el.style, s, textCollector, { x: el.x, y: drawY });
        break;
      }
      case 'text':
      case 'watermark':
        applyBoxStyle(ctx, el.style, bx, by, bw, bh, s);
        drawTextLines(ctx, [{ text: el.text || '' }], box, el.style, s, textCollector, { x: el.x, y: drawY });
        break;
      case 'icon':
        drawVectorIcon(ctx, el.iconName ?? 'shield', bx, by, bw, bh, el.style.stroke !== 'transparent' ? el.style.stroke : brand.accent, Math.max(1, (el.style.strokeWidthMm || 0.45) * s));
        break;
      case 'logo': {
        if (!invoice.sections['logo'].visible) break;
        applyBoxStyle(ctx, el.style, bx, by, bw, bh, s);
        const assetId = el.assetId ?? invoice.business.logoAssetId;
        const img = assetCache.getImage(assetId);
        const brandTitle = (invoice.business.logoTitle ?? '').trim();
        const brandSub = (invoice.business.logoSubtitle ?? '').trim();
        const hasBrandText = Boolean(brandTitle || brandSub);
        const pos = el.logoTextPosition ?? 'right';
        const shape = el.logoShape ?? 'rounded';
        const zoom = Math.max(0.5, Math.min(2.5, el.logoZoom ?? 1));

        const traceLogoShape = (lx: number, ly: number, lw: number, lh: number) => {
          const cx = lx + lw / 2;
          const cy = ly + lh / 2;
          const r = Math.min(lw, lh) / 2;
          if (shape === 'circle') {
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.closePath();
          } else if (shape === 'star') {
            ctx.beginPath();
            const spikes = 5;
            const inner = r * 0.48;
            for (let i = 0; i < spikes * 2; i++) {
              const rad = i % 2 === 0 ? r : inner;
              const ang = (i * Math.PI) / spikes - Math.PI / 2;
              const px = cx + Math.cos(ang) * rad;
              const py = cy + Math.sin(ang) * rad;
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
          } else if (shape === 'hexagon') {
            ctx.beginPath();
            for (let i = 0; i < 6; i++) {
              const ang = (i * Math.PI) / 3 - Math.PI / 6;
              const px = cx + Math.cos(ang) * r;
              const py = cy + Math.sin(ang) * r;
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
          } else if (shape === 'rect') {
            ctx.beginPath();
            ctx.rect(lx, ly, lw, lh);
            ctx.closePath();
          } else {
            roundedRectPath(ctx, lx, ly, lw, lh, Math.max(0, el.style.radiusMm * s));
          }
        };

        const baseMarkSz = el.logoSizeMm ? el.logoSizeMm * s : (pos === 'top' || pos === 'bottom' ? Math.min(bw, bh * 0.52, 16 * s) : Math.min(bh, 12.5 * s));
        const markSz = Math.max(4 * s, Math.min(Math.min(bw, bh), baseMarkSz));
        let rx = bx;
        let ry = by + (bh - markSz) / 2;
        if (!hasBrandText) {
          rx = bx + (bw - markSz) / 2;
        } else if (pos === 'left') {
          rx = bx + bw - markSz;
        } else if (pos === 'top') {
          rx = bx + (bw - markSz) / 2;
          ry = by + bh - markSz;
        } else if (pos === 'bottom') {
          rx = bx + (bw - markSz) / 2;
          ry = by;
        }

        const drawMark = (mx: number, my: number, mw: number, mh: number) => {
          ctx.save();
          traceLogoShape(mx, my, mw, mh);
          ctx.clip();
          const zw = mw * zoom;
          const zh = mh * zoom;
          const zx = mx + (mw - zw) / 2;
          const zy = my + (mh - zh) / 2;
          if (img) {
            drawImageFitted(ctx, img, img.naturalWidth, img.naturalHeight, zx, zy, zw, zh, el.imageFit ?? 'contain', el.imageCrop);
          } else {
            const brandImg = getDefaultBrandLogo();
            if (brandImg) {
              drawImageFitted(ctx, brandImg, brandImg.naturalWidth, brandImg.naturalHeight, zx, zy, zw, zh, 'contain');
            } else {
              ctx.fillStyle = el.style.text.color === '#ffffff' ? 'rgba(255,255,255,0.18)' : brand.primary;
              ctx.fillRect(mx, my, mw, mh);
              ctx.fillStyle = '#ffffff';
              ctx.font = makeFont(brand.headingFont, Math.min(mw, mh) * 0.44, 800);
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              const initials = (brandTitle || invoice.business.name || 'ES').trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('') || 'ES';
              ctx.fillText(initials, mx + mw / 2, my + mh / 2);
            }
          }
          if (el.imageTint && (el.imageTintOpacity ?? 0) > 0) {
            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(1, el.imageTintOpacity ?? 0.3));
            ctx.globalCompositeOperation = 'source-atop';
            ctx.fillStyle = el.imageTint;
            ctx.fillRect(mx, my, mw, mh);
            ctx.restore();
          }
          ctx.restore();
        };

        if (img && !hasBrandText) {
          drawMark(bx, by, bw, bh);
        } else {
          drawMark(rx, ry, markSz, markSz);

          // Render Logo Branding Title & Subtitle positioned relative to mark
          const titleFont = el.style.text.fontFamily || brand.headingFont;
          const subFont = el.style.text.fontFamily || brand.bodyFont;
          const titleWeight = el.style.text.fontWeight >= 600 ? el.style.text.fontWeight : 750;
          const titleItalic = el.style.text.italic;
          const titleColor = el.style.text.color === '#ffffff' ? '#ffffff' : (el.style.text.color || brand.primary);
          const subColor = el.style.text.color === '#ffffff' ? 'rgba(255,255,255,0.78)' : brand.muted;
          const gap = (el.logoTextGapMm !== undefined ? el.logoTextGapMm : (brandSub ? 2.4 : 1.2)) * s;

          if (hasBrandText) {
            let tx = bx;
            let ty = by + bh / 2;
            let availW = bw;
            if (pos === 'right') {
              tx = rx + markSz + gap;
              ty = ry + markSz / 2;
              availW = bw - markSz - gap - 0.5 * s;
              ctx.textAlign = 'left';
              ctx.textBaseline = 'middle';
            } else if (pos === 'left') {
              tx = rx - gap;
              ty = ry + markSz / 2;
              availW = rx - bx - gap;
              ctx.textAlign = 'right';
              ctx.textBaseline = 'middle';
            } else if (pos === 'top') {
              tx = bx + bw / 2;
              ty = ry - gap;
              availW = bw;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'bottom';
            } else {
              tx = bx + bw / 2;
              ty = ry + markSz + gap;
              availW = bw;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'top';
            }

            if (availW > 10 * s) {
              if (brandTitle && brandSub) {
                ctx.fillStyle = titleColor;
                ctx.font = makeFont(titleFont, Math.max(6.5, el.style.text.fontSizePt + 1.8) * PT_TO_MM * s, titleWeight, titleItalic);
                if (pos === 'top') {
                  ctx.fillText(truncateTextWithEllipsis(ctx, brandTitle, availW), tx, ty - 3.6 * s);
                  ctx.fillStyle = subColor;
                  ctx.font = makeFont(subFont, Math.max(5.2, el.style.text.fontSizePt - 1.4) * PT_TO_MM * s, 500, titleItalic);
                  ctx.fillText(truncateTextWithEllipsis(ctx, brandSub, availW), tx, ty);
                } else if (pos === 'bottom') {
                  ctx.fillText(truncateTextWithEllipsis(ctx, brandTitle, availW), tx, ty);
                  ctx.fillStyle = subColor;
                  ctx.font = makeFont(subFont, Math.max(5.2, el.style.text.fontSizePt - 1.4) * PT_TO_MM * s, 500, titleItalic);
                  ctx.fillText(truncateTextWithEllipsis(ctx, brandSub, availW), tx, ty + 3.8 * s);
                } else {
                  ctx.fillText(truncateTextWithEllipsis(ctx, brandTitle, availW), tx, ty - 1.65 * s);
                  ctx.fillStyle = subColor;
                  ctx.font = makeFont(subFont, Math.max(5.2, el.style.text.fontSizePt - 1.4) * PT_TO_MM * s, 500, titleItalic);
                  ctx.fillText(truncateTextWithEllipsis(ctx, brandSub, availW), tx, ty + 2.1 * s);
                }
              } else if (brandTitle) {
                ctx.fillStyle = titleColor;
                ctx.font = makeFont(titleFont, Math.max(6.5, el.style.text.fontSizePt + 2.0) * PT_TO_MM * s, titleWeight, titleItalic);
                ctx.fillText(truncateTextWithEllipsis(ctx, brandTitle, availW), tx, ty);
              } else if (brandSub) {
                ctx.fillStyle = subColor;
                ctx.font = makeFont(subFont, Math.max(5.5, el.style.text.fontSizePt - 0.8) * PT_TO_MM * s, 500, titleItalic);
                ctx.fillText(truncateTextWithEllipsis(ctx, brandSub, availW), tx, ty);
              }
            }
          }
        }
        drawImageOverlay(ctx, el, bx, by, bw, bh, s);
        break;
      }
      case 'image': {
        applyBoxStyle(ctx, el.style, bx, by, bw, bh, s);
        const img = assetCache.getImage(el.assetId);
        if (img) {
          ctx.save();
          roundedRectPath(ctx, bx, by, bw, bh, el.style.radiusMm * s);
          ctx.clip();
          drawImageFitted(ctx, img, img.naturalWidth, img.naturalHeight, bx, by, bw, bh, el.imageFit ?? 'contain', el.imageCrop);
          ctx.restore();
        } else if (showGuides) {
          ctx.fillStyle = '#f1f5f9';
          roundedRectPath(ctx, bx, by, bw, bh, el.style.radiusMm * s);
          ctx.fill();
          ctx.strokeStyle = '#cbd5e1';
          ctx.setLineDash([4, 3]);
          ctx.strokeRect(bx, by, bw, bh);
          ctx.setLineDash([]);
          ctx.fillStyle = '#64748b';
          ctx.font = makeFont('"Segoe UI", sans-serif', Math.max(8, 3 * s), 500);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('Image placeholder', bx + bw / 2, by + bh / 2);
        }
        drawImageOverlay(ctx, el, bx, by, bw, bh, s);
        break;
      }
      case 'qr': {
        const payload = (el.qrPayloadOverride ?? invoice.business.paymentQr ?? '').trim();
        if (payload && (invoice.sections['qr-code'].visible || Boolean(el.qrPayloadOverride))) {
          const qrCanvas = getQrCanvas(payload, brand.primary);
          const qSize = Math.min(bw, bh * 0.85);
          const qx = bx + (bw - qSize) / 2;
          if (qrCanvas) {
            ctx.drawImage(qrCanvas, qx, by, qSize, qSize);
          } else {
            ctx.strokeStyle = brand.border;
            ctx.strokeRect(qx, by, qSize, qSize);
          }
          ctx.fillStyle = brand.muted;
          ctx.font = makeFont('"Segoe UI", sans-serif', Math.max(5, el.style.text.fontSizePt) * PT_TO_MM * s, 500);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillText(el.labelText || 'Scan to Pay', bx + bw / 2, by + qSize + 0.8 * s, bw);
        }
        break;
      }
      case 'section':
        if (isSectionEffectivelyHidden(el, invoice)) break;
        applyBoxStyle(ctx, el.style, bx, by, bw, bh, s);
        drawSection(ctx, el, box, invoice, brand, pagePlan, s, textCollector);
        break;
      case 'totals':
        applyBoxStyle(ctx, el.style, bx, by, bw, bh, s);
        drawTotals(ctx, el, box, invoice, calc, brand, s, textCollector);
        break;
      case 'signature':
        applyBoxStyle(ctx, el.style, bx, by, bw, bh, s);
        drawSignature(ctx, el, box, invoice, brand, s);
        break;
      case 'stamp':
        drawStamp(ctx, el, box, invoice, brand, s);
        break;
    }
    ctx.restore();
  }

  // Smart alignment guides (editor overlay)
  if (showSelection && alignmentGuides.length > 0) {
    ctx.save();
    ctx.strokeStyle = '#e11d48';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    for (const g of alignmentGuides) {
      ctx.beginPath();
      if (g.axis === 'x') {
        ctx.moveTo(g.positionMm * s, g.startMm * s);
        ctx.lineTo(g.positionMm * s, g.endMm * s);
      } else {
        ctx.moveTo(g.startMm * s, g.positionMm * s);
        ctx.lineTo(g.endMm * s, g.positionMm * s);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // Selection outlines & resize/rotate handles
  if (showSelection && selectedIds.length > 0) {
    const selectedEls = elements.filter(e => selectedIds.includes(e.id));
    for (const el of selectedEls) {
      const shiftY = el.pageMode === 'last' ? pagePlan.lastPageOffsetY : 0;
      const drawEl = el.kind === 'table' && pagePlan.tableSlice && pagePlan.pageIndex > 0
        ? { ...el, y: pagePlan.tableSlice.tableY }
        : shiftY
          ? { ...el, y: el.y + shiftY }
          : el;
      const isPrimary = selectedIds.length === 1 || el.id === selectedIds[selectedIds.length - 1];
      const bx = drawEl.x * s;
      const by = drawEl.y * s;
      const bw = drawEl.w * s;
      const bh = drawEl.h * s;

      ctx.save();
      if (drawEl.rotation) {
        ctx.translate(bx + bw / 2, by + bh / 2);
        ctx.rotate((drawEl.rotation * Math.PI) / 180);
        ctx.translate(-(bx + bw / 2), -(by + bh / 2));
      }
      ctx.strokeStyle = drawEl.locked ? '#94a3b8' : '#2563eb';
      ctx.lineWidth = isPrimary ? 1.5 : 1.1;
      if (drawEl.locked) ctx.setLineDash([4, 3]);
      ctx.strokeRect(bx, by, bw, bh);
      ctx.restore();

      if (isPrimary && !drawEl.locked) {
        const handles = getHandlePositions(drawEl, s);
        const top = handles.find(h => h.id === 'n')!;
        const rot = handles.find(h => h.id === 'rot')!;
        ctx.save();
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(top.x, top.y);
        ctx.lineTo(rot.x, rot.y);
        ctx.stroke();

        for (const h of handles) {
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#2563eb';
          ctx.lineWidth = 1.4;
          if (h.id === 'rot') {
            ctx.beginPath();
            ctx.arc(h.x, h.y, 4.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.fillRect(h.x - 4, h.y - 4, 8, 8);
            ctx.strokeRect(h.x - 4, h.y - 4, 8, 8);
          }
        }
        ctx.restore();
      }
    }
  }

  // Marquee selection box
  if (showSelection && marqueeRect) {
    ctx.save();
    ctx.fillStyle = 'rgba(37,99,235,0.08)';
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 1;
    ctx.fillRect(marqueeRect.x * s, marqueeRect.y * s, marqueeRect.w * s, marqueeRect.h * s);
    ctx.strokeRect(marqueeRect.x * s, marqueeRect.y * s, marqueeRect.w * s, marqueeRect.h * s);
    ctx.restore();
  }
}
