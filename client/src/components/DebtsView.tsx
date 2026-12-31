import React, { useState } from 'react';
import { HandCoins, Plus, CheckCircle2, Trash2, Loader2 } from 'lucide-react';
import type { Account, Currency, Debt, DebtType } from '../../../shared/types';
import { formatCurrency, toPersianDigits } from '../../../shared/jalali';
import { api } from '../api';

interface Props {
  debts: Debt[];
  accounts: Account[];
  onRefresh: () => void;
}

export const DebtsView: React.FC<Props> = ({ debts, accounts, onRefresh }) => {
  const [type, setType] = useState<DebtType>('receivable');
  const [personName, setPersonName] = useState('');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<Currency>('IRT');
  const [dueJalali, setDueJalali] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Settle modal state
  const [settlingDebt, setSettlingDebt] = useState<Debt | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [recordTx, setRecordTx] = useState(true);
  const [payAccountId, setPayAccountId] = useState<number>(accounts[0]?.id || 1);
  const [payScope, setPayScope] = useState<'business' | 'personal'>('business');
  const [settling, setSettling] = useState(false);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!personName.trim() || !title.trim() || !Number(amount)) return;
    setSaving(true);
    try {
      await api.createDebt({
        type,
        person_name: personName.trim(),
        title: title.trim(),
        amount: Number(amount),
        currency,
        due_date_jalali: dueJalali.trim() || null,
        notes: notes.trim(),
      });
      setPersonName('');
      setTitle('');
      setAmount('');
      setDueJalali('');
      setNotes('');
      onRefresh();
    } finally {
      setSaving(false);
    }
  }

  function openSettle(d: Debt) {
    setSettlingDebt(d);
    setPayAmount(String(Number((d.amount - d.paid_amount).toFixed(4))));
    const matchingAcc = accounts.find((a) => a.currency === d.currency) || accounts[0];
    if (matchingAcc) setPayAccountId(matchingAcc.id);
  }

  async function handleSettleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!settlingDebt || !Number(payAmount)) return;
    setSettling(true);
    try {
      await api.settleDebt(settlingDebt.id, {
        payment_amount: Number(payAmount),
        record_transaction: recordTx,
        account_id: payAccountId,
        scope: payScope,
      });
      setSettlingDebt(null);
      onRefresh();
    } finally {
      setSettling(false);
    }
  }

  async function handleDelete(id: number) {
    if (!confirm('این مورد حذف شود؟')) return;
    await api.deleteDebt(id);
    onRefresh();
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-extrabold text-white">حساب‌کتاب بدهی و طلب (مشتری‌ها و همکارها)</h2>
        <p className="text-xs text-slate-400">
          طلب‌ها و بدهی‌های تومانی یا دلاری رو ثبت کن و موقع تسویه (کلی یا قسطی) خودکار به موجودی حسابت اضافه یا کم کن.
        </p>
      </div>

      {/* Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {debts.length === 0 ? (
          <div className="md:col-span-2 card-glass rounded-2xl p-10 text-center text-slate-500 text-sm">
            هیچ بدهی یا طلبی ثبت نشده است.
          </div>
        ) : (
          debts.map((d) => {
            const rem = Math.max(0, Number((d.amount - d.paid_amount).toFixed(4)));
            const pct = d.amount > 0 ? Math.min(100, Math.round((d.paid_amount / d.amount) * 100)) : 0;
            const isRec = d.type === 'receivable';
            return (
              <div
                key={d.id}
                className={`card-glass rounded-2xl p-4 space-y-3 ${d.status === 'settled' ? 'opacity-60' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                          isRec ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {isRec ? '🟢 طلب از' : '🔴 بدهی به'}
                      </span>
                      <span className="font-bold text-white text-sm">{d.person_name}</span>
                    </div>
                    <div className="text-xs text-slate-300 mt-1">{d.title}</div>
                    {d.due_date_jalali && (
                      <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                        موعد: {toPersianDigits(d.due_date_jalali)}
                      </div>
                    )}
                  </div>
                  <div className="text-left">
                    <div className="text-sm font-extrabold text-white tabular-nums">
                      کل: {formatCurrency(d.amount, d.currency)}
                    </div>
                    <div className={`text-xs font-bold tabular-nums ${isRec ? 'text-emerald-400' : 'text-rose-400'}`}>
                      مانده: {formatCurrency(rem, d.currency)}
                    </div>
                  </div>
                </div>

                {/* Progress */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>تسویه‌شده: {formatCurrency(d.paid_amount, d.currency)}</span>
                    <span>{toPersianDigits(pct)}٪</span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${isRec ? 'bg-emerald-400' : 'bg-rose-400'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-800">
                  <span className="text-[11px] text-slate-400">
                    وضعیت:{' '}
                    <strong className="text-slate-200">
                      {d.status === 'settled' ? 'تسویه کامل ✅' : d.status === 'partial' ? 'پرداخت بخشی' : 'باز'}
                    </strong>
                  </span>
                  <div className="flex items-center gap-1.5">
                    {d.status !== 'settled' && (
                      <button
                        onClick={() => openSettle(d)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/35 text-indigo-200 text-xs font-bold cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        ثبت تسویه / پرداخت
                      </button>
                    )}
                    <button
                      onClick={() => void handleDelete(d.id)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Add Debt Form */}
      <form onSubmit={handleCreate} className="card-glass rounded-2xl p-4 space-y-3">
        <div className="text-sm font-bold text-white flex items-center gap-2">
          <HandCoins className="w-4 h-4 text-indigo-400" />
          ثبت بدهی یا طلب جدید
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <select
            value={type}
            onChange={(e) => setType(e.target.value as DebtType)}
            className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none"
          >
            <option value="receivable">🟢 طلب دارم از ...</option>
            <option value="payable">🔴 بدهکارم به ...</option>
          </select>
          <input
            type="text"
            required
            value={personName}
            onChange={(e) => setPersonName(e.target.value)}
            placeholder="نام شخص / مشتری / همکار"
            className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none"
          />
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="بابت چی؟ (مثلاً: باقیمانده پروژه یا قرض)"
            className="lg:col-span-2 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none"
          />
          <div className="flex gap-1">
            <input
              type="number"
              step="any"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="مبلغ"
              className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-white tabular-nums outline-none"
            />
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as Currency)}
              className="bg-slate-900 border border-slate-700 rounded-xl px-2 text-xs text-cyan-300 font-bold outline-none"
            >
              <option value="IRT">تومان</option>
              <option value="USDT">USDT</option>
              <option value="USD">USD</option>
            </select>
          </div>
          <input
            type="text"
            value={dueJalali}
            onChange={(e) => setDueJalali(e.target.value)}
            placeholder="موعد شمسی (اختیاری)"
            className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white tabular-nums outline-none"
          />
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white font-bold text-xs cursor-pointer"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            ثبت مورد جدید
          </button>
        </div>
      </form>

      {/* Settle Modal */}
      {settlingDebt && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSettleSubmit}
            className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4"
          >
            <h3 className="font-bold text-white text-base">
              ثبت تسویه — {settlingDebt.person_name} ({settlingDebt.title})
            </h3>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                مبلغ پرداختی ({settlingDebt.currency === 'IRT' ? 'تومان' : settlingDebt.currency})
              </label>
              <input
                type="number"
                step="any"
                required
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white tabular-nums outline-none"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={recordTx}
                onChange={(e) => setRecordTx(e.target.checked)}
                className="accent-emerald-400 w-4 h-4"
              />
              هم‌زمان به عنوان تراکنش واقعی در حساب بانکی / ولت ثبت شود
            </label>
            {recordTx && (
              <div className="grid grid-cols-2 gap-2.5">
                <select
                  value={payAccountId}
                  onChange={(e) => setPayAccountId(Number(e.target.value))}
                  className="bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.currency})
                    </option>
                  ))}
                </select>
                <select
                  value={payScope}
                  onChange={(e) => setPayScope(e.target.value as 'business' | 'personal')}
                  className="bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none"
                >
                  <option value="business">🏢 کاری</option>
                  <option value="personal">👤 شخصی</option>
                </select>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSettlingDebt(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={settling}
                className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                {settling ? 'در حال ثبت...' : 'تایید تسویه'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
