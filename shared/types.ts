export type Currency = 'IRT' | 'USD' | 'USDT' | 'TON' | 'TRX';

export type AccountType = 'bank' | 'cash' | 'crypto_wallet' | 'usd_wallet';

export type TransactionKind = 'income' | 'expense' | 'transfer';

export type TransactionScope = 'business' | 'personal' | 'neutral';

export type TransactionSource = 'web' | 'web_ai' | 'telegram' | 'sms' | 'recurring' | 'debt';

export type SmsInboxStatus = 'pending' | 'approved' | 'ignored';

export interface SmsInboxItem {
  id: number;
  sender: string;
  raw_text: string;
  bank_name: string;
  kind: TransactionKind;
  scope: TransactionScope;
  amount_toman: number;
  reported_balance_toman: number | null;
  account_id: number | null;
  to_account_id: number | null;
  category_id: number | null;
  title: string;
  description: string;
  date_iso: string;
  jalali_date: string;
  status: SmsInboxStatus;
  transaction_id: number | null;
  telegram_message_id: number | null;
  created_at: string;
  // Joined
  account_name?: string | null;
  category_name?: string | null;
}

export type RecurringCycle = 'weekly' | 'monthly' | 'yearly';

export type DebtType = 'receivable' | 'payable';
export type DebtStatus = 'open' | 'partial' | 'settled';

export interface Account {
  id: number;
  name: string;
  type: AccountType;
  currency: Currency;
  initial_balance: number;
  balance: number;
  balance_irt: number;
  icon: string;
  color: string;
  is_default: number;
  created_at: string;
}

export interface Category {
  id: number;
  name: string;
  type: 'income' | 'expense';
  scope: 'business' | 'personal';
  icon: string;
  color: string;
  is_system: number;
}

export interface Transaction {
  id: number;
  kind: TransactionKind;
  scope: TransactionScope;
  title: string;
  description: string;
  amount: number;
  currency: Currency;
  exchange_rate: number;
  amount_irt: number;
  account_id: number;
  to_account_id: number | null;
  to_amount: number | null;
  category_id: number | null;
  date_iso: string;
  jalali_year: number;
  jalali_month: number;
  jalali_day: number;
  jalali_date: string;
  source: TransactionSource;
  raw_text: string | null;
  created_at: string;
  // Joined fields
  account_name?: string;
  account_currency?: Currency;
  to_account_name?: string | null;
  to_account_currency?: Currency | null;
  category_name?: string | null;
  category_icon?: string | null;
  category_color?: string | null;
}

export interface RecurringExpense {
  id: number;
  title: string;
  amount: number;
  currency: Currency;
  scope: 'business' | 'personal';
  category_id: number | null;
  account_id: number;
  cycle: RecurringCycle;
  next_due_date: string;
  next_due_jalali: string;
  remind_days_before: number;
  is_active: number;
  last_paid_date: string | null;
  notes: string;
  created_at: string;
  // Joined / computed
  category_name?: string | null;
  account_name?: string | null;
  days_until_due?: number;
}

export interface Debt {
  id: number;
  type: DebtType;
  person_name: string;
  title: string;
  amount: number;
  paid_amount: number;
  currency: Currency;
  exchange_rate: number;
  due_date_iso: string | null;
  due_date_jalali: string | null;
  status: DebtStatus;
  notes: string;
  created_at: string;
}

export interface AIReport {
  id: number;
  jalali_year: number;
  jalali_month: number;
  period_label: string;
  model: string;
  summary_json: string;
  report_markdown: string;
  created_at: string;
}

export interface ParsedTransactionDraft {
  kind: TransactionKind;
  scope: TransactionScope;
  title: string;
  description: string;
  amount: number;
  currency: Currency;
  exchange_rate: number;
  account_id: number;
  to_account_id?: number | null;
  to_amount?: number | null;
  category_id?: number | null;
  date_iso: string;
  confidence?: number;
  parser: 'gemini' | 'local';
}

export interface CategoryBreakdownItem {
  category_id: number | null;
  name: string;
  scope: TransactionScope;
  type: 'income' | 'expense';
  color: string;
  icon: string;
  total_irt: number;
  total_usd_native: number;
  count: number;
  percentage: number;
}

export interface DailySeriesPoint {
  day: number;
  jalali_date: string;
  date_iso: string;
  income_irt: number;
  business_expense_irt: number;
  personal_expense_irt: number;
  total_expense_irt: number;
}

export interface DashboardSummary {
  period: {
    jalali_year: number;
    jalali_month: number;
    month_name: string;
    start_iso: string;
    end_iso: string;
    label: string;
  };
  default_usd_rate: number;
  kpis: {
    total_income_irt: number;
    business_income_irt: number;
    personal_income_irt: number;
    business_expense_irt: number;
    personal_expense_irt: number;
    total_expense_irt: number;
    business_net_profit_irt: number;
    overall_net_irt: number;
    saving_rate_percent: number;
    // Wallet / Foreign currency native totals in period
    crypto_income_usd: number;
    crypto_expense_usd: number;
    crypto_net_usd: number;
    transaction_count: number;
  };
  comparison_prev_month: {
    prev_label: string;
    income_change_pct: number | null;
    business_expense_change_pct: number | null;
    personal_expense_change_pct: number | null;
    net_change_pct: number | null;
    prev_total_income_irt: number;
    prev_business_expense_irt: number;
    prev_personal_expense_irt: number;
    prev_overall_net_irt: number;
  };
  daily_series: DailySeriesPoint[];
  business_expense_breakdown: CategoryBreakdownItem[];
  personal_expense_breakdown: CategoryBreakdownItem[];
  income_breakdown: CategoryBreakdownItem[];
  accounts: Account[];
  upcoming_recurring: RecurringExpense[];
  debts_summary: {
    total_receivable_irt: number;
    total_payable_irt: number;
    open_count: number;
  };
}

export interface AppSettingsView {
  gemini_configured: boolean;
  gemini_api_key_masked: string;
  gemini_model: string;
  telegram_configured: boolean;
  telegram_bot_token_masked: string;
  telegram_allowed_users: string;
  telegram_reminders_enabled: boolean;
  telegram_reminder_chat_id: string;
  default_usd_rate: number;
  currency_rates: Record<Currency, number>;
  auto_rates_enabled: boolean;
  rates_updated_at: string;
  rates_source: string;
  telegram_bot_status: {
    running: boolean;
    username: string | null;
    last_error: string | null;
  };
  sms_webhook_secret: string;
  pending_sms_count: number;
}
