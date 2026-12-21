export type LocaleCode = 'en' | 'bn';

export interface LocaleLabels {
  billTo: string;
  shipTo: string;
  invoiceNo: string;
  poNumber: string;
  reference: string;
  issueDate: string;
  dueDate: string;
  terms: string;
  subtotal: string;
  discount: string;
  tax: string;
  withholdingTax: string;
  shipping: string;
  deposit: string;
  grandTotal: string;
  creditTotal: string;
  amountPaid: string;
  balanceDue: string;
  amountInWords: string;
  bankDetails: string;
  bank: string;
  accountName: string;
  accountNo: string;
  routing: string;
  swift: string;
  iban: string;
  notes: string;
  termsConditions: string;
  pageOf: (p: number, total: number) => string;
  scanToPay: string;
  authorizedSignatory: string;
  incoterms: string;
  taxId: string;
  regNo: string;
}

export interface LocaleSpec {
  code: LocaleCode;
  name: string;
  dir: 'ltr' | 'rtl';
  intlLocale: string;
  fontStack: string;
  useLocalizedDigits: boolean;
  labels: LocaleLabels;
}

export const BANGLA_FONT_STACK = '"Noto Sans Bengali", "Hind Siliguri", "Nirmala UI", "Vrinda", "Segoe UI", sans-serif';

export const LOCALES: Record<LocaleCode, LocaleSpec> = {
  en: {
    code: 'en',
    name: 'English',
    dir: 'ltr',
    intlLocale: 'en-US',
    fontStack: '"Segoe UI", "Inter", system-ui, sans-serif',
    useLocalizedDigits: false,
    labels: {
      billTo: 'Bill To',
      shipTo: 'Ship To',
      invoiceNo: 'Invoice No.',
      poNumber: 'PO Number',
      reference: 'Reference',
      issueDate: 'Issue Date',
      dueDate: 'Due Date',
      terms: 'Terms',
      subtotal: 'Subtotal',
      discount: 'Discount',
      tax: 'VAT / Tax',
      withholdingTax: 'Withholding Tax',
      shipping: 'Shipping',
      deposit: 'Deposit / Retainer',
      grandTotal: 'Grand Total',
      creditTotal: 'Credit Total',
      amountPaid: 'Amount Paid',
      balanceDue: 'Balance Due',
      amountInWords: 'Amount in Words',
      bankDetails: 'Bank & Payment Details',
      bank: 'Bank',
      accountName: 'Account Name',
      accountNo: 'Account No.',
      routing: 'Routing / Sort',
      swift: 'SWIFT / BIC',
      iban: 'IBAN',
      notes: 'Notes',
      termsConditions: 'Terms & Conditions',
      pageOf: (p, total) => `Page ${p} of ${total}`,
      scanToPay: 'Scan to Pay',
      authorizedSignatory: 'Authorized Signatory',
      incoterms: 'Incoterms',
      taxId: 'Tax ID',
      regNo: 'Reg',
    },
  },
  bn: {
    code: 'bn',
    name: 'বাংলা (Bangla)',
    dir: 'ltr',
    intlLocale: 'bn-BD',
    fontStack: BANGLA_FONT_STACK,
    useLocalizedDigits: true,
    labels: {
      billTo: 'বিল প্রাপক',
      shipTo: 'ডেলিভারি ঠিকানা',
      invoiceNo: 'চালান নং',
      poNumber: 'পিও নম্বর',
      reference: 'রেফারেন্স',
      issueDate: 'তারিখ',
      dueDate: 'পরিশোধের তারিখ',
      terms: 'শর্তাবলী',
      subtotal: 'উপমোট',
      discount: 'ছাড়',
      tax: 'ভ্যাট / কর',
      withholdingTax: 'উৎসে কর কর্তন',
      shipping: 'ডেলিভারি চার্জ',
      deposit: 'অগ্রিম / জামানত',
      grandTotal: 'সর্বমোট',
      creditTotal: 'মোট ক্রেডিট',
      amountPaid: 'পরিশোধিত',
      balanceDue: 'বকেয়া',
      amountInWords: 'কথায়',
      bankDetails: 'ব্যাংক ও পেমেন্ট তথ্য',
      bank: 'ব্যাংক',
      accountName: 'হিসাবের নাম',
      accountNo: 'হিসাব নং',
      routing: 'রাউটিং নং',
      swift: 'SWIFT / BIC',
      iban: 'IBAN',
      notes: 'মন্তব্য',
      termsConditions: 'নিয়ম ও শর্তাবলী',
      pageOf: (p, total) => `পৃষ্ঠা ${toBanglaDigits(p)} / ${toBanglaDigits(total)}`,
      scanToPay: 'স্ক্যান করে পরিশোধ',
      authorizedSignatory: 'অনুমোদিত স্বাক্ষর',
      incoterms: 'ইনকোটার্মস',
      taxId: 'টিআইএন / ভ্যাট',
      regNo: 'নিবন্ধন',
    },
  },
};

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBanglaDigits(input: string | number): string {
  return String(input).replace(/\d/g, d => BN_DIGITS[Number(d)] ?? d);
}

export function localizeDigits(input: string | number, locale: LocaleCode): string {
  return locale === 'bn' ? toBanglaDigits(input) : String(input);
}

export function getLocale(code: LocaleCode | undefined): LocaleSpec {
  return code && code in LOCALES ? LOCALES[code] : LOCALES.en;
}

export function localizeDate(isoDate: string, locale: LocaleCode): string {
  if (!isoDate) return '';
  if (locale === 'bn') return toBanglaDigits(isoDate);
  return isoDate;
}
