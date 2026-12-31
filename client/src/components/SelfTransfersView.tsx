import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Plus,
  Pencil,
  Trash2,
  Search,
  Info,
} from 'lucide-react';
import type { Account, Transaction } from '../../../shared/types';
import { formatCurrency, formatToman, toPersianDigits } from '../../../shared/jalali';

interface Props {
  transactions: Transaction[];
  accounts: Account[];
  onAddTransfer: () => void;
  onEdit: (tx: Transaction) => void;
  onDelete: (id: number) => void;
}

export const SelfTransfersView: React.FC<Props> = ({
  transactions,
  accounts,
  onAddTransfer,
  onEdit,
  onDelete,
}) => {
  const [search, setSearch] = useState('');
  const [accountId, setAccountId] = useState('');

  const transfers = useMemo(() => {
    return transactions.filter((t) => {
      if (t.kind !== 'transfer') return false;
      if (accountId && t.account_id !== Number(accountId) && t.to_account_id !== Number(accountId)) {
        return false;
      }
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${t.title} ${t.description} ${t.account_name || ''} ${t.to_account_name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, accountId, search]);

  const totalMovedIrt = useMemo(
    () => transfers.reduce((sum, t) => sum + t.amount_irt, 0),
    [transfers],
  );

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
            <ArrowLeftRight className="w-5 h-5 text-cyan-400" />
            واریز به خود (انتقال بین حساب‌ها و تبدیل ارز)
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            جابه‌جایی پول بین کارت‌ها و ولت‌های خودت — جدا از دفتر تراکنش‌ها و بدون تاثیر روی آمار درآمد و هزینه
          </p>
        </div>

        <button
          onClick={onAddTransfer}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 font-bold text-xs cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          ثبت واریز به خود / تبدیل ارز
        </button>
      </div>

      {/* Info Banner */}
      <div className="rounded-xl bg-cyan-500/10 border border-cyan-500/25 px-3.5 py-2.5 flex items-center gap-2 text-xs text-cyan-200">
        <Info className="w-4 h-4 text-cyan-400 shrink-0" />
        <span>
          تمام انتقال‌های این بخش فقط موجودی حساب مبدأ را کم و حساب مقصد را زیاد می‌کنند و <strong>اصلاً</strong> جزو تراکنش‌های درآمد یا خرج ماه حساب نمی‌شوند.
        </span>
      </div>

      {/* Filters & Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
        <div className="lg:col-span-4 relative">
          <Search className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جستجو در عنوان یا نام حساب..."
            className="w-full bg-slate-900 border border-slate-700 rounded-xl pr-9 pl-3 py-2 text-xs text-white outline-none focus:border-cyan-400"
          />
        </div>
        <div className="lg:col-span-3">
          <select
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 outline-none"
          >
            <option value="">همه حساب‌ها و ولت‌ها</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.currency})
              </option>
            ))}
          </select>
        </div>
        <div className="lg:col-span-5 grid grid-cols-2 gap-2.5 text-xs">
          <div className="rounded-xl bg-slate-900/80 border border-slate-800 px-3.5 py-2">
            <span className="text-slate-400">تعداد انتقال:</span>{' '}
            <strong className="text-white tabular-nums">{toPersianDigits(transfers.length)} مورد</strong>
          </div>
          <div className="rounded-xl bg-cyan-500/10 border border-cyan-500/20 px-3.5 py-2">
            <span className="text-cyan-300">جمع جابه‌جایی:</span>{' '}
            <strong className="text-white tabular-nums">{formatToman(totalMovedIrt, true)}</strong>
          </div>
        </div>
      </div>

      {/* Transfers List */}
      <div className="card-glass rounded-2xl overflow-hidden">
        {transfers.length === 0 ? (
          <div className="py-14 text-center text-slate-500 text-sm flex flex-col items-center gap-2">
            <ArrowLeftRight className="w-7 h-7 opacity-40 text-cyan-400" />
            <span>در این ماه هیچ واریز به خودی ثبت نشده است.</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-900/90 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3 font-semibold">تاریخ</th>
                  <th className="px-4 py-3 font-semibold">عنوان / توضیح</th>
                  <th className="px-4 py-3 font-semibold">از حساب (مبدأ)</th>
                  <th className="px-4 py-3 font-semibold">به حساب (مقصد)</th>
                  <th className="px-4 py-3 font-semibold">مبلغ ارسالی</th>
                  <th className="px-4 py-3 font-semibold">مبلغ دریافتی</th>
                  <th className="px-4 py-3 font-semibold text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {transfers.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-800/35 transition">
                    <td className="px-4 py-3 tabular-nums text-slate-300 whitespace-nowrap">
                      {toPersianDigits(tx.jalali_date)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-bold text-white">{tx.title}</div>
                      {tx.description && (
                        <div className="text-[11px] text-slate-400">{tx.description}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-rose-300 font-semibold whitespace-nowrap">
                      {tx.account_name}
                    </td>
                    <td className="px-4 py-3 text-emerald-300 font-semibold whitespace-nowrap">
                      ← {tx.to_account_name || '-'}
                    </td>
                    <td className="px-4 py-3 font-bold text-cyan-300 tabular-nums whitespace-nowrap">
                      {formatCurrency(tx.amount, tx.currency)}
                    </td>
                    <td className="px-4 py-3 font-bold text-emerald-400 tabular-nums whitespace-nowrap">
                      {formatCurrency(
                        tx.to_amount ?? tx.amount,
                        tx.to_account_currency ?? tx.currency,
                      )}
                    </td>
                    <td className="px-4 py-3 text-left whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => onEdit(tx)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 cursor-pointer"
                          title="ویرایش"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => onDelete(tx.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          title="حذف"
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
