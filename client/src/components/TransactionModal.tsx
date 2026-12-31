import React, { useEffect, useState } from 'react';
import { X, ArrowLeftRight, TrendingUp, TrendingDown, Loader2 } from 'lucide-react';
import type {
  Account,
  Category,
  Currency,
  Transaction,
  TransactionKind,
  TransactionScope,
} from '../../../shared/types';
import { addDaysToIso, formatToman, getTodayIso, isoToJalali } from '../../../shared/jalali';
import { api } from '../api';

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  accounts: Account[];
  categories: Category[];
  currencyRates: Record<Currency, number>;
  editing?: Transaction | null;
  initialKind?: TransactionKind;
}

export const TransactionModal: React.FC<Props> = ({
  open,
  onClose,
  onSaved,
  accounts,
  categories,
  currencyRates,
  editing,
  initialKind = 'expense',
}) => {
  const [kind, setKind] = useState<TransactionKind>(initialKind);
  const [scope, setScope] = useState<TransactionScope>('personal');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<Currency>('IRT');
  const [exchangeRate, setExchangeRate] = useState('1');
  const [accountId, setAccountId] = useState<number>(accounts[0]?.id || 1);
  const [toAccountId, setToAccountId] = useState<number>(accounts[1]?.id || accounts[0]?.id || 1);
  const [toAmount, setToAmount] = useState('');
  const [categoryId, setCategoryId] = useState<number | ''>('');
  const [jalaliDate, setJalaliDate] = useState(isoToJalali(getTodayIso()).formatted);
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editing) {
      setKind(editing.kind);
      setScope(editing.scope);
      setTitle(editing.title);
      setAmount(String(editing.amount));
      setCurrency(editing.currency);
      setExchangeRate(String(editing.exchange_rate));
      setAccountId(editing.account_id);
      setToAccountId(editing.to_account_id || accounts.find((a) => a.id !== editing.account_id)?.id || editing.account_id);
      setToAmount(editing.to_amount ? String(editing.to_amount) : '');
      setCategoryId(editing.category_id ?? '');
      setJalaliDate(editing.jalali_date);
      setDescription(editing.description || '');
    } else {
      setKind(initialKind);
      setScope(initialKind === 'income' ? 'business' : initialKind === 'transfer' ? 'neutral' : 'personal');
      setTitle('');
      setAmount('');
      const defAcc = accounts.find((a) => a.is_default === 1 && a.currency === 'IRT') || accounts[0];
      const defCurr = defAcc?.currency || 'IRT';
      setAccountId(defAcc?.id || 1);
      setToAccountId(accounts.find((a) => a.id !== defAcc?.id)?.id || defAcc?.id || 1);
      setCurrency(defCurr);
      setExchangeRate(String(currencyRates[defCurr] || 1));
      setToAmount('');
      setCategoryId('');
      setJalaliDate(isoToJalali(getTodayIso()).formatted);
      setDescription('');
    }
  }, [open, editing, initialKind, accounts, currencyRates]);

  if (!open) return null;

  const filteredCats = categories.filter(
    (c) => c.type === (kind === 'income' ? 'income' : 'expense'),
  );

  const selectedAccount = accounts.find((a) => a.id === accountId);
  const destAccount = accounts.find((a) => a.id === toAccountId);
  const numericAmount = Number(amount) || 0;
  const numericRate = currency === 'IRT' ? 1 : Number(exchangeRate) || currencyRates[currency] || 1;
  const previewIrt = Math.round(numericAmount * numericRate);

  function handleAccountChange(newId: number) {
    setAccountId(newId);
    const acc = accounts.find((a) => a.id === newId);
    if (acc) {
      setCurrency(acc.currency);
      setExchangeRate(String(currencyRates[acc.currency] || 1));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!numericAmount || numericAmount <= 0) {
      setError('لطفاً مبلغ معتبر وارد کنید.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        kind,
        scope: kind === 'transfer' ? 'neutral' : scope,
        title: title.trim() || (kind === 'transfer' ? 'انتقال / تبدیل ارز' : 'تراکنش'),
        description: description.trim(),
        amount: numericAmount,
        currency,
        exchange_rate: numericRate,
        account_id: accountId,
        to_account_id: kind === 'transfer' ? toAccountId : null,
        to_amount: kind === 'transfer' && toAmount ? Number(toAmount) : null,
        category_id: kind === 'transfer' ? null : categoryId || null,
        jalali_date: jalaliDate,
        source: 'web',
      };
      if (editing) {
        await api.updateTransaction(editing.id, payload);
      } else {
        await api.createTransaction(payload);
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت تراکنش');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <h3 className="font-bold text-white text-base">
            {editing ? 'ویرایش تراکنش' : 'ثبت تراکنش جدید'}
          </h3>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {/* Kind Switcher */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                setKind('expense');
                if (scope === 'neutral') setScope('personal');
              }}
              className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                kind === 'expense'
                  ? 'bg-rose-500/20 border-rose-500 text-rose-300'
                  : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              <TrendingDown className="w-4 h-4" />
              برداشت / هزینه
            </button>
            <button
              type="button"
              onClick={() => {
                setKind('income');
                if (scope === 'neutral') setScope('business');
              }}
              className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                kind === 'income'
                  ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                  : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              <TrendingUp className="w-4 h-4" />
              واریز / درآمد
            </button>
            <button
              type="button"
              onClick={() => {
                setKind('transfer');
                setScope('neutral');
              }}
              className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                kind === 'transfer'
                  ? 'bg-cyan-500/20 border-cyan-500 text-cyan-300'
                  : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              <ArrowLeftRight className="w-4 h-4" />
              واریز به خود / تبدیل ارز
            </button>
          </div>

          {/* Scope (Business vs Personal) */}
          {kind !== 'transfer' && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setScope('business')}
                className={`py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  scope === 'business'
                    ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                    : 'bg-slate-800/50 border-slate-700 text-slate-400'
                }`}
              >
                🏢 کاری / بیزینسی (سرور، تبلیغات، فروش...)
              </button>
              <button
                type="button"
                onClick={() => setScope('personal')}
                className={`py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  scope === 'personal'
                    ? 'bg-indigo-500/20 border-indigo-400 text-indigo-300'
                    : 'bg-slate-800/50 border-slate-700 text-slate-400'
                }`}
              >
                👤 شخصی (خوراک، کافه، تفریح...)
              </button>
            </div>
          )}

          {/* Account(s) */}
          <div className={`grid gap-3 ${kind === 'transfer' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'}`}>
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">
                {kind === 'transfer' ? 'از حساب / ولت مبدأ' : kind === 'income' ? 'واریز به حساب / ولت' : 'برداشت از حساب / ولت'}
              </label>
              <select
                value={accountId}
                onChange={(e) => handleAccountChange(Number(e.target.value))}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </select>
            </div>

            {kind === 'transfer' ? (
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">به حساب / ولت مقصد</label>
                <select
                  value={toAccountId}
                  onChange={(e) => setToAccountId(Number(e.target.value))}
                  className="w-full bg-slate-800 border border-cyan-500/50 rounded-xl px-3 py-2.5 text-sm text-white outline-none"
                >
                  {accounts
                    .filter((a) => a.id !== accountId)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.currency})
                      </option>
                    ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">دسته‌بندی</label>
                <select
                  value={categoryId}
                  onChange={(e) => {
                    const val = e.target.value ? Number(e.target.value) : '';
                    setCategoryId(val);
                    const cat = categories.find((c) => c.id === val);
                    if (cat) setScope(cat.scope);
                  }}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
                >
                  <option value="">انتخاب دسته‌بندی...</option>
                  {filteredCats.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.scope === 'business' ? 'کاری' : 'شخصی'})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Title & Amount */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">عنوان / دلیل</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  kind === 'income'
                    ? 'مثلاً: فروش محصول، درآمد پروژه'
                    : kind === 'transfer'
                      ? 'مثلاً: فروش ۱۰۰ تتر به کارت اصلی'
                      : 'مثلاً: خرید سوپرمارکت، تمدید سرور'
                }
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1.5">
                مبلغ ({currency === 'IRT' ? 'تومان' : currency})
              </label>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  step="any"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder={currency === 'IRT' ? 'مثلاً 4000000' : 'مثلاً 120'}
                  className="flex-1 bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white tabular-nums outline-none focus:border-emerald-500"
                />
                <select
                  value={currency}
                  onChange={(e) => {
                    const c = e.target.value as Currency;
                    setCurrency(c);
                    setExchangeRate(String(currencyRates[c] || 1));
                  }}
                  className="bg-slate-800 border border-slate-700 rounded-xl px-2.5 text-xs font-bold text-cyan-300 outline-none"
                >
                  <option value="IRT">تومان</option>
                  <option value="USDT">USDT</option>
                  <option value="USD">USD</option>
                  <option value="TON">TON</option>
                  <option value="TRX">TRX</option>
                </select>
              </div>
            </div>
          </div>

          {/* Exchange rate for foreign currencies OR transfer destination amount */}
          {(currency !== 'IRT' || (kind === 'transfer' && selectedAccount?.currency !== destAccount?.currency)) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/25">
              {currency !== 'IRT' && (
                <div>
                  <label className="block text-xs text-cyan-300 mb-1">
                    نرخ هر ۱ {currency} به تومان
                  </label>
                  <input
                    type="number"
                    value={exchangeRate}
                    onChange={(e) => setExchangeRate(e.target.value)}
                    className="w-full bg-slate-900 border border-cyan-500/40 rounded-lg px-3 py-2 text-sm text-white tabular-nums outline-none"
                  />
                  {numericAmount > 0 && (
                    <div className="text-[11px] text-cyan-200 mt-1">
                      معادل تومانی: <strong>{formatToman(previewIrt)}</strong>
                    </div>
                  )}
                </div>
              )}

              {kind === 'transfer' && destAccount && (
                <div>
                  <label className="block text-xs text-cyan-300 mb-1">
                    مبلغ دقیق دریافتی در {destAccount.name} ({destAccount.currency})
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={toAmount}
                    onChange={(e) => setToAmount(e.target.value)}
                    placeholder={
                      destAccount.currency === 'IRT' && previewIrt > 0
                        ? `پیش‌فرض: ${previewIrt}`
                        : 'محاسبه خودکار'
                    }
                    className="w-full bg-slate-900 border border-cyan-500/40 rounded-lg px-3 py-2 text-sm text-white tabular-nums outline-none"
                  />
                </div>
              )}
            </div>
          )}

          {/* Jalali Date & Description */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">تاریخ شمسی (مثلاً 1405/10/10)</label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={jalaliDate}
                  onChange={(e) => setJalaliDate(e.target.value)}
                  className="flex-1 bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white tabular-nums outline-none"
                />
                <button
                  type="button"
                  onClick={() => setJalaliDate(isoToJalali(getTodayIso()).formatted)}
                  className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-300 cursor-pointer"
                >
                  امروز
                </button>
                <button
                  type="button"
                  onClick={() => setJalaliDate(isoToJalali(addDaysToIso(getTodayIso(), -1)).formatted)}
                  className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-300 cursor-pointer"
                >
                  دیروز
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1.5">یادداشت (اختیاری)</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="توضیحات بیشتر..."
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-sm cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{editing ? 'ذخیره تغییرات' : 'ثبت تراکنش'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
