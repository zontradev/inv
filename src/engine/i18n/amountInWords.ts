import type { CurrencyCode } from '../../types/invoice.ts';
import type { LocaleCode } from './locales.ts';

const EN_ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
];
const EN_TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

const CURRENCY_WORDS: Partial<Record<CurrencyCode, { major: string; minor: string; bnMajor: string; bnMinor: string }>> = {
  USD: { major: 'Dollars', minor: 'Cents', bnMajor: 'মার্কিন ডলার', bnMinor: 'সেন্ট' },
  EUR: { major: 'Euros', minor: 'Cents', bnMajor: 'ইউরো', bnMinor: 'সেন্ট' },
  GBP: { major: 'Pounds', minor: 'Pence', bnMajor: 'পাউন্ড', bnMinor: 'পেন্স' },
  BDT: { major: 'Taka', minor: 'Paisa', bnMajor: 'টাকা', bnMinor: 'পয়সা' },
  INR: { major: 'Rupees', minor: 'Paise', bnMajor: 'রুপি', bnMinor: 'পয়সা' },
  JPY: { major: 'Yen', minor: 'Sen', bnMajor: 'ইয়েন', bnMinor: 'সেন' },
  CAD: { major: 'Canadian Dollars', minor: 'Cents', bnMajor: 'কানাডিয়ান ডলার', bnMinor: 'সেন্ট' },
  AUD: { major: 'Australian Dollars', minor: 'Cents', bnMajor: 'অস্ট্রেলিয়ান ডলার', bnMinor: 'সেন্ট' },
  AED: { major: 'Dirhams', minor: 'Fils', bnMajor: 'দিরহাম', bnMinor: 'ফিলস' },
  SAR: { major: 'Riyals', minor: 'Halalas', bnMajor: 'রিয়াল', bnMinor: 'হালালা' },
  KWD: { major: 'Dinars', minor: 'Fils', bnMajor: 'দিনার', bnMinor: 'ফিলস' },
};

const BN_NUMS = [
  'শূন্য', 'এক', 'দুই', 'তিন', 'চার', 'পাঁচ', 'ছয়', 'সাত', 'আট', 'নয়',
  'দশ', 'এগারো', 'বারো', 'তেরো', 'চৌদ্দ', 'পনেরো', 'ষোলো', 'সতেরো', 'আঠারো', 'উনিশ',
  'বিশ', 'একুশ', 'বাইশ', 'তেইশ', 'চব্বিশ', 'পঁচিশ', 'ছাব্বিশ', 'সাতাশ', 'আটাশ', 'উনত্রিশ',
  'ত্রিশ', 'একত্রিশ', 'বত্রিশ', 'তেত্রিশ', 'চৌত্রিশ', 'পঁয়ত্রিশ', 'ছত্রিশ', 'সাঁইত্রিশ', 'আটত্রিশ', 'উনচল্লিশ',
  'চল্লিশ', 'একচল্লিশ', 'বিয়াল্লিশ', 'তেতাল্লিশ', 'চুয়াল্লিশ', 'পঁয়তাল্লিশ', 'ছেচল্লিশ', 'সাতচল্লিশ', 'আটচল্লিশ', 'উনপঞ্চাশ',
  'পঞ্চাশ', 'একান্ন', 'বায়ান্ন', 'তিপ্পান্ন', 'চুয়ান্ন', 'পঞ্চান্ন', 'ছাপ্পান্ন', 'সাতান্ন', 'আটান্ন', 'উনষাট',
  'ষাট', 'একষট্টি', 'বাষট্টি', 'তেষট্টি', 'চৌষট্টি', 'পঁয়ষট্টি', 'ছেষট্টি', 'সাতষট্টি', 'আটষট্টি', 'উনসত্তর',
  'সত্তর', 'একাত্তর', 'বাহাত্তর', 'তিয়াত্তর', 'চুয়াত্তর', 'পঁচাত্তর', 'ছিয়াত্তর', 'সাতাত্তর', 'আটাত্তর', 'উনাশি',
  'আশি', 'একাশি', 'বিরাশি', 'তিরাশি', 'চুরাশি', 'পঁচাশি', 'ছিয়াশি', 'সাতাশি', 'আটাশি', 'উননব্বই',
  'নব্বই', 'একানব্বই', 'বিরানব্বই', 'তিরানব্বই', 'চুরানব্বই', 'পঁচানব্বই', 'ছিয়ানব্বই', 'সাতানব্বই', 'আটানব্বই', 'নিরানব্বই',
];

function enUnder1000(n: number): string {
  const parts: string[] = [];
  if (n >= 100) {
    parts.push(`${EN_ONES[Math.floor(n / 100)]!} Hundred`);
    n %= 100;
  }
  if (n >= 20) {
    parts.push(EN_TENS[Math.floor(n / 10)]!);
    n %= 10;
  }
  if (n > 0) parts.push(EN_ONES[n]!);
  return parts.join(' ');
}

function intToEnglishIntl(num: number): string {
  if (num === 0) return 'Zero';
  const scales: [number, string][] = [
    [1_000_000_000_000, 'Trillion'],
    [1_000_000_000, 'Billion'],
    [1_000_000, 'Million'],
    [1_000, 'Thousand'],
  ];
  const parts: string[] = [];
  let rem = Math.floor(num);
  for (const [val, label] of scales) {
    if (rem >= val) {
      parts.push(`${enUnder1000(Math.floor(rem / val))} ${label}`);
      rem %= val;
    }
  }
  if (rem > 0) parts.push(enUnder1000(rem));
  return parts.join(' ');
}

function intToEnglishLakhCrore(num: number): string {
  if (num === 0) return 'Zero';
  const parts: string[] = [];
  let rem = Math.floor(num);
  if (rem >= 10_000_000) {
    parts.push(`${intToEnglishLakhCrore(Math.floor(rem / 10_000_000))} Crore`);
    rem %= 10_000_000;
  }
  if (rem >= 100_000) {
    parts.push(`${enUnder1000(Math.floor(rem / 100_000))} Lakh`);
    rem %= 100_000;
  }
  if (rem >= 1_000) {
    parts.push(`${enUnder1000(Math.floor(rem / 1_000))} Thousand`);
    rem %= 1_000;
  }
  if (rem > 0) parts.push(enUnder1000(rem));
  return parts.join(' ');
}

function intToBangla(num: number): string {
  if (num === 0) return BN_NUMS[0]!;
  const parts: string[] = [];
  let rem = Math.floor(num);
  if (rem >= 10_000_000) {
    parts.push(`${intToBangla(Math.floor(rem / 10_000_000))} কোটি`);
    rem %= 10_000_000;
  }
  if (rem >= 100_000) {
    parts.push(`${BN_NUMS[Math.floor(rem / 100_000)]!} লক্ষ`);
    rem %= 100_000;
  }
  if (rem >= 1_000) {
    parts.push(`${BN_NUMS[Math.floor(rem / 1_000)]!} হাজার`);
    rem %= 1_000;
  }
  if (rem >= 100) {
    parts.push(`${BN_NUMS[Math.floor(rem / 100)]!} শত`);
    rem %= 100;
  }
  if (rem > 0) parts.push(BN_NUMS[rem]!);
  return parts.join(' ');
}

export function amountInWords(
  amount: number,
  currency: CurrencyCode,
  locale: LocaleCode = 'en',
  decimals = 2,
): string {
  if (!Number.isFinite(amount)) return '';
  const neg = amount < 0;
  const abs = Math.abs(amount);
  const scale = Math.pow(10, Math.max(0, Math.min(3, decimals)));
  const totalMinor = Math.round(abs * scale);
  const intPart = Math.floor(totalMinor / scale);
  const fracPart = totalMinor % scale;

  const meta = CURRENCY_WORDS[currency] ?? { major: currency, minor: 'Cents', bnMajor: currency, bnMinor: 'পয়সা' };

  if (locale === 'bn') {
    const intWords = intToBangla(intPart);
    const fracWords = fracPart > 0 && decimals === 2
      ? ` ${intToBangla(fracPart)} ${meta.bnMinor}`
      : fracPart > 0
        ? ` ও ${fracPart}`
        : '';
    return `${neg ? 'মাইনাস ' : ''}${intWords} ${meta.bnMajor}${fracWords} মাত্র`;
  }

  const useLakh = currency === 'BDT' || currency === 'INR';
  const intWords = useLakh ? intToEnglishLakhCrore(intPart) : intToEnglishIntl(intPart);
  const fracWords = fracPart > 0 && decimals === 2
    ? ` and ${enUnder1000(fracPart)} ${meta.minor}`
    : fracPart > 0
      ? ` and ${fracPart}/${scale}`
      : '';
  return `${neg ? 'Minus ' : ''}${intWords} ${meta.major}${fracWords} Only`;
}
