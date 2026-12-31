import type {
  Account,
  AIReport,
  AppSettingsView,
  Category,
  Currency,
  DashboardSummary,
  Debt,
  ParsedTransactionDraft,
  RecurringExpense,
  SmsInboxItem,
  Transaction,
  TransactionKind,
  TransactionScope,
} from '../../shared/types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `خطای سرور (${res.status})`);
  }
  return data as T;
}

export const api = {
  getAuthStatus: () => request<{ enabled: boolean; authenticated: boolean }>('/api/auth/status'),
  login: (password: string) =>
    request<{ ok: boolean }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ password }) }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  setPassword: (password: string) =>
    request<{ ok: boolean; enabled: boolean }>('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  getDashboard: (year: number, month: number) =>
    request<DashboardSummary>(`/api/dashboard?year=${year}&month=${month}`),

  getAccounts: () => request<Account[]>('/api/accounts'),
  createAccount: (body: {
    name: string;
    type: Account['type'];
    currency: Currency;
    initial_balance?: number;
    color?: string;
    is_default?: boolean;
  }) => request<Account>('/api/accounts', { method: 'POST', body: JSON.stringify(body) }),
  updateAccount: (id: number, body: Partial<Account> & { current_balance?: number }) =>
    request<Account>(`/api/accounts/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteAccount: (id: number) => request<{ ok: boolean }>(`/api/accounts/${id}`, { method: 'DELETE' }),

  getCategories: () => request<Category[]>('/api/categories'),
  createCategory: (body: {
    name: string;
    type: 'income' | 'expense';
    scope: 'business' | 'personal';
    color?: string;
  }) => request<Category>('/api/categories', { method: 'POST', body: JSON.stringify(body) }),
  deleteCategory: (id: number) => request<{ ok: boolean }>(`/api/categories/${id}`, { method: 'DELETE' }),

  getTransactions: (params: {
    year?: number;
    month?: number;
    kind?: TransactionKind | '';
    scope?: TransactionScope | '';
    account_id?: number | '';
    category_id?: number | '';
    search?: string;
    limit?: number;
  }) => {
    const sp = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '' && v !== null) sp.set(k, String(v));
    });
    return request<Transaction[]>(`/api/transactions?${sp.toString()}`);
  },
  createTransaction: (body: Record<string, unknown>) =>
    request<Transaction>('/api/transactions', { method: 'POST', body: JSON.stringify(body) }),
  createTransactionsBatch: (items: Array<Record<string, unknown>>) =>
    request<{ count: number; transactions: Transaction[] }>('/api/transactions/batch', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),
  updateTransaction: (id: number, body: Record<string, unknown>) =>
    request<Transaction>(`/api/transactions/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteTransaction: (id: number) =>
    request<{ ok: boolean }>(`/api/transactions/${id}`, { method: 'DELETE' }),

  getRecurring: () => request<RecurringExpense[]>('/api/recurring'),
  createRecurring: (body: Record<string, unknown>) =>
    request<RecurringExpense>('/api/recurring', { method: 'POST', body: JSON.stringify(body) }),
  payRecurring: (id: number, body?: Record<string, unknown>) =>
    request<{ recurring: RecurringExpense; transaction: Transaction }>(`/api/recurring/${id}/pay`, {
      method: 'POST',
      body: JSON.stringify(body || {}),
    }),
  toggleRecurring: (id: number, is_active: boolean) =>
    request<RecurringExpense>(`/api/recurring/${id}/toggle`, {
      method: 'PATCH',
      body: JSON.stringify({ is_active }),
    }),
  deleteRecurring: (id: number) =>
    request<{ ok: boolean }>(`/api/recurring/${id}`, { method: 'DELETE' }),

  getDebts: () => request<Debt[]>('/api/debts'),
  createDebt: (body: Record<string, unknown>) =>
    request<Debt>('/api/debts', { method: 'POST', body: JSON.stringify(body) }),
  settleDebt: (id: number, body: Record<string, unknown>) =>
    request<{ debt: Debt; transaction?: Transaction }>(`/api/debts/${id}/settle`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteDebt: (id: number) => request<{ ok: boolean }>(`/api/debts/${id}`, { method: 'DELETE' }),

  aiParse: (text: string) =>
    request<{ drafts: ParsedTransactionDraft[]; parser: 'gemini' | 'local'; warning?: string }>(
      '/api/ai/parse',
      { method: 'POST', body: JSON.stringify({ text }) },
    ),
  getAIReports: () => request<AIReport[]>('/api/ai/reports'),
  aiAnalyze: (year: number, month: number, custom_focus?: string) =>
    request<AIReport>('/api/ai/analyze', {
      method: 'POST',
      body: JSON.stringify({ year, month, custom_focus }),
    }),
  aiPrompt: (year: number, month: number, custom_focus?: string) =>
    request<{ prompt: string; period_label: string; transaction_count: number }>('/api/ai/prompt', {
      method: 'POST',
      body: JSON.stringify({ year, month, custom_focus }),
    }),
  deleteAIReport: (id: number) =>
    request<{ ok: boolean }>(`/api/ai/reports/${id}`, { method: 'DELETE' }),
  aiTest: (api_key?: string, model?: string) =>
    request<{ ok: boolean; model: string; reply?: string; error?: string }>('/api/ai/test', {
      method: 'POST',
      body: JSON.stringify({ api_key, model }),
    }),
  getAIModels: () => request<Array<{ id: string; label: string }>>('/api/ai/models'),

  getSettings: () => request<AppSettingsView>('/api/settings'),
  updateSettings: (body: Record<string, unknown>) =>
    request<AppSettingsView>('/api/settings', { method: 'PUT', body: JSON.stringify(body) }),
  startTelegram: () =>
    request<{ ok: boolean; username?: string | null; error?: string; status: AppSettingsView['telegram_bot_status'] }>(
      '/api/telegram/start',
      { method: 'POST' },
    ),
  stopTelegram: () =>
    request<{ ok: boolean; status: AppSettingsView['telegram_bot_status'] }>('/api/telegram/stop', {
      method: 'POST',
    }),

  getSmsInbox: (status?: string) =>
    request<SmsInboxItem[]>(status ? `/api/sms?status=${status}` : '/api/sms'),
  testSms: (text: string, sender?: string) =>
    request<{ ok: boolean; duplicate: boolean; skipped?: boolean; message?: string; item: SmsInboxItem | null }>('/api/sms/test', {
      method: 'POST',
      body: JSON.stringify({ text, sender }),
    }),
  approveSms: (id: number, body: Record<string, unknown>) =>
    request<{ sms: SmsInboxItem; transaction: Transaction }>(`/api/sms/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  ignoreSms: (id: number) =>
    request<SmsInboxItem>(`/api/sms/${id}/ignore`, { method: 'POST' }),
  deleteSms: (id: number) =>
    request<{ ok: boolean }>(`/api/sms/${id}`, { method: 'DELETE' }),
  regenerateWebhookSecret: () =>
    request<{ sms_webhook_secret: string }>('/api/settings/regenerate-webhook', { method: 'POST' }),
  refreshRates: () =>
    request<{
      ok: boolean;
      rates: Record<Currency, number>;
      updated_at: string;
      source: string;
      error?: string;
    }>('/api/rates/refresh', { method: 'POST' }),
  checkUpdate: () =>
    request<{
      ok: boolean;
      repo: string;
      current_version: string;
      current_commit: string;
      latest_commit: string;
      latest_message: string;
      latest_date: string;
      update_available: boolean;
      updating: boolean;
      error?: string;
    }>('/api/system/update/check'),
  applyUpdate: () =>
    request<{ ok: boolean; updated_to?: string; restarting?: boolean; error?: string }>(
      '/api/system/update/apply',
      { method: 'POST' },
    ),
};
