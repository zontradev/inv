import type { SectionId } from '../../types/invoice.ts';

export type DocumentTypeId =
  | 'invoice'
  | 'tax-invoice'
  | 'proforma-invoice'
  | 'quotation'
  | 'estimate'
  | 'receipt'
  | 'credit-note'
  | 'debit-note'
  | 'purchase-order'
  | 'sales-order'
  | 'delivery-note'
  | 'commercial-invoice'
  | 'export-invoice'
  | 'import-invoice'
  | 'progress-invoice'
  | 'milestone-invoice'
  | 'recurring-invoice'
  | 'account-statement'
  | 'payment-receipt';

export type DocumentCalcMode = 'standard' | 'credit' | 'debit' | 'quote' | 'delivery' | 'receipt';

export interface DocumentTypeSpec {
  id: DocumentTypeId;
  label: string;
  defaultTitle: string;
  numberPrefix: string;
  numberLabel: string;
  partyLabel: string;
  shippingLabel: string;
  totalLabel: string;
  calcMode: DocumentCalcMode;
  requiresTaxId: boolean;
  requiresPaymentInfo: boolean;
  requiresShipping: boolean;
  requiresDueDate: boolean;
  requiresBankSwift: boolean;
  showPrices: boolean;
  visibleSections: SectionId[];
  hiddenSections: SectionId[];
  description: string;
}

export const DOCUMENT_TYPES: DocumentTypeSpec[] = [
  {
    id: 'invoice', label: 'Invoice', defaultTitle: 'INVOICE', numberPrefix: 'INV',
    numberLabel: 'Invoice No.', partyLabel: 'Bill To', shippingLabel: 'Ship To', totalLabel: 'Grand Total',
    calcMode: 'standard', requiresTaxId: false, requiresPaymentInfo: true, requiresShipping: false, requiresDueDate: true, requiresBankSwift: false, showPrices: true,
    visibleSections: ['logo', 'company-info', 'customer-info', 'billing-address', 'invoice-number', 'issue-date', 'due-date', 'payment-terms', 'items-table', 'subtotal', 'discounts', 'tax-vat', 'grand-total', 'bank-details', 'notes', 'signature', 'footer-info'],
    hiddenSections: ['shipping-address', 'swift-bic', 'iban'],
    description: 'Standard business invoice for goods or services.',
  },
  {
    id: 'tax-invoice', label: 'Tax Invoice', defaultTitle: 'TAX INVOICE', numberPrefix: 'TINV',
    numberLabel: 'Tax Invoice No.', partyLabel: 'Bill To', shippingLabel: 'Ship To', totalLabel: 'Total Incl. Tax',
    calcMode: 'standard', requiresTaxId: true, requiresPaymentInfo: true, requiresShipping: false, requiresDueDate: true, requiresBankSwift: false, showPrices: true,
    visibleSections: ['logo', 'company-info', 'customer-info', 'billing-address', 'invoice-number', 'issue-date', 'due-date', 'items-table', 'subtotal', 'discounts', 'tax-vat', 'grand-total', 'bank-details', 'notes', 'terms-conditions', 'signature', 'footer-info'],
    hiddenSections: [],
    description: 'VAT/GST compliant tax invoice requiring seller tax registration.',
  },
  {
    id: 'proforma-invoice', label: 'Proforma Invoice', defaultTitle: 'PROFORMA INVOICE', numberPrefix: 'PI',
    numberLabel: 'Proforma No.', partyLabel: 'Buyer', shippingLabel: 'Destination', totalLabel: 'Estimated Total',
    calcMode: 'quote', requiresTaxId: false, requiresPaymentInfo: true, requiresShipping: false, requiresDueDate: false, requiresBankSwift: true, showPrices: true,
    visibleSections: ['logo', 'company-info', 'customer-info', 'invoice-number', 'issue-date', 'payment-terms', 'items-table', 'subtotal', 'discounts', 'tax-vat', 'shipping-charges', 'grand-total', 'bank-details', 'swift-bic', 'iban', 'notes', 'signature', 'footer-info'],
    hiddenSections: ['amount-paid', 'outstanding-balance'],
    description: 'Preliminary invoice issued before shipment or final confirmation.',
  },
  {
    id: 'quotation', label: 'Quotation', defaultTitle: 'QUOTATION', numberPrefix: 'QT',
    numberLabel: 'Quote No.', partyLabel: 'Prepared For', shippingLabel: 'Delivery Site', totalLabel: 'Quoted Total',
    calcMode: 'quote', requiresTaxId: false, requiresPaymentInfo: false, requiresShipping: false, requiresDueDate: true, requiresBankSwift: false, showPrices: true,
    visibleSections: ['logo', 'company-info', 'customer-info', 'invoice-number', 'issue-date', 'due-date', 'items-table', 'subtotal', 'discounts', 'tax-vat', 'grand-total', 'notes', 'terms-conditions', 'signature', 'footer-info'],
    hiddenSections: ['bank-details', 'swift-bic', 'iban', 'amount-paid', 'outstanding-balance'],
    description: 'Formal price quotation valid until expiration date.',
  },
  {
    id: 'estimate', label: 'Estimate', defaultTitle: 'ESTIMATE', numberPrefix: 'EST',
    numberLabel: 'Estimate No.', partyLabel: 'Client', shippingLabel: 'Project Location', totalLabel: 'Estimated Total',
    calcMode: 'quote', requiresTaxId: false, requiresPaymentInfo: false, requiresShipping: false, requiresDueDate: false, requiresBankSwift: false, showPrices: true,
    visibleSections: ['logo', 'company-info', 'customer-info', 'invoice-number', 'issue-date', 'items-table', 'subtotal', 'discounts', 'tax-vat', 'grand-total', 'notes', 'footer-info'],
    hiddenSections: ['bank-details', 'swift-bic', 'iban', 'amount-paid', 'outstanding-balance', 'company-stamp'],
    description: 'Non-binding cost estimate for scope planning.',
  },
  {
    id: 'receipt', label: 'Receipt', defaultTitle: 'RECEIPT', numberPrefix: 'RCP',
    numberLabel: 'Receipt No.', partyLabel: 'Received From', shippingLabel: 'Store / Branch', totalLabel: 'Total Paid',
    calcMode: 'receipt', requiresTaxId: false, requiresPaymentInfo: false, requiresShipping: false, requiresDueDate: false, requiresBankSwift: false, showPrices: true,
    visibleSections: ['logo', 'company-info', 'customer-info', 'invoice-number', 'issue-date', 'items-table', 'subtotal', 'tax-vat', 'grand-total', 'amount-paid', 'notes', 'qr-code', 'footer-info'],
    hiddenSections: ['due-date', 'shipping-address', 'swift-bic', 'iban'],
    description: 'Proof of completed point-of-sale or direct purchase.',
  },
  {
    id: 'credit-note', label: 'Credit Note', defaultTitle: 'CREDIT NOTE', numberPrefix: 'CN',
    numberLabel: 'Credit Note No.', partyLabel: 'Credited To', shippingLabel: 'Ship To', totalLabel: 'Credit Total',
    calcMode: 'credit', requiresTaxId: true, requiresPaymentInfo: false, requiresShipping: false, requiresDueDate: false, requiresBankSwift: false, showPrices: true,
    visibleSections: ['logo', 'company-info', 'customer-info', 'invoice-number', 'issue-date', 'items-table', 'subtotal', 'tax-vat', 'grand-total', 'notes', 'signature', 'footer-info'],
    hiddenSections: ['shipping-address', 'amount-paid', 'outstanding-balance'],
    description: 'Negative adjustment document for returns, rebates, or billing corrections.',
  },
  {
    id: 'debit-note', label: 'Debit Note', defaultTitle: 'DEBIT NOTE', numberPrefix: 'DN',
    numberLabel: 'Debit Note No.', partyLabel: 'Debited To', shippingLabel: 'Ship To', totalLabel: 'Debit Total',
    calcMode: 'debit', requiresTaxId: true, requiresPaymentInfo: true, requiresShipping: false, requiresDueDate: true, requiresBankSwift: false, showPrices: true,
    visibleSections: ['logo', 'company-info', 'customer-info', 'invoice-number', 'issue-date', 'due-date', 'items-table', 'subtotal', 'tax-vat', 'grand-total', 'bank-details', 'notes', 'signature', 'footer-info'],
    hiddenSections: [],
    description: 'Additional charge notice amending a prior invoice upward.',
  },
  {
    id: 'purchase-order', label: 'Purchase Order', defaultTitle: 'PURCHASE ORDER', numberPrefix: 'PO',
    numberLabel: 'PO Number', partyLabel: 'Vendor / Supplier', shippingLabel: 'Deliver To', totalLabel: 'Order Total',
    calcMode: 'quote', requiresTaxId: false, requiresPaymentInfo: false, requiresShipping: true, requiresDueDate: true, requiresBankSwift: false, showPrices: true,
    visibleSections: ['logo', 'company-info', 'customer-info', 'shipping-address', 'invoice-number', 'issue-date', 'due-date', 'payment-terms', 'items-table', 'subtotal', 'discounts', 'tax-vat', 'shipping-charges', 'grand-total', 'terms-conditions', 'signature', 'company-stamp', 'footer-info'],
    hiddenSections: ['bank-details', 'swift-bic', 'iban', 'amount-paid'],
    description: 'Buyer-issued order authorizing supplier goods or services.',
  },
  {
    id: 'sales-order', label: 'Sales Order', defaultTitle: 'SALES ORDER', numberPrefix: 'SO',
    numberLabel: 'Order No.', partyLabel: 'Customer', shippingLabel: 'Ship To', totalLabel: 'Order Total',
    calcMode: 'quote', requiresTaxId: false, requiresPaymentInfo: false, requiresShipping: true, requiresDueDate: true, requiresBankSwift: false, showPrices: true,
    visibleSections: ['logo', 'company-info', 'customer-info', 'shipping-address', 'invoice-number', 'issue-date', 'due-date', 'items-table', 'subtotal', 'discounts', 'tax-vat', 'shipping-charges', 'grand-total', 'notes', 'signature', 'footer-info'],
    hiddenSections: ['swift-bic', 'iban'],
    description: 'Seller confirmation of an accepted customer purchase order.',
  },
  {
    id: 'delivery-note', label: 'Delivery Note', defaultTitle: 'DELIVERY NOTE', numberPrefix: 'DNL',
    numberLabel: 'Dispatch No.', partyLabel: 'Recipient', shippingLabel: 'Delivery Address', totalLabel: 'Items Dispatched',
    calcMode: 'delivery', requiresTaxId: false, requiresPaymentInfo: false, requiresShipping: true, requiresDueDate: false, requiresBankSwift: false, showPrices: false,
    visibleSections: ['logo', 'company-info', 'customer-info', 'shipping-address', 'invoice-number', 'issue-date', 'items-table', 'notes', 'signature', 'company-stamp', 'footer-info'],
    hiddenSections: ['subtotal', 'discounts', 'tax-vat', 'shipping-charges', 'grand-total', 'amount-paid', 'outstanding-balance', 'bank-details', 'swift-bic', 'iban'],
    description: 'Packing and dispatch slip listing quantities without pricing.',
  },
  {
    id: 'commercial-invoice', label: 'Commercial Invoice', defaultTitle: 'COMMERCIAL INVOICE', numberPrefix: 'CI',
    numberLabel: 'Commercial Inv. No.', partyLabel: 'Consignee / Buyer', shippingLabel: 'Port / Final Destination', totalLabel: 'Invoice Value',
    calcMode: 'standard', requiresTaxId: true, requiresPaymentInfo: true, requiresShipping: true, requiresDueDate: true, requiresBankSwift: true, showPrices: true,
    visibleSections: ['logo', 'company-info', 'customer-info', 'billing-address', 'shipping-address', 'invoice-number', 'issue-date', 'due-date', 'payment-terms', 'items-table', 'subtotal', 'discounts', 'tax-vat', 'shipping-charges', 'grand-total', 'bank-details', 'swift-bic', 'iban', 'payment-instructions', 'terms-conditions', 'signature', 'company-stamp', 'footer-info'],
    hiddenSections: [],
    description: 'International customs and cross-border trade invoice with Incoterms.',
  },
  {
    id: 'export-invoice', label: 'Export Invoice', defaultTitle: 'EXPORT INVOICE', numberPrefix: 'EXP',
    numberLabel: 'Export Ref.', partyLabel: 'Foreign Buyer', shippingLabel: 'Consignee & Port', totalLabel: 'Total Export Value',
    calcMode: 'standard', requiresTaxId: true, requiresPaymentInfo: true, requiresShipping: true, requiresDueDate: true, requiresBankSwift: true, showPrices: true,
    visibleSections: ['logo', 'company-info', 'customer-info', 'shipping-address', 'invoice-number', 'issue-date', 'due-date', 'payment-terms', 'items-table', 'subtotal', 'shipping-charges', 'grand-total', 'bank-details', 'swift-bic', 'iban', 'payment-instructions', 'signature', 'company-stamp', 'footer-info'],
    hiddenSections: [],
    description: 'Zero-rated cross-border export invoice with wire remittance instructions.',
  },
  {
    id: 'import-invoice', label: 'Import Invoice', defaultTitle: 'IMPORT INVOICE', numberPrefix: 'IMP',
    numberLabel: 'Import Ref.', partyLabel: 'Importer / Buyer', shippingLabel: 'Port of Entry', totalLabel: 'Landed Total',
    calcMode: 'standard', requiresTaxId: true, requiresPaymentInfo: true, requiresShipping: true, requiresDueDate: true, requiresBankSwift: true, showPrices: true,
    visibleSections: ['logo', 'company-info', 'customer-info', 'shipping-address', 'invoice-number', 'issue-date', 'due-date', 'items-table', 'subtotal', 'tax-vat', 'shipping-charges', 'grand-total', 'bank-details', 'swift-bic', 'iban', 'signature', 'footer-info'],
    hiddenSections: [],
    description: 'Inbound trade invoice tracking freight, duties, and bank routing.',
  },
  {
    id: 'progress-invoice', label: 'Progress Invoice', defaultTitle: 'PROGRESS INVOICE', numberPrefix: 'PRG',
    numberLabel: 'Progress Bill No.', partyLabel: 'Project Owner', shippingLabel: 'Project Site', totalLabel: 'Amount Due This Claim',
    calcMode: 'standard', requiresTaxId: true, requiresPaymentInfo: true, requiresShipping: true, requiresDueDate: true, requiresBankSwift: false, showPrices: true,
    visibleSections: ['logo', 'company-info', 'customer-info', 'shipping-address', 'invoice-number', 'issue-date', 'due-date', 'payment-terms', 'items-table', 'subtotal', 'discounts', 'tax-vat', 'grand-total', 'amount-paid', 'outstanding-balance', 'bank-details', 'notes', 'signature', 'company-stamp', 'footer-info'],
    hiddenSections: [],
    description: 'Percentage-of-completion billing for construction and engineering contracts.',
  },
  {
    id: 'milestone-invoice', label: 'Milestone Invoice', defaultTitle: 'MILESTONE INVOICE', numberPrefix: 'MLS',
    numberLabel: 'Milestone Bill No.', partyLabel: 'Client', shippingLabel: 'Project', totalLabel: 'Milestone Balance Due',
    calcMode: 'standard', requiresTaxId: false, requiresPaymentInfo: true, requiresShipping: false, requiresDueDate: true, requiresBankSwift: false, showPrices: true,
    visibleSections: ['logo', 'company-info', 'customer-info', 'invoice-number', 'issue-date', 'due-date', 'payment-terms', 'items-table', 'subtotal', 'discounts', 'tax-vat', 'grand-total', 'amount-paid', 'outstanding-balance', 'bank-details', 'notes', 'signature', 'footer-info'],
    hiddenSections: ['shipping-address'],
    description: 'Staged deliverable payment request tracking deposits and remaining balance.',
  },
  {
    id: 'recurring-invoice', label: 'Recurring Invoice', defaultTitle: 'RECURRING INVOICE', numberPrefix: 'REC',
    numberLabel: 'Cycle Invoice No.', partyLabel: 'Subscriber', shippingLabel: 'Service Address', totalLabel: 'Cycle Total',
    calcMode: 'standard', requiresTaxId: false, requiresPaymentInfo: true, requiresShipping: false, requiresDueDate: true, requiresBankSwift: false, showPrices: true,
    visibleSections: ['logo', 'company-info', 'customer-info', 'invoice-number', 'issue-date', 'due-date', 'payment-terms', 'items-table', 'subtotal', 'discounts', 'tax-vat', 'grand-total', 'bank-details', 'qr-code', 'notes', 'footer-info'],
    hiddenSections: ['shipping-address', 'company-stamp'],
    description: 'Subscription, retainer, or scheduled monthly/quarterly billing.',
  },
  {
    id: 'account-statement', label: 'Account Statement', defaultTitle: 'ACCOUNT STATEMENT', numberPrefix: 'STM',
    numberLabel: 'Statement No.', partyLabel: 'Account Holder', shippingLabel: 'Branch / Unit', totalLabel: 'Closing Balance',
    calcMode: 'standard', requiresTaxId: false, requiresPaymentInfo: true, requiresShipping: false, requiresDueDate: false, requiresBankSwift: false, showPrices: true,
    visibleSections: ['logo', 'company-info', 'customer-info', 'invoice-number', 'issue-date', 'items-table', 'subtotal', 'grand-total', 'amount-paid', 'outstanding-balance', 'bank-details', 'notes', 'footer-info'],
    hiddenSections: ['shipping-address', 'company-stamp'],
    description: 'Periodic ledger summarizing open invoices, credits, and payments.',
  },
  {
    id: 'payment-receipt', label: 'Payment Receipt', defaultTitle: 'PAYMENT RECEIPT', numberPrefix: 'PAY',
    numberLabel: 'Receipt No.', partyLabel: 'Received From', shippingLabel: 'Reference', totalLabel: 'Amount Received',
    calcMode: 'receipt', requiresTaxId: false, requiresPaymentInfo: false, requiresShipping: false, requiresDueDate: false, requiresBankSwift: false, showPrices: true,
    visibleSections: ['logo', 'company-info', 'customer-info', 'invoice-number', 'issue-date', 'items-table', 'subtotal', 'grand-total', 'amount-paid', 'outstanding-balance', 'notes', 'signature', 'company-stamp', 'qr-code', 'footer-info'],
    hiddenSections: ['due-date', 'shipping-address'],
    description: 'Formal acknowledgment confirming full or partial invoice settlement.',
  },
];

export function getDocumentType(id: DocumentTypeId | undefined): DocumentTypeSpec {
  return DOCUMENT_TYPES.find(d => d.id === id) ?? DOCUMENT_TYPES[0]!;
}
