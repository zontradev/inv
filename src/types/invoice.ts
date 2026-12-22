export type CurrencyCode =
  | 'USD' | 'EUR' | 'GBP' | 'BDT' | 'CAD' | 'AUD' | 'JPY' | 'CHF'
  | 'INR' | 'SGD' | 'AED' | 'SAR' | 'CNY' | 'SEK' | 'NOK' | 'NZD'
  | 'KWD' | 'MYR' | 'ZAR' | 'BRL' | 'MXN' | 'HKD';

export interface CurrencySpec {
  code: CurrencyCode;
  name: string;
  symbol: string;
  decimals: number;
}

export type RoundingMode = 'half-up' | 'half-even' | 'down' | 'up';

export interface CustomField {
  id: string;
  label: string;
  value: string;
}

export interface BusinessInfo {
  name: string;
  tagline: string;
  registrationNo: string;
  taxId: string;
  address: string;
  city: string;
  country: string;
  email: string;
  phone: string;
  website: string;
  bankName: string;
  bankAddress: string;
  accountName: string;
  accountNumber: string;
  routingNumber: string;
  swiftBic: string;
  iban: string;
  paymentInstructions: string;
  bank: string;
  paymentQr: string;
  logoAssetId: string | null;
  logoTitle?: string;
  logoSubtitle?: string;
  stampAssetId: string | null;
}

export interface ClientInfo {
  name: string;
  company: string;
  taxId: string;
  address: string;
  shippingAddress: string;
  contact: string;
  email: string;
  phone: string;
}

export type DocumentMode = 'invoice' | 'order_sheet';
export type BlankFieldStrategy = 'blank' | 'prefilled' | 'mixed';

export interface OrderSheetSettings {
  calculationEnabled: boolean;
  autoFillCatalogueData: boolean;
  defaultQuantity: number | null;
  defaultPrice: number | null;
  blankFieldStrategy: BlankFieldStrategy;
}

export type TableColumnKey =
  | 'index'
  | 'sku'
  | 'barcode'
  | 'description'
  | 'unit'
  | 'quantity'
  | 'price'
  | 'discount'
  | 'tax'
  | 'total'
  | 'remarks'
  | 'delivery_status'
  | 'custom';

export interface TableColumnDef {
  id: string;
  key: TableColumnKey;
  label: string;
  widthRatio: number;
  align: 'left' | 'center' | 'right';
  visible: boolean;
  wrap: boolean;
  population?: 'prefilled' | 'blank';
  defaultValue?: string;
  editable?: boolean;
  /** Optional per-column typography overrides (e.g., Product Name 12pt, others 8pt). */
  fontSizePt?: number;
  fontWeight?: number;
  fontFamily?: string;
  italic?: boolean;
  uppercase?: boolean;
  textColor?: string;
  headerFontSizePt?: number;
  headerColor?: string;
}

export interface TableStyleConfig {
  headerBg: string;
  headerText: string;
  headerBorderColor: string;
  rowBg: string;
  altRowBg: string;
  useAltRows: boolean;
  borderColor: string;
  borderStyle: 'horizontal' | 'grid' | 'outer' | 'none';
  borderWidthMm: number;
  /** Optional explicit horizontal row line controls (default true when borderStyle is horizontal/grid). */
  showHorizontalLines?: boolean;
  horizontalLineColor?: string;
  horizontalLineWidthMm?: number;
  /** Optional explicit vertical column divider controls (default true when borderStyle is grid). */
  showVerticalLines?: boolean;
  verticalLineColor?: string;
  verticalLineWidthMm?: number;
  /** Outer table corner radius (mm). */
  tableRadiusMm?: number;
  rowHeightMm: number;
  cellPaddingMm: number;
  /** Horizontal cell padding (mm). Falls back to cellPaddingMm when unset. */
  cellPaddingXMm?: number;
  /** Vertical cell padding (mm). Falls back to cellPaddingMm when unset. */
  cellPaddingYMm?: number;
  /** Vertical gap between rows (mm). */
  rowGapMm?: number;
  /** Extra vertical padding for header row (mm). */
  headerPaddingYMm?: number;
  fontSizePt: number;
  headerFontSizePt: number;
  fontFamily?: string;
  headerFontFamily?: string;
  bodyFontWeight?: number;
  headerFontWeight?: number;
  headerUppercase: boolean;
  headerRadiusMm: number;
  repeatHeader: boolean;
  textColor: string;
}

export interface TableConfig {
  columns: TableColumnDef[];
  style: TableStyleConfig;
}

export interface LineItem {
  id: string;
  description: string;
  sku: string;
  barcode: string;
  unit: string;
  quantity: number;
  price: number;
  discount: number;
  discountType: 'amount' | 'percent';
  tax: number | null;
  customValues: Record<string, string>;
  /** Optional collection/group heading shown above consecutive items with the same groupName. */
  groupName?: string;
  quantityBlank?: boolean;
  priceBlank?: boolean;
  remarks?: string;
  deliveryStatus?: string;
}

export interface AdditionalFee {
  id: string;
  label: string;
  amount: number;
  taxable: boolean;
}

export interface BillingSettings {
  currency: CurrencyCode;
  decimals: number;
  roundingMode: RoundingMode;
  taxRate: number;
  taxLabel: string;
  taxInclusive: boolean;
  withholdingTaxRate?: number;
  discount: number;
  discountType: 'amount' | 'percent';
  discountLabel: string;
  shipping: number;
  additionalFees: AdditionalFee[];
  depositAmount?: number;
  amountPaid: number;
  fxTargetCurrency?: CurrencyCode | '';
  fxRate?: number;
  showAmountInWords?: boolean;
  locale?: 'en' | 'bn';
  isCreditNote: boolean;
  showZeroDiscount: boolean;
  showZeroTax: boolean;
  showZeroShipping: boolean;
  notes: string;
  terms: string;
  footerText: string;
  paymentTerms: string;
  incoterms: string;
  exchangeNote: string;
}

export interface AuthorizedSignature {
  id: string;
  label: string;
  personName: string;
  title: string;
  date: string;
  mode: 'drawn' | 'uploaded' | 'typed';
  assetId: string | null;
  typedText: string;
  typedFont: string;
  color: string;
  opacity: number;
}

export type SectionId =
  | 'logo'
  | 'company-info'
  | 'customer-info'
  | 'invoice-title'
  | 'invoice-number'
  | 'issue-date'
  | 'due-date'
  | 'payment-terms'
  | 'billing-address'
  | 'shipping-address'
  | 'items-table'
  | 'subtotal'
  | 'discounts'
  | 'tax-vat'
  | 'shipping-charges'
  | 'grand-total'
  | 'amount-paid'
  | 'outstanding-balance'
  | 'payment-instructions'
  | 'bank-details'
  | 'swift-bic'
  | 'iban'
  | 'notes'
  | 'terms-conditions'
  | 'signature'
  | 'company-stamp'
  | 'footer-info'
  | 'qr-code';

export interface SectionMeta {
  id: SectionId;
  defaultLabel: string;
  group: 'Header' | 'Parties' | 'Items' | 'Totals' | 'Payment' | 'Legal & Sign';
  visible: boolean;
  label: string;
  order: number;
}

export interface InvoiceData {
  version: 2;
  documentMode?: DocumentMode;
  orderSheetSettings?: OrderSheetSettings;
  documentType?: import('../engine/document/documentTypes.ts').DocumentTypeId;
  title: string;
  number: string;
  po: string;
  reference: string;
  issueDate: string;
  dueDate: string;
  business: BusinessInfo;
  client: ClientInfo;
  items: LineItem[];
  settings: BillingSettings;
  signatures: AuthorizedSignature[];
  customFields: CustomField[];
  customSections: { id: string; title: string; body: string; visible: boolean }[];
  sections: Record<SectionId, SectionMeta>;
}

export interface TaxBreakdownEntry {
  rate: number;
  taxableScaled: string;
  amount: number;
  amountScaled: string;
}

export interface CalculatedLine {
  id: string;
  gross: number;
  discount: number;
  net: number;
  taxRate: number;
  tax: number;
  total: number;
}

export interface CalculationResult {
  currency: CurrencyCode;
  decimals: number;
  lines: CalculatedLine[];
  grossSubtotal: number;
  itemDiscountTotal: number;
  subtotal: number;
  invoiceDiscount: number;
  taxableSubtotal: number;
  taxes: TaxBreakdownEntry[];
  taxTotal: number;
  withholdingTaxAmount: number;
  shipping: number;
  feesTotal: number;
  depositAmount: number;
  grandTotal: number;
  fxConvertedTotal: number | null;
  amountPaid: number;
  outstandingBalance: number;
  signFactor: 1 | -1;
  computedBy: 'sync' | 'worker';
  durationMs: number;
}
