import type { Account, Category, TransactionKind, TransactionScope } from '../shared/types.js';
import { getTodayIso, toEnglishDigits } from '../shared/jalali.js';
import { listAccounts, listCategories } from './db.js';

export interface ParsedBankSms {
  bank_name: string;
  kind: TransactionKind;
  scope: TransactionScope;
  amount_toman: number;
  reported_balance_toman: number | null;
  account_id: number | null;
  category_id: number | null;
  title: string;
  date_iso: string;
  is_bank_transaction: boolean;
}

const KNOWN_BANKS: Array<{ name: string; keywords: string[] }> = [
  { name: 'بلوبانک', keywords: ['بلو', 'blubank', 'blu'] },
  { name: 'بانک رسالت', keywords: ['رسالت', 'resalat', 'rqbank'] },
  { name: 'بانک ملت', keywords: ['ملت', 'mellat', 'bankmellat'] },
  { name: 'بانک ملی', keywords: ['ملی', 'بام', 'melli', 'bmi'] },
  { name: 'بانک سامان', keywords: ['سامان', 'saman', 'sb24'] },
  { name: 'بانک پاسارگاد', keywords: ['پاسارگاد', 'ویپاد', 'pasargad', 'bpi'] },
  { name: 'بانک تجارت', keywords: ['تجارت', 'tejarat'] },
  { name: 'بانک سپه', keywords: ['سپه', 'sepah'] },
  { name: 'بانک کشاورزی', keywords: ['کشاورزی', 'keshavarzi', 'bki'] },
  { name: 'بانک صادرات', keywords: ['صادرات', 'saderat', 'bsi'] },
  { name: 'بانک پارسیان', keywords: ['پارسیان', 'parsian'] },
  { name: 'بانک آینده', keywords: ['آینده', 'ayandeh'] },
  { name: 'بانک شهر', keywords: ['شهر', 'shahr'] },
  { name: 'بانک رفاه', keywords: ['رفاه', 'refah'] },
  { name: 'بانک مهر ایران', keywords: ['مهر ایران', 'مهرایران', 'qmb'] },
  { name: 'بانک سینا', keywords: ['سینا', 'sina'] },
  { name: 'بانک اقتصاد نوین', keywords: ['اقتصاد نوین', 'enbank'] },
  { name: 'بانک گردشگری', keywords: ['گردشگری', 'tourism'] },
  { name: 'بانک کارآفرین', keywords: ['کارآفرین', 'karafarin'] },
  { name: 'بانک دی', keywords: ['بانک دی', 'daybank'] },
  { name: 'پست بانک', keywords: ['پست بانک', 'postbank'] },
];

function detectBankName(sender: string, text: string): string {
  const combined = `${sender} ${text}`.toLowerCase();
  for (const bank of KNOWN_BANKS) {
    if (bank.keywords.some((k) => combined.includes(k))) {
      return bank.name;
    }
  }
  return sender.trim() || 'بانک';
}

function matchBankToAccount(accounts: Account[], bankName: string, sender: string, text: string): Account | null {
  const combined = `${sender} ${text} ${bankName}`.toLowerCase();
  const irtAccounts = accounts.filter((a) => a.currency === 'IRT');
  const pool = irtAccounts.length > 0 ? irtAccounts : accounts;

  // 1. Check distinctive account name tokens (e.g. bank name or account label)
  const stopWords = new Set(['کارت', 'بانکی', 'حساب', 'بانک', 'ولت', 'من']);
  let best: { acc: Account; score: number } | null = null;

  for (const acc of pool) {
    const tokens = acc.name
      .toLowerCase()
      .split(/[\s\-()/]+/)
      .filter((w) => w.length >= 2 && !stopWords.has(w));
    const hits = tokens.filter((t) => combined.includes(t)).length;
    if (hits > 0 && (!best || hits > best.score)) {
      best = { acc, score: hits };
    }
  }
  if (best) return best.acc;

  // 2. Match via known bank aliases
  const bankObj = KNOWN_BANKS.find((b) => b.name === bankName);
  if (bankObj) {
    for (const acc of pool) {
      const accLower = acc.name.toLowerCase();
      if (bankObj.keywords.some((k) => accLower.includes(k))) {
        return acc;
      }
    }
  }

  return pool.find((a) => a.is_default === 1) || pool[0] || null;
}

function parseFormattedNumber(raw: string): number {
  const clean = toEnglishDigits(raw).replace(/[,،\s]/g, '');
  const n = Number(clean);
  return Number.isFinite(n) ? n : 0;
}

function isTomanContext(segment: string, fullText: string): boolean {
  if (/تومان|تومن/.test(segment)) return true;
  if (/ریال|rial|irr/i.test(segment)) return false;
  if (/تومان|تومن/.test(fullText) && !/ریال|rial|irr/i.test(fullText)) return true;
  // Standard Iranian bank SMS defaults to Rial
  return false;
}

function toToman(rawNumber: number, segment: string, fullText: string): number {
  if (rawNumber <= 0) return 0;
  return isTomanContext(segment, fullText) ? Math.round(rawNumber) : Math.round(rawNumber / 10);
}

export function suggestCategoryAndScopeFromNote(
  note: string,
  kind: TransactionKind,
  categories?: Category[],
): { scope: TransactionScope; category_id: number | null } {
  if (kind === 'transfer') return { scope: 'neutral', category_id: null };
  const cats = categories || listCategories();
  const lower = note.toLowerCase();

  const businessHints = [
    'محصول', 'خدمات', 'پورسانت', 'کمیسیون', 'تبلیغ', 'تبلیغات', 'بازاریابی', 'ادز',
    'سرور', 'هاست', 'دامنه', 'پروژه', 'مشتری', 'فروش', 'ابزار', 'api', 'کارمزد', 'کاری',
  ];
  const isBusiness =
    businessHints.some((k) => lower.includes(k)) ||
    (kind === 'income' && !lower.includes('شخصی') && !lower.includes('هدیه'));
  const scope: TransactionScope = isBusiness ? 'business' : 'personal';

  const candidates = cats.filter((c) => c.type === kind);
  const keywordMap: Array<[string[], string]> = [
    [['فروش', 'محصول', 'خدمات', 'سفارش'], 'فروش محصول'],
    [['پورسانت', 'کمیسیون'], 'پورسانت'],
    [['پروژه', 'فریلنس', 'طراحی'], 'پروژه'],
    [['سرور', 'هاست', 'vps'], 'سرور'],
    [['دامنه', 'ssl', 'domain'], 'دامنه'],
    [['تبلیغ', 'تبلیغات', 'بازاریابی', 'ادز'], 'تبلیغات'],
    [['api', 'ابزار', 'اشتراک'], 'ابزار'],
    [['همکار', 'طراح', 'ادیتور'], 'همکار'],
    [['کارمزد', 'فی'], 'کارمزد'],
    [['غذا', 'رستوران', 'ناهار', 'شام', 'فست فود', 'سوپرمارکت'], 'خورد'],
    [['کافه', 'قهوه', 'تنقلات', 'شیرینی'], 'کافه'],
    [['اسنپ', 'تپسی', 'تاکسی', 'بنزین', 'رفت'], 'رفت'],
    [['تفریح', 'سینما', 'سفر'], 'تفریح'],
    [['لباس', 'کفش', 'پوشاک', 'خرید'], 'پوشاک'],
    [['قبض', 'اینترنت', 'اجاره', 'خانه'], 'قبض'],
    [['دکتر', 'دارو', 'سلامت'], 'سلامت'],
  ];

  for (const [keys, hint] of keywordMap) {
    if (keys.some((k) => lower.includes(k))) {
      const found = candidates.find((c) => c.name.includes(hint));
      if (found) return { scope: found.scope, category_id: found.id };
    }
  }

  const fallback =
    candidates.find((c) => c.scope === scope && c.name.includes('سایر')) ||
    candidates.find((c) => c.scope === scope) ||
    candidates[0];
  return { scope, category_id: fallback?.id ?? null };
}

export function parseIranianBankSms(rawText: string, sender = ''): ParsedBankSms {
  const accounts = listAccounts();
  const text = toEnglishDigits(rawText).trim();
  const bankName = detectBankName(sender, text);
  const matchedAccount = matchBankToAccount(accounts, bankName, sender, text);

  // Immediately skip OTP / dynamic password / login code messages (unless they clearly contain deposit/withdrawal)
  const otpRegex = /(?:رمز\s*(?:پویا|دوم|یکبار\s*مصرف|ورود)|کد\s*(?:تایید|ورود|فعالسازی|اعتبارسنجی)|محرمانه|otp|verification\s*code)/i;
  const strongTxRegex = /(?:واریز|برداشت|مانده|موجودی|بستانکار|بدهکار|انتقال\s*وجه)/i;
  if (otpRegex.test(text) && !strongTxRegex.test(text)) {
    return {
      bank_name: bankName,
      kind: 'expense',
      scope: 'personal',
      amount_toman: 0,
      reported_balance_toman: null,
      account_id: matchedAccount?.id ?? null,
      category_id: null,
      title: '',
      date_iso: getTodayIso(),
      is_bank_transaction: false,
    };
  }

  // Split into lines so we never confuse "مانده/موجودی" with transaction amount
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let reportedBalanceToman: number | null = null;
  let txAmountToman = 0;
  let kind: TransactionKind = 'expense';
  let detectedDirection = false;

  const balanceLineRegex = /(?:مانده|موجودی|باقی\s*مانده|balance)/i;
  const incomeLineRegex = /(?:واریز|افزایش|بستانکار|دریافت|واریزی|انتقال\s*به\s*حساب\s*شما|نشست|اضافه\s*شد|وارد\s*حساب|credit)/i;
  const expenseLineRegex = /(?:برداشت|کسر|بدهکار|خرید|پرداخت|انتقال\s*وجه|کارمزد|پرید|کم\s*شد|خارج\s*شد|انتقال\s*پل|انتقال\s*پایا|انتقال\s*ساتنا|debit)/i;
  const accountOrMetaLineRegex =
    /^(?:(?:شماره\s*)?(?:حساب|کارت|شبا|پیگیری|مرجع|تلفن|کد\s*پیگیری)|\d+(?:[.\-/]\d+){2,}|IR\d{10,}|\d{4}[-*\s]\d{4}[-*\s])/i;

  // Match signed or formatted numbers, avoiding numbers embedded inside dotted account IDs (e.g. 100.200.12345678.1)
  const signedOrFormattedRegex = /(?<![.\d/:-])([+-]\s*\d{1,3}(?:[,،]\d{3})+|[+-]\s*\d{4,}|\d{1,3}(?:[,،]\d{3})+\s*[+-]?)(?![.\d/:-])/g;
  const bareNumberRegex = /(?<![.\d/:-])([+-]?\s*\d{4,})\s*([+-]?)(?![.\d/:-])/g;

  // Pass 1: Extract balance line(s)
  for (const line of lines) {
    if (balanceLineRegex.test(line)) {
      const afterBal = line.split(balanceLineRegex).slice(1).join(' ') || line;
      const matches = [...afterBal.matchAll(signedOrFormattedRegex), ...afterBal.matchAll(bareNumberRegex)];
      for (const m of matches) {
        const val = parseFormattedNumber(m[1].replace(/[+-]/g, ''));
        if (val >= 100) {
          reportedBalanceToman = toToman(val, afterBal, text);
          break;
        }
      }
    }
  }

  // Helper to scan candidate lines with a given regex (preferring signed/comma-formatted amounts first)
  const scanLinesForAmount = (regex: RegExp): boolean => {
    for (const line of lines) {
      if (balanceLineRegex.test(line) && !incomeLineRegex.test(line) && !expenseLineRegex.test(line)) {
        continue;
      }
      if (accountOrMetaLineRegex.test(line) && !/(?:مبلغ|واریز|برداشت|انتقال|خرید)/.test(line)) {
        continue;
      }

      const beforeBalance = line.split(balanceLineRegex)[0];
      const matches = [...beforeBalance.matchAll(regex)];

      for (const m of matches) {
        const fullMatch = m[0];
        const rawToken = m[1];
        const trailingSign = m[2] || '';
        const digitsOnly = rawToken.replace(/[^\d]/g, '');
        if (digitsOnly.length < 4 || digitsOnly.length > 13) continue;
        if (/^140\d$/.test(digitsOnly) || /^202\d$/.test(digitsOnly)) continue;

        if (incomeLineRegex.test(line)) {
          kind = 'income';
          detectedDirection = true;
        } else if (expenseLineRegex.test(line)) {
          kind = 'expense';
          detectedDirection = true;
        }

        if (!detectedDirection) {
          if (fullMatch.includes('+') || trailingSign === '+') {
            kind = 'income';
            detectedDirection = true;
          } else if (fullMatch.includes('-') || trailingSign === '-') {
            kind = 'expense';
            detectedDirection = true;
          }
        }

        const val = parseFormattedNumber(digitsOnly);
        if (val >= 1000) {
          txAmountToman = toToman(val, beforeBalance, text);
          return true;
        }
      }
    }
    return false;
  };

  // Pass 2a: Prefer explicitly signed (+/-) or comma-formatted amounts (e.g. +1,953,250 or 500,000)
  if (!scanLinesForAmount(signedOrFormattedRegex)) {
    // Pass 2b: Fall back to bare 4+ digit amounts on non-account lines
    scanLinesForAmount(bareNumberRegex);
  }

  // Global direction check if still uncertain
  if (!detectedDirection) {
    if (incomeLineRegex.test(text) && !expenseLineRegex.test(text)) kind = 'income';
    else if (expenseLineRegex.test(text)) kind = 'expense';
  }

  const defaultTitle =
    kind === 'income'
      ? `واریز به ${matchedAccount?.name || bankName}`
      : `برداشت از ${matchedAccount?.name || bankName}`;

  return {
    bank_name: bankName,
    kind,
    scope: kind === 'income' ? 'business' : 'personal',
    amount_toman: txAmountToman,
    reported_balance_toman: reportedBalanceToman,
    account_id: matchedAccount?.id ?? null,
    category_id: null,
    title: defaultTitle,
    date_iso: getTodayIso(),
    is_bank_transaction: txAmountToman > 0,
  };
}
