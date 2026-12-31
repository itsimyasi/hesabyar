import { Bot, InlineKeyboard } from 'grammy';
import type { ParsedTransactionDraft, SmsInboxItem } from '../shared/types.js';
import {
  approveSmsInboxItem,
  createTransaction,
  getEffectiveTelegramToken,
  getSetting,
  getSmsInboxById,
  getSmsInboxByTelegramMsgId,
  ignoreSmsInboxItem,
  listAccounts,
  listCategories,
  listDebts,
  listTransactions,
  setSetting,
  setSmsTelegramMessageId,
} from './db.js';
import { suggestCategoryAndScopeFromNote } from './smsParser.js';
import {
  buildShortTelegramMonthSummary,
  generateMonthlyAnalysis,
  parseNaturalLanguageTransactions,
} from './gemini.js';
import {
  formatCurrency,
  formatToman,
  getTodayIso,
  getTodayJalali,
} from '../shared/jalali.js';

interface PendingDraftBatch {
  id: string;
  userId: number;
  rawText: string;
  drafts: ParsedTransactionDraft[];
  createdAt: number;
}

class TelegramBotManager {
  private bot: Bot | null = null;
  private running = false;
  private username: string | null = null;
  private lastError: string | null = null;
  private pending = new Map<string, PendingDraftBatch>();

  public getStatus() {
    return {
      running: this.running,
      username: this.username,
      last_error: this.lastError,
    };
  }

  public async notifyIncomingSms(item: SmsInboxItem): Promise<void> {
    if (!this.bot || !this.running) return;
    const chatIdStr = getSetting('telegram_reminder_chat_id').trim();
    const allowed = Array.from(this.getAllowedUserIds());
    const targetChatId = chatIdStr ? Number(chatIdStr) : allowed[0];
    if (!targetChatId) return;

    const kindLabel = item.kind === 'income' ? '💚 واریز' : '🔴 برداشت';
    const lines = [
      `📩 *پیامک بانکی جدید* (${item.bank_name || 'بانک'})`,
      `━━━━━━━━━━━━━━━━━━`,
      `${kindLabel}: *${formatToman(item.amount_toman)}*`,
      `🏦 حساب: ${item.account_name || 'تعیین نشده'}`,
      ...(item.reported_balance_toman !== null
        ? [`💳 مانده بانکی: ${formatToman(item.reported_balance_toman)}`]
        : []),
      `━━━━━━━━━━━━━━━━━━`,
      `💬 *روی همین پیام Reply کن و توضیحش رو بنویس* (مثلاً: \`درآمد پروژه طراحی\`) تا همون لحظه با دسته‌بندی خودکار ثبت بشه!`,
    ];

    const kb = new InlineKeyboard()
      .text('✅ ثبت با همین عنوان', `sms_ok:${item.id}`)
      .text('🗑 نادیده بگیر', `sms_ign:${item.id}`);

    try {
      const sent = await this.bot.api.sendMessage(targetChatId, lines.join('\n'), {
        parse_mode: 'Markdown',
        reply_markup: kb,
      });
      setSmsTelegramMessageId(item.id, sent.message_id);
    } catch (err) {
      console.error('[Telegram] Failed to send SMS alert:', err);
    }
  }

  private getAllowedUserIds(): Set<number> {
    const raw = (getSetting('telegram_allowed_users') || process.env.TELEGRAM_ALLOWED_USERS || '').trim();
    if (!raw) return new Set();
    return new Set(
      raw
        .split(/[\s,،]+/)
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n) && n > 0),
    );
  }

  private isAuthorized(userId?: number): boolean {
    if (!userId) return false;
    const allowed = this.getAllowedUserIds();
    if (allowed.size === 0) return true; // Open until user configures whitelist
    return allowed.has(userId);
  }

  public async stop(): Promise<void> {
    if (this.bot) {
      try {
        await this.bot.stop();
      } catch {
        // ignore stop errors
      }
      this.bot = null;
    }
    this.running = false;
    this.username = null;
  }

  public async start(tokenOverride?: string): Promise<{ ok: boolean; username?: string | null; error?: string }> {
    await this.stop();
    const token = (tokenOverride ?? getEffectiveTelegramToken()).trim();
    if (!token) {
      this.lastError = null;
      return { ok: false, error: 'توکن ربات تلگرام وارد نشده است.' };
    }

    try {
      const bot = new Bot(token);
      this.registerHandlers(bot);

      const me = await bot.api.getMe();
      this.username = me.username || null;
      this.bot = bot;
      this.running = true;
      this.lastError = null;

      // Start long polling in background (non-blocking)
      bot.start({
        onStart: () => {
          console.log(`[Telegram] Bot @${this.username} connected and polling.`);
        },
      }).catch((err) => {
        console.error('[Telegram] Polling error:', err);
        this.running = false;
        this.lastError = err instanceof Error ? err.message : 'خطا در اتصال ربات تلگرام';
      });

      return { ok: true, username: this.username };
    } catch (err) {
      this.running = false;
      this.username = null;
      this.lastError = err instanceof Error ? err.message : 'خطا در راه‌اندازی ربات تلگرام';
      return { ok: false, error: this.lastError };
    }
  }

  private formatBatchPreview(batch: PendingDraftBatch): string {
    const accounts = listAccounts();
    const categories = listCategories();
    const accMap = new Map(accounts.map((a) => [a.id, a.name]));
    const catMap = new Map(categories.map((c) => [c.id, c.name]));

    const header =
      batch.drafts.length === 1
        ? '📝 *پیش‌نمایش تراکنش شناسایی‌شده:*'
        : `📝 *${batch.drafts.length} تراکنش شناسایی شد:*`;

    const lines = [header, '━━━━━━━━━━━━━━━━━━'];

    batch.drafts.forEach((d, idx) => {
      const kindEmoji = d.kind === 'income' ? '💚 واریز' : d.kind === 'transfer' ? '🔄 انتقال/تبدیل' : '🔴 برداشت/خرج';
      const scopeLabel = d.scope === 'business' ? '🏢 کاری' : d.scope === 'personal' ? '👤 شخصی' : '⚖️ انتقال داخلی';
      const amountStr = formatCurrency(d.amount, d.currency);
      const irtNote = d.currency !== 'IRT' ? ` (≈ ${formatToman(Math.round(d.amount * d.exchange_rate))})` : '';
      const accName = accMap.get(d.account_id) || 'حساب پیش‌فرض';
      const toAccName = d.to_account_id ? accMap.get(d.to_account_id) || '' : '';
      const catName = d.category_id ? catMap.get(d.category_id) || 'بدون دسته' : 'بدون دسته';

      lines.push(
        `*${idx + 1}. ${d.title}*`,
        `   نوع: ${kindEmoji} | ${scopeLabel}`,
        `   مبلغ: *${amountStr}*${irtNote}`,
        d.kind === 'transfer'
          ? `   مسیر: از *${accName}* ← به *${toAccName}*`
          : `   حساب: ${accName} | دسته: ${catName}`,
      );
    });

    const parserBadge = batch.drafts[0]?.parser === 'gemini' ? '✨ تحلیل با Gemini' : '⚡ تحلیل‌گر محلی';
    lines.push('━━━━━━━━━━━━━━━━━━', `${parserBadge} — تایید می‌کنی ثبت بشه؟`);
    return lines.join('\n');
  }

  private buildBatchKeyboard(batch: PendingDraftBatch): InlineKeyboard {
    const kb = new InlineKeyboard()
      .text('✅ ثبت کن', `tx_confirm:${batch.id}`)
      .text('❌ لغو', `tx_cancel:${batch.id}`);
    if (batch.drafts.length === 1) {
      kb.row()
        .text('🔁 تغییر واریز/برداشت', `tx_flip_kind:${batch.id}`)
        .text('🏢/👤 کاری یا شخصی', `tx_flip_scope:${batch.id}`);
    }
    return kb;
  }

  private registerHandlers(bot: Bot): void {
    bot.use(async (ctx, next) => {
      const uid = ctx.from?.id;
      if (ctx.message?.text?.startsWith('/myid')) {
        return next();
      }
      if (!this.isAuthorized(uid)) {
        await ctx.reply(`⛔ دسترسی شما مجاز نیست.\nآیدی عددی شما: \`${uid}\`\nآن را در تنظیمات وب‌اپ اضافه کنید.`, {
          parse_mode: 'Markdown',
        });
        return;
      }
      // Save reminder chat id automatically if not set
      if (ctx.chat?.id && !getSetting('telegram_reminder_chat_id')) {
        setSetting('telegram_reminder_chat_id', String(ctx.chat.id));
      }
      await next();
    });

    bot.command('start', async (ctx) => {
      const uid = ctx.from?.id;
      await ctx.reply(
        `سلام به *حساب‌یار هوشمند* خوش اومدی! 💸✨\n\n` +
          `خیلی راحت هر چی به حسابت میاد یا خرج می‌کنی همینجا بنویس، مثلاً:\n` +
          `• \`4 میلیون درآمد پروژه واریز\`\n` +
          `• \`500 تومن خرید غذا\`\n` +
          `• \`500 هزار تومن کارت کاری برای تبلیغات\`\n` +
          `• \`3 میلیون انتقال از کارت کاری به کارت اصلی\`\n` +
          `• \`120 دلار درآمد فریلنس به ولت تتر\`\n\n` +
          `*دستورات کاربردی:*\n` +
          `/today — خلاصه امروز\n` +
          `/month — گزارش ماه شمسی جاری\n` +
          `/balance — موجودی حساب‌ها و ولت‌ها\n` +
          `/debts — بدهی‌ها و طلب‌های باز\n` +
          `/analyze — تحلیل عمیق ماه با Gemini AI\n` +
          `/myid — نمایش آیدی عددی تلگرام شما (\`${uid}\`)`,
        { parse_mode: 'Markdown' },
      );
    });

    bot.command('myid', async (ctx) => {
      await ctx.reply(`آیدی عددی تلگرام شما:\n\`${ctx.from?.id}\``, { parse_mode: 'Markdown' });
    });

    bot.command('balance', async (ctx) => {
      const accounts = listAccounts();
      const totalIrt = accounts.reduce((sum, a) => sum + a.balance_irt, 0);
      const lines = [
        `💳 *موجودی حساب‌ها و ولت‌ها:*`,
        `━━━━━━━━━━━━━━━━━━`,
        ...accounts.map((a) => {
          const native = formatCurrency(a.balance, a.currency);
          const extra = a.currency !== 'IRT' ? ` (≈ ${formatToman(a.balance_irt)})` : '';
          return `• *${a.name}*: ${native}${extra}`;
        }),
        `━━━━━━━━━━━━━━━━━━`,
        `🏦 مجموع کل (معادل تومانی): *${formatToman(totalIrt)}*`,
      ];
      await ctx.reply(lines.join('\n'), { parse_mode: 'Markdown' });
    });

    bot.command('today', async (ctx) => {
      const today = getTodayIso();
      const todayJ = getTodayJalali();
      const txs = listTransactions({ start_iso: today, end_iso: today });
      if (txs.length === 0) {
        await ctx.reply(`📅 امروز (${todayJ.formatted}) هنوز تراکنشی ثبت نشده.`);
        return;
      }
      let inc = 0;
      let exp = 0;
      const items = txs.map((t) => {
        if (t.kind === 'income') inc += t.amount_irt;
        if (t.kind === 'expense') exp += t.amount_irt;
        const icon = t.kind === 'income' ? '💚' : t.kind === 'transfer' ? '🔄' : '🔴';
        return `${icon} ${t.title}: ${formatCurrency(t.amount, t.currency)}`;
      });
      await ctx.reply(
        `📅 *گزارش امروز (${todayJ.formatted})*\n━━━━━━━━━━━━━━━━━━\n` +
          items.join('\n') +
          `\n━━━━━━━━━━━━━━━━━━\n` +
          `ورودی: *${formatToman(inc)}*\nخروجی: *${formatToman(exp)}*\nخالص امروز: *${formatToman(inc - exp)}*`,
        { parse_mode: 'Markdown' },
      );
    });

    bot.command('month', async (ctx) => {
      const todayJ = getTodayJalali();
      const msg = buildShortTelegramMonthSummary(todayJ.jy, todayJ.jm);
      await ctx.reply(msg, { parse_mode: 'Markdown' });
    });

    bot.command('debts', async (ctx) => {
      const open = listDebts().filter((d) => d.status !== 'settled');
      if (open.length === 0) {
        await ctx.reply('🤝 همه بدهی‌ها و طلب‌ها تسویه شده‌اند!');
        return;
      }
      const lines = [
        `🤝 *بدهی‌ها و طلب‌های باز:*`,
        `━━━━━━━━━━━━━━━━━━`,
        ...open.map((d) => {
          const icon = d.type === 'receivable' ? '🟢 طلب از' : '🔴 بدهی به';
          const rem = d.amount - d.paid_amount;
          return `${icon} *${d.person_name}* (${d.title}): مانده ${formatCurrency(rem, d.currency)}`;
        }),
      ];
      await ctx.reply(lines.join('\n'), { parse_mode: 'Markdown' });
    });

    bot.command('analyze', async (ctx) => {
      const todayJ = getTodayJalali();
      const waitMsg = await ctx.reply(`🧠 در حال تحلیل مالی ${todayJ.monthName} ${todayJ.jy} با Gemini AI...`);
      try {
        const report = await generateMonthlyAnalysis(todayJ.jy, todayJ.jm);
        // Telegram max message length is 4096 chars
        const text = report.report_markdown;
        const chunks: string[] = [];
        for (let i = 0; i < text.length; i += 3800) {
          chunks.push(text.slice(i, i + 3800));
        }
        await ctx.api.deleteMessage(ctx.chat.id, waitMsg.message_id).catch(() => {});
        for (const chunk of chunks) {
          await ctx.reply(chunk);
        }
      } catch (err) {
        await ctx.api.editMessageText(
          ctx.chat.id,
          waitMsg.message_id,
          `❌ خطا در تحلیل Gemini:\n${err instanceof Error ? err.message : 'نامشخص'}`,
        );
      }
    });

    // Inline callback buttons
    bot.on('callback_query:data', async (ctx) => {
      const data = ctx.callbackQuery.data;
      const [action, rawId] = data.split(':');

      // Handle SMS Inbox inline actions
      if (action === 'sms_ok' || action === 'sms_ign') {
        const smsId = Number(rawId);
        const smsItem = getSmsInboxById(smsId);
        if (!smsItem || smsItem.status !== 'pending') {
          await ctx.answerCallbackQuery({ text: 'این پیامک قبلاً تعیین تکلیف شده است.' });
          return;
        }
        if (action === 'sms_ign') {
          ignoreSmsInboxItem(smsId);
          await ctx.editMessageText('🗑 پیامک نادیده گرفته شد.');
          await ctx.answerCallbackQuery({ text: 'نادیده گرفته شد' });
          return;
        }
        try {
          const { transaction } = approveSmsInboxItem(smsId, {});
          await ctx.editMessageText(
            `✅ *ثبت شد!*\n${transaction.title} — *${formatToman(transaction.amount_irt)}*\nحساب: ${transaction.account_name}`,
            { parse_mode: 'Markdown' },
          );
          await ctx.answerCallbackQuery({ text: 'با موفقیت ثبت شد!' });
        } catch (err) {
          await ctx.answerCallbackQuery({
            text: err instanceof Error ? err.message : 'خطا در ثبت',
            show_alert: true,
          });
        }
        return;
      }

      const batchId = rawId;
      const batch = this.pending.get(batchId);

      if (!batch) {
        await ctx.answerCallbackQuery({ text: 'این پیش‌نویس منقضی یا ثبت شده است.' });
        return;
      }

      if (action === 'tx_cancel') {
        this.pending.delete(batchId);
        await ctx.editMessageText('❌ ثبت تراکنش لغو شد.');
        await ctx.answerCallbackQuery();
        return;
      }

      if (action === 'tx_flip_kind' && batch.drafts.length === 1) {
        const d = batch.drafts[0];
        d.kind = d.kind === 'income' ? 'expense' : 'income';
        await ctx.editMessageText(this.formatBatchPreview(batch), {
          parse_mode: 'Markdown',
          reply_markup: this.buildBatchKeyboard(batch),
        });
        await ctx.answerCallbackQuery({ text: 'نوع تراکنش تغییر کرد' });
        return;
      }

      if (action === 'tx_flip_scope' && batch.drafts.length === 1) {
        const d = batch.drafts[0];
        if (d.kind !== 'transfer') {
          d.scope = d.scope === 'business' ? 'personal' : 'business';
        }
        await ctx.editMessageText(this.formatBatchPreview(batch), {
          parse_mode: 'Markdown',
          reply_markup: this.buildBatchKeyboard(batch),
        });
        await ctx.answerCallbackQuery({ text: 'حوزه کاری/شخصی تغییر کرد' });
        return;
      }

      if (action === 'tx_confirm') {
        try {
          const saved = batch.drafts.map((d) =>
            createTransaction({
              kind: d.kind,
              scope: d.scope,
              title: d.title,
              description: d.description,
              amount: d.amount,
              currency: d.currency,
              exchange_rate: d.exchange_rate,
              account_id: d.account_id,
              to_account_id: d.to_account_id ?? null,
              to_amount: d.to_amount ?? null,
              category_id: d.category_id ?? null,
              date_iso: d.date_iso,
              source: 'telegram',
              raw_text: batch.rawText,
            }),
          );
          this.pending.delete(batchId);
          const summaryLines = saved.map(
            (t) =>
              `✅ *${t.title}* — ${formatCurrency(t.amount, t.currency)} (${t.jalali_date})`,
          );
          await ctx.editMessageText(`🎉 *با موفقیت ثبت شد!*\n\n${summaryLines.join('\n')}`, {
            parse_mode: 'Markdown',
          });
          await ctx.answerCallbackQuery({ text: 'ثبت شد!' });
        } catch (err) {
          await ctx.answerCallbackQuery({
            text: err instanceof Error ? err.message : 'خطا در ثبت',
            show_alert: true,
          });
        }
      }
    });

    // Free-text natural language transaction logging (OR reply to an incoming Bank SMS!)
    bot.on('message:text', async (ctx) => {
      const text = ctx.message.text.trim();
      if (!text || text.startsWith('/')) return;

      // Check if user replied to a Bank SMS notification to add a description/reason!
      const replyMsgId = ctx.message.reply_to_message?.message_id;
      if (replyMsgId) {
        const smsItem = getSmsInboxByTelegramMsgId(replyMsgId);
        if (smsItem && smsItem.status === 'pending') {
          const suggestion = suggestCategoryAndScopeFromNote(text, smsItem.kind);
          try {
            const { transaction } = approveSmsInboxItem(smsItem.id, {
              title: text,
              scope: suggestion.scope,
              category_id: suggestion.category_id,
            });
            const scopeStr = transaction.scope === 'business' ? '🏢 کاری' : '👤 شخصی';
            await ctx.reply(
              `✅ *پیامک بانکی با توضیح شما ثبت شد!*\n\n` +
                `📝 عنوان: *${transaction.title}*\n` +
                `💰 مبلغ: *${formatToman(transaction.amount_irt)}*\n` +
                `🏦 حساب: ${transaction.account_name}\n` +
                `📂 دسته: ${transaction.category_name || 'بدون دسته'} (${scopeStr})`,
              { parse_mode: 'Markdown' },
            );
            return;
          } catch (err) {
            await ctx.reply(`❌ خطا در ثبت پیامک: ${err instanceof Error ? err.message : 'نامشخص'}`);
            return;
          }
        }
      }

      const parsed = await parseNaturalLanguageTransactions(text);
      if (parsed.drafts.length === 0) {
        await ctx.reply(
          'متوجه مبلغ یا تراکنش نشدم 🤔\nمثال: `4 میلیون درآمد پروژه` یا `350 تومن خرید غذا` یا `50 دلار تمدید سرور`',
          { parse_mode: 'Markdown' },
        );
        return;
      }

      // Prune old pending drafts (> 15 mins)
      const now = Date.now();
      for (const [k, v] of this.pending.entries()) {
        if (now - v.createdAt > 15 * 60 * 1000) this.pending.delete(k);
      }

      const id = `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const batch: PendingDraftBatch = {
        id,
        userId: ctx.from.id,
        rawText: text,
        drafts: parsed.drafts,
        createdAt: now,
      };
      this.pending.set(id, batch);

      await ctx.reply(this.formatBatchPreview(batch), {
        parse_mode: 'Markdown',
        reply_markup: this.buildBatchKeyboard(batch),
      });
    });
  }
}

export const telegramBot = new TelegramBotManager();
