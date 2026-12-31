import { GoogleGenAI } from '@google/genai';
import type {
  Account,
  AIReport,
  Category,
  Currency,
  ParsedTransactionDraft,
  TransactionKind,
  TransactionScope,
} from '../shared/types.js';
import {
  getCurrencyRates,
  getDashboardSummary,
  getEffectiveGeminiKey,
  getSetting,
  listAccounts,
  listCategories,
  listDebts,
  listTransactions,
  saveAIReport,
} from './db.js';
import {
  formatCurrency,
  formatToman,
  getTodayIso,
  getTodayJalali,
  toEnglishDigits,
} from '../shared/jalali.js';

export const ALLOWED_GEMINI_MODELS = [
  { id: 'gemini-helium', label: 'Gemini Helium (سریع و هوشمند — پیشنهادی)' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (تحلیل عمیق‌تر و دقیق‌تر)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (بسیار سریع و اقتصادی)' },
] as const;

export function getActiveGeminiModel(): string {
  const configured = getSetting('gemini_model').trim();
  const validIds: string[] = ALLOWED_GEMINI_MODELS.map((m) => m.id);
  if (configured && validIds.includes(configured)) return configured;
  return 'gemini-helium';
}

// Fast 500 RPD free-tier model for daily transaction parsing (Web + Telegram)
export function getParserGeminiModel(): string {
  const active = getActiveGeminiModel();
  if (active === 'gemini-4-neon') return active;
  return 'gemini-3.5-flash-lite';
}

function createClient(apiKeyOverride?: string): GoogleGenAI {
  const apiKey = (apiKeyOverride || getEffectiveGeminiKey()).trim();
  if (!apiKey) {
    throw new Error('کلید API جمنای تنظیم نشده است. لطفاً از بخش تنظیمات وارد کنید.');
  }
  return new GoogleGenAI({ apiKey });
}

export async function testGeminiConnection(
  apiKeyOverride?: string,
  modelOverride?: string,
): Promise<{ ok: boolean; model: string; reply?: string; error?: string }> {
  const model = modelOverride || getActiveGeminiModel();
  try {
    const ai = createClient(apiKeyOverride);
    const interaction = await ai.interactions.create({
      model,
      input: 'فقط کلمه «متصل شد» را بنویس.',
      store: false,
    });
    return {
      ok: true,
      model,
      reply: (interaction.output_text || 'متصل شد').trim(),
    };
  } catch (err) {
    return {
      ok: false,
      model,
      error: err instanceof Error ? err.message : 'خطا در اتصال به Gemini API',
    };
  }
}

// ---------- LOCAL SMART FALLBACK PARSER ----------

const INCOME_KEYWORDS = [
  'فروش',
  'واریز',
  'درآمد',
  'اومد',
  'آمد',
  'گرفتم',
  'دریافت',
  'حقوق',
  'سود',
  'پروژه',
  'همکاری',
  'افیلیت',
  'مشتری',
  'شارژ حساب',
  'ورودی',
];

const EXPENSE_KEYWORDS = [
  'خرید',
  'خریدم',
  'خرج',
  'پرداخت',
  'برداشت',
  'زدم',
  'دادم',
  'هزینه',
  'تمدید',
  'قبض',
  'اجاره',
  'غذا',
  'ناهار',
  'شام',
  'صبحانه',
  'کافه',
  'اسنپ',
  'تاکسی',
  'بنزین',
  'سرور',
  'هاست',
  'دامنه',
  'تبلیغ',
  'تبلیغات',
  'بازاریابی',
  'اشتراک',
  'کارمزد',
];

const TRANSFER_KEYWORDS = [
  'تبدیل',
  'فروختم ریختم',
  'انتقال',
  'کارت به کارت',
  'چنج',
  'تبدیل به تومان',
  'جابه جا',
  'جابه‌جا',
  'جابجا',
  'ریختم به',
  'واریز به حساب',
];

const BUSINESS_KEYWORDS = [
  'فروش',
  'محصول',
  'خدمات',
  'پورسانت',
  'پروژه',
  'مشتری',
  'سرور',
  'هاست',
  'دامنه',
  'ssl',
  'تبلیغ',
  'تبلیغات',
  'بازاریابی',
  'ادز',
  'api',
  'ابزار',
  'اشتراک',
  'وی پی اس',
  'vps',
  'کلودفلر',
  'همکار',
  'طراحی',
  'برنامه',
  'کارمزد',
  'کاری',
];

function matchAccountInText(accounts: Account[], text: string, excludeId?: number): Account | null {
  const lower = text.toLowerCase().trim();
  if (!lower) return null;
  const pool = excludeId ? accounts.filter((a) => a.id !== excludeId) : accounts;

  // 1. Exact full name match (longest name first)
  const byLen = [...pool].sort((a, b) => b.name.length - a.name.length);
  for (const a of byLen) {
    if (lower.includes(a.name.toLowerCase())) return a;
  }

  // 2. Distinctive token match (skip generic words like کارت/حساب/بانکی/ولت)
  const stopWords = new Set(['کارت', 'بانکی', 'حساب', 'ولت', 'بانک', 'من', 'خودم']);
  let best: { acc: Account; score: number } | null = null;
  for (const a of pool) {
    const tokens = a.name
      .toLowerCase()
      .split(/[\s\-()/]+/)
      .filter((w) => w.length >= 2 && !stopWords.has(w));
    const hits = tokens.filter((w) => lower.includes(w)).length;
    if (hits > 0 && (!best || hits > best.score)) {
      best = { acc: a, score: hits };
    }
  }
  return best?.acc ?? null;
}

function pickDefaultAccount(accounts: Account[], currency: Currency, textHint = ''): Account {
  const matched = matchAccountInText(accounts, textHint);
  if (matched) return matched;
  const sameCurrencyDefault = accounts.find((a) => a.currency === currency && a.is_default === 1);
  if (sameCurrencyDefault) return sameCurrencyDefault;
  const sameCurrency = accounts.find((a) => a.currency === currency);
  if (sameCurrency) return sameCurrency;
  if (currency !== 'IRT') {
    const anyCrypto = accounts.find((a) => a.currency !== 'IRT');
    if (anyCrypto) return anyCrypto;
  }
  return accounts.find((a) => a.is_default === 1) || accounts[0];
}

function matchCategoryId(
  categories: Category[],
  text: string,
  kind: TransactionKind,
  scope: TransactionScope,
): number | null {
  if (kind === 'transfer') return null;
  const lower = text.toLowerCase();
  const candidates = categories.filter((c) => c.type === kind);

  const keywordMap: Array<[string[], string]> = [
    [['فروش', 'محصول', 'خدمات', 'سفارش'], 'فروش محصول'],
    [['پورسانت', 'کمیسیون'], 'پورسانت'],
    [['پروژه', 'فریلنس', 'طراحی'], 'پروژه'],
    [['سرور', 'هاست', 'vps', 'ابری'], 'سرور'],
    [['دامنه', 'domain', 'ssl'], 'دامنه'],
    [['تبلیغ', 'تبلیغات', 'بازاریابی', 'ادز', 'ads'], 'تبلیغات'],
    [['api', 'ابزار', 'اشتراک', 'نرم'], 'ابزار'],
    [['همکار', 'ادیتور', 'طراح', 'برون'], 'همکار'],
    [['کارمزد', 'فی', 'fee'], 'کارمزد'],
    [['غذا', 'رستوران', 'فست فود', 'پیتزا', 'کباب', 'ناهار', 'شام', 'صبحانه', 'سوپرمارکت', 'میوه'], 'خورد'],
    [['کافه', 'قهوه', 'تنقلات', 'شیرینی', 'بستنی'], 'کافه'],
    [['اسنپ', 'تپسی', 'تاکسی', 'مترو', 'بنزین', 'رفت', 'ماشین'], 'رفت'],
    [['سینما', 'تفریح', 'سفر', 'سرگرمی'], 'تفریح'],
    [['لباس', 'کفش', 'پوشاک', 'دیجی کالا'], 'پوشاک'],
    [['اینترنت', 'قبض', 'برق', 'آب', 'گاز', 'اجاره', 'شارژ', 'خانه'], 'قبض'],
    [['دکتر', 'دارو', 'داروخانه', 'دندان', 'سلامت'], 'سلامت'],
  ];

  for (const [keys, catHint] of keywordMap) {
    if (keys.some((k) => lower.includes(k))) {
      const found = candidates.find((c) => c.name.includes(catHint));
      if (found) return found.id;
    }
  }

  // Fallback by name match
  for (const cat of candidates) {
    const tokens = cat.name.split(/\s+/).filter((t) => t.length >= 3);
    if (tokens.some((t) => lower.includes(t.toLowerCase()))) {
      return cat.id;
    }
  }

  // Default fallback category in matching scope
  const fallback =
    candidates.find((c) => c.scope === scope && c.name.includes('سایر')) ||
    candidates.find((c) => c.scope === scope) ||
    candidates[0];
  return fallback?.id ?? null;
}

export function parseTransactionsLocally(rawText: string): ParsedTransactionDraft[] {
  const accounts = listAccounts();
  const categories = listCategories();
  const rates = getCurrencyRates();
  const today = getTodayIso();

  const normalized = toEnglishDigits(rawText).trim();
  if (!normalized) return [];

  // Split by newlines, Persian/English commas, semicolons, or " و " when followed by a number
  const segments = normalized
    .split(/\n+|[,،؛;]+|\s+و\s+(?=\d)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const drafts: ParsedTransactionDraft[] = [];

  for (const seg of segments) {
    const numMatch = seg.match(/(\d+(?:[.,/]\d+)?)/);
    if (!numMatch) continue;

    let numVal = Number(numMatch[1].replace(/,/g, '').replace('/', '.'));
    if (!Number.isFinite(numVal) || numVal <= 0) continue;

    const lower = seg.toLowerCase();

    // Detect currency
    let currency: Currency = 'IRT';
    if (/\b(usdt)\b|تتر/i.test(seg)) currency = 'USDT';
    else if (/\b(usd)\b|\$|دلار/i.test(seg)) currency = 'USD';
    else if (/\b(ton)\b|تون/i.test(seg)) currency = 'TON';
    else if (/\b(trx)\b|ترون/i.test(seg)) currency = 'TRX';

    // Detect Persian scale for Toman
    if (currency === 'IRT') {
      if (/میلیارد/.test(seg)) {
        numVal = Math.round(numVal * 1_000_000_000);
      } else if (/میلیون|ملیون|تومن\s*م|\bm\b/i.test(seg)) {
        numVal = Math.round(numVal * 1_000_000);
      } else if (/هزار|تومن\s*ه|\bk\b/i.test(seg)) {
        numVal = Math.round(numVal * 1_000);
      } else if (/تومن|تومان/.test(seg)) {
        // Colloquial Iranian shorthand:
        // "4 تومن فروش پروژه" -> 4,000,000; "500 تومن غذا" -> 500,000; "350000 تومن" -> 350,000
        if (numVal < 50) {
          numVal = Math.round(numVal * 1_000_000);
        } else if (numVal < 1000) {
          numVal = Math.round(numVal * 1_000);
        }
      } else if (numVal < 50) {
        numVal = Math.round(numVal * 1_000_000);
      } else if (numVal < 1000) {
        numVal = Math.round(numVal * 1_000);
      }
    }

    // Detect kind
    let kind: TransactionKind = 'expense';
    const hasTransfer = TRANSFER_KEYWORDS.some((k) => lower.includes(k));
    const hasIncome = INCOME_KEYWORDS.some((k) => lower.includes(k));
    const hasExpense = EXPENSE_KEYWORDS.some((k) => lower.includes(k));

    if (hasTransfer) {
      kind = 'transfer';
    } else if (hasIncome && !hasExpense) {
      kind = 'income';
    } else if (hasIncome && hasExpense) {
      // Distinguish income vs expense when both keywords appear
      kind = lower.includes('فروش') || lower.includes('واریز') || lower.includes('ورودی') ? 'income' : 'expense';
    } else {
      kind = 'expense';
    }

    // Detect scope
    const isBusiness =
      BUSINESS_KEYWORDS.some((k) => lower.includes(k)) ||
      (kind === 'income' && !lower.includes('شخصی') && !lower.includes('هدیه'));
    const scope: TransactionScope = kind === 'transfer' ? 'neutral' : isBusiness ? 'business' : 'personal';

    let account = pickDefaultAccount(accounts, currency, seg);
    let toAccountId: number | null = null;
    let toAmount: number | null = null;

    if (kind === 'transfer') {
      // Try to extract "از <source> به <dest>" or "از <source> ریختم <dest>"
      const fromToMatch = seg.match(/از\s+(.+?)\s+(?:به|توی|تو|ریختم\s+به|ریختم)\s+(.+)$/);
      let srcAcc: Account | null = null;
      let dstAcc: Account | null = null;
      if (fromToMatch) {
        srcAcc = matchAccountInText(accounts, fromToMatch[1]);
        dstAcc = matchAccountInText(accounts, fromToMatch[2], srcAcc?.id);
      } else {
        // Check for "به <dest>" without explicit "از"
        const toOnly = seg.match(/(?:به|توی)\s+(.+)$/);
        if (toOnly) {
          dstAcc = matchAccountInText(accounts, toOnly[1]);
          srcAcc = matchAccountInText(accounts, seg.slice(0, toOnly.index ?? 0), dstAcc?.id);
        }
      }

      if (srcAcc) account = srcAcc;
      const resolvedDest =
        dstAcc ||
        accounts.find((a) => a.id !== account.id && a.currency !== currency) ||
        accounts.find((a) => a.id !== account.id);

      if (resolvedDest) {
        toAccountId = resolvedDest.id;
        const rate = rates[currency] || 1;
        toAmount =
          resolvedDest.currency === currency
            ? numVal
            : resolvedDest.currency === 'IRT'
              ? Math.round(numVal * rate)
              : Number(((numVal * rate) / (rates[resolvedDest.currency] || 1)).toFixed(2));
      }
    }

    // Clean title
    const titleClean = seg
      .replace(numMatch[0], '')
      .replace(/میلیارد|میلیون|ملیون|هزار|تومان|تومن|دلار|تتر|usdt|usd|ton|trx|\$/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    const categoryId = matchCategoryId(categories, seg, kind, scope);

    drafts.push({
      kind,
      scope,
      title: titleClean || (kind === 'income' ? 'درآمد' : kind === 'transfer' ? 'انتقال / تبدیل ارز' : 'هزینه'),
      description: '',
      amount: numVal,
      currency,
      exchange_rate: rates[currency] ?? 1,
      account_id: account.id,
      to_account_id: toAccountId,
      to_amount: toAmount,
      category_id: categoryId,
      date_iso: today,
      confidence: 0.72,
      parser: 'local',
    });
  }

  return drafts;
}

// ---------- GEMINI SMART NATURAL LANGUAGE PARSER ----------

export async function parseNaturalLanguageTransactions(
  rawText: string,
): Promise<{ drafts: ParsedTransactionDraft[]; parser: 'gemini' | 'local'; warning?: string }> {
  const apiKey = getEffectiveGeminiKey();
  if (!apiKey) {
    return {
      drafts: parseTransactionsLocally(rawText),
      parser: 'local',
      warning: 'کلید Gemini تنظیم نشده است؛ از تحلیل‌گر هوشمند محلی استفاده شد.',
    };
  }

  const accounts = listAccounts();
  const categories = listCategories();
  const rates = getCurrencyRates();
  const todayIso = getTodayIso();
  const todayJalali = getTodayJalali();

  const schema = {
    type: 'object',
    properties: {
      transactions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: ['income', 'expense', 'transfer'] },
            scope: { type: 'string', enum: ['business', 'personal', 'neutral'] },
            title: { type: 'string' },
            description: { type: 'string' },
            amount: { type: 'number' },
            currency: { type: 'string', enum: ['IRT', 'USD', 'USDT', 'TON', 'TRX'] },
            exchange_rate: { type: 'number' },
            account_id: { type: 'integer' },
            to_account_id: { type: 'integer', nullable: true },
            to_amount: { type: 'number', nullable: true },
            category_id: { type: 'integer', nullable: true },
            date_iso: { type: 'string' },
            confidence: { type: 'number' },
          },
          required: ['kind', 'scope', 'title', 'amount', 'currency', 'account_id', 'date_iso'],
        },
      },
    },
    required: ['transactions'],
  };

  const systemInstruction = `تو یک حسابدار هوشمند و دقیق فارسی‌زبان هستی. متن محاوره‌ای کاربر را به یک یا چند تراکنش مالی ساختاریافته تبدیل کن.

قوانین بسیار مهم زبان محاوره‌ای ایران:
- واحد پایه تومان (IRT) است.
- «۴ میلیون» یا «۴ تومن» در زمینه فروش/پروژه/مبالغ بزرگ = 4000000 تومان.
- «۵۰۰ تومن غذا» یا «۲۰۰ تومن خرید» در خرج روزمره = 500000 و 200000 تومان (مگر عدد خودش کامل باشد مثل 350000).
- «۵۰ هزار» یا «۵۰ تومن» (برای چیز کوچک مثل اسنپ یا قهوه) = 50000 تومان.
- اگر کاربر گفت «دلار» یا «$» ارز USD است، اگر «تتر» یا «USDT» گفت USDT است، اگر «تون» گفت TON، اگر «ترون» گفت TRX.
- اگر کاربر ارز ولت خود را به تومان تبدیل کرد یا بین حساب‌های خودش پول جابه‌جا کرد (مثل «100 تتر فروختم ریختم کارت» یا «۳ میلیون از کارت کاری به کارت اصلی انتقال دادم»)، kind="transfer" و scope="neutral" است، account_id حساب مبدأ و to_account_id حساب مقصد است تا اشتباهاً درآمد یا خرج حساب نشود!
- اگر کاربر نام یک حساب یا ولت مشخص را ذکر کرد (مثلاً «به کارت کاری اومد» یا «از کارت اصلی پرداخت شد»)، حتماً دقیقاً همان account_id منطبق از فهرست حساب‌های کاربر را انتخاب کن.
- تفکیک کاری (business) از شخصی (personal) بسیار حیاتی است:
  * فروش محصول، پروژه، پورسانت، سرور، هاست، دامنه، تبلیغات، بازاریابی، API، ابزار کاری، همکار، کارمزد => business
  * غذا، کافه، تاکسی، خرید لباس، تفریح، دارو، خانه => personal
- اگر کاربر گفت «دیروز» یا تاریخ داد، date_iso را نسبت به امروز (${todayIso} برابر ${todayJalali.formatted}) محاسبه کن؛ وگرنه date_iso همان ${todayIso} باشد.
- فقط از account_id و category_id موجود در فهرست زیر استفاده کن.
- عنوان (title) را کوتاه، تمیز و فارسی بنویس (مثلاً «فروش محصول»، «خرید سوپرمارکت»، «تمدید سرور»).

حساب‌ها و ولت‌های کاربر:
${JSON.stringify(accounts.map((a) => ({ id: a.id, name: a.name, type: a.type, currency: a.currency, is_default: a.is_default })))}

دسته‌بندی‌های کاربر:
${JSON.stringify(categories.map((c) => ({ id: c.id, name: c.name, type: c.type, scope: c.scope })))}

نرخ‌های فعلی تبدیل به تومان:
${JSON.stringify(rates)}`;

  try {
    const ai = createClient(apiKey);
    const model = getParserGeminiModel();
    const interaction = await ai.interactions.create({
      model,
      system_instruction: systemInstruction,
      input: rawText,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
    });

    const out = (interaction.output_text || '').trim();
    const parsed = JSON.parse(out) as { transactions?: Array<Record<string, unknown>> };
    const items = Array.isArray(parsed.transactions) ? parsed.transactions : [];

    const validAccountIds = new Set(accounts.map((a) => a.id));
    const validCategoryIds = new Set(categories.map((c) => c.id));

    const drafts: ParsedTransactionDraft[] = items
      .filter((item) => Number(item.amount) > 0)
      .map((item) => {
        const currency = (['IRT', 'USD', 'USDT', 'TON', 'TRX'].includes(String(item.currency))
          ? String(item.currency)
          : 'IRT') as Currency;
        const kind = (['income', 'expense', 'transfer'].includes(String(item.kind))
          ? String(item.kind)
          : 'expense') as TransactionKind;
        const scope = (kind === 'transfer'
          ? 'neutral'
          : ['business', 'personal'].includes(String(item.scope))
            ? String(item.scope)
            : 'personal') as TransactionScope;

        const accId = validAccountIds.has(Number(item.account_id))
          ? Number(item.account_id)
          : pickDefaultAccount(accounts, currency).id;

        const toAccId =
          kind === 'transfer' && validAccountIds.has(Number(item.to_account_id))
            ? Number(item.to_account_id)
            : null;

        const catId =
          kind !== 'transfer' && validCategoryIds.has(Number(item.category_id))
            ? Number(item.category_id)
            : matchCategoryId(categories, String(item.title || rawText), kind, scope);

        const rate =
          currency === 'IRT'
            ? 1
            : Number(item.exchange_rate) > 0
              ? Number(item.exchange_rate)
              : rates[currency] ?? 1;

        return {
          kind,
          scope,
          title: String(item.title || 'تراکنش').trim(),
          description: String(item.description || '').trim(),
          amount: Math.abs(Number(item.amount)),
          currency,
          exchange_rate: rate,
          account_id: accId,
          to_account_id: toAccId,
          to_amount: item.to_amount ? Math.abs(Number(item.to_amount)) : null,
          category_id: catId,
          date_iso: /^\d{4}-\d{2}-\d{2}$/.test(String(item.date_iso || ''))
            ? String(item.date_iso)
            : todayIso,
          confidence: Number(item.confidence) || 0.92,
          parser: 'gemini' as const,
        };
      });

    if (drafts.length === 0) {
      return {
        drafts: parseTransactionsLocally(rawText),
        parser: 'local',
        warning: 'جمنای تراکنشی استخراج نکرد؛ تحلیل‌گر محلی اجرا شد.',
      };
    }

    return { drafts, parser: 'gemini' };
  } catch (err) {
    const fallback = parseTransactionsLocally(rawText);
    return {
      drafts: fallback,
      parser: 'local',
      warning: `خطای Gemini (${err instanceof Error ? err.message : 'نامشخص'})؛ از تحلیل‌گر محلی استفاده شد.`,
    };
  }
}

// ---------- GEMINI DEEP MONTHLY FINANCIAL ANALYSIS ----------

function buildMonthlyAnalysisContext(jy: number, jm: number, customFocus?: string) {
  const summary = getDashboardSummary(jy, jm);
  const txs = listTransactions({ jalali_year: jy, jalali_month: jm, limit: 1500 });
  const openDebts = listDebts().filter((d) => d.status !== 'settled');

  const compactTxs = txs.map((t) => ({
    date: t.jalali_date,
    kind: t.kind,
    scope: t.scope,
    title: t.title,
    category: t.category_name || 'بدون دسته',
    amount: t.amount,
    currency: t.currency,
    amount_irt: t.amount_irt,
    account: t.account_name,
  }));

  const payload = {
    period: summary.period,
    usd_rate_toman: summary.default_usd_rate,
    kpis: summary.kpis,
    previous_month_comparison: summary.comparison_prev_month,
    business_expense_breakdown: summary.business_expense_breakdown,
    personal_expense_breakdown: summary.personal_expense_breakdown,
    income_breakdown: summary.income_breakdown,
    account_balances: summary.accounts.map((a) => ({
      name: a.name,
      currency: a.currency,
      balance: a.balance,
      balance_irt: a.balance_irt,
    })),
    open_debts: openDebts.map((d) => ({
      type: d.type === 'receivable' ? 'طلب' : 'بدهی',
      person: d.person_name,
      title: d.title,
      remaining: d.amount - d.paid_amount,
      currency: d.currency,
    })),
    transactions: compactTxs,
  };

  const systemInstruction = `تو یک مشاور مالی ارشد، تحلیل‌گر کسب‌وکار دیجیتال و حسابدار حرفه‌ای فارسی‌زبان هستی.
وظیفه تو تحلیل دقیق عملکرد مالی ماهانه کاربر (شامل درآمدها و هزینه‌های تومانی و دلاری/کریپتویی، تفکیک خرج کاری از شخصی، و ارزیابی سود خالص واقعی) است.

قوانین نگارش گزارش:
- زبان گزارش فارسی روان، صمیمی اما کاملاً حرفه‌ای و عددمحور باشد.
- همه اعداد را خوانا و با جداکننده هزارگان بنویس (مثلاً ۴,۵۰۰,۰۰۰ تومان یا ۱۲۰ USDT).
- از Markdown تمیز با تیترهای مشخص، بولت‌پوینت و جدول خلاصه استفاده کن.
- حتماً این بخش‌ها را به‌طور کامل و دقیق بیاور:
  1. **📊 خلاصه وضعیت مالی ماه** (جدول یا بولت دقیق: کل درآمد، درآمد کاری، کل خرج کاری، **سود خالص کاری**، کل خرج شخصی، **خالص پس‌انداز نهایی** و نرخ پس‌انداز به درصد)
  2. **🏢 کالبدشکافی هزینه‌های کاری** (سرور، دامنه، تبلیغات، بازاریابی، ابزارها و... — چقدر درصد از درآمد کاری صرف هزینه کاری شده و آیا حاشیه سود کاری سالم است؟)
  3. **👤 بررسی هزینه‌های شخصی و نشتی‌های مالی** (تحلیل دقیق خرج‌هایی مثل خورد و خوراک، کافه، خرید، تفریح و... — بیشترین سهم کدام بوده و کجا می‌شود صرفه‌جویی کرد؟)
  4. **💎 وضعیت ارزی و ولت‌ها (دلار / تتر / کریپتو)** (چقدر درآمد ارزی داشته، چقدر هزینه ارزی، و چه بخشی از دارایی نقدی ارزی است)
  5. **📈 مقایسه با ماه قبل** (اگر ماه قبل دیتایی هست، مقایسه دقیق رشد/افت؛ اگر دیتایی نیست اشاره کن این اولین ماه ثبت‌شده است)
  6. **🤝 وضعیت بدهی‌ها و طلب‌های باز** (اگر طلب یا بدهی باز دارد یادآوری کن)
  7. **🎯 ۵ پیشنهاد عملی و مشخص برای ماه بعد** (بر اساس اعداد واقعی همین ماه، نه حرف‌های کلیشه‌ای!)
- هیچ عددی را از خودت نساز؛ تمام تحلیل را دقیقاً بر اساس JSON ورودی انجام بده.`;

  const userPrompt = customFocus?.trim()
    ? `این اطلاعات مالی ماه ${summary.period.label} است. علاوه بر گزارش کامل ماهانه، به این سوال/تمرکز خاص کاربر هم دقیق پاسخ بده: «${customFocus.trim()}»\n\nداده‌های مالی:\n${JSON.stringify(payload)}`
    : `لطفاً گزارش تحلیل مالی جامع و حرفه‌ای برای ماه ${summary.period.label} آماده کن.\n\nداده‌های مالی:\n${JSON.stringify(payload)}`;

  return { summary, systemInstruction, userPrompt, transactionCount: txs.length };
}

export function buildCopyableGeminiAppPrompt(jy: number, jm: number, customFocus?: string): {
  prompt: string;
  period_label: string;
  transaction_count: number;
} {
  const { summary, systemInstruction, userPrompt, transactionCount } = buildMonthlyAnalysisContext(
    jy,
    jm,
    customFocus,
  );
  const fullPrompt = `${systemInstruction}\n\n---\n\n${userPrompt}`;
  return {
    prompt: fullPrompt,
    period_label: summary.period.label,
    transaction_count: transactionCount,
  };
}

export async function generateMonthlyAnalysis(
  jy: number,
  jm: number,
  customFocus?: string,
): Promise<AIReport> {
  const { summary, systemInstruction, userPrompt } = buildMonthlyAnalysisContext(jy, jm, customFocus);

  const ai = createClient();
  const model = getActiveGeminiModel();
  const interaction = await ai.interactions.create({
    model,
    system_instruction: systemInstruction,
    input: userPrompt,
    store: false,
  });

  const markdown = (interaction.output_text || '').trim();
  if (!markdown) {
    throw new Error('پاسخی از Gemini دریافت نشد.');
  }

  const saved = saveAIReport({
    jalali_year: jy,
    jalali_month: jm,
    period_label: summary.period.label,
    model,
    summary_json: JSON.stringify(summary.kpis),
    report_markdown: markdown,
  });

  return saved;
}

export function buildShortTelegramMonthSummary(jy: number, jm: number): string {
  const s = getDashboardSummary(jy, jm);
  const k = s.kpis;
  const lines: string[] = [
    `📊 *گزارش ${s.period.label}*`,
    `━━━━━━━━━━━━━━━━━━`,
    `💚 کل درآمد: *${formatToman(k.total_income_irt)}*`,
    `🏢 خرج کاری: *${formatToman(k.business_expense_irt)}*`,
    `✨ سود خالص کاری: *${formatToman(k.business_net_profit_irt)}*`,
    `👤 خرج شخصی: *${formatToman(k.personal_expense_irt)}*`,
    `💰 خالص نهایی (پس‌انداز): *${formatToman(k.overall_net_irt)}* (${k.saving_rate_percent}%)`,
  ];

  if (k.crypto_income_usd > 0 || k.crypto_expense_usd > 0) {
    lines.push(
      `━━━━━━━━━━━━━━━━━━`,
      `💎 *جریان ارزی/ولتی:*`,
      `   ورودی: ${formatCurrency(k.crypto_income_usd, 'USD')} | خروجی: ${formatCurrency(k.crypto_expense_usd, 'USD')}`,
    );
  }

  if (s.business_expense_breakdown.length > 0) {
    lines.push(`━━━━━━━━━━━━━━━━━━`, `🏢 *ریز خرج‌های کاری:*`);
    for (const item of s.business_expense_breakdown.slice(0, 5)) {
      lines.push(`• ${item.name}: ${formatToman(item.total_irt)} (${item.percentage}%)`);
    }
  }

  if (s.personal_expense_breakdown.length > 0) {
    lines.push(`━━━━━━━━━━━━━━━━━━`, `👤 *ریز خرج‌های شخصی:*`);
    for (const item of s.personal_expense_breakdown.slice(0, 5)) {
      lines.push(`• ${item.name}: ${formatToman(item.total_irt)} (${item.percentage}%)`);
    }
  }

  lines.push(`━━━━━━━━━━━━━━━━━━`, `تعداد تراکنش: ${k.transaction_count} | برای تحلیل هوشمند: /analyze`);
  return lines.join('\n');
}
