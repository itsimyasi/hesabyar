import React, { useMemo, useState } from 'react';
import {
  Search,
  Download,
  Plus,
  Pencil,
  Trash2,
  ArrowUpLeft,
  ArrowDownRight,
  ArrowLeftRight,
  Filter,
} from 'lucide-react';
import type { Account, Category, Transaction, TransactionKind, TransactionScope } from '../../../shared/types';
import { formatCurrency, formatToman, toPersianDigits } from '../../../shared/jalali';

interface Props {
  transactions: Transaction[];
  accounts: Account[];
  categories: Category[];
  year: number;
  month: number;
  onAdd: () => void;
  onEdit: (tx: Transaction) => void;
  onDelete: (id: number) => void;
}

export const TransactionsView: React.FC<Props> = ({
  transactions,
  accounts,
  categories,
  year,
  month,
  onAdd,
  onEdit,
  onDelete,
}) => {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<TransactionKind | ''>('');
  const [scope, setScope] = useState<TransactionScope | ''>('');
  const [accountId, setAccountId] = useState<string>('');
  const [categoryId, setCategoryId] = useState<string>('');

  const filtered = useMemo(() => {
    return transactions.filter((t) => {
      // Exclude self-transfers completely from the main transactions ledger
      if (t.kind === 'transfer') return false;
      if (kind && t.kind !== kind) return false;
      if (scope && t.scope !== scope) return false;
      if (accountId && t.account_id !== Number(accountId)) {
        return false;
      }
      if (categoryId && t.category_id !== Number(categoryId)) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${t.title} ${t.description} ${t.category_name || ''} ${t.account_name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, kind, scope, accountId, categoryId, search]);

  const totals = useMemo(() => {
    let income = 0;
    let busExp = 0;
    let perExp = 0;
    for (const t of filtered) {
      if (t.kind === 'income') income += t.amount_irt;
      else if (t.kind === 'expense') {
        if (t.scope === 'business') busExp += t.amount_irt;
        else perExp += t.amount_irt;
      }
    }
    return { income, busExp, perExp, net: income - busExp - perExp };
  }, [filtered]);

  return (
    <div className="space-y-4">
      {/* Header Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-white">دفتر کل تراکنش‌ها</h2>
          <p className="text-xs text-slate-400">
            جستجو، فیلتر دقیق کاری/شخصی و خروجی اکسل و CSV
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/api/transactions/export?format=xlsx&year=${year}&month=${month}`}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-emerald-300 transition"
          >
            <Download className="w-4 h-4" />
            خروجی Excel
          </a>
          <a
            href={`/api/transactions/export?format=csv&year=${year}&month=${month}`}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-300 transition"
          >
            <Download className="w-4 h-4" />
            CSV
          </a>
          <button
            onClick={onAdd}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            تراکنش جدید
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="card-glass rounded-2xl p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
        <div className="lg:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جستجو در عنوان، دسته، توضیحات..."
            className="w-full bg-slate-900 border border-slate-700 rounded-xl pr-9 pl-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
          />
        </div>
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as TransactionKind | '')}
          className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 outline-none"
        >
          <option value="">همه (درآمد و هزینه)</option>
          <option value="income">فقط درآمدها</option>
          <option value="expense">فقط هزینه‌ها</option>
        </select>
        <select
          value={scope}
          onChange={(e) => setScope(e.target.value as TransactionScope | '')}
          className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 outline-none"
        >
          <option value="">کاری و شخصی</option>
          <option value="business">🏢 فقط کاری</option>
          <option value="personal">👤 فقط شخصی</option>
        </select>
        <select
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
          className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 outline-none"
        >
          <option value="">همه حساب‌ها و ولت‌ها</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.currency})
            </option>
          ))}
        </select>
        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 outline-none"
        >
          <option value="">همه دسته‌بندی‌ها</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {/* Filtered Summary Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
        <div className="rounded-xl bg-slate-900/80 border border-slate-800 px-3.5 py-2.5">
          <span className="text-slate-400">تعداد فیلترشده:</span>{' '}
          <strong className="text-white tabular-nums">{toPersianDigits(filtered.length)} مورد</strong>
        </div>
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-3.5 py-2.5">
          <span className="text-emerald-300">جمع درآمد:</span>{' '}
          <strong className="text-white tabular-nums">{formatToman(totals.income)}</strong>
        </div>
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 px-3.5 py-2.5">
          <span className="text-amber-300">جمع خرج کاری:</span>{' '}
          <strong className="text-white tabular-nums">{formatToman(totals.busExp)}</strong>
        </div>
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/20 px-3.5 py-2.5">
          <span className="text-rose-300">جمع خرج شخصی:</span>{' '}
          <strong className="text-white tabular-nums">{formatToman(totals.perExp)}</strong>
        </div>
      </div>

      {/* Table */}
      <div className="card-glass rounded-2xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-14 text-center text-slate-500 text-sm flex flex-col items-center gap-2">
            <Filter className="w-6 h-6 opacity-50" />
            <span>تراکنشی با این فیلتر پیدا نشد.</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-900/90 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3 font-semibold">تاریخ</th>
                  <th className="px-4 py-3 font-semibold">عنوان و توضیح</th>
                  <th className="px-4 py-3 font-semibold">حوزه / دسته</th>
                  <th className="px-4 py-3 font-semibold">حساب / ولت</th>
                  <th className="px-4 py-3 font-semibold">مبلغ اصلی</th>
                  <th className="px-4 py-3 font-semibold">معادل تومان</th>
                  <th className="px-4 py-3 font-semibold text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filtered.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-800/35 transition">
                    <td className="px-4 py-3 tabular-nums text-slate-300 whitespace-nowrap">
                      {toPersianDigits(tx.jalali_date)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                            tx.kind === 'income'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : tx.kind === 'transfer'
                                ? 'bg-cyan-500/15 text-cyan-400'
                                : 'bg-rose-500/15 text-rose-400'
                          }`}
                        >
                          {tx.kind === 'income' ? (
                            <ArrowDownRight className="w-3.5 h-3.5" />
                          ) : tx.kind === 'transfer' ? (
                            <ArrowLeftRight className="w-3.5 h-3.5" />
                          ) : (
                            <ArrowUpLeft className="w-3.5 h-3.5" />
                          )}
                        </span>
                        <div>
                          <div className="font-bold text-white">{tx.title}</div>
                          {tx.description && (
                            <div className="text-[11px] text-slate-400">{tx.description}</div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {tx.kind === 'transfer' ? (
                        <span className="px-2 py-0.5 rounded-md bg-cyan-500/15 text-cyan-300">
                          انتقال / تبدیل
                        </span>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                              tx.scope === 'business'
                                ? 'bg-amber-500/15 text-amber-300'
                                : 'bg-indigo-500/15 text-indigo-300'
                            }`}
                          >
                            {tx.scope === 'business' ? 'کاری' : 'شخصی'}
                          </span>
                          <span className="text-slate-300">{tx.category_name || 'بدون دسته'}</span>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                      {tx.account_name}
                      {tx.kind === 'transfer' && tx.to_account_name && (
                        <span className="text-cyan-400"> ← {tx.to_account_name}</span>
                      )}
                    </td>
                    <td
                      className={`px-4 py-3 font-bold tabular-nums whitespace-nowrap ${
                        tx.kind === 'income'
                          ? 'text-emerald-400'
                          : tx.kind === 'transfer'
                            ? 'text-cyan-300'
                            : 'text-rose-400'
                      }`}
                    >
                      {formatCurrency(tx.amount, tx.currency)}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-300 whitespace-nowrap">
                      {formatToman(tx.amount_irt)}
                    </td>
                    <td className="px-4 py-3 text-left whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => onEdit(tx)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => onDelete(tx.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
