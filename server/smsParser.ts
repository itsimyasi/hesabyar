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

function detectKnownBank(sender: string, text: string): string | null {
  const combined = `${sender} ${text}`.toLowerCase();
  for (const bank of KNOWN_BANKS) {
    if (bank.keywords.some((k) => combined.includes(k))) {
      return bank.name;
    }
  }
  return null;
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

/**
 * Strip phone numbers (+989..., 09...), 16-digit card numbers, Sheba/IBAN,
 * dotted account IDs, dates/times, and tracking codes BEFORE scanning for amounts
 * so a phone number like +989123456789 is NEVER misread as ~99 Billion Toman!
 */
function sanitizeLineForAmountScan(line: string): string {
  return line
    // International & Iranian phone numbers (+989..., 00989..., 989..., 09..., +9821..., 021...)
    .replace(/(?:\+|00)?98[\s-]?9\d{9}\b/g, ' ')
    .replace(/(?:\+|00)98[\s-]?\d{8,10}\b/g, ' ')
    .replace(/\b09\d{9}\b/g, ' ')
    .replace(/\b0[1-8]\d{9}\b/g, ' ')
    // IBAN / Sheba
    .replace(/\bIR\d{18,26}\b/gi, ' ')
    // 16-digit card numbers (plain, dashed, spaced, or masked)
    .replace(/\b\d{4}[\s\-*]+\d{2,4}[\s\-*]+\d{2,4}[\s\-*]+\d{4}\b/g, ' ')
    .replace(/\b\d{16}\b/g, ' ')
    // Dotted account numbers (e.g. 100.200.12345678.1 or 10.12345678.1)
    .replace(/\b\d+(?:\.\d+){2,}\b/g, ' ')
    // Dates & timestamps (1405/10/10, 1405.10.10, 10/10_13:23, 23:30:12)
    .replace(/\b\d{2,4}[/.-]\d{1,2}[/.-]\d{1,2}\b/g, ' ')
    .replace(/\b\d{1,2}[/_-]\d{1,2}[_\s-]\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ')
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ')
    // Explicit tracking/reference/support phone labels
    .replace(/(?:شماره\s*پیگیری|کد\s*پیگیری|شماره\s*مرجع|شماره\s*تماس|پشتیبانی|تلفن|پیگیری|مرجع)\s*:?\s*[\d\-+]+/gi, ' ');
}

function looksLikePhoneNumber(digits: string): boolean {
  if (/^989\d{9}$/.test(digits)) return true; // 989xxxxxxxxx (12 digits)
  if (/^00989\d{9}$/.test(digits)) return true;
  if (/^09\d{9}$/.test(digits)) return true;
  if (/^98\d{10}$/.test(digits)) return true;
  return false;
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
  const knownBank = detectKnownBank(sender, text);
  const bankName = knownBank || sender.trim() || 'بانک';
  const matchedAccount = matchBankToAccount(accounts, bankName, sender, text);

  const rejected = (): ParsedBankSms => ({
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
  });

  const balanceLineRegex = /(?:مانده|موجودی|باقی\s*مانده|balance)/i;
  const currencyWordRegex = /(?:ریال|تومان|تومن|\bIRR\b|\bRIAL\b)/i;
  const incomeLineRegex = /(?:واریز|افزایش|بستانکار|دریافت|واریزی|انتقال\s*به\s*حساب\s*شما|نشست|اضافه\s*شد|وارد\s*حساب|credit)/i;
  const expenseLineRegex = /(?:برداشت|کسر|بدهکار|خرید|پرداخت|انتقال\s*وجه|کارمزد|پرید|کم\s*شد|خارج\s*شد|انتقال\s*پل|انتقال\s*پایا|انتقال\s*ساتنا|debit)/i;
  const anyTxVerbRegex = /(?:واریز|برداشت|بستانکار|بدهکار|خرید|پرداخت|انتقال\s*(?:وجه|پل|پایا|ساتنا|به\s*حساب)|کارمزد|پرید|نشست|مبلغ)/i;

  // Gate 1: Reject missed calls, telecom notices, OTP/login codes, ads
  const nonBankNoiseRegex =
    /(?:تماس\s*(?:از\s*دست\s*رفته|بی\s*پاسخ|ناموفق|ورودی)|missed\s*call|در\s*دسترس\s*(?:قرار\s*گرفت|است)|پیام\s*صوتی|بسته\s*اینترنت|شارژ\s*سیم|مشترک\s*گرامی|همراه\s*اول|ایرانسل|رایتل|رمز\s*(?:پویا|دوم|یکبار\s*مصرف|ورود)|کد\s*(?:تایید|ورود|فعالسازی|اعتبارسنجی)|محرمانه|\botp\b|verification\s*code)/i;
  const strongBankProof = balanceLineRegex.test(text) && anyTxVerbRegex.test(text);
  if (nonBankNoiseRegex.test(text) && !strongBankProof) {
    return rejected();
  }

  // Gate 2: Require real banking/financial evidence so personal SMSes from contacts are NEVER ingested!
  const hasCurrencyWord = currencyWordRegex.test(text);
  const hasBalanceWord = balanceLineRegex.test(text);
  const hasKnownBankAndTx = Boolean(knownBank) && (anyTxVerbRegex.test(text) || hasBalanceWord);
  if (!hasCurrencyWord && !hasBalanceWord && !hasKnownBankAndTx) {
    return rejected();
  }

  // If sender looks like a personal mobile number (+989... / 09...) and there is NO bank name AND NO balance word, reject!
  const senderDigits = toEnglishDigits(sender).replace(/[^\d]/g, '');
  if (looksLikePhoneNumber(senderDigits) && !knownBank && !hasBalanceWord) {
    return rejected();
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

  const accountOrMetaLineRegex =
    /^(?:(?:شماره\s*)?(?:حساب|کارت|شبا|پیگیری|مرجع|تلفن|کد\s*پیگیری|پشتیبانی)|\d+(?:[.\-/]\d+){2,}|IR\d{10,}|\d{4}[-*\s]\d{4}[-*\s])/i;

  // Tier 1: Amount explicitly paired with currency unit (e.g. "81,000,000 ریال" or "500,000 تومان")
  const currencyAmountRegex = /([+-]?\s*\d{1,3}(?:[,،]\d{3})+|[+-]?\s*\d{4,11})\s*(?:ریال|تومان|تومن|\bIRR\b|\bRIAL\b)/gi;
  // Tier 2: Signed comma-formatted or signed standalone amount (after phone numbers stripped!)
  const signedFormattedRegex = /(?<![.\d/:-])([+-]\s*\d{1,3}(?:[,،]\d{3})+|\d{1,3}(?:[,،]\d{3})+\s*[+-])(?![.\d/:-])/g;
  // Tier 3: Comma-formatted amount (e.g. 1,953,250 or 500,000)
  const commaFormattedRegex = /(?<![.\d/:-])([+-]?\s*\d{1,3}(?:[,،]\d{3})+)\s*([+-]?)(?![.\d/:-])/g;
  // Tier 4: Bare number ONLY on explicit tx-keyword lines
  const bareAmountRegex = /(?<![.\d/:-])([+-]?\s*\d{4,11})\s*([+-]?)(?![.\d/:-])/g;

  // Pass 1: Extract balance line(s)
  for (const line of lines) {
    if (balanceLineRegex.test(line)) {
      const afterBal = sanitizeLineForAmountScan(line.split(balanceLineRegex).slice(1).join(' ') || line);
      const matches = [
        ...afterBal.matchAll(currencyAmountRegex),
        ...afterBal.matchAll(commaFormattedRegex),
        ...afterBal.matchAll(bareAmountRegex),
      ];
      for (const m of matches) {
        const digitsOnly = m[1].replace(/[^\d]/g, '');
        if (looksLikePhoneNumber(digitsOnly)) continue;
        const val = parseFormattedNumber(digitsOnly);
        if (val >= 100) {
          reportedBalanceToman = toToman(val, afterBal, text);
          break;
        }
      }
    }
  }

  // Helper to scan candidate lines with a given regex
  const scanLinesForAmount = (regex: RegExp, requireTxKeywordOnLine = false): boolean => {
    for (const line of lines) {
      if (balanceLineRegex.test(line) && !incomeLineRegex.test(line) && !expenseLineRegex.test(line)) {
        continue;
      }
      if (accountOrMetaLineRegex.test(line) && !anyTxVerbRegex.test(line) && !currencyWordRegex.test(line)) {
        continue;
      }
      if (requireTxKeywordOnLine && !anyTxVerbRegex.test(line) && !/^[+-]\s*\d/.test(line)) {
        continue;
      }

      const beforeBalanceRaw = line.split(balanceLineRegex)[0];
      const beforeBalance = sanitizeLineForAmountScan(beforeBalanceRaw);
      const matches = [...beforeBalance.matchAll(regex)];

      for (const m of matches) {
        const fullMatch = m[0];
        const rawToken = m[1];
        const trailingSign = m[2] || '';
        const digitsOnly = rawToken.replace(/[^\d]/g, '');
        if (digitsOnly.length < 4 || digitsOnly.length > 11) continue;
        if (looksLikePhoneNumber(digitsOnly)) continue;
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
          txAmountToman = toToman(val, beforeBalanceRaw, text);
          return true;
        }
      }
    }
    return false;
  };

  // Scan in strict priority order: Currency-tagged -> Signed formatted -> Comma formatted -> Explicit-keyword bare
  if (!scanLinesForAmount(currencyAmountRegex)) {
    if (!scanLinesForAmount(signedFormattedRegex)) {
      if (!scanLinesForAmount(commaFormattedRegex)) {
        scanLinesForAmount(bareAmountRegex, true);
      }
    }
  }

  // Global direction check if still uncertain
  if (!detectedDirection) {
    if (incomeLineRegex.test(text) && !expenseLineRegex.test(text)) kind = 'income';
    else if (expenseLineRegex.test(text)) kind = 'expense';
  }

  if (txAmountToman <= 0) {
    return rejected();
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
    is_bank_transaction: true,
  };
}
