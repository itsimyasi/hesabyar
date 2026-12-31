import React, { useEffect, useState } from 'react';
import {
  Plus,
  Wallet,
  CreditCard,
  Trash2,
  ArrowLeftRight,
  Coins,
  Loader2,
  Eye,
  ArrowDownRight,
  ArrowUpLeft,
  Pencil,
  Check,
  X,
} from 'lucide-react';
import type { Account, AccountType, Currency, Transaction } from '../../../shared/types';
import { formatCurrency, formatToman, toEnglishDigits, toPersianDigits } from '../../../shared/jalali';
import { api } from '../api';

interface Props {
  accounts: Account[];
  onRefresh: () => void;
  onOpenTransfer: () => void;
}

export const AccountsView: React.FC<Props> = ({ accounts, onRefresh, onOpenTransfer }) => {
  // Add account state
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('bank');
  const [currency, setCurrency] = useState<Currency>('IRT');
  const [initialBalance, setInitialBalance] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Edit account inline state (adjust live current balance & currency directly!)
  const [editingAccId, setEditingAccId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editCurrency, setEditCurrency] = useState<Currency>('IRT');
  const [editCurrentBalance, setEditCurrentBalance] = useState('');

  // Per-account flow inspector
  const [inspectAccId, setInspectAccId] = useState<number | null>(null);
  const [accHistory, setAccHistory] = useState<Transaction[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  useEffect(() => {
    if (!inspectAccId) {
      setAccHistory([]);
      return;
    }
    setLoadingHistory(true);
    api
      .getTransactions({ account_id: inspectAccId, limit: 50 })
      .then(setAccHistory)
      .catch(() => setAccHistory([]))
      .finally(() => setLoadingHistory(false));
  }, [inspectAccId, accounts]);

  const totalIrt = accounts.reduce((s, a) => s + a.balance_irt, 0);
  const bankTotalIrt = accounts.filter((a) => a.currency === 'IRT').reduce((s, a) => s + a.balance_irt, 0);
  const cryptoTotalIrt = accounts.filter((a) => a.currency !== 'IRT').reduce((s, a) => s + a.balance_irt, 0);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const cleanInit = Number(toEnglishDigits(initialBalance).replace(/[,،\s]/g, '')) || 0;
      await api.createAccount({
        name: name.trim(),
        type,
        currency,
        initial_balance: cleanInit,
        color: currency === 'IRT' ? '#10b981' : '#06b6d4',
      });
      setName('');
      setInitialBalance('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ایجاد حساب');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(id: number) {
    if (!editName.trim()) return;
    const cleaned = toEnglishDigits(editCurrentBalance).replace(/[,،\s]/g, '');
    const parsedBal = cleaned === '' ? NaN : Number(cleaned);
    await api.updateAccount(id, {
      name: editName.trim(),
      currency: editCurrency,
      ...(Number.isFinite(parsedBal) ? { current_balance: parsedBal } : {}),
    });
    setEditingAccId(null);
    onRefresh();
  }

  async function handleDelete(id: number) {
    if (!confirm('این حساب حذف شود؟')) return;
    setError(null);
    try {
      await api.deleteAccount(id);
      if (inspectAccId === id) setInspectAccId(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'امکان حذف این حساب نیست');
    }
  }

  const inspectedAccount = accounts.find((a) => a.id === inspectAccId) || null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-white">حساب‌های بانکی و ولت‌های ارزی</h2>
          <p className="text-xs text-slate-400">
            موجودی فعلی هر حساب رو تنظیم کن و ریزگردش ورودی، خروجی و انتقال‌های هر حساب رو جداگانه ببین.
          </p>
        </div>
        <button
          onClick={onOpenTransfer}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs font-bold cursor-pointer"
        >
          <ArrowLeftRight className="w-4 h-4" />
          انتقال بین حساب‌ها / تبدیل ارز
        </button>
      </div>

      {/* Total Assets Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <div className="card-glass rounded-2xl p-4">
          <div className="text-xs text-slate-400 mb-1">کل دارایی نقدی (معادل تومان)</div>
          <div className="text-xl font-extrabold text-white tabular-nums">{formatToman(totalIrt)}</div>
        </div>
        <div className="card-glass rounded-2xl p-4">
          <div className="text-xs text-emerald-300 mb-1">مجموع حساب‌های تومانی</div>
          <div className="text-xl font-extrabold text-emerald-400 tabular-nums">{formatToman(bankTotalIrt)}</div>
        </div>
        <div className="card-glass rounded-2xl p-4">
          <div className="text-xs text-cyan-300 mb-1">مجموع ولت‌های ارزی و کریپتو</div>
          <div className="text-xl font-extrabold text-cyan-300 tabular-nums">{formatToman(cryptoTotalIrt)}</div>
        </div>
      </div>

      {/* Accounts Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {accounts.map((acc) => {
          const isCrypto = acc.currency !== 'IRT';
          const isEditing = editingAccId === acc.id;
          const isInspecting = inspectAccId === acc.id;
          return (
            <div
              key={acc.id}
              className={`rounded-2xl p-4 border transition flex flex-col justify-between ${
                isInspecting
                  ? 'bg-indigo-950/35 border-indigo-400'
                  : isCrypto
                    ? 'bg-gradient-to-br from-cyan-950/40 to-slate-900 border-cyan-500/30'
                    : 'card-glass'
              }`}
            >
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      isCrypto ? 'bg-cyan-500/15 text-cyan-300' : 'bg-emerald-500/15 text-emerald-400'
                    }`}
                  >
                    {isCrypto ? <Coins className="w-5 h-5" /> : <CreditCard className="w-5 h-5" />}
                  </div>
                  <div className="min-w-0">
                    {isEditing ? (
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="bg-slate-950 border border-indigo-400 rounded-lg px-2 py-1 text-xs text-white w-full outline-none"
                      />
                    ) : (
                      <div className="font-bold text-white text-sm truncate">{acc.name}</div>
                    )}
                    <div className="text-[11px] text-slate-400">
                      {acc.type === 'bank'
                        ? 'حساب بانکی'
                        : acc.type === 'cash'
                          ? 'نقدی'
                          : acc.type === 'crypto_wallet'
                            ? 'ولت کریپتو'
                            : 'ولت دلاری'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => setInspectAccId(isInspecting ? null : acc.id)}
                    className={`p-1.5 rounded-lg cursor-pointer ${
                      isInspecting
                        ? 'bg-indigo-500/25 text-indigo-200'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800'
                    }`}
                    title="مشاهده گردش این حساب"
                  >
                    <Eye className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => {
                      if (isEditing) {
                        setEditingAccId(null);
                      } else {
                        setEditingAccId(acc.id);
                        setEditName(acc.name);
                        setEditCurrency(acc.currency);
                        setEditCurrentBalance(String(acc.balance));
                      }
                    }}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                    title="ویرایش نام و تنظیم موجودی فعلی"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleDelete(acc.id)}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                    title="حذف حساب"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div>
                <div className="text-xl font-extrabold text-white tabular-nums">
                  {formatCurrency(acc.balance, acc.currency)}
                </div>
                {isCrypto && (
                  <div className="text-xs text-cyan-300/80 mt-1 tabular-nums">
                    معادل: {formatToman(acc.balance_irt)}
                  </div>
                )}

                {isEditing ? (
                  <div className="mt-3 pt-2.5 border-t border-slate-800 space-y-2">
                    <label className="block text-[11px] text-indigo-300">
                      موجودی فعلی واقعی و واحد ارز ({editCurrency === 'IRT' ? 'تومان' : editCurrency}):
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        inputMode="decimal"
                        dir="ltr"
                        value={editCurrentBalance}
                        onChange={(e) => setEditCurrentBalance(e.target.value)}
                        placeholder={editCurrency === 'IRT' ? 'مثلاً 5000000' : 'مثلاً 250.5'}
                        className="flex-1 bg-slate-950 border border-indigo-400/60 rounded-lg px-2.5 py-1.5 text-xs text-white tabular-nums outline-none"
                      />
                      <select
                        value={editCurrency}
                        onChange={(e) => setEditCurrency(e.target.value as Currency)}
                        className="bg-slate-950 border border-cyan-500/50 rounded-lg px-2 py-1.5 text-xs text-cyan-300 font-bold outline-none"
                      >
                        <option value="IRT">تومان</option>
                        <option value="USD">USD</option>
                        <option value="USDT">USDT</option>
                        <option value="TON">TON</option>
                        <option value="TRX">TRX</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => void handleSaveEdit(acc.id)}
                        className="p-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer"
                        title="ذخیره"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingAccId(null)}
                        className="p-1.5 rounded-lg bg-slate-800 text-slate-300 cursor-pointer"
                        title="انصراف"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-500 mt-2.5 pt-2 border-t border-slate-800/80 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAccId(acc.id);
                        setEditName(acc.name);
                        setEditCurrency(acc.currency);
                        setEditCurrentBalance(String(acc.balance));
                      }}
                      className="text-slate-400 hover:text-emerald-300 cursor-pointer"
                    >
                      تنظیم موجودی فعلی
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectAccId(isInspecting ? null : acc.id)}
                      className="text-indigo-400 hover:text-indigo-300 cursor-pointer"
                    >
                      {isInspecting ? 'بستن گردش' : 'گردش حساب ←'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected Account Flow Inspector */}
      {inspectedAccount && (
        <div className="card-glass rounded-2xl p-4 space-y-3 border-indigo-500/40">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">
              گردش اختصاصی «{inspectedAccount.name}» (ورودی‌ها، خروجی‌ها و انتقال‌ها)
            </h3>
            <button
              onClick={() => setInspectAccId(null)}
              className="text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              بستن
            </button>
          </div>

          {loadingHistory ? (
            <div className="py-6 text-center text-xs text-slate-400">در حال بارگذاری گردش حساب...</div>
          ) : accHistory.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500">
              هنوز هیچ تراکنشی روی این حساب ثبت نشده است.
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80 max-h-80 overflow-y-auto">
              {accHistory.map((tx) => {
                const isIncomingTransfer = tx.kind === 'transfer' && tx.to_account_id === inspectedAccount.id;
                const isInflow = tx.kind === 'income' || isIncomingTransfer;
                const displayAmt = isIncomingTransfer ? (tx.to_amount ?? tx.amount) : tx.amount;
                const displayCurr = isIncomingTransfer ? (tx.to_account_currency ?? tx.currency) : tx.currency;

                return (
                  <div key={tx.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                          tx.kind === 'transfer'
                            ? 'bg-cyan-500/15 text-cyan-300'
                            : isInflow
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-rose-500/15 text-rose-400'
                        }`}
                      >
                        {tx.kind === 'transfer' ? (
                          <ArrowLeftRight className="w-3.5 h-3.5" />
                        ) : isInflow ? (
                          <ArrowDownRight className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowUpLeft className="w-3.5 h-3.5" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">{tx.title}</div>
                        <div className="text-[11px] text-slate-400">
                          {toPersianDigits(tx.jalali_date)}
                          {tx.kind === 'transfer' && (
                            <span className="text-cyan-300 mr-2">
                              {isIncomingTransfer
                                ? `از ${tx.account_name}`
                                : `به ${tx.to_account_name}`}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className={`font-bold tabular-nums shrink-0 ${isInflow ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {isInflow ? '+' : '−'}
                      {formatCurrency(displayAmt, displayCurr)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Add Account Form */}
      <form onSubmit={handleCreate} className="card-glass rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Wallet className="w-4 h-4 text-emerald-400" />
          افزودن حساب بانکی یا ولت جدید
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="نام حساب (مثلاً: کارت بانکی اول، کارت کاری، ولت تتر)"
            className="lg:col-span-2 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white outline-none focus:border-emerald-500"
          />
          <select
            value={type}
            onChange={(e) => {
              const nextType = e.target.value as AccountType;
              setType(nextType);
              if (nextType === 'usd_wallet') setCurrency('USD');
              else if (nextType === 'crypto_wallet') setCurrency('USDT');
              else setCurrency('IRT');
            }}
            className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-200 outline-none"
          >
            <option value="bank">کارت / حساب بانکی</option>
            <option value="crypto_wallet">ولت کریپتو</option>
            <option value="usd_wallet">ولت دلاری</option>
            <option value="cash">پول نقد</option>
          </select>
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value as Currency)}
            className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-cyan-300 font-bold outline-none"
          >
            <option value="IRT">تومان (IRT)</option>
            <option value="USDT">تتر (USDT)</option>
            <option value="USD">دلار (USD)</option>
            <option value="TON">تون (TON)</option>
            <option value="TRX">ترون (TRX)</option>
          </select>
          <div className="relative">
            <input
              type="text"
              inputMode="decimal"
              dir="ltr"
              value={initialBalance}
              onChange={(e) => setInitialBalance(e.target.value)}
              placeholder={currency === 'IRT' ? 'موجودی (تومان)' : `موجودی (${currency})`}
              className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 pl-14 text-xs text-white tabular-nums outline-none"
            />
            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-cyan-400 pointer-events-none">
              {currency === 'IRT' ? 'تومان' : currency}
            </span>
          </div>
        </div>
        {error && <div className="text-xs text-rose-400">{error}</div>}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            افزودن حساب
          </button>
        </div>
      </form>
    </div>
  );
};
