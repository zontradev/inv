import type { CanvasElement, ElementStyle } from '../types/canvas.ts';
import type {
  InvoiceData,
  LineItem,
  SectionId,
  SectionMeta,
  TableColumnDef,
  TableColumnKey,
  TableConfig,
} from '../types/invoice.ts';
import type { BrandConfig, BrandPalette, FontPairing } from '../types/template.ts';
import { createId } from '../utils/id.ts';
import { addDaysISO, localDateISO } from '../utils/formatters.ts';

export const BRAND_PALETTES: BrandPalette[] = [
  { id: 'obsidian', name: 'Executive Slate', primary: '#0f172a', secondary: '#334155', accent: '#1d4ed8', surface: '#f8fafc', border: '#e2e8f0', text: '#0f172a', muted: '#64748b' },
  { id: 'charcoal', name: 'Minimal Monograph', primary: '#18181b', secondary: '#3f3f46', accent: '#18181b', surface: '#f4f4f5', border: '#e4e4e7', text: '#18181b', muted: '#71717a' },
  { id: 'emerald', name: 'Private Finance', primary: '#064e3b', secondary: '#065f46', accent: '#047857', surface: '#ecfdf5', border: '#d1fae5', text: '#0f172a', muted: '#475569' },
  { id: 'navy', name: 'Corporate Navy', primary: '#172554', secondary: '#1e3a8a', accent: '#2563eb', surface: '#eff6ff', border: '#dbeafe', text: '#0f172a', muted: '#475569' },
  { id: 'indigo', name: 'Modern SaaS', primary: '#1e1b4b', secondary: '#3730a3', accent: '#4f46e5', surface: '#eef2ff', border: '#e0e7ff', text: '#0f172a', muted: '#64748b' },
  { id: 'bronze', name: 'Architectural Warm', primary: '#292524', secondary: '#57534e', accent: '#92400e', surface: '#fafaf9', border: '#e7e5e4', text: '#1c1917', muted: '#78716c' },
  { id: 'teal', name: 'Nordic Teal', primary: '#134e4a', secondary: '#115e59', accent: '#0d9488', surface: '#f0fdfa', border: '#ccfbf1', text: '#0f172a', muted: '#64748b' },
  { id: 'burgundy', name: 'Advisory Reserve', primary: '#3f1d2b', secondary: '#6b2c43', accent: '#881337', surface: '#fff1f2', border: '#ffe4e6', text: '#1f2937', muted: '#6b7280' },
  { id: 'obsidian-gold', name: 'Obsidian Gold', primary: '#e2c799', secondary: '#2f2f2f', accent: '#d4b47c', surface: '#2a2a2a', border: '#464137', text: '#f4efe6', muted: '#c2b9a7' },
  { id: 'royal-lavender', name: 'Royal Lavender', primary: '#322d3a', secondary: '#9d6fb5', accent: '#9d6fb5', surface: '#f5eff8', border: '#e2d4ea', text: '#24202b', muted: '#6e6378' },
  { id: 'crimson-velocity', name: 'Crimson Velocity', primary: '#18181b', secondary: '#dc2626', accent: '#dc2626', surface: '#fef2f2', border: '#fecaca', text: '#18181b', muted: '#52525b' },
];

export const FONT_PAIRINGS: FontPairing[] = [
  { id: 'inter', name: 'Modern Sans', headingFont: '"Segoe UI", "Inter", system-ui, sans-serif', bodyFont: '"Segoe UI", "Inter", system-ui, sans-serif', monoFont: '"Cascadia Mono", Consolas, ui-monospace, monospace', description: 'Crisp corporate neutrality' },
  { id: 'editorial', name: 'Editorial Serif', headingFont: 'Georgia, "Times New Roman", serif', bodyFont: '"Segoe UI", system-ui, sans-serif', monoFont: 'Consolas, ui-monospace, monospace', description: 'Refined serif headers with clean body' },
  { id: 'classic', name: 'Heritage Classic', headingFont: '"Palatino Linotype", Georgia, serif', bodyFont: 'Georgia, serif', monoFont: 'Consolas, monospace', description: 'Law firms, advisory & private banking' },
  { id: 'technical', name: 'Precision Mono', headingFont: '"Segoe UI", system-ui, sans-serif', bodyFont: '"Segoe UI", system-ui, sans-serif', monoFont: '"Cascadia Code", Consolas, monospace', description: 'Engineering, IT & thermal POS' },
  { id: 'compact', name: 'Compact Grotesk', headingFont: 'Arial, Helvetica, sans-serif', bodyFont: 'Arial, Helvetica, sans-serif', monoFont: '"Courier New", monospace', description: 'High-density trade & commercial docs' },
];

export function paletteToBrand(palette: BrandPalette, pairing: FontPairing): BrandConfig {
  return {
    paletteId: palette.id,
    primary: palette.primary,
    secondary: palette.secondary,
    accent: palette.accent,
    surface: palette.surface,
    border: palette.border,
    text: palette.text,
    muted: palette.muted,
    fontPairingId: pairing.id,
    headingFont: pairing.headingFont,
    bodyFont: pairing.bodyFont,
    monoFont: pairing.monoFont,
  };
}

export function createSectionCatalog(): Record<SectionId, SectionMeta> {
  const entries: [SectionId, string, SectionMeta['group'], boolean][] = [
    ['logo', 'Company Logo', 'Header', true],
    ['invoice-title', 'Invoice Title', 'Header', true],
    ['invoice-number', 'Invoice Number', 'Header', true],
    ['issue-date', 'Issue Date', 'Header', true],
    ['due-date', 'Due Date', 'Header', true],
    ['payment-terms', 'Payment Terms', 'Header', true],
    ['company-info', 'Company Information', 'Parties', true],
    ['customer-info', 'Customer Information', 'Parties', true],
    ['billing-address', 'Billing Address', 'Parties', true],
    ['shipping-address', 'Shipping Address', 'Parties', false],
    ['items-table', 'Product & Service Table', 'Items', true],
    ['subtotal', 'Subtotal', 'Totals', true],
    ['discounts', 'Discounts', 'Totals', true],
    ['tax-vat', 'Tax / VAT', 'Totals', true],
    ['shipping-charges', 'Shipping & Fees', 'Totals', false],
    ['grand-total', 'Grand Total', 'Totals', true],
    ['amount-paid', 'Amount Paid', 'Totals', false],
    ['outstanding-balance', 'Outstanding Balance', 'Totals', false],
    ['payment-instructions', 'Payment Instructions', 'Payment', true],
    ['bank-details', 'Bank Details', 'Payment', true],
    ['swift-bic', 'SWIFT / BIC', 'Payment', false],
    ['iban', 'IBAN', 'Payment', false],
    ['qr-code', 'QR Payment Reference', 'Payment', false],
    ['notes', 'Notes', 'Legal & Sign', true],
    ['terms-conditions', 'Terms & Conditions', 'Legal & Sign', false],
    ['signature', 'Authorized Signature', 'Legal & Sign', true],
    ['company-stamp', 'Company Stamp', 'Legal & Sign', false],
    ['footer-info', 'Footer Information', 'Legal & Sign', true],
  ];
  const record = {} as Record<SectionId, SectionMeta>;
  entries.forEach(([id, label, group, visible], index) => {
    record[id] = { id, defaultLabel: label, label, group, visible, order: index };
  });
  return record;
}

export const SECTION_PRESETS: Record<'compact' | 'standard' | 'corporate' | 'wire', SectionId[]> = {
  compact: ['invoice-title', 'company-info', 'customer-info', 'invoice-number', 'issue-date', 'items-table', 'subtotal', 'tax-vat', 'grand-total', 'notes', 'footer-info'],
  standard: ['logo', 'invoice-title', 'company-info', 'customer-info', 'billing-address', 'invoice-number', 'issue-date', 'due-date', 'items-table', 'subtotal', 'discounts', 'tax-vat', 'grand-total', 'bank-details', 'notes', 'signature', 'footer-info'],
  corporate: ['logo', 'invoice-title', 'company-info', 'customer-info', 'billing-address', 'shipping-address', 'invoice-number', 'issue-date', 'due-date', 'payment-terms', 'items-table', 'subtotal', 'discounts', 'tax-vat', 'shipping-charges', 'grand-total', 'amount-paid', 'outstanding-balance', 'bank-details', 'payment-instructions', 'notes', 'terms-conditions', 'signature', 'company-stamp', 'qr-code', 'footer-info'],
  wire: ['logo', 'invoice-title', 'company-info', 'customer-info', 'billing-address', 'shipping-address', 'invoice-number', 'issue-date', 'due-date', 'payment-terms', 'items-table', 'subtotal', 'discounts', 'tax-vat', 'shipping-charges', 'grand-total', 'amount-paid', 'outstanding-balance', 'bank-details', 'swift-bic', 'iban', 'payment-instructions', 'notes', 'terms-conditions', 'signature', 'qr-code', 'footer-info'],
};

export function createColumnDef(key: TableColumnKey, label: string, widthRatio: number, align: 'left' | 'center' | 'right', visible = true): TableColumnDef {
  return { id: createId('col'), key, label, widthRatio, align, visible, wrap: key === 'description' };
}

export const COLUMN_LAYOUT_PRESETS: { id: string; name: string; preview: string; columns: () => TableColumnDef[] }[] = [
  {
    id: 'qty-price',
    name: 'Standard (Qty | Price)',
    preview: 'Description | Qty | Unit Price | Total',
    columns: () => [
      createColumnDef('description', 'Description', 4.4, 'left', true),
      createColumnDef('quantity', 'Qty', 0.9, 'right', true),
      createColumnDef('price', 'Unit Price', 1.5, 'right', true),
      createColumnDef('tax', 'Tax %', 0.9, 'right', false),
      createColumnDef('total', 'Total', 1.6, 'right', true),
    ],
  },
  {
    id: 'price-qty',
    name: 'Price First (Price | Qty)',
    preview: 'Description | Unit Price | Qty | Tax | Total',
    columns: () => [
      createColumnDef('description', 'Description', 3.9, 'left', true),
      createColumnDef('price', 'Unit Price', 1.5, 'right', true),
      createColumnDef('quantity', 'Qty', 0.9, 'right', true),
      createColumnDef('tax', 'Tax %', 0.9, 'right', true),
      createColumnDef('total', 'Total', 1.6, 'right', true),
    ],
  },
  {
    id: 'sku-enterprise',
    name: 'Enterprise Trade (SKU + Unit + Disc)',
    preview: 'SKU | Product | Unit | Qty | Disc | Price | Total',
    columns: () => [
      createColumnDef('sku', 'SKU', 1.2, 'left', true),
      createColumnDef('description', 'Product / Service', 3.2, 'left', true),
      createColumnDef('unit', 'Unit', 0.75, 'center', true),
      createColumnDef('quantity', 'Qty', 0.75, 'right', true),
      createColumnDef('discount', 'Disc', 0.95, 'right', true),
      createColumnDef('price', 'Unit Price', 1.35, 'right', true),
      createColumnDef('total', 'Amount', 1.45, 'right', true),
    ],
  },
  {
    id: 'retail-barcode',
    name: 'Retail & Barcode',
    preview: 'Barcode | Item | Qty | Price | Total',
    columns: () => [
      createColumnDef('barcode', 'Barcode', 1.4, 'left', true),
      createColumnDef('description', 'Item', 3.4, 'left', true),
      createColumnDef('quantity', 'Qty', 0.8, 'right', true),
      createColumnDef('price', 'Price', 1.3, 'right', true),
      createColumnDef('total', 'Total', 1.4, 'right', true),
    ],
  },
];

export function createTableConfig(brand: BrandConfig, presetId = 'qty-price'): TableConfig {
  const preset = COLUMN_LAYOUT_PRESETS.find(p => p.id === presetId) ?? COLUMN_LAYOUT_PRESETS[0]!;
  return {
    columns: preset.columns(),
    style: {
      headerBg: brand.primary,
      headerText: '#ffffff',
      headerBorderColor: brand.primary,
      rowBg: '#ffffff',
      altRowBg: brand.surface,
      useAltRows: true,
      borderColor: brand.border,
      borderStyle: 'horizontal',
      borderWidthMm: 0.25,
      rowHeightMm: 8.2,
      cellPaddingMm: 2.2,
      fontSizePt: 8.5,
      headerFontSizePt: 7.8,
      headerUppercase: true,
      headerRadiusMm: 0.8,
      repeatHeader: true,
      textColor: brand.text,
    },
  };
}

export function createDefaultStyle(overrides: Partial<ElementStyle> = {}, brand?: BrandConfig): ElementStyle {
  return {
    fill: 'transparent',
    gradient: null,
    stroke: 'transparent',
    strokeWidthMm: 0,
    strokeDash: 'solid',
    radiusMm: 0,
    opacity: 1,
    paddingMm: 0,
    shadow: { enabled: false, color: 'rgba(15,23,42,0.12)', blurMm: 2.5, offsetXMm: 0, offsetYMm: 1 },
    text: {
      fontFamily: brand?.bodyFont ?? '"Segoe UI", "Inter", system-ui, sans-serif',
      fontSizePt: 9,
      fontWeight: 400,
      italic: false,
      underline: false,
      color: brand?.text ?? '#0f172a',
      align: 'left',
      verticalAlign: 'top',
      lineHeight: 1.38,
      letterSpacing: 0,
      uppercase: false,
    },
    ...overrides,
  };
}

export function createElement(partial: Partial<CanvasElement> & Pick<CanvasElement, 'kind' | 'name' | 'x' | 'y' | 'w' | 'h'>, brand?: BrandConfig): CanvasElement {
  return {
    id: createId('el'),
    rotation: 0,
    zIndex: 1,
    visible: true,
    locked: false,
    groupId: null,
    pageMode: 'all',
    style: createDefaultStyle({}, brand),
    ...partial,
  };
}

export function createEmptyLineItem(): LineItem {
  return {
    id: createId('item'),
    description: '',
    sku: '',
    barcode: '',
    unit: 'pcs',
    quantity: 1,
    price: 0,
    discount: 0,
    discountType: 'amount',
    tax: null,
    customValues: {},
  };
}

export interface StatusBadgePreset {
  id: string;
  label: string;
  text: string;
  light: { fill: string; text: string; border: string };
  dark: { fill: string; text: string; border: string };
  radiusMm: number;
}

export const STATUS_BADGE_PRESETS: StatusBadgePreset[] = [
  { id: 'paid', label: 'Paid', text: 'PAID', light: { fill: '#dcfce7', text: '#166534', border: '#86efac' }, dark: { fill: '#15803d', text: '#ffffff', border: '#166534' }, radiusMm: 4 },
  { id: 'unpaid', label: 'Unpaid', text: 'UNPAID', light: { fill: '#f1f5f9', text: '#334155', border: '#cbd5e1' }, dark: { fill: '#475569', text: '#ffffff', border: '#334155' }, radiusMm: 4 },
  { id: 'draft', label: 'Draft', text: 'DRAFT', light: { fill: '#e0f2fe', text: '#1e3a5f', border: '#93c5fd' }, dark: { fill: '#334e68', text: '#ffffff', border: '#243b53' }, radiusMm: 4 },
  { id: 'partially-paid', label: 'Partially Paid', text: 'PARTIALLY PAID', light: { fill: '#fef3c7', text: '#92400e', border: '#fcd34d' }, dark: { fill: '#d97706', text: '#ffffff', border: '#b45309' }, radiusMm: 4 },
  { id: 'overdue', label: 'Overdue', text: 'OVERDUE', light: { fill: '#fee2e2', text: '#991b1b', border: '#fca5a5' }, dark: { fill: '#dc2626', text: '#ffffff', border: '#b91c1c' }, radiusMm: 4 },
  { id: 'void', label: 'Void', text: 'VOID', light: { fill: '#e5e7eb', text: '#1f2937', border: '#9ca3af' }, dark: { fill: '#1f2937', text: '#f9fafb', border: '#111827' }, radiusMm: 4 },
  { id: 'cancelled', label: 'Cancelled', text: 'CANCELLED', light: { fill: '#fce7f3', text: '#881337', border: '#f9a8d4' }, dark: { fill: '#9f1239', text: '#ffffff', border: '#881337' }, radiusMm: 4 },
];

export const LEGAL_CLAUSE_PRESETS: { id: string; label: string; text: string }[] = [
  { id: 'net30-late', label: 'Net 30 & Late Fee', text: 'Payment is due within 30 days of the invoice date. Overdue balances may incur a 1.5% monthly service charge.' },
  { id: 'wire-ref', label: 'Wire Reference Notice', text: 'Please quote the invoice number as payment reference on all bank/SWIFT transfers. Remittance fees are borne by the sender.' },
  { id: 'ownership', label: 'Title Retention', text: 'Title and ownership of goods remain with the seller until payment is received in full.' },
  { id: 'vat-reverse', label: 'Reverse Charge VAT', text: 'VAT reverse charge applies under applicable cross-border B2B regulations. Recipient accounts for VAT.' },
  { id: 'export-zero', label: 'Zero-Rated Export', text: 'Goods/services supplied for export outside the domestic tax jurisdiction (zero-rated VAT where applicable).' },
  { id: 'quote-validity', label: 'Quote Validity (14 Days)', text: 'This quotation is valid for 14 days from the issue date and subject to confirmation of scope.' },
  { id: 'warranty', label: 'Standard Warranty', text: 'Workmanship and delivered items are warranted free from defects for 90 days from delivery unless otherwise specified.' },
];

export function createSampleInvoice(): InvoiceData {
  const issue = localDateISO();
  return {
    version: 2,
    title: 'INVOICE',
    number: 'INV-2026-0104',
    po: 'PO-88412',
    reference: 'CONTRACT-Q4',
    issueDate: issue,
    dueDate: addDaysISO(issue, 30),
    business: {
      name: 'Meridian Advisory Group',
      tagline: 'Strategy, Systems & Financial Operations',
      registrationNo: 'REG-8492014',
      taxId: 'VAT-GB-492018432',
      address: '210 Bishopsgate, Suite 14B',
      city: 'London EC2M 4NR',
      country: 'United Kingdom',
      email: 'billing@meridian-advisory.com',
      phone: '+44 20 7946 0821',
      website: 'meridian-advisory.com',
      bankName: 'Barclays Corporate Banking',
      bankAddress: '1 Churchill Place, London E14 5HP',
      accountName: 'Meridian Advisory Group Ltd',
      accountNumber: '84920174',
      routingNumber: '20-00-00',
      swiftBic: 'BUKBGB22XXX',
      iban: 'GB29BUKB20000084920174',
      paymentInstructions: 'Please reference the invoice number on all wire transfers. Funds clear within 2 business days.',
      bank: 'Barclays Corporate Banking\nAccount: Meridian Advisory Group Ltd\nIBAN: GB29BUKB20000084920174\nSWIFT: BUKBGB22XXX',
      paymentQr: 'https://pay.meridian-advisory.com/inv/INV-2026-0104',
      logoAssetId: null,
      logoTitle: 'Meridian Advisory',
      logoSubtitle: 'Strategy & Finance',
      stampAssetId: null,
    },
    client: {
      name: 'Northstar Logistics Corp.',
      company: 'Northstar Holdings PLC',
      taxId: 'EIN 84-3920144',
      address: '1400 Market Street, Floor 9\nPhiladelphia, PA 19102\nUnited States',
      shippingAddress: 'Northstar Distribution Hub\n88 Portside Way, Newark, NJ 07105',
      contact: 'Accounts Payable',
      email: 'ap@northstar-logistics.com',
      phone: '+1 215 555 0194',
    },
    items: [
      {
        id: createId('item'),
        description: 'Enterprise Billing Architecture & Migration Audit',
        sku: 'ADV-101',
        barcode: '890123400101',
        unit: 'hrs',
        quantity: 24,
        price: 185,
        discount: 0,
        discountType: 'percent',
        tax: 10,
        customValues: {},
      },
      {
        id: createId('item'),
        description: 'Multi-Currency Tax & Reconciliation Module Setup',
        sku: 'SYS-204',
        barcode: '890123400204',
        unit: 'pkg',
        quantity: 1,
        price: 2400,
        discount: 10,
        discountType: 'percent',
        tax: 10,
        customValues: {},
      },
      {
        id: createId('item'),
        description: 'Executive Team Training & Documentation Handover',
        sku: 'TRN-309',
        barcode: '890123400309',
        unit: 'day',
        quantity: 2,
        price: 950,
        discount: 0,
        discountType: 'amount',
        tax: 5,
        customValues: {},
      },
    ],
    settings: {
      currency: 'USD',
      decimals: 2,
      roundingMode: 'half-up',
      taxRate: 10,
      taxLabel: 'VAT / Tax',
      taxInclusive: false,
      discount: 0,
      discountType: 'percent',
      discountLabel: 'Discount',
      shipping: 0,
      additionalFees: [],
      amountPaid: 0,
      isCreditNote: false,
      showZeroDiscount: false,
      showZeroTax: true,
      showZeroShipping: false,
      notes: 'Thank you for partnering with Meridian Advisory Group.',
      terms: 'Payment is due within 30 days of issue date. Late balances may incur a 1.5% monthly service fee.',
      footerText: 'Meridian Advisory Group Ltd  |  Registered in England & Wales  |  billing@meridian-advisory.com',
      paymentTerms: 'Net 30',
      incoterms: '',
      exchangeNote: '',
    },
    signatures: [
      {
        id: createId('sig'),
        label: 'Authorized Signature',
        personName: 'Claire Sterling',
        title: 'Director of Finance',
        date: issue,
        mode: 'typed',
        assetId: null,
        typedText: 'Claire Sterling',
        typedFont: '"Brush Script MT", "Segoe Script", Georgia, cursive',
        color: '#0f172a',
        opacity: 1,
      },
    ],
    customFields: [],
    customSections: [],
    sections: createSectionCatalog(),
  };
}
