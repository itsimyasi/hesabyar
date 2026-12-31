import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import * as XLSX from 'xlsx';
import type { AppSettingsView, Currency, TransactionKind, TransactionScope } from '../shared/types.js';
import {
  approveSmsInboxItem,
  countPendingSms,
  createAccount,
  createCategory,
  createDebt,
  createRecurringExpense,
  createSmsInboxItem,
  createTransaction,
  DB_PATH,
  deleteAccount,
  deleteAIReport,
  deleteCategory,
  deleteDebt,
  deleteRecurringExpense,
  deleteSmsInboxItem,
  deleteTransaction,
  exportFullJsonBackup,
  findRecentDuplicateSms,
  getCurrencyRates,
  getDashboardSummary,
  getDefaultUsdRate,
  getEffectiveGeminiKey,
  getEffectiveTelegramToken,
  getSetting,
  getSmsWebhookSecret,
  ignoreSmsInboxItem,
  listAccounts,
  listAIReports,
  listCategories,
  listDebts,
  listRecurringExpenses,
  listSmsInbox,
  listTransactions,
  payRecurringExpense,
  regenerateSmsWebhookSecret,
  setSetting,
  settleDebtPayment,
  toggleRecurringExpense,
  updateAccount,
  updateTransaction,
} from './db.js';
import {
  parseIranianBankSms,
  suggestCategoryAndScopeFromNote,
} from './smsParser.js';
import { refreshLiveExchangeRates } from './rates.js';
import { applyGithubUpdate, checkForGithubUpdate } from './updater.js';
import {
  ALLOWED_GEMINI_MODELS,
  buildCopyableGeminiAppPrompt,
  generateMonthlyAnalysis,
  getActiveGeminiModel,
  parseNaturalLanguageTransactions,
  testGeminiConnection,
} from './gemini.js';
import { telegramBot } from './telegram.js';
import {
  checkLoginRateLimit,
  clearLoginFailures,
  clearSessionCookie,
  getAppPassword,
  isAuthEnabled,
  isRequestAuthenticated,
  recordLoginFailure,
  requireAuthMiddleware,
  setAppPassword,
  setSessionCookie,
} from './auth.js';
import { getTodayJalali, parseJalaliStringToIso } from '../shared/jalali.js';

function maskSecret(s: string): string {
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••••••${s.slice(-4)}`;
}

function buildSettingsView(): AppSettingsView {
  const gKey = getEffectiveGeminiKey();
  const tToken = getEffectiveTelegramToken();
  return {
    gemini_configured: gKey.length > 0,
    gemini_api_key_masked: maskSecret(gKey),
    gemini_model: getActiveGeminiModel(),
    telegram_configured: tToken.length > 0,
    telegram_bot_token_masked: maskSecret(tToken),
    telegram_allowed_users: getSetting('telegram_allowed_users'),
    telegram_reminders_enabled: getSetting('telegram_reminders_enabled') === 'true',
    telegram_reminder_chat_id: getSetting('telegram_reminder_chat_id'),
    default_usd_rate: getDefaultUsdRate(),
    currency_rates: getCurrencyRates(),
    auto_rates_enabled: getSetting('auto_rates_enabled') !== 'false',
    rates_updated_at: getSetting('rates_updated_at'),
    rates_source: getSetting('rates_source'),
    telegram_bot_status: telegramBot.getStatus(),
    sms_webhook_secret: getSmsWebhookSecret(),
    pending_sms_count: countPendingSms(),
  };
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  // Auth status & login/logout
  router.get('/auth/status', (req, res) => {
    res.json({
      enabled: isAuthEnabled(),
      authenticated: isRequestAuthenticated(req),
    });
  });

  router.post('/auth/login', (req, res) => {
    const ip = String(req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
    const limit = checkLoginRateLimit(ip);
    if (!limit.allowed) {
      return res.status(429).json({
        error: `تعداد تلاش‌های ناموفق زیاد بود. لطفاً ${limit.retryAfterSec} ثانیه صبر کنید.`,
      });
    }
    const pass = String(req.body?.password || '').trim();
    const expected = getAppPassword();
    if (!expected || pass === expected) {
      clearLoginFailures(ip);
      setSessionCookie(req, res);
      return res.json({ ok: true });
    }
    recordLoginFailure(ip);
    return res.status(401).json({ error: 'رمز عبور اشتباه است.' });
  });

  router.post('/auth/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  router.post('/auth/password', (req, res) => {
    if (!isRequestAuthenticated(req)) {
      return res.status(401).json({ error: 'دسترسی غیرمجاز' });
    }
    const newPass = String(req.body?.password || '').trim();
    setAppPassword(newPass);
    if (newPass) setSessionCookie(req, res);
    else clearSessionCookie(res);
    res.json({ ok: true, enabled: isAuthEnabled() });
  });

  // Protect all remaining API endpoints when APP_PASSWORD is set
  router.use(requireAuthMiddleware);

  // Health & bootstrap meta
  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      today_jalali: getTodayJalali(),
      telegram: telegramBot.getStatus(),
    });
  });

  function parseValidJalaliPeriod(yearRaw: unknown, monthRaw: unknown) {
    const todayJ = getTodayJalali();
    const yNum = Number(yearRaw);
    const mNum = Number(monthRaw);
    const jy = Number.isInteger(yNum) && yNum >= 1300 && yNum <= 1500 ? yNum : todayJ.jy;
    const jm = Number.isInteger(mNum) && mNum >= 1 && mNum <= 12 ? mNum : todayJ.jm;
    return { jy, jm };
  }

  // Dashboard
  router.get('/dashboard', (req, res) => {
    const { jy, jm } = parseValidJalaliPeriod(req.query.year, req.query.month);
    const summary = getDashboardSummary(jy, jm);
    res.json(summary);
  });

  // Accounts
  router.get('/accounts', (_req, res) => {
    res.json(listAccounts());
  });

  router.post('/accounts', (req, res) => {
    try {
      const acc = createAccount(req.body);
      res.status(201).json(acc);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در ایجاد حساب' });
    }
  });

  router.patch('/accounts/:id', (req, res) => {
    const updated = updateAccount(Number(req.params.id), req.body);
    if (!updated) return res.status(404).json({ error: 'حساب یافت نشد' });
    res.json(updated);
  });

  router.delete('/accounts/:id', (req, res) => {
    const result = deleteAccount(Number(req.params.id));
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true });
  });

  // Nightly Sweep / Consolidate balances from one or more source accounts into a destination account
  router.post('/accounts/sweep', (req, res) => {
    try {
      const fromIds: number[] = Array.isArray(req.body?.from_account_ids)
        ? req.body.from_account_ids.map(Number).filter((n: number) => Number.isFinite(n) && n > 0)
        : [];
      const toAccountId = Number(req.body?.to_account_id);
      const customAmounts: Record<string, number> = req.body?.amounts || {};
      const title = String(req.body?.title || 'تجمیع / انتقال موجودی حساب').trim();
      const dateIso = typeof req.body?.date_iso === 'string' ? req.body.date_iso : undefined;

      if (!toAccountId || fromIds.length === 0) {
        return res.status(400).json({ error: 'حداقل یک حساب مبدأ و یک حساب مقصد انتخاب کنید.' });
      }

      const accounts = listAccounts();
      const dest = accounts.find((a) => a.id === toAccountId);
      if (!dest) return res.status(404).json({ error: 'حساب مقصد یافت نشد.' });

      const created = [];
      for (const fid of fromIds) {
        if (fid === toAccountId) continue;
        const src = accounts.find((a) => a.id === fid);
        if (!src) continue;
        const amt =
          customAmounts[String(fid)] !== undefined
            ? Number(customAmounts[String(fid)])
            : src.balance;
        if (!Number.isFinite(amt) || amt <= 0) continue;

        const tx = createTransaction({
          kind: 'transfer',
          scope: 'neutral',
          title: `${title} (${src.name} ← ${dest.name})`,
          description: 'انتقال داخلی / تجمیع حساب‌ها',
          amount: amt,
          currency: src.currency,
          account_id: src.id,
          to_account_id: dest.id,
          date_iso: dateIso,
          source: 'web',
        });
        created.push(tx);
      }

      if (created.length === 0) {
        return res.status(400).json({ error: 'موجودی مثبتی در حساب‌های انتخاب‌شده برای انتقال وجود ندارد.' });
      }
      res.status(201).json({ count: created.length, transactions: created });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در تجمیع حساب‌ها' });
    }
  });

  // Categories
  router.get('/categories', (_req, res) => {
    res.json(listCategories());
  });

  router.post('/categories', (req, res) => {
    try {
      const cat = createCategory(req.body);
      res.status(201).json(cat);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در ایجاد دسته‌بندی' });
    }
  });

  router.delete('/categories/:id', (req, res) => {
    const ok = deleteCategory(Number(req.params.id));
    if (!ok) return res.status(404).json({ error: 'دسته‌بندی یافت نشد' });
    res.json({ ok: true });
  });

  // Transactions
  router.get('/transactions', (req, res) => {
    const q = req.query;
    const txs = listTransactions({
      jalali_year: q.year ? Number(q.year) : undefined,
      jalali_month: q.month ? Number(q.month) : undefined,
      start_iso: typeof q.start_iso === 'string' ? q.start_iso : undefined,
      end_iso: typeof q.end_iso === 'string' ? q.end_iso : undefined,
      kind: typeof q.kind === 'string' && q.kind ? (q.kind as TransactionKind) : undefined,
      scope: typeof q.scope === 'string' && q.scope ? (q.scope as TransactionScope) : undefined,
      account_id: q.account_id ? Number(q.account_id) : undefined,
      category_id: q.category_id ? Number(q.category_id) : undefined,
      currency: typeof q.currency === 'string' && q.currency ? (q.currency as Currency) : undefined,
      search: typeof q.search === 'string' ? q.search : undefined,
      limit: q.limit ? Number(q.limit) : undefined,
    });
    res.json(txs);
  });

  router.post('/transactions', (req, res) => {
    try {
      const body = { ...req.body };
      if (body.jalali_date && !body.date_iso) {
        const parsed = parseJalaliStringToIso(body.jalali_date);
        if (parsed) body.date_iso = parsed;
      }
      const tx = createTransaction(body);
      res.status(201).json(tx);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در ثبت تراکنش' });
    }
  });

  router.post('/transactions/batch', (req, res) => {
    try {
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      if (items.length === 0) {
        return res.status(400).json({ error: 'لیست تراکنش‌ها خالی است.' });
      }
      const created = items.map((item: unknown) =>
        createTransaction(item as Parameters<typeof createTransaction>[0]),
      );
      res.status(201).json({ count: created.length, transactions: created });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در ثبت گروهی' });
    }
  });

  router.patch('/transactions/:id', (req, res) => {
    try {
      const body = { ...req.body };
      if (body.jalali_date && !body.date_iso) {
        const parsed = parseJalaliStringToIso(body.jalali_date);
        if (parsed) body.date_iso = parsed;
      }
      const tx = updateTransaction(Number(req.params.id), body);
      if (!tx) return res.status(404).json({ error: 'تراکنش یافت نشد' });
      res.json(tx);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در ویرایش' });
    }
  });

  router.delete('/transactions/:id', (req, res) => {
    const ok = deleteTransaction(Number(req.params.id));
    if (!ok) return res.status(404).json({ error: 'تراکنش یافت نشد' });
    res.json({ ok: true });
  });

  // Export transactions as Excel (.xlsx) or CSV (excludes self-transfers by default)
  router.get('/transactions/export', (req, res) => {
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const year = req.query.year ? Number(req.query.year) : undefined;
    const month = req.query.month ? Number(req.query.month) : undefined;
    const includeTransfers = req.query.include_transfers === 'true';
    const allTxs = listTransactions({ jalali_year: year, jalali_month: month, limit: 2000 });
    const txs = includeTransfers ? allTxs : allTxs.filter((t) => t.kind !== 'transfer');

    const rows = txs.map((t) => ({
      'تاریخ شمسی': t.jalali_date,
      'تاریخ میلادی': t.date_iso,
      'نوع': t.kind === 'income' ? 'درآمد' : t.kind === 'transfer' ? 'انتقال/تبدیل' : 'هزینه',
      'حوزه': t.scope === 'business' ? 'کاری' : t.scope === 'personal' ? 'شخصی' : 'خنثی',
      'عنوان': t.title,
      'دسته‌بندی': t.category_name || '-',
      'حساب / ولت': t.account_name || '-',
      'مبلغ اصلی': t.amount,
      'ارز': t.currency,
      'نرخ تبدیل': t.exchange_rate,
      'معادل تومان': t.amount_irt,
      'توضیحات': t.description || '',
      'منبع ثبت': t.source,
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'تراکنش‌ها');

    const suffix = year && month ? `${year}-${month}` : 'all';
    if (format === 'csv') {
      const csv = '\uFEFF' + XLSX.utils.sheet_to_csv(ws);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="hesabyar-${suffix}.csv"`);
      return res.send(csv);
    }

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="hesabyar-${suffix}.xlsx"`);
    return res.send(buf);
  });

  // Recurring Expenses
  router.get('/recurring', (_req, res) => {
    res.json(listRecurringExpenses());
  });

  router.post('/recurring', (req, res) => {
    try {
      const body = { ...req.body };
      if (body.next_due_jalali && !body.next_due_date) {
        const iso = parseJalaliStringToIso(body.next_due_jalali);
        if (iso) body.next_due_date = iso;
      }
      const rec = createRecurringExpense(body);
      res.status(201).json(rec);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در ثبت هزینه تکرارشونده' });
    }
  });

  router.post('/recurring/:id/pay', (req, res) => {
    try {
      const result = payRecurringExpense(Number(req.params.id), req.body || {});
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در پرداخت' });
    }
  });

  router.patch('/recurring/:id/toggle', (req, res) => {
    const rec = toggleRecurringExpense(Number(req.params.id), Boolean(req.body?.is_active));
    if (!rec) return res.status(404).json({ error: 'یافت نشد' });
    res.json(rec);
  });

  router.delete('/recurring/:id', (req, res) => {
    const ok = deleteRecurringExpense(Number(req.params.id));
    if (!ok) return res.status(404).json({ error: 'یافت نشد' });
    res.json({ ok: true });
  });

  // Debts & Receivables
  router.get('/debts', (_req, res) => {
    res.json(listDebts());
  });

  router.post('/debts', (req, res) => {
    try {
      const body = { ...req.body };
      if (body.due_date_jalali && !body.due_date_iso) {
        const iso = parseJalaliStringToIso(body.due_date_jalali);
        if (iso) body.due_date_iso = iso;
      }
      const debt = createDebt(body);
      res.status(201).json(debt);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در ثبت بدهی/طلب' });
    }
  });

  router.post('/debts/:id/settle', (req, res) => {
    try {
      const result = settleDebtPayment(Number(req.params.id), req.body);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در تسویه' });
    }
  });

  router.delete('/debts/:id', (req, res) => {
    const ok = deleteDebt(Number(req.params.id));
    if (!ok) return res.status(404).json({ error: 'یافت نشد' });
    res.json({ ok: true });
  });

  // Gemini AI Endpoints
  router.post('/ai/parse', async (req, res) => {
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: 'متن ورودی خالی است.' });
    const result = await parseNaturalLanguageTransactions(text);
    res.json(result);
  });

  router.get('/ai/reports', (_req, res) => {
    res.json(listAIReports());
  });

  router.post('/ai/analyze', async (req, res) => {
    try {
      const { jy, jm } = parseValidJalaliPeriod(req.body?.year, req.body?.month);
      const customFocus = typeof req.body?.custom_focus === 'string' ? req.body.custom_focus : undefined;
      const report = await generateMonthlyAnalysis(jy, jm, customFocus);
      res.status(201).json(report);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در تولید تحلیل Gemini' });
    }
  });

  router.post('/ai/prompt', (req, res) => {
    const { jy, jm } = parseValidJalaliPeriod(req.body?.year, req.body?.month);
    const customFocus = typeof req.body?.custom_focus === 'string' ? req.body.custom_focus : undefined;
    res.json(buildCopyableGeminiAppPrompt(jy, jm, customFocus));
  });

  router.delete('/ai/reports/:id', (req, res) => {
    const ok = deleteAIReport(Number(req.params.id));
    if (!ok) return res.status(404).json({ error: 'گزارش یافت نشد' });
    res.json({ ok: true });
  });

  router.post('/ai/test', async (req, res) => {
    const result = await testGeminiConnection(req.body?.api_key, req.body?.model);
    res.json(result);
  });

  router.get('/ai/models', (_req, res) => {
    res.json(ALLOWED_GEMINI_MODELS);
  });

  // Settings & Telegram Bot Control
  router.get('/settings', (_req, res) => {
    res.json(buildSettingsView());
  });

  router.put('/settings', async (req, res) => {
    const b = req.body || {};
    if (typeof b.gemini_api_key === 'string') setSetting('gemini_api_key', b.gemini_api_key.trim());
    if (typeof b.gemini_model === 'string') setSetting('gemini_model', b.gemini_model.trim());
    if (typeof b.telegram_bot_token === 'string') setSetting('telegram_bot_token', b.telegram_bot_token.trim());
    if (typeof b.telegram_allowed_users === 'string') setSetting('telegram_allowed_users', b.telegram_allowed_users.trim());
    if (typeof b.telegram_reminders_enabled === 'boolean') {
      setSetting('telegram_reminders_enabled', b.telegram_reminders_enabled ? 'true' : 'false');
    }
    if (typeof b.telegram_reminder_chat_id === 'string') {
      setSetting('telegram_reminder_chat_id', b.telegram_reminder_chat_id.trim());
    }
    if (b.default_usd_rate !== undefined && Number(b.default_usd_rate) > 0) {
      setSetting('default_usd_rate', String(Math.round(Number(b.default_usd_rate))));
    }
    if (b.rate_TON !== undefined && Number(b.rate_TON) > 0) {
      setSetting('rate_TON', String(Math.round(Number(b.rate_TON))));
    }
    if (b.rate_TRX !== undefined && Number(b.rate_TRX) > 0) {
      setSetting('rate_TRX', String(Math.round(Number(b.rate_TRX))));
    }
    if (typeof b.auto_rates_enabled === 'boolean') {
      setSetting('auto_rates_enabled', b.auto_rates_enabled ? 'true' : 'false');
    }

    if (b.restart_telegram) {
      await telegramBot.start();
    }

    res.json(buildSettingsView());
  });

  // Trigger immediate live exchange rate refresh (USDT/USD, TON, TRX)
  router.post('/rates/refresh', async (_req, res) => {
    const result = await refreshLiveExchangeRates();
    res.status(result.ok ? 200 : 502).json(result);
  });

  // One-click GitHub Updater
  router.get('/system/update/check', async (_req, res) => {
    const result = await checkForGithubUpdate();
    res.json(result);
  });

  router.post('/system/update/apply', async (_req, res) => {
    const result = await applyGithubUpdate();
    res.status(result.ok ? 200 : 500).json(result);
  });

  router.post('/telegram/start', async (_req, res) => {
    const result = await telegramBot.start();
    res.json({ ...result, status: telegramBot.getStatus() });
  });

  router.post('/telegram/stop', async (_req, res) => {
    await telegramBot.stop();
    res.json({ ok: true, status: telegramBot.getStatus() });
  });

  // ---------- SMS FORWARDER WEBHOOK & INBOX ----------

  function extractSmsPayload(req: express.Request): { sender: string; rawText: string } {
    if (typeof req.body === 'string') {
      return {
        sender: String(req.query.from || req.query.sender || '').trim(),
        rawText: req.body.trim(),
      };
    }
    const b = (req.body || {}) as Record<string, unknown>;
    const rawText = String(
      b.text ?? b.message ?? b.body ?? b.msg ?? b.content ?? b.sms ?? req.query.text ?? req.query.message ?? '',
    ).trim();
    const sender = String(
      b.from ?? b.sender ?? b.phone ?? b.address ?? b.in_number ?? req.query.from ?? req.query.sender ?? '',
    ).trim();
    return { sender, rawText };
  }

  async function ingestBankSms(rawText: string, sender: string) {
    const parsed = parseIranianBankSms(rawText, sender);
    // Ignore SMS messages that have no valid transaction amount (e.g. OTP, login alerts, ads)
    if (!parsed.is_bank_transaction || parsed.amount_toman <= 0) {
      return { item: null, duplicate: false, skipped: true };
    }
    const dup = findRecentDuplicateSms(rawText);
    if (dup) {
      return { item: dup, duplicate: true, skipped: false };
    }
    const item = createSmsInboxItem({
      sender,
      raw_text: rawText,
      bank_name: parsed.bank_name,
      kind: parsed.kind,
      scope: parsed.scope,
      amount_toman: parsed.amount_toman,
      reported_balance_toman: parsed.reported_balance_toman,
      account_id: parsed.account_id,
      category_id: parsed.category_id,
      title: parsed.title,
      date_iso: parsed.date_iso,
    });
    // Notify Telegram if bot is active (non-blocking)
    void telegramBot.notifyIncomingSms(item);
    return { item, duplicate: false, skipped: false };
  }

  // Public Webhook for SMS Forwarder apps (secured by webhook secret token)
  router.post('/webhook/sms', async (req, res) => {
    const expected = getSmsWebhookSecret();
    const authHeader = String(req.headers.authorization || '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const provided = String(
      req.query.token ||
        req.headers['x-webhook-token'] ||
        bearer ||
        (typeof req.body === 'object' && req.body ? (req.body as Record<string, unknown>).token : '') ||
        '',
    ).trim();

    const expectedBuf = Buffer.from(expected, 'utf8');
    const providedBuf = Buffer.from(provided, 'utf8');
    const tokenOk =
      providedBuf.length === expectedBuf.length && crypto.timingSafeEqual(providedBuf, expectedBuf);
    if (!provided || !tokenOk) {
      return res.status(401).json({ error: 'توکن وب‌هوک نامعتبر است.' });
    }

    const { sender, rawText } = extractSmsPayload(req);
    if (!rawText) {
      return res.status(400).json({ error: 'متن پیامک خالی است.' });
    }

    const { item, duplicate, skipped } = await ingestBankSms(rawText, sender);
    if (skipped) {
      return res.status(200).json({
        ok: true,
        skipped: true,
        reason: 'پیامک بدون مبلغ تراکنش (یا رمز پویا) بود و نادیده گرفته شد.',
      });
    }
    res.status(duplicate ? 200 : 201).json({
      ok: true,
      duplicate,
      skipped: false,
      item,
    });
  });

  // List SMS Inbox
  router.get('/sms', (req, res) => {
    const st = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined;
    res.json(listSmsInbox(st as 'pending' | 'approved' | 'ignored' | undefined));
  });

  // Simulate / Test incoming SMS from Web UI
  router.post('/sms/test', async (req, res) => {
    const rawText = String(req.body?.text || '').trim();
    const sender = String(req.body?.sender || '').trim();
    if (!rawText) return res.status(400).json({ error: 'متن پیامک تستی را وارد کنید.' });
    const { item, duplicate, skipped } = await ingestBankSms(rawText, sender);
    res.status(skipped ? 200 : 201).json({
      ok: true,
      duplicate,
      skipped,
      message: skipped ? 'این پیامک مبلغ تراکنش نداشت (یا رمز پویا بود) و خودکار فیلتر شد.' : undefined,
      item,
    });
  });

  // Approve SMS -> create real transaction
  router.post('/sms/:id/approve', (req, res) => {
    try {
      const b = req.body || {};
      const title = typeof b.title === 'string' ? b.title.trim() : '';
      const kind = (b.kind || 'expense') as TransactionKind;
      let scope = b.scope as TransactionScope | undefined;
      let categoryId = b.category_id !== undefined ? b.category_id : undefined;

      // Auto-suggest category & scope from user's note if not explicitly selected
      if (title && (categoryId === undefined || categoryId === null || categoryId === '')) {
        const suggestion = suggestCategoryAndScopeFromNote(title, kind);
        if (!scope) scope = suggestion.scope;
        categoryId = suggestion.category_id;
      }

      const result = approveSmsInboxItem(Number(req.params.id), {
        title: title || undefined,
        description: typeof b.description === 'string' ? b.description : undefined,
        kind,
        scope,
        amount_toman: b.amount_toman !== undefined ? Number(b.amount_toman) : undefined,
        account_id: b.account_id ? Number(b.account_id) : undefined,
        to_account_id: b.to_account_id ? Number(b.to_account_id) : null,
        category_id: categoryId ? Number(categoryId) : null,
        date_iso: typeof b.date_iso === 'string' ? b.date_iso : undefined,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در تایید پیامک' });
    }
  });

  router.post('/sms/:id/ignore', (req, res) => {
    const updated = ignoreSmsInboxItem(Number(req.params.id));
    if (!updated) return res.status(404).json({ error: 'پیامک یافت نشد.' });
    res.json(updated);
  });

  router.delete('/sms/:id', (req, res) => {
    const ok = deleteSmsInboxItem(Number(req.params.id));
    if (!ok) return res.status(404).json({ error: 'پیامک یافت نشد.' });
    res.json({ ok: true });
  });

  router.post('/settings/regenerate-webhook', (_req, res) => {
    const secret = regenerateSmsWebhookSecret();
    res.json({ sms_webhook_secret: secret });
  });

  // Database Backup Downloads
  router.get('/backup/json', (_req, res) => {
    const data = exportFullJsonBackup();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="hesabyar-backup.json"');
    res.send(JSON.stringify(data, null, 2));
  });

  router.get('/backup/sqlite', (_req, res) => {
    if (!fs.existsSync(DB_PATH)) {
      return res.status(404).json({ error: 'فایل دیتابیس یافت نشد.' });
    }
    res.download(DB_PATH, 'hesabyar.db');
  });

  return router;
}
