import type { CanvasElement } from '../types/canvas.ts';
import type { DocumentConfig, Orientation, PaperFormatId } from '../types/document.ts';
import type { SectionId, TableColumnKey } from '../types/invoice.ts';
import type { BrandConfig, TemplateCategory, TemplateDocument } from '../types/template.ts';
import { createDocumentConfig, getDimensionsForFormat } from '../engine/document/paperSizes.ts';
import {
  BRAND_PALETTES,
  FONT_PAIRINGS,
  createDefaultStyle,
  createElement,
  createTableConfig,
  paletteToBrand,
} from '../state/defaults.ts';

interface LayoutRecipe {
  id: string;
  name: string;
  category: TemplateCategory;
  description: string;
  features: string[];
  format: PaperFormatId;
  orientation?: Orientation;
  paletteId: string;
  pairingId: string;
  variant:
    | 'corporate-rule'
    | 'executive-banner'
    | 'minimal-clean'
    | 'sidebar-accent'
    | 'framed-ledger'
    | 'split-header'
    | 'wire-intl'
    | 'thermal-pos'
    | 'dl-slip'
    | 'quote-accent'
    | 'credit-alert'
    | 'nordic-split'
    | 'editorial-warm'
    | 'gradient-modern'
    | 'corner-geo';
  pageBg?: string;
  pageGradient?: { type: 'linear' | 'radial'; angle: number; stops: { offset: number; color: string }[] };
  tablePreset: string;
  exportDpi?: 96 | 150 | 200 | 300 | 480 | 600;
  tableStyle?: Partial<{
    headerBg: string;
    headerText: string;
    rowHeightMm: number;
    cellPaddingMm: number;
    cellPaddingXMm: number;
    cellPaddingYMm: number;
    rowGapMm: number;
    fontSizePt: number;
    headerFontSizePt: number;
    borderStyle: 'horizontal' | 'grid' | 'outer' | 'none';
    useAltRows: boolean;
    headerRadiusMm: number;
    tableRadiusMm: number;
    showHorizontalLines: boolean;
    horizontalLineWidthMm: number;
    horizontalLineColor: string;
    showVerticalLines: boolean;
    verticalLineWidthMm: number;
    verticalLineColor: string;
  }>;
  visibleSections?: SectionId[];
  title?: string;
}

function buildElementsForRecipe(
  recipe: LayoutRecipe,
  doc: DocumentConfig,
  brand: BrandConfig,
): CanvasElement[] {
  const w = doc.widthMm;
  const h = doc.heightMm;
  const m = doc.margins;
  const cx = m.left;
  const cw = w - m.left - m.right;
  const els: CanvasElement[] = [];
  let z = 1;
  const push = (partial: Parameters<typeof createElement>[0]) => {
    els.push(createElement({ ...partial, zIndex: z++ }, brand));
  };

  if (recipe.variant === 'thermal-pos') {
    const cy = m.top;
    push({
      kind: 'logo', name: 'Store Logo', x: cx + (cw - 16) / 2, y: cy, w: 16, h: 12, pageMode: 'first',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: 8, align: 'center', fontWeight: 700, color: brand.primary } }, brand),
    });
    push({
      kind: 'heading', name: 'Receipt Title', x: cx, y: cy + 13, w: cw, h: 7, pageMode: 'first',
      text: recipe.title ?? 'SALES RECEIPT',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontFamily: brand.headingFont, fontSizePt: 11, fontWeight: 800, align: 'center', color: brand.primary, letterSpacing: 1.2 } }, brand),
    });
    push({
      kind: 'section', sectionId: 'company-info', partyRole: 'business', name: 'Store Info', x: cx, y: cy + 21, w: cw, h: 16, pageMode: 'first',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontFamily: brand.monoFont, fontSizePt: 6.5, align: 'center', lineHeight: 1.3 } }, brand),
    });
    push({
      kind: 'divider', name: 'Top Divider', x: cx, y: cy + 39, w: cw, h: 0.6, pageMode: 'first',
      style: createDefaultStyle({ stroke: brand.primary, strokeWidthMm: 0.35, strokeDash: 'dashed' }, brand),
    });
    push({
      kind: 'section', sectionId: 'invoice-number', metaFields: ['invoice-number', 'issue-date'], name: 'Receipt Meta', x: cx, y: cy + 41, w: cw, h: 11, pageMode: 'first',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontFamily: brand.monoFont, fontSizePt: 6.5, align: 'left' } }, brand),
    });
    push({
      kind: 'table', name: 'Items Table', x: cx, y: cy + 54, w: cw, h: 72, pageMode: 'all',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontFamily: brand.monoFont, fontSizePt: 6.2 } }, brand),
    });
    push({
      kind: 'totals', name: 'Receipt Totals', x: cx, y: cy + 129, w: cw, h: 25, pageMode: 'last',
      totalsCompact: true,
      totalsFields: ['subtotal', 'discounts', 'tax-vat', 'grand-total', 'amount-paid', 'outstanding-balance'],
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontFamily: brand.monoFont, fontSizePt: 7 } }, brand),
    });
    push({
      kind: 'qr', name: 'Receipt QR', x: cx + (cw - 18) / 2, y: cy + 157, w: 18, h: 18, pageMode: 'last',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: 5.8, align: 'center' } }, brand),
    });
    push({
      kind: 'section', sectionId: 'footer-info', name: 'Receipt Footer', x: cx, y: cy + 178, w: cw, h: 12, pageMode: 'last',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontFamily: brand.monoFont, fontSizePt: 5.8, align: 'center', color: brand.muted } }, brand),
    });
    return els;
  }

  if (recipe.variant === 'dl-slip') {
    push({
      kind: 'rect', name: 'Top Accent Bar', x: 0, y: 0, w, h: 4, pageMode: 'all',
      style: createDefaultStyle({ fill: brand.accent }, brand),
    });
    const dlTitle = recipe.title ?? 'QUICK INVOICE';
    const dlTitleW = cw * 0.52;
    const dlMaxPt = Math.floor((dlTitleW / Math.max(4, dlTitle.length * 0.64)) / 0.352778);
    push({
      kind: 'heading', name: 'Slip Title', x: cx, y: 9, w: dlTitleW, h: 8, pageMode: 'first',
      text: dlTitle,
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontFamily: brand.headingFont, fontSizePt: Math.max(9.5, Math.min(13, dlMaxPt)), fontWeight: 800, color: brand.primary } }, brand),
    });
    push({
      kind: 'section', sectionId: 'invoice-number', metaFields: ['invoice-number', 'issue-date'], name: 'Invoice Meta', x: cx + cw * 0.54, y: 9, w: cw * 0.46, h: 12, pageMode: 'first',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: 6.5, align: 'right', color: brand.secondary } }, brand),
    });
    push({
      kind: 'section', sectionId: 'company-info', partyRole: 'business', name: 'Company Info', x: cx, y: 21, w: cw, h: 16, pageMode: 'first',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: 6.8, lineHeight: 1.32 } }, brand),
    });
    push({
      kind: 'section', sectionId: 'customer-info', partyRole: 'billing', name: 'Bill To', x: cx, y: 39, w: cw, h: 17, pageMode: 'first',
      style: createDefaultStyle({ fill: brand.surface, radiusMm: 1.5, paddingMm: 2, text: { ...createDefaultStyle({}, brand).text, fontSizePt: 6.8 } }, brand),
    });
    push({
      kind: 'table', name: 'Product Table', x: cx, y: 60, w: cw, h: 78, pageMode: 'all',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: 6.6 } }, brand),
    });
    push({
      kind: 'totals', name: 'Totals Box', x: cx, y: 142, w: cw, h: 28, pageMode: 'last',
      totalsFields: ['subtotal', 'discounts', 'tax-vat', 'grand-total', 'outstanding-balance'],
      style: createDefaultStyle({ fill: brand.surface, radiusMm: 1.5, paddingMm: 2, text: { ...createDefaultStyle({}, brand).text, fontSizePt: 7 } }, brand),
    });
    push({
      kind: 'section', sectionId: 'notes', name: 'Notes', x: cx, y: 174, w: cw, h: 16, pageMode: 'last',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: 6.5, color: brand.muted } }, brand),
    });
    push({
      kind: 'section', sectionId: 'footer-info', name: 'Footer', x: cx, y: h - m.bottom - 7, w: cw, h: 7, pageMode: 'all',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: 5.8, align: 'center', color: brand.muted } }, brand),
    });
    return els;
  }

  if (recipe.variant === 'nordic-split') {
    const railW = Math.round(w * 0.30);
    const mainX = railW + 8;
    const mainW = w - mainX - m.right;
    push({
      kind: 'rect', name: 'Left Summary Rail', x: 0, y: 0, w: railW, h, pageMode: 'all',
      style: createDefaultStyle({ fill: brand.primary }, brand),
    });
    push({
      kind: 'logo', name: 'Company Logo', x: 7, y: m.top, w: railW - 14, h: 12, pageMode: 'first',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: 8, fontWeight: 750, color: '#ffffff' } }, brand),
    });
    push({
      kind: 'section', sectionId: 'company-info', partyRole: 'business', name: 'Company Information',
      x: 7, y: m.top + 16, w: railW - 14, h: 36, pageMode: 'first',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: 7.2, color: '#e2e8f0', lineHeight: 1.4 } }, brand),
    });
    push({
      kind: 'divider', name: 'Rail Divider', x: 7, y: m.top + 55, w: railW - 14, h: 0.4, pageMode: 'all',
      style: createDefaultStyle({ stroke: 'rgba(255,255,255,0.22)', strokeWidthMm: 0.25 }, brand),
    });
    push({
      kind: 'section', sectionId: 'bank-details', name: 'Bank & Wire Details',
      x: 7, y: m.top + 60, w: railW - 14, h: 52, pageMode: 'last',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: 7, color: '#e2e8f0', lineHeight: 1.42 } }, brand),
    });
    push({
      kind: 'qr', name: 'Payment QR', x: 7, y: h - m.bottom - 38, w: 22, h: 22, pageMode: 'last',
      style: createDefaultStyle({ fill: '#ffffff', radiusMm: 1.5, paddingMm: 1.5, text: { ...createDefaultStyle({}, brand).text, fontSizePt: 6, color: '#cbd5e1', align: 'center' } }, brand),
    });
    const nordicTitle = recipe.title ?? 'COMMERCIAL INVOICE';
    const nordicTitleW = mainW * 0.52;
    const nordicTitleMaxPt = Math.floor((nordicTitleW / Math.max(4, nordicTitle.length * 0.62)) / 0.352778);
    const nordicTitlePt = Math.max(11, Math.min(20, nordicTitleMaxPt));
    push({
      kind: 'heading', name: 'Invoice Title', x: mainX, y: m.top, w: nordicTitleW, h: 11, pageMode: 'first',
      text: nordicTitle,
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontFamily: brand.headingFont, fontSizePt: nordicTitlePt, fontWeight: 800, color: brand.primary, letterSpacing: 0.4 } }, brand),
    });
    push({
      kind: 'section', sectionId: 'invoice-number', metaFields: ['invoice-number', 'po', 'issue-date', 'due-date', 'payment-terms'], name: 'Invoice Metadata',
      x: mainX + mainW * 0.54, y: m.top, w: mainW * 0.46, h: 24, pageMode: 'first',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: 7.6, align: 'right', color: brand.secondary, lineHeight: 1.45 } }, brand),
    });
    push({
      kind: 'section', sectionId: 'customer-info', partyRole: 'billing', name: 'Bill To',
      x: mainX, y: m.top + 27, w: mainW, h: 25, pageMode: 'first',
      style: createDefaultStyle({ fill: brand.surface, radiusMm: 1.8, paddingMm: 3, text: { ...createDefaultStyle({}, brand).text, fontSizePt: 8, lineHeight: 1.4 } }, brand),
    });
    push({
      kind: 'table', name: 'Product & Service Table', x: mainX, y: m.top + 57, w: mainW, h: h * 0.42, pageMode: 'all',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: 7.8 } }, brand),
    });
    const lower = m.top + 57 + h * 0.42 + 6;
    push({
      kind: 'totals', name: 'Totals & Balance', x: mainX + mainW * 0.34, y: lower, w: mainW * 0.66, h: 42, pageMode: 'last',
      totalsFields: ['subtotal', 'discounts', 'tax-vat', 'shipping-charges', 'grand-total', 'amount-paid', 'outstanding-balance'],
      style: createDefaultStyle({ fill: brand.surface, radiusMm: 2, paddingMm: 3, text: { ...createDefaultStyle({}, brand).text, fontSizePt: 8.6 } }, brand),
    });
    push({
      kind: 'signature', name: 'Authorized Signature', x: mainX + mainW * 0.38, y: Math.min(h - m.bottom - 30, lower + 48), w: mainW * 0.62, h: 22, pageMode: 'last',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: 7.6, color: brand.secondary, align: 'center' } }, brand),
    });
    push({
      kind: 'section', sectionId: 'notes', name: 'Notes', x: mainX, y: Math.min(h - m.bottom - 30, lower + 48), w: mainW * 0.35, h: 22, pageMode: 'last',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: 7, color: brand.muted } }, brand),
    });
    push({
      kind: 'section', sectionId: 'footer-info', name: 'Footer Information', x: mainX, y: h - m.bottom - 7, w: mainW, h: 7, pageMode: 'all',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: 6.4, align: 'center', color: brand.muted } }, brand),
    });
    return els;
  }

  // Standard / Compact A5 / B5 / A4 / Letter / Legal / B4 / Tabloid / A3 corporate layout geometry
  const scaleY = h / 297;
  const sY = (mm: number) => Number((mm * scaleY).toFixed(2));
  const isWide = w >= 250;
  const headerTop = recipe.variant === 'executive-banner' || recipe.variant === 'credit-alert' ? sY(38) : m.top;
  const baseFont = w <= 160 ? 7.4 : isWide ? 10.2 : 8.6;
  const titleFont = w <= 160 ? 18 : isWide ? 32 : 24;

  // Decorative background elements per variant
  if (recipe.variant === 'executive-banner') {
    push({
      kind: 'rect', name: 'Header Banner', x: 0, y: 0, w, h: sY(32), pageMode: 'first',
      style: createDefaultStyle({ fill: brand.primary }, brand),
    });
    push({
      kind: 'rect', name: 'Accent Strip', x: 0, y: sY(32), w, h: 1.8, pageMode: 'first',
      style: createDefaultStyle({ fill: brand.accent }, brand),
    });
  } else if (recipe.variant === 'credit-alert') {
    push({
      kind: 'rect', name: 'Credit Banner', x: 0, y: 0, w, h: sY(32), pageMode: 'first',
      style: createDefaultStyle({ fill: brand.accent }, brand),
    });
  } else if (recipe.variant === 'sidebar-accent') {
    push({
      kind: 'rect', name: 'Side Accent Bar', x: 0, y: 0, w: 5, h, pageMode: 'all',
      style: createDefaultStyle({ fill: brand.accent }, brand),
    });
  } else if (recipe.variant === 'corporate-rule' || recipe.variant === 'wire-intl') {
    push({
      kind: 'rect', name: 'Top Rule', x: 0, y: 0, w, h: 3.5, pageMode: 'all',
      style: createDefaultStyle({ fill: brand.primary }, brand),
    });
  } else if (recipe.variant === 'quote-accent') {
    push({
      kind: 'rect', name: 'Quote Header Tint', x: 0, y: 0, w, h: sY(46), pageMode: 'first',
      style: createDefaultStyle({ fill: brand.surface }, brand),
    });
    push({
      kind: 'rect', name: 'Accent Pill', x: cx, y: m.top - 2, w: 28, h: 1.4, pageMode: 'first',
      style: createDefaultStyle({ fill: brand.accent }, brand),
    });
  } else if (recipe.variant === 'framed-ledger') {
    push({
      kind: 'rect', name: 'Ledger Frame', x: m.left - 4, y: m.top - 4, w: cw + 8, h: h - m.top - m.bottom + 8, pageMode: 'all',
      style: createDefaultStyle({ fill: 'transparent', stroke: brand.border, strokeWidthMm: 0.4 }, brand),
    });
  } else if (recipe.variant === 'editorial-warm') {
    push({
      kind: 'rect', name: 'Editorial Top Accent', x: cx, y: m.top - 3, w: cw, h: 1.2, pageMode: 'all',
      style: createDefaultStyle({ fill: brand.primary }, brand),
    });
    push({
      kind: 'rect', name: 'Editorial Thin Rule', x: cx, y: m.top - 0.8, w: cw, h: 0.3, pageMode: 'all',
      style: createDefaultStyle({ fill: brand.accent }, brand),
    });
  } else if (recipe.variant === 'gradient-modern') {
    push({
      kind: 'rect', name: 'Modern Header Tint', x: m.left - 4, y: m.top - 4, w: cw + 8, h: sY(38), pageMode: 'first',
      style: createDefaultStyle({ fill: brand.surface, radiusMm: 3, stroke: brand.border, strokeWidthMm: 0.25 }, brand),
    });
    push({
      kind: 'badge', name: 'Status Badge', x: cx + cw - 28, y: m.top + sY(39), w: 28, h: 7, pageMode: 'first',
      text: 'DUE SOON',
      style: createDefaultStyle({ fill: brand.accent, radiusMm: 3.5, text: { ...createDefaultStyle({}, brand).text, fontSizePt: 6.5, fontWeight: 750, color: '#ffffff', align: 'center' } }, brand),
    });
  } else if (recipe.variant === 'corner-geo') {
    push({
      kind: 'rect', name: 'Top Corner Accent', x: w - 42, y: 0, w: 42, h: 10, pageMode: 'all',
      style: createDefaultStyle({ fill: brand.accent }, brand),
    });
    push({
      kind: 'rect', name: 'Top Bar', x: 0, y: 0, w: w - 42, h: 10, pageMode: 'all',
      style: createDefaultStyle({ fill: brand.primary }, brand),
    });
    push({
      kind: 'rect', name: 'Bottom Corner Accent', x: 0, y: h - 4, w: 38, h: 4, pageMode: 'all',
      style: createDefaultStyle({ fill: brand.accent }, brand),
    });
  }

  const isBanner = recipe.variant === 'executive-banner' || recipe.variant === 'credit-alert';
  const hdrY = isBanner
    ? sY(6)
    : recipe.variant === 'quote-accent'
      ? m.top + 2
      : recipe.variant === 'corner-geo'
        ? Math.max(m.top + 1, 15)
        : m.top + 1;
  const hdrTextColor = isBanner ? '#ffffff' : brand.primary;
  const hdrMetaColor = isBanner ? '#e2e8f0' : brand.secondary;

  // Dynamic single-line title sizing so multi-word titles never wrap onto Invoice Metadata
  const titleText = recipe.title ?? 'INVOICE';
  const titleBoxW = cw * 0.56;
  const maxTitlePtByLen = Math.floor((titleBoxW / Math.max(5, titleText.length * 0.64)) / 0.352778);
  const effectiveTitleFont = Math.max(11, Math.min(titleFont, maxTitlePtByLen));

  // Logo + Company Info or Split Header
  const logoSize = w <= 160 ? 11 : 14;
  push({
    kind: 'logo', name: 'Company Logo', x: cx, y: hdrY, w: cw * 0.42, h: logoSize, pageMode: 'first',
    style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: baseFont, fontWeight: 700, color: hdrTextColor } }, brand),
  });

  push({
    kind: 'heading', name: 'Invoice Title', x: cx + cw * 0.44, y: hdrY, w: titleBoxW, h: sY(11.5), pageMode: 'first',
    text: titleText,
    style: createDefaultStyle({
      text: {
        ...createDefaultStyle({}, brand).text,
        fontFamily: brand.headingFont,
        fontSizePt: effectiveTitleFont,
        fontWeight: 750,
        align: 'right',
        color: isBanner ? '#ffffff' : recipe.variant === 'minimal-clean' ? brand.text : brand.primary,
        letterSpacing: 0.6,
      },
    }, brand),
  });

  if (isBanner) {
    push({
      kind: 'section', sectionId: 'invoice-number', metaFields: ['invoice-number', 'issue-date', 'due-date'], name: 'Invoice Number & Dates',
      x: cx + cw * 0.50, y: hdrY + sY(12), w: cw * 0.50, h: sY(14), pageMode: 'first',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: baseFont - 0.6, align: 'right', color: hdrMetaColor, lineHeight: 1.35 } }, brand),
    });
  } else {
    push({
      kind: 'section', sectionId: 'invoice-number', metaFields: ['invoice-number', 'po', 'issue-date', 'due-date', 'payment-terms'], name: 'Invoice Metadata',
      x: cx + cw * 0.54, y: hdrY + sY(13), w: cw * 0.46, h: sY(25), pageMode: 'first',
      style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: baseFont - 0.5, align: 'right', color: hdrMetaColor, lineHeight: 1.45 } }, brand),
    });
  }

  const companyY = isBanner ? headerTop : hdrY + logoSize + 2;
  push({
    kind: 'section', sectionId: 'company-info', partyRole: 'business', name: 'Company Information',
    x: cx, y: companyY, w: cw * 0.52, h: sY(26), pageMode: 'first',
    style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: baseFont - 0.3, color: brand.text, lineHeight: 1.4 } }, brand),
  });

  if (recipe.variant === 'minimal-clean' || recipe.variant === 'split-header') {
    push({
      kind: 'divider', name: 'Header Divider', x: cx, y: companyY + sY(27), w: cw, h: 0.6, pageMode: 'first',
      style: createDefaultStyle({ stroke: brand.border, strokeWidthMm: 0.35 }, brand),
    });
  }

  // Parties row: Bill To + optional Ship To or Invoice Meta Card
  const partyY = isBanner ? companyY + sY(28) : companyY + sY(29);
  const showShip = recipe.variant === 'wire-intl' || recipe.visibleSections?.includes('shipping-address');
  if (showShip) {
    push({
      kind: 'section', sectionId: 'customer-info', partyRole: 'billing', name: 'Bill To',
      x: cx, y: partyY, w: cw * 0.48, h: sY(26), pageMode: 'first',
      style: createDefaultStyle({ fill: brand.surface, radiusMm: 1.5, paddingMm: 3, text: { ...createDefaultStyle({}, brand).text, fontSizePt: baseFont - 0.3, lineHeight: 1.4 } }, brand),
    });
    push({
      kind: 'section', sectionId: 'shipping-address', partyRole: 'shipping', name: 'Ship To',
      x: cx + cw * 0.51, y: partyY, w: cw * 0.49, h: sY(26), pageMode: 'first',
      style: createDefaultStyle({ fill: brand.surface, radiusMm: 1.5, paddingMm: 3, text: { ...createDefaultStyle({}, brand).text, fontSizePt: baseFont - 0.3, lineHeight: 1.4 } }, brand),
    });
  } else {
    push({
      kind: 'section', sectionId: 'customer-info', partyRole: 'billing', name: 'Bill To',
      x: cx, y: partyY, w: cw * 0.56, h: sY(26), pageMode: 'first',
      style: createDefaultStyle({
        fill: recipe.variant === 'minimal-clean' ? 'transparent' : brand.surface,
        stroke: recipe.variant === 'framed-ledger' ? brand.border : 'transparent',
        strokeWidthMm: recipe.variant === 'framed-ledger' ? 0.25 : 0,
        radiusMm: 1.5,
        paddingMm: recipe.variant === 'minimal-clean' ? 0 : 3,
        text: { ...createDefaultStyle({}, brand).text, fontSizePt: baseFont - 0.2, lineHeight: 1.4 },
      }, brand),
    });
    if (isBanner) {
      push({
        kind: 'section', sectionId: 'payment-terms', metaFields: ['po', 'reference', 'payment-terms'], name: 'Terms Summary',
        x: cx + cw * 0.59, y: partyY, w: cw * 0.41, h: sY(26), pageMode: 'first',
        style: createDefaultStyle({
          fill: brand.surface, radiusMm: 1.5, paddingMm: 3,
          text: { ...createDefaultStyle({}, brand).text, fontSizePt: baseFont - 0.3, align: 'right', lineHeight: 1.45 },
        }, brand),
      });
    }
  }

  // Main Product Table
  const tableY = partyY + sY(31);
  const tableH = recipe.variant === 'wire-intl' ? sY(82) : sY(92);
  push({
    kind: 'table', name: 'Product & Service Table', x: cx, y: tableY, w: cw, h: tableH, pageMode: 'all',
    style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: baseFont - 0.2 } }, brand),
  });

  // Totals block (right column) + Bank / SWIFT / Notes (left column)
  const lowerY = tableY + tableH + sY(5);
  const leftW = cw * 0.54;
  const rightX = cx + cw * 0.58;
  const rightW = cw * 0.42;

  push({
    kind: 'totals', name: 'Totals & Balance', x: rightX, y: lowerY, w: rightW, h: sY(42), pageMode: 'last',
    totalsFields: ['subtotal', 'discounts', 'tax-vat', 'shipping-charges', 'grand-total', 'amount-paid', 'outstanding-balance'],
    style: createDefaultStyle({
      fill: recipe.variant === 'executive-banner' || recipe.variant === 'wire-intl' ? brand.surface : 'transparent',
      stroke: recipe.variant === 'framed-ledger' ? brand.border : 'transparent',
      strokeWidthMm: recipe.variant === 'framed-ledger' ? 0.25 : 0,
      radiusMm: 1.8,
      paddingMm: recipe.variant === 'executive-banner' || recipe.variant === 'wire-intl' ? 3.2 : 1,
      text: { ...createDefaultStyle({}, brand).text, fontSizePt: baseFont, lineHeight: 1.45 },
    }, brand),
  });

  push({
    kind: 'section', sectionId: 'bank-details', name: 'Bank & Wire Details', x: cx, y: lowerY, w: leftW, h: sY(recipe.variant === 'wire-intl' ? 36 : 26), pageMode: 'last',
    style: createDefaultStyle({
      fill: recipe.variant === 'wire-intl' ? brand.surface : 'transparent',
      stroke: recipe.variant === 'wire-intl' ? brand.border : 'transparent',
      strokeWidthMm: recipe.variant === 'wire-intl' ? 0.25 : 0,
      radiusMm: 1.5,
      paddingMm: recipe.variant === 'wire-intl' ? 3 : 0,
      text: { ...createDefaultStyle({}, brand).text, fontSizePt: baseFont - 1.0, lineHeight: 1.38, color: brand.text },
    }, brand),
  });

  push({
    kind: 'section', sectionId: 'notes', name: 'Notes & Terms', x: cx, y: lowerY + sY(recipe.variant === 'wire-intl' ? 42 : 34), w: leftW, h: sY(18), pageMode: 'last',
    style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: baseFont - 1.1, color: brand.muted, lineHeight: 1.38 } }, brand),
  });

  // QR Payment block & Authorized Signature & Optional Stamp
  const signY = Math.min(h - m.bottom - sY(31), lowerY + sY(46));
  const qrSize = w <= 160 ? 18 : 22;
  push({
    kind: 'qr', name: 'Payment QR', x: cx, y: signY + sY(3), w: qrSize, h: qrSize, pageMode: 'last',
    style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: 6.2, align: 'center', color: brand.muted } }, brand),
  });

  push({
    kind: 'signature', name: 'Authorized Signature', x: rightX, y: signY, w: rightW, h: sY(24), pageMode: 'last',
    style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: baseFont - 1.0, color: brand.secondary, align: 'center' } }, brand),
  });

  if (recipe.visibleSections?.includes('company-stamp')) {
    push({
      kind: 'stamp', name: 'Company Stamp', x: cx + leftW - 26, y: signY, w: 22, h: 22, rotation: -12, pageMode: 'last',
      stampTitle: 'APPROVED', stampSubtitle: 'AUTHORIZED', stampShape: 'circle',
      style: createDefaultStyle({ stroke: brand.accent, strokeWidthMm: 0.6, opacity: 0.72, text: { ...createDefaultStyle({}, brand).text, fontSizePt: 6.5, fontWeight: 700, color: brand.accent, align: 'center' } }, brand),
    });
  }

  // Footer
  push({
    kind: 'divider', name: 'Footer Divider', x: cx, y: h - m.bottom - 9.5, w: cw, h: 0.4, pageMode: 'all',
    style: createDefaultStyle({ stroke: brand.border, strokeWidthMm: 0.25 }, brand),
  });
  push({
    kind: 'section', sectionId: 'footer-info', name: 'Footer Information', x: cx, y: h - m.bottom - 8, w: cw, h: 8, pageMode: 'all',
    style: createDefaultStyle({ text: { ...createDefaultStyle({}, brand).text, fontSizePt: Math.max(6, baseFont - 1.6), align: 'center', color: brand.muted } }, brand),
  });

  return els;
}

const RECIPES: LayoutRecipe[] = [
  // A. Compact Billing
  {
    id: 'tpl-minimal-receipt', name: 'Minimal Compact', category: 'Compact Billing',
    description: 'Clean A5 invoice with only essential billing fields.',
    features: ['Compact A5', 'Essential Fields', 'Fast Readability'],
    format: 'A5', paletteId: 'charcoal', pairingId: 'inter', variant: 'minimal-clean', tablePreset: 'qty-price',
    tableStyle: { headerBg: '#ffffff', headerText: '#18181b', borderStyle: 'horizontal', useAltRows: false, headerRadiusMm: 0 },
    title: 'INVOICE',
  },
  {
    id: 'tpl-quick-sales', name: 'Quick Sales Slip', category: 'Compact Billing',
    description: 'Slim DL compliment-slip format ideal for counter sales.',
    features: ['DL 99×210mm', 'Single Column', 'Instant Print'],
    format: 'DL', paletteId: 'obsidian', pairingId: 'inter', variant: 'dl-slip', tablePreset: 'qty-price',
    title: 'SALES SLIP',
  },
  {
    id: 'tpl-pos-thermal', name: 'POS Thermal 80mm', category: 'Compact Billing',
    description: 'Monospace thermal receipt engineered for 80mm POS printers.',
    features: ['80mm Roll', 'Monospace', 'QR Verification'],
    format: 'Receipt80', paletteId: 'charcoal', pairingId: 'technical', variant: 'thermal-pos', tablePreset: 'qty-price',
    tableStyle: { headerBg: '#18181b', headerText: '#ffffff', borderStyle: 'horizontal', useAltRows: false, headerRadiusMm: 0 },
    title: 'RECEIPT',
  },
  {
    id: 'tpl-retail-counter', name: 'Retail Barcode Billing', category: 'Compact Billing',
    description: 'Retail checkout sheet featuring barcode, SKU, and totals.',
    features: ['B5 Compact', 'Barcode Column', 'Clean Totals'],
    format: 'B5', paletteId: 'bronze', pairingId: 'compact', variant: 'split-header', tablePreset: 'retail-barcode',
    title: 'RETAIL BILL',
  },
  // B. Small Business
  {
    id: 'tpl-standard-tax', name: 'Standard Tax Invoice', category: 'Small Business',
    description: 'Balanced A4 tax invoice suited to everyday service & product sales.',
    features: ['A4 Standard', 'VAT Ready', 'Bank + Signature'],
    format: 'A4', paletteId: 'obsidian', pairingId: 'inter', variant: 'corporate-rule', tablePreset: 'qty-price',
    title: 'TAX INVOICE',
  },
  {
    id: 'tpl-freelance-studio', name: 'Freelance Studio', category: 'Small Business',
    description: 'Airy minimalist invoice with side accent bar for independent pros.',
    features: ['A4 Minimal', 'Side Accent', 'Signature Focus'],
    format: 'A4', paletteId: 'indigo', pairingId: 'inter', variant: 'sidebar-accent', tablePreset: 'qty-price',
    tableStyle: { headerBg: '#eef2ff', headerText: '#1e1b4b', borderStyle: 'horizontal', useAltRows: false, headerRadiusMm: 1.5 },
    title: 'INVOICE',
  },
  {
    id: 'tpl-product-sales', name: 'Product Sales Sheet', category: 'Small Business',
    description: 'Price-first product layout with SKU and per-item tax clarity.',
    features: ['Price | Qty Order', 'Grid Lines', 'Tax Per Line'],
    format: 'A4', paletteId: 'teal', pairingId: 'inter', variant: 'framed-ledger', tablePreset: 'price-qty',
    tableStyle: { borderStyle: 'grid', useAltRows: true },
    title: 'SALES INVOICE',
  },
  {
    id: 'tpl-service-quote', name: 'Service Quotation', category: 'Small Business',
    description: 'Proposal-ready quotation with soft header tint and acceptance line.',
    features: ['Quote Title', 'Approval Sign', 'Clean Pricing'],
    format: 'A4', paletteId: 'navy', pairingId: 'editorial', variant: 'quote-accent', tablePreset: 'qty-price',
    title: 'QUOTATION',
  },
  // C. Professional Business
  {
    id: 'tpl-corporate-slate', name: 'Corporate Slate', category: 'Professional Business',
    description: 'Flagship enterprise invoice with structured hierarchy and crisp contrast.',
    features: ['A4 Flagship', 'Multi-Rate Tax', 'QR + Stamp'],
    format: 'A4', paletteId: 'obsidian', pairingId: 'inter', variant: 'corporate-rule', tablePreset: 'sku-enterprise',
    visibleSections: ['company-stamp', 'qr-code', 'shipping-address'],
    title: 'INVOICE',
  },
  {
    id: 'tpl-executive-board', name: 'Executive Banner', category: 'Professional Business',
    description: 'High-authority dark banner design for executive & enterprise clients.',
    features: ['US Letter', 'Solid Banner', 'Terms Card'],
    format: 'Letter', paletteId: 'navy', pairingId: 'editorial', variant: 'executive-banner', tablePreset: 'qty-price',
    title: 'INVOICE',
  },
  {
    id: 'tpl-purchase-order', name: 'Purchase Order', category: 'Professional Business',
    description: 'Formal trade purchase order with billing, shipping & SKU matrix.',
    features: ['Billing + Shipping', 'SKU + Unit', 'Stamp Ready'],
    format: 'A4', paletteId: 'emerald', pairingId: 'compact', variant: 'framed-ledger', tablePreset: 'sku-enterprise',
    visibleSections: ['shipping-address', 'company-stamp'],
    tableStyle: { borderStyle: 'grid', useAltRows: true },
    title: 'PURCHASE ORDER',
  },
  {
    id: 'tpl-credit-note', name: 'Credit Note', category: 'Professional Business',
    description: 'Distinct burgundy-header credit note for adjustments and refunds.',
    features: ['Credit Mode', 'Negative Totals', 'Audit Trail'],
    format: 'A4', paletteId: 'burgundy', pairingId: 'inter', variant: 'credit-alert', tablePreset: 'qty-price',
    title: 'CREDIT NOTE',
  },
  // D. Enterprise & International
  {
    id: 'tpl-intl-commercial', name: 'International Commercial', category: 'Enterprise & International',
    description: 'Cross-border commercial invoice with shipping hub, SWIFT & IBAN.',
    features: ['SWIFT / BIC', 'IBAN Block', 'Ship To + Incoterms'],
    format: 'A4', paletteId: 'obsidian', pairingId: 'inter', variant: 'wire-intl', tablePreset: 'sku-enterprise',
    visibleSections: ['shipping-address', 'swift-bic', 'iban', 'payment-instructions', 'company-stamp', 'qr-code'],
    title: 'COMMERCIAL INVOICE',
  },
  {
    id: 'tpl-wire-transfer', name: 'Wire Transfer (SWIFT)', category: 'Enterprise & International',
    description: 'Dedicated bank remittance layout highlighting IBAN, SWIFT & routing.',
    features: ['Wire Highlight', 'SWIFT / IBAN', 'QR Remittance'],
    format: 'A4', paletteId: 'emerald', pairingId: 'classic', variant: 'wire-intl', tablePreset: 'price-qty',
    visibleSections: ['swift-bic', 'iban', 'payment-instructions', 'qr-code'],
    title: 'WIRE INVOICE',
  },
  {
    id: 'tpl-export-multi', name: 'Export Multi-Currency', category: 'Enterprise & International',
    description: 'Wide A3 landscape commercial sheet built for dense export manifests.',
    features: ['A3 Landscape', 'Dense Columns', 'Multi-Currency'],
    format: 'A3', orientation: 'landscape', paletteId: 'teal', pairingId: 'compact', variant: 'executive-banner', tablePreset: 'sku-enterprise',
    visibleSections: ['shipping-address', 'swift-bic', 'iban', 'company-stamp'],
    title: 'EXPORT INVOICE',
  },
  {
    id: 'tpl-global-vat', name: 'Global Corporate VAT', category: 'Enterprise & International',
    description: 'Audit-compliant multinational VAT invoice with tax IDs & stamp.',
    features: ['Multi-Rate VAT', 'Tax Breakdown', 'Authorized Seal'],
    format: 'A4', paletteId: 'navy', pairingId: 'inter', variant: 'corporate-rule', tablePreset: 'price-qty',
    visibleSections: ['shipping-address', 'swift-bic', 'iban', 'terms-conditions', 'company-stamp'],
    tableStyle: { borderStyle: 'grid', useAltRows: true },
    title: 'CORPORATE TAX INVOICE',
  },
  // Additional Studio Templates (24 total)
  {
    id: 'tpl-pocket-a6', name: 'Pocket A6 Slip', category: 'Compact Billing',
    description: 'Ultra-compact A6 postcard-sized bill for quick delivery & counter sales.',
    features: ['Compact A6', 'Minimal Fields', 'Fast Print'],
    format: 'A6', paletteId: 'obsidian', pairingId: 'inter', variant: 'dl-slip', tablePreset: 'qty-price',
    title: 'SLIP',
  },
  {
    id: 'tpl-thermal-58', name: 'Studio Receipt 58mm', category: 'Compact Billing',
    description: 'Narrow 58mm handheld POS receipt engineered for mobile printers.',
    features: ['58mm Roll', 'Monospace', 'Compact Totals'],
    format: 'Receipt58', paletteId: 'charcoal', pairingId: 'technical', variant: 'thermal-pos', tablePreset: 'qty-price',
    tableStyle: { headerBg: '#18181b', headerText: '#ffffff', borderStyle: 'horizontal', useAltRows: false, headerRadiusMm: 0 },
    title: 'RECEIPT',
  },
  {
    id: 'tpl-editorial-warm', name: 'Editorial Warm Paper', category: 'Small Business',
    description: 'Soft ivory paper tone with serif typography and double-rule frame.',
    features: ['Warm Background', 'Editorial Serif', 'Clean Margins'],
    format: 'A4', paletteId: 'bronze', pairingId: 'editorial', variant: 'editorial-warm', tablePreset: 'qty-price',
    pageBg: '#fcfaf6',
    tableStyle: { headerBg: '#292524', headerText: '#ffffff', borderStyle: 'horizontal', useAltRows: false, headerRadiusMm: 0 },
    title: 'INVOICE',
  },
  {
    id: 'tpl-gradient-saas', name: 'Gradient Modern SaaS', category: 'Small Business',
    description: 'Subtle layered header gradient with rounded surfaces and status badge.',
    features: ['Soft Gradient', 'Status Badge', 'Modern Sans'],
    format: 'A4', paletteId: 'indigo', pairingId: 'inter', variant: 'gradient-modern', tablePreset: 'qty-price',
    pageGradient: { type: 'linear', angle: 160, stops: [{ offset: 0, color: '#ffffff' }, { offset: 1, color: '#f5f7ff' }] },
    tableStyle: { headerBg: '#1e1b4b', headerText: '#ffffff', borderStyle: 'horizontal', useAltRows: true, headerRadiusMm: 1.5 },
    title: 'INVOICE',
  },
  {
    id: 'tpl-tabloid-ledger', name: 'Tabloid Project Ledger', category: 'Professional Business',
    description: 'Expansive 11×17 in Tabloid sheet for construction & milestone schedules.',
    features: ['Tabloid 11×17', 'Wide Grid', 'Stamp Ready'],
    format: 'Tabloid', paletteId: 'emerald', pairingId: 'compact', variant: 'framed-ledger', tablePreset: 'sku-enterprise',
    visibleSections: ['shipping-address', 'company-stamp'],
    tableStyle: { borderStyle: 'grid', useAltRows: true },
    title: 'PROJECT STATEMENT',
  },
  {
    id: 'tpl-legal-counsel', name: 'Legal Counsel Retainer', category: 'Professional Business',
    description: 'Tall US Legal format designed for law firms, advisory & retainer logs.',
    features: ['US Legal 8.5×14', 'Classic Serif', 'Formal Rules'],
    format: 'Legal', paletteId: 'burgundy', pairingId: 'classic', variant: 'editorial-warm', tablePreset: 'price-qty',
    pageBg: '#fffefe',
    tableStyle: { headerBg: '#3f1d2b', headerText: '#ffffff', borderStyle: 'horizontal', useAltRows: true, headerRadiusMm: 0 },
    title: 'STATEMENT OF FEES',
  },
  {
    id: 'tpl-nordic-split', name: 'Nordic Split Panel', category: 'Enterprise & International',
    description: 'Architectural left-rail layout keeping bank, SWIFT & QR anchored beside the ledger.',
    features: ['Split Rail', 'SWIFT / IBAN', 'QR Anchored'],
    format: 'A4', paletteId: 'teal', pairingId: 'inter', variant: 'nordic-split', tablePreset: 'qty-price',
    visibleSections: ['swift-bic', 'iban', 'payment-instructions', 'qr-code'],
    title: 'INVOICE',
  },
  {
    id: 'tpl-global-b4', name: 'Global B4 Statement', category: 'Enterprise & International',
    description: 'ISO B4 international freight & multi-currency trade statement with corner geometry.',
    features: ['ISO B4 Size', 'SWIFT / IBAN', 'Geometric Accent'],
    format: 'B4', paletteId: 'navy', pairingId: 'inter', variant: 'corner-geo', tablePreset: 'sku-enterprise',
    visibleSections: ['shipping-address', 'swift-bic', 'iban', 'company-stamp', 'qr-code'],
    tableStyle: { borderStyle: 'grid', useAltRows: true },
    title: 'GLOBAL STATEMENT',
  },
  {
    id: 'tpl-enterprise-multi-group-a3',
    name: 'Enterprise Multi-Group Wide (A3)',
    category: 'Enterprise & International',
    description: 'Wide ISO A3 landscape (420×297 mm) 600 DPI corporate billing statement built for multiple product groups, dual-row table spacing, SWIFT/IBAN, and executive approval.',
    features: ['A3 Wide (420×297mm)', '600 DPI', 'Multi-Group Table', 'SWIFT / IBAN', 'Dual-Row Spacing'],
    format: 'A3',
    orientation: 'landscape',
    paletteId: 'obsidian',
    pairingId: 'inter',
    variant: 'executive-banner',
    tablePreset: 'sku-enterprise',
    exportDpi: 600,
    visibleSections: ['shipping-address', 'swift-bic', 'iban', 'company-stamp', 'qr-code', 'terms-conditions', 'amount-paid', 'outstanding-balance'],
    tableStyle: {
      borderStyle: 'grid',
      useAltRows: true,
      rowHeightMm: 10.0,
      cellPaddingXMm: 3.0,
      cellPaddingYMm: 2.4,
      rowGapMm: 0.4,
      fontSizePt: 9.4,
      headerFontSizePt: 8.8,
      showHorizontalLines: true,
      showVerticalLines: true,
      headerRadiusMm: 1.2,
      tableRadiusMm: 1.2,
    },
    title: 'MULTI-GROUP CORPORATE INVOICE',
  },
  {
    id: 'tpl-delight-vertical-a4',
    name: 'Delight Vertical Ledger',
    category: 'Professional Business',
    description: 'Clean executive invoice with crisp built-in vertical column lines, balanced horizontal dividers, and rounded table corners.',
    features: ['Vertical Columns', 'Rounded Grid', '300 DPI', 'Multi-Group Ready'],
    format: 'A4',
    orientation: 'portrait',
    paletteId: 'emerald',
    pairingId: 'inter',
    variant: 'framed-ledger',
    tablePreset: 'qty-price',
    exportDpi: 300,
    visibleSections: ['logo', 'shipping-address', 'terms-conditions', 'company-stamp', 'qr-code'],
    tableStyle: {
      borderStyle: 'grid',
      useAltRows: true,
      showHorizontalLines: true,
      horizontalLineWidthMm: 0.25,
      showVerticalLines: true,
      verticalLineWidthMm: 0.25,
      verticalLineColor: '#cbd5e1',
      headerRadiusMm: 1.6,
      tableRadiusMm: 1.6,
      rowHeightMm: 8.8,
      cellPaddingXMm: 2.6,
      cellPaddingYMm: 2.0,
    },
    title: 'DELIGHT INVOICE',
  },
  {
    id: 'tpl-obsidian-gold-luxury',
    name: 'Obsidian Gold Luxury',
    category: 'Professional Business',
    description: 'Dark charcoal luxury invoice with champagne gold typography, minimalist horizontal rules, and executive signature layout.',
    features: ['Dark Luxury', 'Gold Accent', '300 DPI', 'Executive'],
    format: 'A4',
    orientation: 'portrait',
    paletteId: 'obsidian-gold',
    pairingId: 'editorial',
    variant: 'minimal-clean',
    pageBg: '#232323',
    tablePreset: 'qty-price',
    exportDpi: 300,
    tableStyle: {
      headerBg: '#1b1b1b',
      headerText: '#e2c799',
      borderStyle: 'horizontal',
      showHorizontalLines: true,
      horizontalLineColor: '#5c5240',
      horizontalLineWidthMm: 0.28,
      useAltRows: false,
      rowHeightMm: 9.4,
      fontSizePt: 8.6,
      headerFontSizePt: 8.0,
    },
    title: 'INVOICE',
  },
  {
    id: 'tpl-royal-lavender-modern',
    name: 'Royal Lavender Studio',
    category: 'Small Business',
    description: 'Modern creative agency invoice with plum-lavender and charcoal geometric accents and clean zebra row styling.',
    features: ['Modern', 'Plum & Slate', '300 DPI', 'Creative'],
    format: 'A4',
    orientation: 'portrait',
    paletteId: 'royal-lavender',
    pairingId: 'inter',
    variant: 'gradient-modern',
    tablePreset: 'price-qty',
    exportDpi: 300,
    tableStyle: {
      headerBg: '#322d3a',
      headerText: '#ffffff',
      borderStyle: 'horizontal',
      useAltRows: true,
      showHorizontalLines: true,
      horizontalLineColor: '#e2d4ea',
      headerRadiusMm: 1.5,
      rowHeightMm: 9.0,
    },
    title: 'INVOICE',
  },
  {
    id: 'tpl-crimson-velocity-pro',
    name: 'Crimson Velocity Pro',
    category: 'Professional Business',
    description: 'High-impact corporate invoice pairing crisp jet black and bold crimson red headers with sharp grid columns.',
    features: ['Bold Corporate', 'Red & Black', '300 DPI', 'High Contrast'],
    format: 'A4',
    orientation: 'portrait',
    paletteId: 'crimson-velocity',
    pairingId: 'compact',
    variant: 'executive-banner',
    tablePreset: 'price-qty',
    exportDpi: 300,
    tableStyle: {
      headerBg: '#dc2626',
      headerText: '#ffffff',
      borderStyle: 'grid',
      useAltRows: true,
      showHorizontalLines: true,
      showVerticalLines: true,
      verticalLineColor: '#e5e7eb',
      horizontalLineColor: '#e5e7eb',
      headerRadiusMm: 1.2,
      tableRadiusMm: 1.2,
      rowHeightMm: 8.8,
    },
    title: 'INVOICE',
  },
  {
    id: 'tpl-emerald-saas-modern',
    name: 'Emerald SaaS Executive',
    category: 'Enterprise & International',
    description: 'Flexible modern corporate billing sheet with subtle emerald-to-teal gradient header and ultra-clean 480 DPI print readiness.',
    features: ['Gradient Header', '480 DPI', 'Flexible', 'Enterprise'],
    format: 'A4',
    orientation: 'portrait',
    paletteId: 'teal',
    pairingId: 'inter',
    variant: 'corner-geo',
    pageGradient: {
      type: 'linear',
      angle: 135,
      stops: [
        { offset: 0, color: '#ffffff' },
        { offset: 1, color: '#f0fdfa' },
      ],
    },
    tablePreset: 'sku-enterprise',
    exportDpi: 480,
    tableStyle: {
      headerBg: '#134e4a',
      headerText: '#ffffff',
      borderStyle: 'grid',
      useAltRows: true,
      showHorizontalLines: true,
      showVerticalLines: true,
      verticalLineColor: '#ccfbf1',
      horizontalLineColor: '#ccfbf1',
      headerRadiusMm: 1.4,
      tableRadiusMm: 1.4,
      rowHeightMm: 8.6,
    },
    title: 'CORPORATE INVOICE',
  },
];

export function buildBuiltInTemplates(): TemplateDocument[] {
  return RECIPES.map(recipe => {
    const palette = BRAND_PALETTES.find(p => p.id === recipe.paletteId) ?? BRAND_PALETTES[0]!;
    const pairing = FONT_PAIRINGS.find(f => f.id === recipe.pairingId) ?? FONT_PAIRINGS[0]!;
    const brand = paletteToBrand(palette, pairing);
    const orientation: Orientation = recipe.orientation ?? 'portrait';
    const doc = createDocumentConfig(recipe.format, orientation);
    const dims = getDimensionsForFormat(recipe.format, orientation);
    doc.widthMm = dims.widthMm;
    doc.heightMm = dims.heightMm;
    if (recipe.pageBg) doc.backgroundColor = recipe.pageBg;
    if (recipe.pageGradient) doc.backgroundGradient = structuredClone(recipe.pageGradient);
    if (recipe.exportDpi) {
      doc.exportSettings.resolutionPreset = recipe.exportDpi;
      doc.exportSettings.dpi = recipe.exportDpi;
    }

    const table = createTableConfig(brand, recipe.tablePreset);
    if (recipe.tableStyle) {
      Object.assign(table.style, recipe.tableStyle);
    }
    const elements = buildElementsForRecipe(recipe, doc, brand);
    const defaultColumns: TableColumnKey[] = table.columns.filter(c => c.visible).map(c => c.key);

    return {
      schemaVersion: 2,
      metadata: {
        id: recipe.id,
        name: recipe.name,
        category: recipe.category,
        description: recipe.description,
        features: recipe.features,
        paperFormat: recipe.format,
        orientation,
        defaultColumns,
        isBuiltIn: true,
        version: 1,
        updatedAt: Date.now(),
        palette,
        fontPairing: pairing,
      },
      document: doc,
      brand,
      table,
      elements,
      sampleInvoice: {
        title: recipe.title ?? 'INVOICE',
        settings: recipe.id === 'tpl-credit-note'
          ? { isCreditNote: true } as never
          : undefined,
      },
    };
  });
}

export const BUILT_IN_TEMPLATES: TemplateDocument[] = buildBuiltInTemplates();

export function getBuiltInTemplate(id: string): TemplateDocument {
  return BUILT_IN_TEMPLATES.find(t => t.metadata.id === id) ?? BUILT_IN_TEMPLATES[4]!; // Standard Tax Invoice
}

export const TEMPLATE_CATEGORIES: TemplateCategory[] = [
  'Compact Billing',
  'Small Business',
  'Professional Business',
  'Enterprise & International',
];
