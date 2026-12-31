import React, { useState } from 'react';
import { Sparkles, Send, Check, Trash2, Loader2, AlertCircle, Wand2 } from 'lucide-react';
import type { Account, Category, Currency, ParsedTransactionDraft, TransactionKind, TransactionScope } from '../../../shared/types';
import { formatToman } from '../../../shared/jalali';
import { api } from '../api';

interface Props {
  accounts: Account[];
  categories: Category[];
  onSaved: () => void;
}

const EXAMPLES = [
  '۴ میلیون درآمد پروژه، ۵۰۰ تومن خرید غذا',
  '۵۰۰ هزار تومن کارت کاری برای تبلیغات آنلاین',
  '۳ میلیون انتقال از کارت کاری به کارت اصلی',
  '۱۲۰ دلار درآمد فریلنس به ولت تتر',
];

export const SmartInputBar: React.FC<Props> = ({ accounts, categories, onSaved }) => {
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [drafts, setDrafts] = useState<ParsedTransactionDraft[]>([]);
  const [parserUsed, setParserUsed] = useState<'gemini' | 'local' | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleParse(inputOverride?: string) {
    const query = (inputOverride ?? text).trim();
    if (!query) return;
    setLoading(true);
    setError(null);
    setWarning(null);
    try {
      const res = await api.aiParse(query);
      if (res.drafts.length === 0) {
        setError('تراکنش معتبری در متن تشخیص داده نشد. مثلاً بنویس: «۴ میلیون درآمد پروژه، ۵۰۰ تومن غذا»');
      } else {
        setDrafts(res.drafts);
        setParserUsed(res.parser);
        if (res.warning) setWarning(res.warning);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تحلیل متن');
    } finally {
      setLoading(false);
    }
  }

  function updateDraft(idx: number, patch: Partial<ParsedTransactionDraft>) {
    setDrafts((prev) => prev.map((d, i) => (i === idx ? { ...d, ...patch } : d)));
  }

  function removeDraft(idx: number) {
    setDrafts((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSaveAll() {
    if (drafts.length === 0) return;
    setSaving(true);
    setError(null);
    try {
      await api.createTransactionsBatch(
        drafts.map((d) => ({
          ...d,
          source: d.parser === 'gemini' ? 'web_ai' : 'web',
          raw_text: text,
        })),
      );
      setDrafts([]);
      setText('');
      setWarning(null);
      setParserUsed(null);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره تراکنش‌ها');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="ai-glow rounded-2xl p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-white">ثبت فوق‌سریع با متن آزاد (هوشمند)</h2>
            <p className="text-xs text-slate-400">
              هر چی اومده یا خرج کردی عادی بنویس — حتی چند مورد با هم، تومانی یا دلاری/تتر!
            </p>
          </div>
        </div>
        {parserUsed && drafts.length > 0 && (
          <span
            className={`text-xs px-2.5 py-1 rounded-full border ${
              parserUsed === 'gemini'
                ? 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200'
                : 'bg-amber-500/15 border-amber-400/30 text-amber-200'
            }`}
          >
            {parserUsed === 'gemini' ? '✨ استخراج‌شده با Gemini AI' : '⚡ استخراج‌شده با تحلیل‌گر محلی'}
          </span>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleParse();
        }}
        className="flex flex-col sm:flex-row gap-2.5"
      >
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="مثلاً: ۴ میلیون درآمد پروژه، ۵۰۰ تومن غذا | یا: ۳ میلیون انتقال از کارت کاری به کارت اصلی..."
          className="flex-1 bg-slate-900/90 border border-slate-700/80 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20 rounded-xl px-4 py-3 text-sm text-white placeholder-slate-500 outline-none transition"
        />
        <button
          type="submit"
          disabled={loading || !text.trim()}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-l from-indigo-500 to-emerald-500 hover:from-indigo-400 hover:to-emerald-400 disabled:opacity-50 text-white font-semibold text-sm shadow-lg shadow-indigo-950/50 transition cursor-pointer shrink-0"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
          <span>{loading ? 'در حال تفکیک...' : 'تحلیل و تفکیک'}</span>
        </button>
      </form>

      {/* Quick Example Chips */}
      {drafts.length === 0 && (
        <div className="flex flex-wrap items-center gap-1.5 mt-3">
          <span className="text-[11px] text-slate-500 ml-1">مثال سریع:</span>
          {EXAMPLES.map((ex, i) => (
            <button
              key={i}
              type="button"
              onClick={() => {
                setText(ex);
                void handleParse(ex);
              }}
              className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-800/70 hover:bg-slate-700/80 text-slate-300 border border-slate-700/60 transition cursor-pointer"
            >
              {ex}
            </button>
          ))}
        </div>
      )}

      {warning && (
        <div className="mt-3 flex items-center gap-2 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{warning}</span>
        </div>
      )}

      {error && (
        <div className="mt-3 flex items-center gap-2 text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Editable Draft Preview Cards */}
      {drafts.length > 0 && (
        <div className="mt-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span>{drafts.length} تراکنش تشخیص داده شد — قبل از ثبت می‌توانید هر فیلدی را ویرایش کنید:</span>
            <button
              type="button"
              onClick={() => setDrafts([])}
              className="text-slate-400 hover:text-rose-400 cursor-pointer"
            >
              پاک کردن همه
            </button>
          </div>

          {drafts.map((d, idx) => {
            const matchingCats = categories.filter(
              (c) => c.type === (d.kind === 'income' ? 'income' : 'expense'),
            );
            return (
              <div
                key={idx}
                className="bg-slate-900/90 border border-slate-700/80 rounded-xl p-3 grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center"
              >
                <div className="md:col-span-2 flex gap-1">
                  <select
                    value={d.kind}
                    onChange={(e) => {
                      const kind = e.target.value as TransactionKind;
                      updateDraft(idx, {
                        kind,
                        scope: kind === 'transfer' ? 'neutral' : d.scope === 'neutral' ? 'personal' : d.scope,
                      });
                    }}
                    className={`w-full rounded-lg px-2 py-1.5 text-xs font-semibold border outline-none ${
                      d.kind === 'income'
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : d.kind === 'transfer'
                          ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                          : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                    }`}
                  >
                    <option value="income" className="bg-slate-900">واریز/درآمد</option>
                    <option value="expense" className="bg-slate-900">برداشت/خرج</option>
                    <option value="transfer" className="bg-slate-900">انتقال/تبدیل</option>
                  </select>
                </div>

                <div className="md:col-span-2">
                  <input
                    type="text"
                    value={d.title}
                    onChange={(e) => updateDraft(idx, { title: e.target.value })}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                    placeholder="عنوان"
                  />
                </div>

                <div className="md:col-span-2 flex gap-1">
                  <input
                    type="number"
                    value={d.amount}
                    onChange={(e) => updateDraft(idx, { amount: Number(e.target.value) })}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white tabular-nums outline-none"
                  />
                  <select
                    value={d.currency}
                    onChange={(e) => updateDraft(idx, { currency: e.target.value as Currency })}
                    className="bg-slate-800 border border-slate-700 rounded-lg px-1.5 py-1.5 text-xs text-cyan-300 outline-none"
                  >
                    <option value="IRT">تومان</option>
                    <option value="USDT">USDT</option>
                    <option value="USD">USD</option>
                    <option value="TON">TON</option>
                    <option value="TRX">TRX</option>
                  </select>
                </div>

                <div className="md:col-span-1">
                  {d.kind !== 'transfer' ? (
                    <select
                      value={d.scope}
                      onChange={(e) => updateDraft(idx, { scope: e.target.value as TransactionScope })}
                      className={`w-full rounded-lg px-1.5 py-1.5 text-xs border outline-none ${
                        d.scope === 'business'
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      <option value="business" className="bg-slate-900">کاری</option>
                      <option value="personal" className="bg-slate-900">شخصی</option>
                    </select>
                  ) : (
                    <span className="text-[11px] text-cyan-400">تبدیل ارز</span>
                  )}
                </div>

                <div className="md:col-span-2">
                  <select
                    value={d.account_id}
                    onChange={(e) => updateDraft(idx, { account_id: Number(e.target.value) })}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-200 outline-none"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.currency})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-2">
                  {d.kind === 'transfer' ? (
                    <select
                      value={d.to_account_id ?? ''}
                      onChange={(e) => updateDraft(idx, { to_account_id: Number(e.target.value) || null })}
                      className="w-full bg-slate-800 border border-cyan-500/40 rounded-lg px-2 py-1.5 text-xs text-cyan-200 outline-none"
                    >
                      <option value="">به حساب مقصد...</option>
                      {accounts
                        .filter((a) => a.id !== d.account_id)
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            ← {a.name}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <select
                      value={d.category_id ?? ''}
                      onChange={(e) => updateDraft(idx, { category_id: Number(e.target.value) || null })}
                      className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-200 outline-none"
                    >
                      <option value="">بدون دسته</option>
                      {matchingCats.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.scope === 'business' ? 'کاری' : 'شخصی'})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="md:col-span-1 flex items-center justify-end gap-1">
                  {d.currency !== 'IRT' && (
                    <span className="text-[10px] text-slate-400 hidden xl:inline" title="معادل تومانی">
                      {formatToman(Math.round(d.amount * d.exchange_rate), true)}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => removeDraft(idx)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                    title="حذف این مورد"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}

          <div className="flex justify-end pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveAll}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-sm transition cursor-pointer"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              <span>تایید و ثبت ({drafts.length} مورد)</span>
              <Send className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
