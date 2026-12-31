import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  Account,
  AccountType,
  AIReport,
  Category,
  CategoryBreakdownItem,
  Currency,
  DailySeriesPoint,
  DashboardSummary,
  Debt,
  DebtStatus,
  DebtType,
  RecurringCycle,
  RecurringExpense,
  SmsInboxItem,
  SmsInboxStatus,
  Transaction,
  TransactionKind,
  TransactionScope,
  TransactionSource,
} from '../shared/types.js';
import {
  advanceJalaliDateByCycle,
  daysBetweenIso,
  getTodayIso,
  isoToJalali,
  jalaliMonthDateRange,
  PERSIAN_MONTHS,
  prevJalaliMonth,
} from '../shared/jalali.js';

const __dbFilename = fileURLToPath(import.meta.url);
const __dbDirname = path.dirname(__dbFilename);
// Resolve project root whether running via tsx (server/) or compiled (dist/server/)
const PROJECT_ROOT = path.basename(path.dirname(__dbDirname)) === 'dist'
  ? path.resolve(__dbDirname, '../..')
  : path.resolve(__dbDirname, '..');
const DEFAULT_DATA_DIR = path.join(PROJECT_ROOT, 'data');
export const DB_PATH = process.env.HESABYAR_DB_PATH || path.join(DEFAULT_DATA_DIR, 'hesabyar.db');

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const dir = path.dirname(DB_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  seedDefaults(db);
  dbInstance = db;
  return db;
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'bank',
      currency TEXT NOT NULL DEFAULT 'IRT',
      initial_balance REAL NOT NULL DEFAULT 0,
      icon TEXT NOT NULL DEFAULT 'credit-card',
      color TEXT NOT NULL DEFAULT '#10b981',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('income', 'expense')),
      scope TEXT NOT NULL CHECK(scope IN ('business', 'personal')),
      icon TEXT NOT NULL DEFAULT 'tag',
      color TEXT NOT NULL DEFAULT '#6366f1',
      is_system INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL CHECK(kind IN ('income', 'expense', 'transfer')),
      scope TEXT NOT NULL DEFAULT 'personal' CHECK(scope IN ('business', 'personal', 'neutral')),
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'IRT',
      exchange_rate REAL NOT NULL DEFAULT 1,
      amount_irt REAL NOT NULL,
      account_id INTEGER NOT NULL,
      to_account_id INTEGER,
      to_amount REAL,
      category_id INTEGER,
      date_iso TEXT NOT NULL,
      jalali_year INTEGER NOT NULL,
      jalali_month INTEGER NOT NULL,
      jalali_day INTEGER NOT NULL,
      jalali_date TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'web',
      raw_text TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT,
      FOREIGN KEY (to_account_id) REFERENCES accounts(id) ON DELETE SET NULL,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tx_jalali ON transactions(jalali_year, jalali_month, jalali_day);
    CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date_iso);
    CREATE INDEX IF NOT EXISTS idx_tx_account ON transactions(account_id);
    CREATE INDEX IF NOT EXISTS idx_tx_kind_scope ON transactions(kind, scope);

    CREATE TABLE IF NOT EXISTS recurring_expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'IRT',
      scope TEXT NOT NULL DEFAULT 'business' CHECK(scope IN ('business', 'personal')),
      category_id INTEGER,
      account_id INTEGER NOT NULL,
      cycle TEXT NOT NULL DEFAULT 'monthly' CHECK(cycle IN ('weekly', 'monthly', 'yearly')),
      next_due_date TEXT NOT NULL,
      next_due_jalali TEXT NOT NULL,
      remind_days_before INTEGER NOT NULL DEFAULT 3,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_paid_date TEXT,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS debts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL CHECK(type IN ('receivable', 'payable')),
      person_name TEXT NOT NULL,
      title TEXT NOT NULL,
      amount REAL NOT NULL,
      paid_amount REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'IRT',
      exchange_rate REAL NOT NULL DEFAULT 1,
      due_date_iso TEXT,
      due_date_jalali TEXT,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'partial', 'settled')),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      jalali_year INTEGER NOT NULL,
      jalali_month INTEGER NOT NULL,
      period_label TEXT NOT NULL,
      model TEXT NOT NULL,
      summary_json TEXT NOT NULL,
      report_markdown TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sms_inbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender TEXT NOT NULL DEFAULT '',
      raw_text TEXT NOT NULL,
      bank_name TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'expense' CHECK(kind IN ('income', 'expense', 'transfer')),
      scope TEXT NOT NULL DEFAULT 'personal' CHECK(scope IN ('business', 'personal', 'neutral')),
      amount_toman REAL NOT NULL DEFAULT 0,
      reported_balance_toman REAL,
      account_id INTEGER,
      to_account_id INTEGER,
      category_id INTEGER,
      title TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      date_iso TEXT NOT NULL,
      jalali_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'ignored')),
      transaction_id INTEGER,
      telegram_message_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL,
      FOREIGN KEY (to_account_id) REFERENCES accounts(id) ON DELETE SET NULL,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
      FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sms_status ON sms_inbox(status, id DESC);
    CREATE INDEX IF NOT EXISTS idx_sms_tg_msg ON sms_inbox(telegram_message_id);
  `);
}

function seedDefaults(db: DatabaseSync): void {
  const defaultSettings: Record<string, string> = {
    gemini_api_key: process.env.GEMINI_API_KEY || '',
    gemini_model: process.env.GEMINI_MODEL || 'gemini-helium',
    telegram_bot_token: process.env.TELEGRAM_BOT_TOKEN || '',
    telegram_allowed_users: process.env.TELEGRAM_ALLOWED_USERS || '',
    telegram_reminders_enabled: 'true',
    telegram_reminder_chat_id: '',
    default_usd_rate: '85000',
    rate_TON: '215000',
    rate_TRX: '87000',
    auto_rates_enabled: 'true',
    rates_updated_at: '',
    rates_source: '',
    sms_webhook_secret: process.env.SMS_WEBHOOK_SECRET || crypto.randomBytes(16).toString('hex'),
  };

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(defaultSettings)) {
    insertSetting.run(k, v);
  }

  const accCount = (db.prepare('SELECT COUNT(*) as c FROM accounts').get() as { c: number }).c;
  if (accCount === 0) {
    const insertAcc = db.prepare(
      'INSERT INTO accounts (name, type, currency, initial_balance, icon, color, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    insertAcc.run('کارت بانکی اصلی', 'bank', 'IRT', 0, 'credit-card', '#10b981', 1);
    insertAcc.run('کارت بانکی کاری', 'bank', 'IRT', 0, 'briefcase', '#3b82f6', 0);
    insertAcc.run('ولت تتر (USDT)', 'crypto_wallet', 'USDT', 0, 'wallet', '#06b6d4', 1);
    insertAcc.run('ولت دلار / کریپتو (USD)', 'usd_wallet', 'USD', 0, 'dollar-sign', '#8b5cf6', 0);
  }

  const catCount = (db.prepare('SELECT COUNT(*) as c FROM categories').get() as { c: number }).c;
  if (catCount === 0) {
    const insertCat = db.prepare(
      'INSERT INTO categories (name, type, scope, icon, color, is_system) VALUES (?, ?, ?, ?, ?, 1)',
    );
    const defaults: Array<[string, 'income' | 'expense', 'business' | 'personal', string, string]> = [
      // Business income
      ['فروش محصول و خدمات', 'income', 'business', 'shopping-bag', '#10b981'],
      ['همکاری و پورسانت', 'income', 'business', 'handshake', '#059669'],
      ['پروژه و فریلنس', 'income', 'business', 'code', '#14b8a6'],
      ['سایر درآمد کاری', 'income', 'business', 'trending-up', '#22c55e'],
      // Personal income
      ['حقوق و درآمد شخصی', 'income', 'personal', 'gift', '#84cc16'],
      // Business expenses
      ['سرور و زیرساخت', 'expense', 'business', 'server', '#f59e0b'],
      ['دامنه و خدمات وب', 'expense', 'business', 'globe', '#d97706'],
      ['تبلیغات و بازاریابی', 'expense', 'business', 'megaphone', '#ea580c'],
      ['ابزار، API و اشتراک', 'expense', 'business', 'cpu', '#6366f1'],
      ['همکار و برون‌سپاری', 'expense', 'business', 'users', '#8b5cf6'],
      ['کارمزد و انتقال', 'expense', 'business', 'percent', '#64748b'],
      ['سایر هزینه کاری', 'expense', 'business', 'briefcase', '#f97316'],
      // Personal expenses
      ['خورد و خوراک', 'expense', 'personal', 'utensils', '#f43f5e'],
      ['کافه و تنقلات', 'expense', 'personal', 'coffee', '#e11d48'],
      ['رفت‌وآمد و حمل‌ونقل', 'expense', 'personal', 'car', '#ec4899'],
      ['تفریح و سرگرمی', 'expense', 'personal', 'sparkles', '#db2777'],
      ['خرید و پوشاک', 'expense', 'personal', 'shopping-bag', '#a855f7'],
      ['قبض، اینترنت و خانه', 'expense', 'personal', 'home', '#0ea5e9'],
      ['سلامت و درمان', 'expense', 'personal', 'heart-pulse', '#ef4444'],
      ['سایر خرج شخصی', 'expense', 'personal', 'receipt', '#94a3b8'],
    ];
    for (const row of defaults) {
      insertCat.run(...row);
    }
  }
}

// ---------- SETTINGS ----------

export function getSetting(key: string): string {
  const db = getDb();
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? '';
}

export function setSetting(key: string, value: string): void {
  const db = getDb();
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}

export function getEffectiveGeminiKey(): string {
  return getSetting('gemini_api_key').trim() || (process.env.GEMINI_API_KEY || '').trim();
}

export function getEffectiveTelegramToken(): string {
  return getSetting('telegram_bot_token').trim() || (process.env.TELEGRAM_BOT_TOKEN || '').trim();
}

export function getDefaultUsdRate(): number {
  const v = Number(getSetting('default_usd_rate'));
  return Number.isFinite(v) && v > 0 ? v : 85000;
}

export function getCurrencyRates(): Record<Currency, number> {
  const usd = getDefaultUsdRate();
  const ton = Number(getSetting('rate_TON')) || usd * 5;
  const trx = Number(getSetting('rate_TRX')) || Math.round(usd * 0.25);
  return {
    IRT: 1,
    USD: usd,
    USDT: usd,
    TON: ton,
    TRX: trx,
  };
}

export function getRateForCurrency(currency: Currency): number {
  return getCurrencyRates()[currency] ?? 1;
}

// ---------- ACCOUNTS ----------

export function listAccounts(): Account[] {
  const db = getDb();
  const rawAccounts = db
    .prepare('SELECT * FROM accounts ORDER BY is_default DESC, id ASC')
    .all() as unknown as Array<Omit<Account, 'balance' | 'balance_irt'>>;

  const rates = getCurrencyRates();

  // Compute net balance per account
  const inflowStmt = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) as total
    FROM transactions
    WHERE account_id = ? AND kind = 'income'
  `);
  const outflowStmt = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) as total
    FROM transactions
    WHERE account_id = ? AND kind IN ('expense', 'transfer')
  `);
  const transferInStmt = db.prepare(`
    SELECT COALESCE(SUM(COALESCE(to_amount, amount)), 0) as total
    FROM transactions
    WHERE to_account_id = ? AND kind = 'transfer'
  `);

  return rawAccounts.map((a) => {
    const inc = (inflowStmt.get(a.id) as { total: number }).total;
    const out = (outflowStmt.get(a.id) as { total: number }).total;
    const trIn = (transferInStmt.get(a.id) as { total: number }).total;
    const balance = Number((a.initial_balance + inc + trIn - out).toFixed(4));
    const rate = rates[a.currency as Currency] ?? 1;
    const balance_irt = Math.round(balance * rate);
    return {
      ...a,
      balance,
      balance_irt,
    };
  });
}

export function createAccount(input: {
  name: string;
  type: AccountType;
  currency: Currency;
  initial_balance?: number;
  icon?: string;
  color?: string;
  is_default?: boolean;
}): Account {
  const db = getDb();
  const res = db
    .prepare(
      'INSERT INTO accounts (name, type, currency, initial_balance, icon, color, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      input.name.trim(),
      input.type,
      input.currency,
      Number(input.initial_balance || 0),
      input.icon || (input.currency === 'IRT' ? 'credit-card' : 'wallet'),
      input.color || '#10b981',
      input.is_default ? 1 : 0,
    );
  const id = Number(res.lastInsertRowid);
  return listAccounts().find((a) => a.id === id)!;
}

export function updateAccount(
  id: number,
  input: Partial<{
    name: string;
    type: AccountType;
    currency: Currency;
    initial_balance: number;
    current_balance: number;
    icon: string;
    color: string;
    is_default: boolean;
  }>,
): Account | null {
  const db = getDb();
  const currentAcc = listAccounts().find((a) => a.id === id);
  if (!currentAcc) return null;

  let nextInitial = currentAcc.initial_balance;
  if (input.current_balance !== undefined && Number.isFinite(Number(input.current_balance))) {
    // Adjust initial_balance so that live balance matches desired current_balance exactly
    const netTxDelta = currentAcc.balance - currentAcc.initial_balance;
    nextInitial = Number((Number(input.current_balance) - netTxDelta).toFixed(4));
  } else if (input.initial_balance !== undefined && Number.isFinite(Number(input.initial_balance))) {
    nextInitial = Number(input.initial_balance);
  }

  db.prepare(
    `UPDATE accounts SET
      name = ?, type = ?, currency = ?, initial_balance = ?, icon = ?, color = ?, is_default = ?
     WHERE id = ?`,
  ).run(
    input.name ?? currentAcc.name,
    input.type ?? currentAcc.type,
    input.currency ?? currentAcc.currency,
    nextInitial,
    input.icon ?? currentAcc.icon,
    input.color ?? currentAcc.color,
    input.is_default !== undefined ? (input.is_default ? 1 : 0) : currentAcc.is_default,
    id,
  );
  return listAccounts().find((a) => a.id === id) ?? null;
}

export function deleteAccount(id: number): { ok: boolean; error?: string } {
  const db = getDb();
  const used = (
    db.prepare('SELECT COUNT(*) as c FROM transactions WHERE account_id = ? OR to_account_id = ?').get(id, id) as {
      c: number;
    }
  ).c;
  if (used > 0) {
    return { ok: false, error: 'این حساب دارای تراکنش ثبت‌شده است و قابل حذف نیست.' };
  }
  db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
  return { ok: true };
}

// ---------- CATEGORIES ----------

export function listCategories(): Category[] {
  const db = getDb();
  return db
    .prepare('SELECT * FROM categories ORDER BY type ASC, scope ASC, id ASC')
    .all() as unknown as Category[];
}

export function createCategory(input: {
  name: string;
  type: 'income' | 'expense';
  scope: 'business' | 'personal';
  icon?: string;
  color?: string;
}): Category {
  const db = getDb();
  const res = db
    .prepare('INSERT INTO categories (name, type, scope, icon, color, is_system) VALUES (?, ?, ?, ?, ?, 0)')
    .run(input.name.trim(), input.type, input.scope, input.icon || 'tag', input.color || '#6366f1');
  return db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(res.lastInsertRowid)) as unknown as Category;
}

export function deleteCategory(id: number): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  return res.changes > 0;
}

// ---------- TRANSACTIONS ----------

export interface CreateTransactionInput {
  kind: TransactionKind;
  scope?: TransactionScope;
  title: string;
  description?: string;
  amount: number;
  currency?: Currency;
  exchange_rate?: number;
  account_id: number;
  to_account_id?: number | null;
  to_amount?: number | null;
  category_id?: number | null;
  date_iso?: string;
  source?: TransactionSource;
  raw_text?: string | null;
}

const TX_SELECT_JOIN = `
  SELECT
    t.*,
    a.name AS account_name,
    a.currency AS account_currency,
    ta.name AS to_account_name,
    ta.currency AS to_account_currency,
    c.name AS category_name,
    c.icon AS category_icon,
    c.color AS category_color
  FROM transactions t
  LEFT JOIN accounts a ON t.account_id = a.id
  LEFT JOIN accounts ta ON t.to_account_id = ta.id
  LEFT JOIN categories c ON t.category_id = c.id
`;

export function createTransaction(input: CreateTransactionInput): Transaction {
  const db = getDb();
  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(input.account_id) as
    | { id: number; currency: Currency }
    | undefined;
  if (!account) {
    throw new Error('حساب انتخاب‌شده یافت نشد.');
  }

  const currency: Currency = input.currency || account.currency || 'IRT';
  const rate =
    currency === 'IRT'
      ? 1
      : input.exchange_rate && input.exchange_rate > 0
        ? Number(input.exchange_rate)
        : getRateForCurrency(currency);

  const amount = Math.abs(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('مبلغ تراکنش باید عددی بزرگتر از صفر باشد.');
  }

  let amountIrt = Math.round(amount * rate);
  let toAccountId = input.to_account_id ?? null;
  let toAmount = input.to_amount !== undefined && input.to_amount !== null ? Math.abs(Number(input.to_amount)) : null;

  if (input.kind === 'transfer') {
    if (!toAccountId || toAccountId === input.account_id) {
      throw new Error('برای انتقال یا تبدیل ارز، حساب مقصد معتبر الزامی است.');
    }
    const toAcc = db.prepare('SELECT * FROM accounts WHERE id = ?').get(toAccountId) as
      | { id: number; currency: Currency }
      | undefined;
    if (!toAcc) throw new Error('حساب مقصد یافت نشد.');
    if (toAmount === null) {
      if (toAcc.currency === currency) {
        toAmount = amount;
      } else if (toAcc.currency === 'IRT') {
        toAmount = amountIrt;
      } else if (currency === 'IRT') {
        const destRate = getRateForCurrency(toAcc.currency);
        toAmount = Number((amount / destRate).toFixed(4));
      } else {
        const destRate = getRateForCurrency(toAcc.currency);
        toAmount = Number((amountIrt / destRate).toFixed(4));
      }
    } else if (toAcc.currency === 'IRT') {
      amountIrt = Math.round(toAmount);
    }
  } else {
    toAccountId = null;
    toAmount = null;
  }

  let scope: TransactionScope = input.kind === 'transfer' ? 'neutral' : input.scope || 'personal';
  if (input.category_id && !input.scope && input.kind !== 'transfer') {
    const cat = db.prepare('SELECT scope FROM categories WHERE id = ?').get(input.category_id) as
      | { scope: TransactionScope }
      | undefined;
    if (cat) scope = cat.scope;
  }

  const dateIso = (input.date_iso || getTodayIso()).slice(0, 10);
  const j = isoToJalali(dateIso);

  const res = db
    .prepare(
      `INSERT INTO transactions (
        kind, scope, title, description, amount, currency, exchange_rate, amount_irt,
        account_id, to_account_id, to_amount, category_id,
        date_iso, jalali_year, jalali_month, jalali_day, jalali_date, source, raw_text
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.kind,
      scope,
      input.title.trim() || (input.kind === 'transfer' ? 'انتقال / تبدیل ارز' : 'تراکنش بدون عنوان'),
      (input.description || '').trim(),
      amount,
      currency,
      rate,
      amountIrt,
      input.account_id,
      toAccountId,
      toAmount,
      input.kind === 'transfer' ? null : (input.category_id ?? null),
      dateIso,
      j.jy,
      j.jm,
      j.jd,
      j.formatted,
      input.source || 'web',
      input.raw_text ?? null,
    );

  return getTransactionById(Number(res.lastInsertRowid))!;
}

export function getTransactionById(id: number): Transaction | null {
  const db = getDb();
  const row = db.prepare(`${TX_SELECT_JOIN} WHERE t.id = ?`).get(id) as unknown as Transaction | undefined;
  return row ?? null;
}

export function updateTransaction(id: number, patch: Partial<CreateTransactionInput>): Transaction | null {
  const db = getDb();
  const existing = getTransactionById(id);
  if (!existing) return null;

  const kind = patch.kind ?? existing.kind;
  const accountId = patch.account_id ?? existing.account_id;
  const currency = patch.currency ?? existing.currency;
  const amount = patch.amount !== undefined ? Math.abs(Number(patch.amount)) : existing.amount;
  const exchangeRate =
    currency === 'IRT'
      ? 1
      : patch.exchange_rate !== undefined && patch.exchange_rate > 0
        ? Number(patch.exchange_rate)
        : existing.exchange_rate || getRateForCurrency(currency);
  const amountIrt = Math.round(amount * exchangeRate);
  const dateIso = (patch.date_iso ?? existing.date_iso).slice(0, 10);
  const j = isoToJalali(dateIso);
  const scope: TransactionScope = kind === 'transfer' ? 'neutral' : (patch.scope ?? existing.scope);

  db.prepare(
    `UPDATE transactions SET
      kind = ?, scope = ?, title = ?, description = ?,
      amount = ?, currency = ?, exchange_rate = ?, amount_irt = ?,
      account_id = ?, to_account_id = ?, to_amount = ?, category_id = ?,
      date_iso = ?, jalali_year = ?, jalali_month = ?, jalali_day = ?, jalali_date = ?
     WHERE id = ?`,
  ).run(
    kind,
    scope,
    (patch.title ?? existing.title).trim(),
    (patch.description ?? existing.description).trim(),
    amount,
    currency,
    exchangeRate,
    amountIrt,
    accountId,
    kind === 'transfer' ? (patch.to_account_id ?? existing.to_account_id) : null,
    kind === 'transfer' ? (patch.to_amount ?? existing.to_amount) : null,
    kind === 'transfer' ? null : (patch.category_id !== undefined ? patch.category_id : existing.category_id),
    dateIso,
    j.jy,
    j.jm,
    j.jd,
    j.formatted,
    id,
  );

  return getTransactionById(id);
}

export function deleteTransaction(id: number): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM transactions WHERE id = ?').run(id);
  return res.changes > 0;
}

export interface TransactionQuery {
  jalali_year?: number;
  jalali_month?: number;
  start_iso?: string;
  end_iso?: string;
  kind?: TransactionKind;
  scope?: TransactionScope;
  account_id?: number;
  category_id?: number;
  currency?: Currency;
  search?: string;
  limit?: number;
}

export function listTransactions(q: TransactionQuery = {}): Transaction[] {
  const db = getDb();
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (q.jalali_year && q.jalali_month) {
    conditions.push('t.jalali_year = ? AND t.jalali_month = ?');
    params.push(q.jalali_year, q.jalali_month);
  } else {
    if (q.start_iso) {
      conditions.push('t.date_iso >= ?');
      params.push(q.start_iso.slice(0, 10));
    }
    if (q.end_iso) {
      conditions.push('t.date_iso <= ?');
      params.push(q.end_iso.slice(0, 10));
    }
  }
  if (q.kind) {
    conditions.push('t.kind = ?');
    params.push(q.kind);
  }
  if (q.scope) {
    conditions.push('t.scope = ?');
    params.push(q.scope);
  }
  if (q.account_id) {
    conditions.push('(t.account_id = ? OR t.to_account_id = ?)');
    params.push(q.account_id, q.account_id);
  }
  if (q.category_id) {
    conditions.push('t.category_id = ?');
    params.push(q.category_id);
  }
  if (q.currency) {
    conditions.push('t.currency = ?');
    params.push(q.currency);
  }
  if (q.search && q.search.trim()) {
    const like = `%${q.search.trim()}%`;
    conditions.push('(t.title LIKE ? OR t.description LIKE ? OR c.name LIKE ? OR a.name LIKE ?)');
    params.push(like, like, like, like);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limitSql = q.limit && q.limit > 0 ? `LIMIT ${Math.min(Math.floor(q.limit), 2000)}` : 'LIMIT 1000';

  return db
    .prepare(`${TX_SELECT_JOIN} ${where} ORDER BY t.date_iso DESC, t.id DESC ${limitSql}`)
    .all(...params) as unknown as Transaction[];
}

// ---------- RECURRING EXPENSES ----------

export function listRecurringExpenses(): RecurringExpense[] {
  const db = getDb();
  const today = getTodayIso();
  const rows = db
    .prepare(
      `SELECT r.*, c.name AS category_name, a.name AS account_name
       FROM recurring_expenses r
       LEFT JOIN categories c ON r.category_id = c.id
       LEFT JOIN accounts a ON r.account_id = a.id
       ORDER BY r.is_active DESC, r.next_due_date ASC`,
    )
    .all() as unknown as RecurringExpense[];
  return rows.map((r) => ({
    ...r,
    days_until_due: daysBetweenIso(today, r.next_due_date),
  }));
}

export function createRecurringExpense(input: {
  title: string;
  amount: number;
  currency?: Currency;
  scope?: 'business' | 'personal';
  category_id?: number | null;
  account_id: number;
  cycle?: RecurringCycle;
  next_due_date: string;
  remind_days_before?: number;
  notes?: string;
}): RecurringExpense {
  const db = getDb();
  const dueIso = input.next_due_date.slice(0, 10);
  const dueJalali = isoToJalali(dueIso).formatted;
  const res = db
    .prepare(
      `INSERT INTO recurring_expenses (
        title, amount, currency, scope, category_id, account_id, cycle,
        next_due_date, next_due_jalali, remind_days_before, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.title.trim(),
      Math.abs(Number(input.amount)),
      input.currency || 'IRT',
      input.scope || 'business',
      input.category_id ?? null,
      input.account_id,
      input.cycle || 'monthly',
      dueIso,
      dueJalali,
      input.remind_days_before ?? 3,
      (input.notes || '').trim(),
    );
  const id = Number(res.lastInsertRowid);
  return listRecurringExpenses().find((r) => r.id === id)!;
}

export function payRecurringExpense(
  id: number,
  options?: { exchange_rate?: number; date_iso?: string },
): { recurring: RecurringExpense; transaction: Transaction } {
  const db = getDb();
  const rec = listRecurringExpenses().find((r) => r.id === id);
  if (!rec) throw new Error('هزینه تکرارشونده یافت نشد.');

  const payDate = (options?.date_iso || getTodayIso()).slice(0, 10);
  const tx = createTransaction({
    kind: 'expense',
    scope: rec.scope,
    title: rec.title,
    description: rec.notes ? `پرداخت دوره‌ای — ${rec.notes}` : 'پرداخت هزینه تکرارشونده',
    amount: rec.amount,
    currency: rec.currency,
    exchange_rate: options?.exchange_rate,
    account_id: rec.account_id,
    category_id: rec.category_id,
    date_iso: payDate,
    source: 'recurring',
  });

  const advanced = advanceJalaliDateByCycle(rec.next_due_date, rec.cycle);
  db.prepare(
    'UPDATE recurring_expenses SET next_due_date = ?, next_due_jalali = ?, last_paid_date = ? WHERE id = ?',
  ).run(advanced.nextIso, advanced.nextJalali, payDate, id);

  return {
    recurring: listRecurringExpenses().find((r) => r.id === id)!,
    transaction: tx,
  };
}

export function deleteRecurringExpense(id: number): boolean {
  const db = getDb();
  return db.prepare('DELETE FROM recurring_expenses WHERE id = ?').run(id).changes > 0;
}

export function toggleRecurringExpense(id: number, isActive: boolean): RecurringExpense | null {
  const db = getDb();
  db.prepare('UPDATE recurring_expenses SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, id);
  return listRecurringExpenses().find((r) => r.id === id) ?? null;
}

// ---------- DEBTS & RECEIVABLES ----------

export function listDebts(): Debt[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT * FROM debts
       ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'partial' THEN 1 ELSE 2 END, id DESC`,
    )
    .all() as unknown as Debt[];
}

export function createDebt(input: {
  type: DebtType;
  person_name: string;
  title: string;
  amount: number;
  currency?: Currency;
  exchange_rate?: number;
  due_date_iso?: string | null;
  notes?: string;
}): Debt {
  const db = getDb();
  const currency = input.currency || 'IRT';
  const rate =
    currency === 'IRT' ? 1 : input.exchange_rate && input.exchange_rate > 0 ? input.exchange_rate : getRateForCurrency(currency);
  const dueIso = input.due_date_iso ? input.due_date_iso.slice(0, 10) : null;
  const dueJalali = dueIso ? isoToJalali(dueIso).formatted : null;

  const res = db
    .prepare(
      `INSERT INTO debts (type, person_name, title, amount, paid_amount, currency, exchange_rate, due_date_iso, due_date_jalali, status, notes)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, 'open', ?)`,
    )
    .run(
      input.type,
      input.person_name.trim(),
      input.title.trim(),
      Math.abs(Number(input.amount)),
      currency,
      rate,
      dueIso,
      dueJalali,
      (input.notes || '').trim(),
    );
  return db.prepare('SELECT * FROM debts WHERE id = ?').get(Number(res.lastInsertRowid)) as unknown as Debt;
}

export function settleDebtPayment(
  id: number,
  input: {
    payment_amount: number;
    record_transaction?: boolean;
    account_id?: number;
    scope?: 'business' | 'personal';
    exchange_rate?: number;
    date_iso?: string;
  },
): { debt: Debt; transaction?: Transaction } {
  const db = getDb();
  const debt = db.prepare('SELECT * FROM debts WHERE id = ?').get(id) as unknown as Debt | undefined;
  if (!debt) throw new Error('رکورد بدهی/طلب یافت نشد.');

  const pay = Math.abs(Number(input.payment_amount));
  if (!Number.isFinite(pay) || pay <= 0) throw new Error('مبلغ تسویه معتبر نیست.');

  const newPaid = Math.min(debt.amount, Number((debt.paid_amount + pay).toFixed(4)));
  const status: DebtStatus = newPaid >= debt.amount - 0.0001 ? 'settled' : 'partial';

  db.prepare('UPDATE debts SET paid_amount = ?, status = ? WHERE id = ?').run(newPaid, status, id);

  let tx: Transaction | undefined;
  if (input.record_transaction && input.account_id) {
    tx = createTransaction({
      kind: debt.type === 'receivable' ? 'income' : 'expense',
      scope: input.scope || 'personal',
      title:
        debt.type === 'receivable'
          ? `دریافت طلب از ${debt.person_name} (${debt.title})`
          : `پرداخت بدهی به ${debt.person_name} (${debt.title})`,
      description: debt.notes,
      amount: pay,
      currency: debt.currency,
      exchange_rate: input.exchange_rate || debt.exchange_rate,
      account_id: input.account_id,
      date_iso: input.date_iso || getTodayIso(),
      source: 'debt',
    });
  }

  const updated = db.prepare('SELECT * FROM debts WHERE id = ?').get(id) as unknown as Debt;
  return { debt: updated, transaction: tx };
}

export function deleteDebt(id: number): boolean {
  const db = getDb();
  return db.prepare('DELETE FROM debts WHERE id = ?').run(id).changes > 0;
}

// ---------- DASHBOARD & METRICS ----------

function computePeriodTotals(txs: Transaction[]) {
  let total_income_irt = 0;
  let business_income_irt = 0;
  let personal_income_irt = 0;
  let business_expense_irt = 0;
  let personal_expense_irt = 0;
  let crypto_income_usd = 0;
  let crypto_expense_usd = 0;
  const usdRate = getDefaultUsdRate();

  for (const tx of txs) {
    if (tx.kind === 'transfer') continue;
    const isForeign = tx.currency !== 'IRT';
    const usdEq =
      tx.currency === 'USD' || tx.currency === 'USDT' ? tx.amount : isForeign ? tx.amount_irt / usdRate : 0;

    if (tx.kind === 'income') {
      total_income_irt += tx.amount_irt;
      if (tx.scope === 'business') business_income_irt += tx.amount_irt;
      else personal_income_irt += tx.amount_irt;
      if (isForeign) crypto_income_usd += usdEq;
    } else if (tx.kind === 'expense') {
      if (tx.scope === 'business') business_expense_irt += tx.amount_irt;
      else personal_expense_irt += tx.amount_irt;
      if (isForeign) crypto_expense_usd += usdEq;
    }
  }

  const total_expense_irt = business_expense_irt + personal_expense_irt;
  const business_net_profit_irt = business_income_irt - business_expense_irt;
  const overall_net_irt = total_income_irt - total_expense_irt;
  const saving_rate_percent =
    total_income_irt > 0 ? Number(((overall_net_irt / total_income_irt) * 100).toFixed(1)) : 0;

  return {
    total_income_irt,
    business_income_irt,
    personal_income_irt,
    business_expense_irt,
    personal_expense_irt,
    total_expense_irt,
    business_net_profit_irt,
    overall_net_irt,
    saving_rate_percent,
    crypto_income_usd: Number(crypto_income_usd.toFixed(2)),
    crypto_expense_usd: Number(crypto_expense_usd.toFixed(2)),
    crypto_net_usd: Number((crypto_income_usd - crypto_expense_usd).toFixed(2)),
    transaction_count: txs.filter((t) => t.kind !== 'transfer').length,
  };
}

function pctChange(curr: number, prev: number): number | null {
  if (prev === 0) return null;
  return Number((((curr - prev) / Math.abs(prev)) * 100).toFixed(1));
}

function buildBreakdown(
  txs: Transaction[],
  kind: 'income' | 'expense',
  scopeFilter?: 'business' | 'personal',
): CategoryBreakdownItem[] {
  const filtered = txs.filter(
    (t) => t.kind === kind && (!scopeFilter || t.scope === scopeFilter),
  );
  const grandTotal = filtered.reduce((acc, t) => acc + t.amount_irt, 0);
  const map = new Map<string, CategoryBreakdownItem>();

  for (const t of filtered) {
    const key = t.category_id ? String(t.category_id) : `uncat_${t.scope}`;
    const existing = map.get(key);
    const usdNative = t.currency === 'USD' || t.currency === 'USDT' ? t.amount : 0;
    if (existing) {
      existing.total_irt += t.amount_irt;
      existing.total_usd_native = Number((existing.total_usd_native + usdNative).toFixed(2));
      existing.count += 1;
    } else {
      map.set(key, {
        category_id: t.category_id,
        name: t.category_name || (t.scope === 'business' ? 'سایر کاری' : 'سایر شخصی'),
        scope: t.scope,
        type: kind,
        color: t.category_color || (t.scope === 'business' ? '#f59e0b' : '#f43f5e'),
        icon: t.category_icon || 'tag',
        total_irt: t.amount_irt,
        total_usd_native: Number(usdNative.toFixed(2)),
        count: 1,
        percentage: 0,
      });
    }
  }

  return Array.from(map.values())
    .map((item) => ({
      ...item,
      percentage: grandTotal > 0 ? Number(((item.total_irt / grandTotal) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.total_irt - a.total_irt);
}

export function getDashboardSummary(jy: number, jm: number): DashboardSummary {
  const range = jalaliMonthDateRange(jy, jm);
  const monthName = PERSIAN_MONTHS[jm - 1] ?? '';
  const txs = listTransactions({ jalali_year: jy, jalali_month: jm, limit: 2000 });
  const kpis = computePeriodTotals(txs);

  // Previous Shamsi month for comparison
  const prev = prevJalaliMonth(jy, jm);
  const prevTxs = listTransactions({ jalali_year: prev.jy, jalali_month: prev.jm, limit: 2000 });
  const prevKpis = computePeriodTotals(prevTxs);
  const prevLabel = `${PERSIAN_MONTHS[prev.jm - 1] ?? ''} ${prev.jy}`;

  // Daily series across the Shamsi month
  const dailyMap = new Map<number, DailySeriesPoint>();
  for (let d = 1; d <= range.daysInMonth; d++) {
    const jDate = `${jy}/${String(jm).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
    dailyMap.set(d, {
      day: d,
      jalali_date: jDate,
      date_iso: '',
      income_irt: 0,
      business_expense_irt: 0,
      personal_expense_irt: 0,
      total_expense_irt: 0,
    });
  }
  for (const t of txs) {
    if (t.kind === 'transfer') continue;
    const pt = dailyMap.get(t.jalali_day);
    if (!pt) continue;
    pt.date_iso = t.date_iso;
    if (t.kind === 'income') {
      pt.income_irt += t.amount_irt;
    } else if (t.kind === 'expense') {
      if (t.scope === 'business') pt.business_expense_irt += t.amount_irt;
      else pt.personal_expense_irt += t.amount_irt;
      pt.total_expense_irt += t.amount_irt;
    }
  }

  const upcoming = listRecurringExpenses().filter(
    (r) => r.is_active === 1 && (r.days_until_due ?? 99) <= 10,
  );

  const debts = listDebts().filter((d) => d.status !== 'settled');
  const rates = getCurrencyRates();
  let total_receivable_irt = 0;
  let total_payable_irt = 0;
  for (const d of debts) {
    const remaining = Math.max(0, d.amount - d.paid_amount);
    const rate = d.currency === 'IRT' ? 1 : rates[d.currency] || d.exchange_rate;
    const remIrt = Math.round(remaining * rate);
    if (d.type === 'receivable') total_receivable_irt += remIrt;
    else total_payable_irt += remIrt;
  }

  return {
    period: {
      jalali_year: jy,
      jalali_month: jm,
      month_name: monthName,
      start_iso: range.startIso,
      end_iso: range.endIso,
      label: `${monthName} ${jy}`,
    },
    default_usd_rate: getDefaultUsdRate(),
    kpis,
    comparison_prev_month: {
      prev_label: prevLabel,
      income_change_pct: pctChange(kpis.total_income_irt, prevKpis.total_income_irt),
      business_expense_change_pct: pctChange(kpis.business_expense_irt, prevKpis.business_expense_irt),
      personal_expense_change_pct: pctChange(kpis.personal_expense_irt, prevKpis.personal_expense_irt),
      net_change_pct: pctChange(kpis.overall_net_irt, prevKpis.overall_net_irt),
      prev_total_income_irt: prevKpis.total_income_irt,
      prev_business_expense_irt: prevKpis.business_expense_irt,
      prev_personal_expense_irt: prevKpis.personal_expense_irt,
      prev_overall_net_irt: prevKpis.overall_net_irt,
    },
    daily_series: Array.from(dailyMap.values()),
    business_expense_breakdown: buildBreakdown(txs, 'expense', 'business'),
    personal_expense_breakdown: buildBreakdown(txs, 'expense', 'personal'),
    income_breakdown: buildBreakdown(txs, 'income'),
    accounts: listAccounts(),
    upcoming_recurring: upcoming,
    debts_summary: {
      total_receivable_irt,
      total_payable_irt,
      open_count: debts.length,
    },
  };
}

// ---------- AI REPORTS ----------

export function listAIReports(): AIReport[] {
  const db = getDb();
  return db
    .prepare('SELECT * FROM ai_reports ORDER BY id DESC LIMIT 50')
    .all() as unknown as AIReport[];
}

export function saveAIReport(input: {
  jalali_year: number;
  jalali_month: number;
  period_label: string;
  model: string;
  summary_json: string;
  report_markdown: string;
}): AIReport {
  const db = getDb();
  const res = db
    .prepare(
      `INSERT INTO ai_reports (jalali_year, jalali_month, period_label, model, summary_json, report_markdown)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.jalali_year,
      input.jalali_month,
      input.period_label,
      input.model,
      input.summary_json,
      input.report_markdown,
    );
  return db.prepare('SELECT * FROM ai_reports WHERE id = ?').get(Number(res.lastInsertRowid)) as unknown as AIReport;
}

export function deleteAIReport(id: number): boolean {
  const db = getDb();
  return db.prepare('DELETE FROM ai_reports WHERE id = ?').run(id).changes > 0;
}

export function getSmsWebhookSecret(): string {
  let secret = getSetting('sms_webhook_secret').trim();
  if (!secret) {
    secret = crypto.randomBytes(16).toString('hex');
    setSetting('sms_webhook_secret', secret);
  }
  return secret;
}

export function regenerateSmsWebhookSecret(): string {
  const secret = crypto.randomBytes(16).toString('hex');
  setSetting('sms_webhook_secret', secret);
  return secret;
}

// ---------- SMS INBOX ----------

const SMS_SELECT_JOIN = `
  SELECT
    s.*,
    a.name AS account_name,
    c.name AS category_name
  FROM sms_inbox s
  LEFT JOIN accounts a ON s.account_id = a.id
  LEFT JOIN categories c ON s.category_id = c.id
`;

export function listSmsInbox(status?: SmsInboxStatus): SmsInboxItem[] {
  const db = getDb();
  if (status) {
    return db
      .prepare(`${SMS_SELECT_JOIN} WHERE s.status = ? ORDER BY s.id DESC LIMIT 200`)
      .all(status) as unknown as SmsInboxItem[];
  }
  return db
    .prepare(`${SMS_SELECT_JOIN} ORDER BY CASE s.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, s.id DESC LIMIT 200`)
    .all() as unknown as SmsInboxItem[];
}

export function countPendingSms(): number {
  const db = getDb();
  const row = db.prepare("SELECT COUNT(*) as c FROM sms_inbox WHERE status = 'pending'").get() as { c: number };
  return row?.c ?? 0;
}

export function getSmsInboxById(id: number): SmsInboxItem | null {
  const db = getDb();
  const row = db.prepare(`${SMS_SELECT_JOIN} WHERE s.id = ?`).get(id) as unknown as SmsInboxItem | undefined;
  return row ?? null;
}

export function getSmsInboxByTelegramMsgId(msgId: number): SmsInboxItem | null {
  const db = getDb();
  const row = db
    .prepare(`${SMS_SELECT_JOIN} WHERE s.telegram_message_id = ?`)
    .get(msgId) as unknown as SmsInboxItem | undefined;
  return row ?? null;
}

export function findRecentDuplicateSms(rawText: string): SmsInboxItem | null {
  const db = getDb();
  const row = db
    .prepare(
      `${SMS_SELECT_JOIN} WHERE s.raw_text = ? AND s.created_at >= datetime('now', '-2 minutes') ORDER BY s.id DESC LIMIT 1`,
    )
    .get(rawText.trim()) as unknown as SmsInboxItem | undefined;
  return row ?? null;
}

export function createSmsInboxItem(input: {
  sender?: string;
  raw_text: string;
  bank_name?: string;
  kind: TransactionKind;
  scope?: TransactionScope;
  amount_toman: number;
  reported_balance_toman?: number | null;
  account_id?: number | null;
  to_account_id?: number | null;
  category_id?: number | null;
  title?: string;
  description?: string;
  date_iso?: string;
}): SmsInboxItem {
  const db = getDb();
  const dateIso = (input.date_iso || getTodayIso()).slice(0, 10);
  const j = isoToJalali(dateIso);
  const res = db
    .prepare(
      `INSERT INTO sms_inbox (
        sender, raw_text, bank_name, kind, scope, amount_toman, reported_balance_toman,
        account_id, to_account_id, category_id, title, description, date_iso, jalali_date, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
    )
    .run(
      (input.sender || '').trim(),
      input.raw_text.trim(),
      (input.bank_name || '').trim(),
      input.kind,
      input.scope || (input.kind === 'transfer' ? 'neutral' : 'personal'),
      Math.max(0, Math.round(Number(input.amount_toman) || 0)),
      input.reported_balance_toman !== undefined && input.reported_balance_toman !== null
        ? Math.round(Number(input.reported_balance_toman))
        : null,
      input.account_id ?? null,
      input.to_account_id ?? null,
      input.category_id ?? null,
      (input.title || '').trim(),
      (input.description || '').trim(),
      dateIso,
      j.formatted,
    );
  return getSmsInboxById(Number(res.lastInsertRowid))!;
}

export function setSmsTelegramMessageId(id: number, telegramMessageId: number): void {
  const db = getDb();
  db.prepare('UPDATE sms_inbox SET telegram_message_id = ? WHERE id = ?').run(telegramMessageId, id);
}

export function approveSmsInboxItem(
  id: number,
  overrides: {
    title?: string;
    description?: string;
    kind?: TransactionKind;
    scope?: TransactionScope;
    amount_toman?: number;
    account_id?: number;
    to_account_id?: number | null;
    category_id?: number | null;
    date_iso?: string;
  },
): { sms: SmsInboxItem; transaction: Transaction } {
  const db = getDb();
  const item = getSmsInboxById(id);
  if (!item) throw new Error('پیامک یافت نشد.');
  if (item.status === 'approved') throw new Error('این پیامک قبلاً ثبت شده است.');

  const accounts = listAccounts();
  const defaultIrt = accounts.find((a) => a.currency === 'IRT' && a.is_default === 1) || accounts[0];
  const accountId = overrides.account_id ?? item.account_id ?? defaultIrt?.id;
  if (!accountId) throw new Error('حساب بانکی معتبری برای ثبت وجود ندارد.');

  const kind = overrides.kind ?? item.kind;
  const scope: TransactionScope =
    kind === 'transfer' ? 'neutral' : (overrides.scope ?? item.scope ?? 'personal');
  const amount = Math.abs(Number(overrides.amount_toman ?? item.amount_toman));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('مبلغ تراکنش باید بزرگتر از صفر باشد.');
  }

  const title =
    (overrides.title ?? item.title).trim() ||
    (kind === 'income' ? `واریز ${item.bank_name || 'بانکی'}` : `برداشت ${item.bank_name || 'بانکی'}`);
  const description = (overrides.description ?? item.description).trim();
  const dateIso = (overrides.date_iso ?? item.date_iso).slice(0, 10);

  const tx = createTransaction({
    kind,
    scope,
    title,
    description: description || (item.bank_name ? `ثبت از پیامک ${item.bank_name}` : 'ثبت از پیامک بانکی'),
    amount,
    currency: 'IRT',
    exchange_rate: 1,
    account_id: accountId,
    to_account_id: kind === 'transfer' ? (overrides.to_account_id ?? item.to_account_id) : null,
    category_id: kind === 'transfer' ? null : (overrides.category_id !== undefined ? overrides.category_id : item.category_id),
    date_iso: dateIso,
    source: 'sms',
    raw_text: item.raw_text,
  });

  db.prepare(
    `UPDATE sms_inbox SET
      status = 'approved', transaction_id = ?, title = ?, description = ?,
      kind = ?, scope = ?, amount_toman = ?, account_id = ?, to_account_id = ?, category_id = ?
     WHERE id = ?`,
  ).run(
    tx.id,
    title,
    description,
    kind,
    scope,
    amount,
    accountId,
    kind === 'transfer' ? (overrides.to_account_id ?? item.to_account_id) : null,
    kind === 'transfer' ? null : tx.category_id,
    id,
  );

  return { sms: getSmsInboxById(id)!, transaction: tx };
}

export function ignoreSmsInboxItem(id: number): SmsInboxItem | null {
  const db = getDb();
  db.prepare("UPDATE sms_inbox SET status = 'ignored' WHERE id = ?").run(id);
  return getSmsInboxById(id);
}

export function deleteSmsInboxItem(id: number): boolean {
  const db = getDb();
  return db.prepare('DELETE FROM sms_inbox WHERE id = ?').run(id).changes > 0;
}

// ---------- BACKUP / EXPORT ----------

export function exportFullJsonBackup() {
  const db = getDb();
  return {
    version: 1,
    exported_at: new Date().toISOString(),
    accounts: db.prepare('SELECT * FROM accounts').all(),
    categories: db.prepare('SELECT * FROM categories').all(),
    transactions: db.prepare('SELECT * FROM transactions').all(),
    recurring_expenses: db.prepare('SELECT * FROM recurring_expenses').all(),
    debts: db.prepare('SELECT * FROM debts').all(),
    ai_reports: db.prepare('SELECT * FROM ai_reports').all(),
  };
}
