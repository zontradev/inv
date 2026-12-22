import type { CanvasElement } from '../types/canvas.ts';
import type { DocumentConfig, Orientation, PaperFormatId } from '../types/document.ts';
import type { LineItem, SectionId, TableColumnDef, TableColumnKey } from '../types/invoice.ts';
import type { BrandConfig, BrandPalette, FontPairing, TemplateCategory, TemplateDocument } from '../types/template.ts';
import { createDocumentConfig, getDimensionsForFormat } from '../engine/document/paperSizes.ts';
import {
  BRAND_PALETTES,
  FONT_PAIRINGS,
  createDefaultStyle,
  createElement,
  paletteToBrand,
} from '../state/defaults.ts';

export const ORDER_SHEET_CATEGORIES: TemplateCategory[] = [
  'Order Books',
  'Retail Order Sheets',
  'Wholesale & Field',
  'Warehouse & Dispatch',
];

export interface OrderSheetSectionDef {
  id: SectionId;
  label: string;
  group: string;
}

export const ORDER_SHEET_SECTION_REGISTRY: OrderSheetSectionDef[] = [
  { id: 'invoice-title', label: 'Order Header', group: 'Order Header' },
  { id: 'logo', label: 'Company Logo', group: 'Order Header' },
  { id: 'invoice-number', label: 'Order Number', group: 'Order Header' },
  { id: 'issue-date', label: 'Order Date', group: 'Order Header' },
  { id: 'customer-info', label: 'Customer Details', group: 'Customer Details' },
  { id: 'billing-address', label: 'Customer Address', group: 'Customer Details' },
  { id: 'items-table', label: 'Product List', group: 'Product List' },
  { id: 'shipping-address', label: 'Delivery Details', group: 'Delivery Details' },
  { id: 'due-date', label: 'Requested Date', group: 'Delivery Details' },
  { id: 'notes', label: 'Order Notes', group: 'Notes & Instructions' },
  { id: 'payment-instructions', label: 'Delivery Instructions', group: 'Notes & Instructions' },
  { id: 'company-stamp', label: 'Seller Confirmation', group: 'Confirmation & Sign' },
  { id: 'signature', label: 'Customer Signature', group: 'Confirmation & Sign' },
  { id: 'footer-info', label: 'Order Footer', group: 'Confirmation & Sign' },
];

export interface OrderSheetTemplate extends TemplateDocument {
  templateKind: 'order_sheet';
  blankRows: number;
  defaultTitle: string;
}

/**
 * Generates clean blank line items for printable write-in Order Sheet grids.
 * Keeps cells genuinely empty without fake calculated prices or totals.
 */
export function createBlankOrderRows(count = 14): LineItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `os-row-${i + 1}`,
    description: '',
    sku: '',
    barcode: '',
    unit: '',
    quantity: 0,
    price: 0,
    discount: 0,
    discountType: 'amount',
    tax: null,
    customValues: {},
    quantityBlank: true,
    priceBlank: true,
    remarks: '',
    deliveryStatus: '',
  }));
}

function makeOrderPalette(id: string, name: string, primary: string, secondary: string, accent: string, surface: string, border: string, text: string, muted: string): BrandPalette {
  return { id, name, primary, secondary, accent, surface, border, text, muted };
}

function makeCol(key: TableColumnKey, label: string, widthRatio: number, align: 'left' | 'center' | 'right' = 'left'): TableColumnDef {
  return {
    id: `os-col-${key}`,
    key,
    label,
    widthRatio,
    align,
    visible: true,
    wrap: key === 'description' || key === 'remarks',
    population: 'blank',
    defaultValue: '',
    editable: true,
  };
}

interface OrderSheetRecipe {
  id: string;
  name: string;
  category: TemplateCategory;
  description: string;
  features: string[];
  format: PaperFormatId;
  orientation: Orientation;
  palette: BrandPalette;
  pairing: FontPairing;
  styleVariant: 'sale-book' | 'classic-banner' | 'blush-retail' | 'wholesale-form' | 'field-slip' | 'warehouse-check' | 'fmcg-mega-memo' | 'corp-dual-a3';
  columns: TableColumnDef[];
  blankRows: number;
  exportDpi?: 96 | 150 | 200 | 300 | 480 | 600;
}

function buildOrderSheetElements(
  recipe: OrderSheetRecipe,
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

  const baseText = (pt: number, weight = 400, align: 'left' | 'center' | 'right' = 'left', color = brand.text, uppercase = false) => ({
    ...createDefaultStyle({}, brand).text,
    fontSizePt: pt,
    fontWeight: weight,
    align,
    color,
    uppercase,
    fontFamily: brand.bodyFont,
  });

  if (recipe.styleVariant === 'fmcg-mega-memo') {
    // Inspired directly by Image 5: Ultra-dense A3 600 DPI 3-column FMCG / Corporate Order Memo!
    const mastheadH = 18;
    push({
      kind: 'logo',
      name: 'Company Logo',
      x: cx,
      y: m.top,
      w: 36,
      h: 14,
      pageMode: 'all',
      style: createDefaultStyle({}, brand),
    });
    push({
      kind: 'heading',
      name: 'Company Masthead',
      text: 'CONSUMER DISTRIBUTION LTD.',
      x: cx + 38,
      y: m.top,
      w: cw - 92,
      h: 8,
      pageMode: 'all',
      style: createDefaultStyle({ text: baseText(15, 800, 'center', brand.primary, true) }, brand),
    });
    push({
      kind: 'text',
      name: 'Company Address Line',
      text: 'Head Office · Trade Center · Tel: +000 0000 0000 · Email: orders@company.com\n[ ORDER MEMO ]',
      x: cx + 38,
      y: m.top + 8,
      w: cw - 92,
      h: 9,
      pageMode: 'all',
      style: createDefaultStyle({ text: { ...baseText(7.2, 600, 'center', brand.muted), lineHeight: 1.45 } }, brand),
    });
    push({
      kind: 'rect',
      name: 'Order Meta Box',
      x: cx + cw - 52,
      y: m.top,
      w: 52,
      h: 17,
      pageMode: 'all',
      style: createDefaultStyle({
        fill: '#ffffff',
        stroke: brand.border,
        strokeWidthMm: 0.35,
        radiusMm: 1,
        paddingMm: 1.5,
      }, brand),
    });
    push({
      kind: 'text',
      name: 'Order No & Dates',
      text: 'Order No: ____________\nOrder Date: __________\nDelivery Date: ________',
      x: cx + cw - 50,
      y: m.top + 1.8,
      w: 48,
      h: 14,
      pageMode: 'all',
      style: createDefaultStyle({ text: { ...baseText(7.0, 600, 'left', brand.primary), lineHeight: 1.6 } }, brand),
    });

    push({
      kind: 'text',
      name: 'Customer Info Strip',
      text: 'Customer Name: _______________________________________________________   Contact No: ___________________________\nAddress: _____________________________________________________________________________________________________',
      x: cx,
      y: m.top + mastheadH + 1,
      w: cw,
      h: 12,
      pageMode: 'all',
      style: createDefaultStyle({
        fill: brand.surface,
        stroke: brand.border,
        strokeWidthMm: 0.25,
        paddingMm: 1.8,
        text: { ...baseText(7.4, 500, 'left', brand.text), lineHeight: 1.65 },
      }, brand),
    });

    // Main dense A3 order memo grid + corner summary box + bottom SO signature bar
    const tblY = m.top + mastheadH + 15;
    const tblH = Math.max(200, h - m.bottom - tblY - 26);
    push({
      kind: 'table',
      name: 'Mega Order Memo Grid',
      x: cx,
      y: tblY,
      w: cw,
      h: tblH,
      pageMode: 'all',
      style: createDefaultStyle({}, brand),
    });

    const sumW = 72;
    const sumY = tblY + tblH + 2;
    push({
      kind: 'text',
      name: 'Corner Totals Box',
      text: 'OTHERS: ___________________\nTOTAL = ___________________\nDISCOUNT: _________________\nNET PAYABLE: ______________',
      x: cx + cw - sumW,
      y: sumY,
      w: sumW,
      h: 18,
      pageMode: 'all',
      style: createDefaultStyle({
        fill: brand.surface,
        stroke: brand.border,
        strokeWidthMm: 0.35,
        paddingMm: 1.8,
        text: { ...baseText(7.2, 700, 'left', brand.primary), lineHeight: 1.55 },
      }, brand),
    });
    push({
      kind: 'text',
      name: 'Order Supply Note',
      text: 'Note: Any supply shall be subject to availability of stocks at the time of execution of the order.\n\nName & Signature of SO: _______________________     SO Mobile: ___________________     Signature of Party: _______________________',
      x: cx,
      y: sumY + 2,
      w: cw - sumW - 6,
      h: 17,
      pageMode: 'all',
      style: createDefaultStyle({ text: { ...baseText(7.4, 600, 'left', brand.muted), lineHeight: 1.65 } }, brand),
    });
    return els;
  }

  if (recipe.styleVariant === 'corp-dual-a3') {
    // Wide A3 Landscape 480 DPI complex corporate billing / multi-department order sheet
    push({
      kind: 'rect',
      name: 'Top Corporate Band',
      x: 0,
      y: 0,
      w,
      h: 6,
      pageMode: 'all',
      style: createDefaultStyle({ fill: brand.primary }, brand),
    });
    push({
      kind: 'logo',
      name: 'Corporate Logo',
      x: cx,
      y: m.top,
      w: 68,
      h: 16,
      pageMode: 'all',
      style: createDefaultStyle({}, brand),
    });
    push({
      kind: 'heading',
      name: 'Corporate Order Sheet Title',
      text: 'ENTERPRISE MULTI-BRANCH ORDER SHEET',
      x: cx + 74,
      y: m.top + 1,
      w: cw - 150,
      h: 12,
      pageMode: 'all',
      style: createDefaultStyle({ text: baseText(16, 800, 'left', brand.primary) }, brand),
    });
    push({
      kind: 'text',
      name: 'Order Control Block',
      text: 'Ref / Order #: _______________\nDept / Branch: ______________\nIssue Date: _________________\nRequired By: ________________',
      x: cx + cw - 72,
      y: m.top,
      w: 72,
      h: 19,
      pageMode: 'all',
      style: createDefaultStyle({
        fill: brand.surface,
        stroke: brand.border,
        strokeWidthMm: 0.3,
        paddingMm: 2,
        text: { ...baseText(7.4, 600, 'left', brand.primary), lineHeight: 1.5 },
      }, brand),
    });
    push({
      kind: 'text',
      name: 'Buyer & Delivery Matrix',
      text: 'CLIENT / DEALER: ___________________________________________    SHIP TO / WAREHOUSE: ___________________________________________\nADDRESS: __________________________________________________    CONTACT / PHONE: _______________________________________________',
      x: cx,
      y: m.top + 22,
      w: cw,
      h: 13,
      pageMode: 'all',
      style: createDefaultStyle({
        fill: '#ffffff',
        stroke: brand.border,
        strokeWidthMm: 0.25,
        paddingMm: 2,
        text: { ...baseText(7.6, 500, 'left', brand.text), lineHeight: 1.75 },
      }, brand),
    });
    const tblY = m.top + 38;
    const tblH = Math.max(150, h - m.bottom - tblY - 26);
    push({
      kind: 'table',
      name: 'Enterprise Order Matrix',
      x: cx,
      y: tblY,
      w: cw,
      h: tblH,
      pageMode: 'all',
      style: createDefaultStyle({}, brand),
    });
    push({
      kind: 'text',
      name: 'Approval Footer',
      text: 'Prepared By: _____________________     Dept Head: _____________________     Sales Manager: _____________________     Dealer Signature: _____________________',
      x: cx,
      y: h - m.bottom - 10,
      w: cw,
      h: 8,
      pageMode: 'all',
      style: createDefaultStyle({ text: baseText(7.6, 600, 'left', brand.primary) }, brand),
    });
    return els;
  }

  if (recipe.styleVariant === 'sale-book') {
    // Inspired by Image 1: Sale Order Book (A4 Landscape, navy ledger grid)
    push({
      kind: 'heading',
      name: 'Order Book Title',
      text: 'Sale Order Book',
      x: cx,
      y: m.top,
      w: cw,
      h: 12,
      pageMode: 'all',
      style: createDefaultStyle({ text: baseText(19, 700, 'center', brand.primary) }, brand),
    });
    push({
      kind: 'text',
      name: 'Company & Period Lines',
      text: 'Company Name: ____________________________________________\nAddress: __________________________________________________',
      x: cx,
      y: m.top + 14,
      w: cw * 0.56,
      h: 13,
      pageMode: 'all',
      style: createDefaultStyle({ text: baseText(8.2, 500, 'left', brand.primary) }, brand),
    });
    push({
      kind: 'text',
      name: 'Contact & Branch Lines',
      text: 'Phone No.: ______________________   Email ID: ________________________\nOrder Period: ___________________   Branch: __________________________ ',
      x: cx,
      y: m.top + 28,
      w: cw,
      h: 11,
      pageMode: 'all',
      style: createDefaultStyle({ text: baseText(7.8, 400, 'left', brand.muted) }, brand),
    });
    push({
      kind: 'table',
      name: 'Order Book Ledger Table',
      x: cx,
      y: m.top + 41,
      w: cw,
      h: Math.max(96, h - m.top - m.bottom - 52),
      pageMode: 'all',
      style: createDefaultStyle({}, brand),
    });
    push({
      kind: 'rect',
      name: 'Total Bottom Bar',
      x: cx,
      y: h - m.bottom - 9,
      w: cw,
      h: 7.5,
      pageMode: 'all',
      style: createDefaultStyle({
        fill: brand.primary,
        text: baseText(8, 700, 'left', '#ffffff'),
        paddingMm: 2,
      }, brand),
    });
    push({
      kind: 'text',
      name: 'Manual Total Label',
      text: 'TOTAL                                                                                                 Advance: _______________     Balance: _______________',
      x: cx + 3,
      y: h - m.bottom - 8.3,
      w: cw - 6,
      h: 6,
      pageMode: 'all',
      style: createDefaultStyle({ text: baseText(7.6, 700, 'left', '#ffffff') }, brand),
    });
    return els;
  }

  if (recipe.styleVariant === 'classic-banner' || recipe.styleVariant === 'blush-retail') {
    const isBlush = recipe.styleVariant === 'blush-retail';
    const bannerBg = isBlush ? brand.secondary : brand.primary;
    const bannerTxt = isBlush ? brand.primary : '#ffffff';

    // Top row: ORDER SHEET | ORDER DATE _____ | ORDER # _____
    push({
      kind: 'heading',
      name: 'Order Sheet Header',
      text: 'ORDER SHEET',
      x: cx,
      y: m.top,
      w: cw * 0.44,
      h: 11,
      pageMode: 'all',
      style: createDefaultStyle({ text: baseText(isBlush ? 16 : 20, 800, 'left', brand.primary) }, brand),
    });
    push({
      kind: 'text',
      name: 'Order Date & Number',
      text: 'ORDER DATE ________________    ORDER # ______________',
      x: cx + cw * 0.42,
      y: m.top + 3.2,
      w: cw * 0.58,
      h: 6,
      pageMode: 'all',
      style: createDefaultStyle({ text: baseText(isBlush ? 6.6 : 7.6, 600, 'right', brand.primary) }, brand),
    });

    // Optional soft top accent bar on Blush theme (like Image 3)
    if (isBlush) {
      push({
        kind: 'rect',
        name: 'Top Accent Strip',
        x: 0,
        y: 0,
        w,
        h: 3.5,
        pageMode: 'all',
        style: createDefaultStyle({ fill: brand.accent }, brand),
      });
    }

    // CUSTOMER DETAILS banner
    const custY = m.top + 13;
    push({
      kind: 'rect',
      name: 'Customer Details Banner',
      x: cx,
      y: custY,
      w: cw,
      h: 5.5,
      pageMode: 'all',
      style: createDefaultStyle({ fill: bannerBg, text: baseText(7, 700, 'center', bannerTxt) }, brand),
    });
    push({
      kind: 'text',
      name: 'Customer Details Banner Label',
      text: 'CUSTOMER DETAILS',
      x: cx,
      y: custY + 0.6,
      w: cw,
      h: 4.5,
      pageMode: 'all',
      style: createDefaultStyle({ text: baseText(isBlush ? 6.4 : 7.2, 700, 'center', bannerTxt, true) }, brand),
    });
    push({
      kind: 'text',
      name: 'Customer Write-in Fields',
      text: 'CUSTOMER NAME _____________________________    COMPANY _____________________________\nSHIPPING ADDRESS ___________________________    TEL __________________________________\n                                                   EMAIL ________________________________',
      x: cx,
      y: custY + 8,
      w: cw,
      h: 19,
      pageMode: 'all',
      style: createDefaultStyle({ text: { ...baseText(isBlush ? 6.2 : 7.2, 600, 'left', brand.text), lineHeight: 1.85 } }, brand),
    });

    // ORDER DETAILS heading + blank grid table
    const tblTitleY = custY + 28;
    push({
      kind: 'text',
      name: 'Order Details Heading',
      text: 'ORDER DETAILS',
      x: cx,
      y: tblTitleY,
      w: cw,
      h: 5,
      pageMode: 'all',
      style: createDefaultStyle({ text: baseText(isBlush ? 7.2 : 8.5, 700, 'center', brand.primary, true) }, brand),
    });
    const footerReserve = isBlush ? 34 : 50;
    const tblY = tblTitleY + 6;
    const tblH = Math.max(72, h - m.bottom - tblY - footerReserve);
    push({
      kind: 'table',
      name: 'Order Details Grid',
      x: cx,
      y: tblY,
      w: cw,
      h: tblH,
      pageMode: 'all',
      style: createDefaultStyle({}, brand),
    });

    // Manual summary & NOTES write-in lines
    const sumY = tblY + tblH + 4;
    push({
      kind: 'text',
      name: 'Order Summary Lines',
      text: isBlush
        ? 'ORDER STATUS ______________    CONFIRMED BY ______________    SIGNATURE ______________\nNOTES ______________________________________________________________________________'
        : 'DATE PAID __________________    TOTAL DISCOUNT __________________    TOTAL PRICE __________________\nNOTES ___________________________________________________________________________________________',
      x: cx,
      y: sumY,
      w: cw,
      h: 13,
      pageMode: 'all',
      style: createDefaultStyle({ text: { ...baseText(isBlush ? 6.2 : 7.2, 600, 'left', brand.text), lineHeight: 1.85 } }, brand),
    });

    // SHIPPING DETAILS banner
    const shipY = sumY + 15;
    push({
      kind: 'rect',
      name: 'Shipping Details Banner',
      x: cx,
      y: shipY,
      w: cw,
      h: 5.5,
      pageMode: 'all',
      style: createDefaultStyle({ fill: bannerBg }, brand),
    });
    push({
      kind: 'text',
      name: 'Shipping Banner Label',
      text: 'SHIPPING DETAILS',
      x: cx,
      y: shipY + 0.6,
      w: cw,
      h: 4.5,
      pageMode: 'all',
      style: createDefaultStyle({ text: baseText(isBlush ? 6.4 : 7.2, 700, 'center', bannerTxt, true) }, brand),
    });
    push({
      kind: 'text',
      name: 'Shipping Write-in Fields',
      text: 'SHIP DATE _________________    SHIPPING METHOD _________________    TRACKING # _________________\nNOTES ___________________________________________________________________________________________',
      x: cx,
      y: shipY + 8,
      w: cw,
      h: 14,
      pageMode: 'all',
      style: createDefaultStyle({ text: { ...baseText(isBlush ? 6.2 : 7.2, 600, 'left', brand.text), lineHeight: 1.85 } }, brand),
    });
    return els;
  }

  // Clean structured layout for Wholesale / Field Rep / Warehouse Order Sheets (no financial defaults!)
  const labelTitle = recipe.styleVariant === 'warehouse-check'
    ? 'DISPATCH CHECKLIST'
    : recipe.styleVariant === 'field-slip'
      ? 'FIELD ORDER SLIP'
      : 'ORDER SHEET';

  push({
    kind: 'rect',
    name: 'Header Accent Bar',
    x: 0,
    y: 0,
    w,
    h: 4,
    pageMode: 'all',
    style: createDefaultStyle({ fill: brand.accent }, brand),
  });
  push({
    kind: 'logo',
    name: 'Company Logo',
    x: cx,
    y: m.top,
    w: 56,
    h: 14,
    pageMode: 'all',
    style: createDefaultStyle({}, brand),
  });
  push({
    kind: 'heading',
    name: 'Order Header',
    text: labelTitle,
    x: cx + cw * 0.48,
    y: m.top,
    w: cw * 0.52,
    h: 11,
    pageMode: 'all',
    style: createDefaultStyle({ text: baseText(16, 800, 'right', brand.primary) }, brand),
  });
  push({
    kind: 'text',
    name: 'Order Number & Dates',
    text: 'Order No.: _______________\nOrder Date: ______________\nRequested Date: __________',
    x: cx + cw * 0.54,
    y: m.top + 13,
    w: cw * 0.46,
    h: 16,
    pageMode: 'all',
    style: createDefaultStyle({ text: { ...baseText(7.8, 500, 'right', brand.muted), lineHeight: 1.55 } }, brand),
  });
  push({
    kind: 'text',
    name: 'Customer & Delivery Details',
    text: 'CUSTOMER DETAILS\nName: ____________________________________\nPhone: _________________   Area: ___________\nDelivery Address: __________________________\nInstructions: ______________________________',
    x: cx,
    y: m.top + 17,
    w: cw * 0.56,
    h: 28,
    pageMode: 'all',
    style: createDefaultStyle({
      fill: brand.surface,
      radiusMm: 1.8,
      paddingMm: 2.5,
      text: { ...baseText(7.6, 500, 'left', brand.text), lineHeight: 1.65 },
    }, brand),
  });

  const tblY = m.top + 49;
  const tblH = Math.max(80, h - m.bottom - tblY - 36);
  push({
    kind: 'table',
    name: 'Order Product List',
    x: cx,
    y: tblY,
    w: cw,
    h: tblH,
    pageMode: 'all',
    style: createDefaultStyle({}, brand),
  });

  const noteY = tblY + tblH + 5;
  push({
    kind: 'text',
    name: 'Order Notes',
    text: 'ORDER NOTES & SPECIAL INSTRUCTIONS:\n__________________________________________________________________________________________',
    x: cx,
    y: noteY,
    w: cw,
    h: 12,
    pageMode: 'all',
    style: createDefaultStyle({ text: { ...baseText(7.4, 500, 'left', brand.muted), lineHeight: 1.6 } }, brand),
  });
  push({
    kind: 'text',
    name: 'Signatures Line',
    text: 'Customer Signature: ___________________________          Seller Confirmation: ___________________________',
    x: cx,
    y: h - m.bottom - 12,
    w: cw,
    h: 8,
    pageMode: 'all',
    style: createDefaultStyle({ text: baseText(7.6, 600, 'left', brand.primary) }, brand),
  });

  return els;
}

const DEFAULT_PAIRING = FONT_PAIRINGS[0]!;
const NAVY_BOOK_PAL = makeOrderPalette('os-navy', 'Order Book Navy', '#0f3554', '#1e4e79', '#0f3554', '#f1f5f9', '#334155', '#0f172a', '#475569');
const BLACK_CLASSIC_PAL = makeOrderPalette('os-black', 'Classic Monochrome', '#0a0a0a', '#262626', '#171717', '#fafafa', '#262626', '#0a0a0a', '#525252');
const BLUSH_RETAIL_PAL = makeOrderPalette('os-blush', 'Blush Rose', '#3b1d27', '#f5d5dc', '#d48a9c', '#fdf2f4', '#b88c98', '#2d1820', '#6b4752');

const ORDER_SHEET_RECIPES: OrderSheetRecipe[] = [
  {
    id: 'os-sale-order-book',
    name: 'Sale Order Book',
    category: 'Order Books',
    description: 'Landscape ledger grid for daily customer order logging with advance & balance write-in lines.',
    features: ['A4 Landscape', '14 Blank Rows', 'Full Grid', 'Ledger Style'],
    format: 'A4',
    orientation: 'landscape',
    palette: NAVY_BOOK_PAL,
    pairing: DEFAULT_PAIRING,
    styleVariant: 'sale-book',
    blankRows: 14,
    columns: [
      makeCol('custom', 'Date', 1.1, 'center'),
      makeCol('sku', 'Order No.', 1.2, 'center'),
      makeCol('description', 'Party Name', 2.8, 'left'),
      makeCol('unit', 'Due Date', 1.2, 'center'),
      makeCol('delivery_status', 'Status', 1.2, 'center'),
      makeCol('remarks', 'Transaction Type', 1.6, 'left'),
      makeCol('price', 'Total', 1.3, 'right'),
      makeCol('discount', 'Advance Received', 1.4, 'right'),
      makeCol('total', 'Balance', 1.3, 'right'),
    ],
  },
  {
    id: 'os-classic-sheet',
    name: 'Classic Order Sheet',
    category: 'Retail Order Sheets',
    description: 'Minimal black-banner customer order sheet with blank ruled rows & shipping details section.',
    features: ['A4 Portrait', '16 Blank Rows', 'Shipping Block', 'Print Ready'],
    format: 'A4',
    orientation: 'portrait',
    palette: BLACK_CLASSIC_PAL,
    pairing: DEFAULT_PAIRING,
    styleVariant: 'classic-banner',
    blankRows: 16,
    columns: [
      makeCol('sku', 'Item #', 1.1, 'center'),
      makeCol('description', 'Item', 4.0, 'left'),
      makeCol('quantity', 'QTY', 0.9, 'center'),
      makeCol('price', 'Price', 1.2, 'right'),
      makeCol('discount', 'Discount', 1.2, 'right'),
      makeCol('total', 'Total Price', 1.4, 'right'),
    ],
  },
  {
    id: 'os-blush-retail',
    name: 'Blush Retail Order Sheet',
    category: 'Retail Order Sheets',
    description: 'Soft rose-blush A5 binder-style order sheet with clean ruled product & status rows.',
    features: ['A5 Portrait', 'Blush Theme', '14 Blank Rows', 'Manual Fields'],
    format: 'A5',
    orientation: 'portrait',
    palette: BLUSH_RETAIL_PAL,
    pairing: DEFAULT_PAIRING,
    styleVariant: 'blush-retail',
    blankRows: 14,
    columns: [
      makeCol('sku', 'Item #', 1.0, 'center'),
      makeCol('description', 'Item', 3.4, 'left'),
      makeCol('quantity', 'QTY', 0.9, 'center'),
      makeCol('remarks', 'Remarks', 1.8, 'left'),
      makeCol('delivery_status', 'Status', 1.2, 'center'),
    ],
  },
  {
    id: 'os-wholesale-form',
    name: 'Wholesale Product Order Form',
    category: 'Wholesale & Field',
    description: 'Pure product-ordering sheet with SKU, Unit, Qty & Remarks — zero pricing or tax clutter.',
    features: ['A4 Portrait', 'No Pricing', '15 Blank Rows', 'Signatures'],
    format: 'A4',
    orientation: 'portrait',
    palette: BRAND_PALETTES[0]!,
    pairing: DEFAULT_PAIRING,
    styleVariant: 'wholesale-form',
    blankRows: 15,
    columns: [
      makeCol('index', '#', 0.6, 'center'),
      makeCol('sku', 'SKU / ID', 1.2, 'center'),
      makeCol('description', 'Product Name / Description', 3.8, 'left'),
      makeCol('unit', 'Unit', 0.9, 'center'),
      makeCol('quantity', 'Qty', 0.9, 'center'),
      makeCol('remarks', 'Remarks', 2.0, 'left'),
    ],
  },
  {
    id: 'os-field-rep-slip',
    name: 'Field Rep Order Slip',
    category: 'Wholesale & Field',
    description: 'Compact B5 order-taking pad designed for traveling reps and shopkeeper visits.',
    features: ['B5 Portrait', 'Fast Intake', '12 Blank Rows', 'Compact'],
    format: 'B5',
    orientation: 'portrait',
    palette: BRAND_PALETTES[1] ?? BRAND_PALETTES[0]!,
    pairing: DEFAULT_PAIRING,
    styleVariant: 'field-slip',
    blankRows: 12,
    columns: [
      makeCol('index', '#', 0.6, 'center'),
      makeCol('description', 'Product / Item', 3.5, 'left'),
      makeCol('unit', 'Unit', 0.9, 'center'),
      makeCol('quantity', 'Qty', 0.9, 'center'),
      makeCol('remarks', 'Notes', 1.6, 'left'),
    ],
  },
  {
    id: 'os-warehouse-checklist',
    name: 'Warehouse Dispatch Checklist',
    category: 'Warehouse & Dispatch',
    description: 'Packing & dispatch checklist tracking requested quantity, delivery status & confirmation.',
    features: ['A4 Portrait', 'Status Column', '15 Blank Rows', 'Warehouse'],
    format: 'A4',
    orientation: 'portrait',
    palette: BRAND_PALETTES[2] ?? BRAND_PALETTES[0]!,
    pairing: DEFAULT_PAIRING,
    styleVariant: 'warehouse-check',
    blankRows: 15,
    columns: [
      makeCol('sku', 'Item Code', 1.3, 'center'),
      makeCol('description', 'Product Description', 3.6, 'left'),
      makeCol('unit', 'Unit', 0.9, 'center'),
      makeCol('quantity', 'Qty', 0.9, 'center'),
      makeCol('delivery_status', 'Check / Status', 1.4, 'center'),
      makeCol('remarks', 'Remarks', 1.8, 'left'),
    ],
  },
  {
    id: 'os-fmcg-mega-a3',
    name: 'FMCG Mega Order Memo (A3)',
    category: 'Order Books',
    description: 'High-density 600 DPI A3 distribution order memo with customer strip, compact multi-column grid, corner summary box & SO signatures.',
    features: ['A3 Portrait', '600 DPI', '34 Blank Rows', 'FMCG / Memo'],
    format: 'A3',
    orientation: 'portrait',
    palette: BLACK_CLASSIC_PAL,
    pairing: DEFAULT_PAIRING,
    styleVariant: 'fmcg-mega-memo',
    blankRows: 34,
    exportDpi: 600,
    columns: [
      makeCol('index', 'SL', 0.45, 'center'),
      makeCol('sku', 'Code', 0.9, 'center'),
      makeCol('description', 'Category / Product Name', 3.4, 'left'),
      makeCol('unit', 'Size', 0.8, 'center'),
      makeCol('quantity', 'Qty', 0.75, 'center'),
      makeCol('price', 'Price', 0.95, 'right'),
      makeCol('total', 'Amount', 1.1, 'right'),
      makeCol('remarks', 'Remarks', 1.3, 'left'),
    ],
  },
  {
    id: 'os-corporate-dual-a3',
    name: 'Corporate Order Sheet (A3)',
    category: 'Wholesale & Field',
    description: 'Wide 480 DPI A3 Landscape enterprise multi-branch order sheet with approval blocks & dense SKU grid.',
    features: ['A3 Landscape', '480 DPI', '24 Blank Rows', 'Corporate'],
    format: 'A3',
    orientation: 'landscape',
    palette: NAVY_BOOK_PAL,
    pairing: DEFAULT_PAIRING,
    styleVariant: 'corp-dual-a3',
    blankRows: 24,
    exportDpi: 480,
    columns: [
      makeCol('index', '#', 0.5, 'center'),
      makeCol('sku', 'SKU / Code', 1.1, 'center'),
      makeCol('description', 'Product / Specification', 3.5, 'left'),
      makeCol('unit', 'Unit', 0.8, 'center'),
      makeCol('quantity', 'Order Qty', 0.9, 'center'),
      makeCol('price', 'Unit Rate', 1.0, 'right'),
      makeCol('discount', 'Disc', 0.8, 'right'),
      makeCol('total', 'Line Total', 1.1, 'right'),
      makeCol('delivery_status', 'Status', 1.0, 'center'),
      makeCol('remarks', 'Remarks', 1.5, 'left'),
    ],
  },
  {
    id: 'os-letter-executive',
    name: 'Executive Letter Order Sheet',
    category: 'Retail Order Sheets',
    description: 'US Letter (8.5×11 in) corporate order intake form with customer & shipping banners and crisp ruled rows.',
    features: ['Letter Portrait', '300 DPI', '16 Blank Rows', 'Corporate'],
    format: 'Letter',
    orientation: 'portrait',
    palette: NAVY_BOOK_PAL,
    pairing: DEFAULT_PAIRING,
    styleVariant: 'classic-banner',
    blankRows: 16,
    exportDpi: 300,
    columns: [
      makeCol('sku', 'Item #', 1.0, 'center'),
      makeCol('description', 'Product / Item', 3.8, 'left'),
      makeCol('unit', 'Unit', 0.8, 'center'),
      makeCol('quantity', 'QTY', 0.8, 'center'),
      makeCol('price', 'Rate', 1.1, 'right'),
      makeCol('total', 'Amount', 1.3, 'right'),
    ],
  },
  {
    id: 'os-dl-counter-slip',
    name: 'Quick Order Slip (DL)',
    category: 'Wholesale & Field',
    description: 'Compact DL counter/pocket order slip for fast retail & route-sales product ordering.',
    features: ['DL Compact', '300 DPI', '12 Blank Rows', 'Pocket Slip'],
    format: 'DL',
    orientation: 'portrait',
    palette: BRAND_PALETTES[0]!,
    pairing: DEFAULT_PAIRING,
    styleVariant: 'field-slip',
    blankRows: 12,
    exportDpi: 300,
    columns: [
      makeCol('index', '#', 0.55, 'center'),
      makeCol('description', 'Item', 2.8, 'left'),
      makeCol('quantity', 'Qty', 0.8, 'center'),
      makeCol('remarks', 'Note', 1.2, 'left'),
    ],
  },
  {
    id: 'os-legal-branch-ledger',
    name: 'Regional Branch Order Ledger (Legal)',
    category: 'Order Books',
    description: 'Extra-tall Legal-sized 480 DPI order ledger for high-volume regional distributors & route books.',
    features: ['Legal Portrait', '480 DPI', '26 Blank Rows', 'High Volume'],
    format: 'Legal',
    orientation: 'portrait',
    palette: NAVY_BOOK_PAL,
    pairing: DEFAULT_PAIRING,
    styleVariant: 'sale-book',
    blankRows: 26,
    exportDpi: 480,
    columns: [
      makeCol('index', '#', 0.5, 'center'),
      makeCol('sku', 'Order No.', 1.1, 'center'),
      makeCol('description', 'Customer / Party', 2.9, 'left'),
      makeCol('unit', 'Due Date', 1.1, 'center'),
      makeCol('quantity', 'Qty', 0.8, 'center'),
      makeCol('delivery_status', 'Status', 1.1, 'center'),
      makeCol('remarks', 'Remarks', 1.6, 'left'),
    ],
  },
];

export const BUILT_IN_ORDER_SHEET_TEMPLATES: OrderSheetTemplate[] = ORDER_SHEET_RECIPES.map(recipe => {
  const dims = getDimensionsForFormat(recipe.format, recipe.orientation);
  const doc = createDocumentConfig(recipe.format, recipe.orientation);
  doc.widthMm = dims.widthMm;
  doc.heightMm = dims.heightMm;
  doc.grid.showGrid = false;
  if (recipe.exportDpi) {
    doc.exportSettings.resolutionPreset = recipe.exportDpi;
    doc.exportSettings.dpi = recipe.exportDpi;
  }

  const brand = paletteToBrand(recipe.palette, recipe.pairing);
  const elements = buildOrderSheetElements(recipe, doc, brand);
  const isBlush = recipe.styleVariant === 'blush-retail';
  const isSaleBook = recipe.styleVariant === 'sale-book';

  return {
    schemaVersion: 2,
    templateKind: 'order_sheet',
    blankRows: recipe.blankRows,
    defaultTitle: isSaleBook ? 'Sale Order Book' : 'ORDER SHEET',
    metadata: {
      id: recipe.id,
      name: recipe.name,
      category: recipe.category,
      description: recipe.description,
      features: recipe.features,
      paperFormat: recipe.format,
      orientation: recipe.orientation,
      defaultColumns: recipe.columns.map(c => c.key),
      isBuiltIn: true,
      version: 1,
      updatedAt: 1735000000000,
      palette: recipe.palette,
      fontPairing: recipe.pairing,
    },
    document: doc,
    elements,
    table: {
      columns: recipe.columns,
      style: {
        headerBg: isBlush ? recipe.palette.secondary : recipe.palette.primary,
        headerText: isBlush ? recipe.palette.primary : '#ffffff',
        headerBorderColor: recipe.palette.border,
        rowBg: '#ffffff',
        altRowBg: isBlush ? '#fff8fa' : '#f8fafc',
        useAltRows: false,
        borderColor: recipe.palette.border,
        borderStyle: 'grid',
        borderWidthMm: isSaleBook ? 0.28 : 0.22,
        showHorizontalLines: true,
        horizontalLineColor: recipe.palette.border,
        horizontalLineWidthMm: isSaleBook ? 0.28 : 0.2,
        showVerticalLines: true,
        verticalLineColor: recipe.palette.border,
        verticalLineWidthMm: isSaleBook ? 0.28 : 0.22,
        rowHeightMm: isBlush ? 7.8 : isSaleBook ? 7.8 : 9.2,
        cellPaddingMm: 1.8,
        fontSizePt: isBlush ? 6.8 : 7.8,
        headerFontSizePt: isBlush ? 6.6 : 7.4,
        headerUppercase: !isSaleBook,
        headerRadiusMm: 0,
        tableRadiusMm: 0,
        repeatHeader: true,
        textColor: recipe.palette.text,
      },
    },
    brand,
  };
});
