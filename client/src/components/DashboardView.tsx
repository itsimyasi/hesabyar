import React, { useState } from 'react';
import {
  TrendingUp,
  Briefcase,
  User,
  Wallet,
  Sparkles,
  ArrowUpLeft,
  ArrowDownRight,
  CreditCard,
  Coins,
  Pencil,
  Trash2,
  ArrowLeftRight,
  BarChart3,
  MessageSquareText,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  CartesianGrid,
} from 'recharts';
import type { Account, Category, DashboardSummary, Transaction } from '../../../shared/types';
import { formatCurrency, formatNumberFa, formatToman, toPersianDigits } from '../../../shared/jalali';
import { SmartInputBar } from './SmartInputBar';

interface Props {
  summary: DashboardSummary | null;
  recentTransactions: Transaction[];
  accounts: Account[];
  categories: Category[];
  pendingSmsCount: number;
  onRefresh: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (id: number) => void;
  onNavigate: (tab: string) => void;
}

export const DashboardView: React.FC<Props> = ({
  summary,
  recentTransactions,
  accounts,
  categories,
  pendingSmsCount,
  onRefresh,
  onEditTransaction,
  onDeleteTransaction,
  onNavigate,
}) => {
  const [breakdownTab, setBreakdownTab] = useState<'business' | 'personal' | 'income'>('business');

  if (!summary) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-32 rounded-2xl bg-slate-800/50" />
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-slate-800/50" />
          ))}
        </div>
      </div>
    );
  }

  const k = summary.kpis;
  const cmp = summary.comparison_prev_month;

  const activeBreakdown =
    breakdownTab === 'business'
      ? summary.business_expense_breakdown
      : breakdownTab === 'personal'
        ? summary.personal_expense_breakdown
        : summary.income_breakdown;

  const kpiCards = [
    {
      label: 'کل درآمد ماه',
      value: formatToman(k.total_income_irt),
      sub: `کاری: ${formatToman(k.business_income_irt, true)}`,
      delta: cmp.income_change_pct,
      accent: 'text-emerald-400',
      badgeBg: 'bg-emerald-500/15 border-emerald-500/30',
      icon: TrendingUp,
    },
    {
      label: 'کل خرج کاری',
      value: formatToman(k.business_expense_irt),
      sub: 'سرور، تبلیغات، ابزار و...',
      delta: cmp.business_expense_change_pct,
      invertDelta: true,
      accent: 'text-amber-400',
      badgeBg: 'bg-amber-500/15 border-amber-500/30',
      icon: Briefcase,
    },
    {
      label: 'سود خالص کاری',
      value: formatToman(k.business_net_profit_irt),
      sub:
        k.business_income_irt > 0
          ? `حاشیه سود: ${toPersianDigits(Math.round((k.business_net_profit_irt / k.business_income_irt) * 100))}٪`
          : 'درآمد کاری − خرج کاری',
      delta: null,
      accent: k.business_net_profit_irt >= 0 ? 'text-teal-300' : 'text-rose-400',
      badgeBg: 'bg-teal-500/15 border-teal-500/30',
      icon: Sparkles,
    },
    {
      label: 'کل خرج شخصی',
      value: formatToman(k.personal_expense_irt),
      sub: 'خوراک، کافه، رفت‌وآمد، خانه...',
      delta: cmp.personal_expense_change_pct,
      invertDelta: true,
      accent: 'text-rose-400',
      badgeBg: 'bg-rose-500/15 border-rose-500/30',
      icon: User,
    },
    {
      label: 'خالص نهایی (پس‌انداز)',
      value: formatToman(k.overall_net_irt),
      sub: `نرخ پس‌انداز: ${toPersianDigits(k.saving_rate_percent)}٪`,
      delta: cmp.net_change_pct,
      accent: k.overall_net_irt >= 0 ? 'text-indigo-300' : 'text-rose-400',
      badgeBg: 'bg-indigo-500/15 border-indigo-500/30',
      icon: Wallet,
    },
  ];

  const totalAssetsIrt = summary.accounts.reduce((acc, a) => acc + a.balance_irt, 0);

  return (
    <div className="space-y-5">
      {/* Pending Bank SMS Alert Banner */}
      {pendingSmsCount > 0 && (
        <div
          onClick={() => onNavigate('sms')}
          className="rounded-2xl px-4 py-3 bg-gradient-to-l from-emerald-500/15 via-cyan-500/15 to-slate-900 border border-emerald-500/40 flex items-center justify-between gap-3 cursor-pointer hover:border-emerald-400 transition"
        >
          <div className="flex items-center gap-2.5 text-xs md:text-sm text-emerald-200">
            <MessageSquareText className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              <strong>{toPersianDigits(pendingSmsCount)} پیامک بانکی جدید</strong> از SMS Forwarder دریافت شده و منتظر نوشتن توضیح و تایید است!
            </span>
          </div>
          <span className="text-xs font-bold text-emerald-300 shrink-0">بررسی و ثبت ←</span>
        </div>
      )}

      {/* Smart Natural Language Entry */}
      <SmartInputBar accounts={accounts} categories={categories} onSaved={onRefresh} />

      {/* 5 Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3.5">
        {kpiCards.map((card, i) => {
          const Icon = card.icon;
          const hasDelta = card.delta !== null && card.delta !== undefined;
          const isPositiveGood = card.invertDelta ? (card.delta ?? 0) <= 0 : (card.delta ?? 0) >= 0;
          return (
            <div key={i} className="card-glass rounded-2xl p-4 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-xs font-medium text-slate-400">{card.label}</span>
                <div className={`w-8 h-8 rounded-xl border flex items-center justify-center ${card.badgeBg} ${card.accent}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className={`text-lg font-extrabold tabular-nums tracking-tight ${card.accent}`}>
                {card.value}
              </div>
              <div className="flex items-center justify-between gap-1 mt-2">
                <span className="text-[11px] text-slate-400 truncate">{card.sub}</span>
                {hasDelta && (
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-nums ${
                      isPositiveGood ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    {(card.delta ?? 0) > 0 ? '+' : ''}
                    {toPersianDigits(card.delta ?? 0)}٪
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Wallets / Accounts Strip + USD/Crypto Cashflow Highlight */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 card-glass rounded-2xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-bold text-white">حساب‌ها و ولت‌ها</h3>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-400">
                مجموع کل: <strong className="text-white tabular-nums">{formatToman(totalAssetsIrt)}</strong>
              </span>
              <button
                onClick={() => onNavigate('accounts')}
                className="text-xs text-emerald-400 hover:text-emerald-300 cursor-pointer"
              >
                مدیریت ←
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
            {summary.accounts.map((acc) => (
              <div
                key={acc.id}
                className="rounded-xl bg-slate-900/80 border border-slate-800 hover:border-slate-700 p-3 transition"
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-slate-200 truncate">{acc.name}</span>
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                      acc.currency === 'IRT'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-cyan-500/15 text-cyan-300'
                    }`}
                  >
                    {acc.currency === 'IRT' ? 'تومان' : acc.currency}
                  </span>
                </div>
                <div className="text-sm font-bold text-white tabular-nums">
                  {formatCurrency(acc.balance, acc.currency)}
                </div>
                {acc.currency !== 'IRT' && (
                  <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                    ≈ {formatToman(acc.balance_irt, true)}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Foreign Currency / Wallet Cashflow Card */}
        <div className="lg:col-span-4 rounded-2xl p-4 bg-gradient-to-br from-cyan-950/60 via-slate-900 to-slate-900 border border-cyan-500/30 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Coins className="w-4 h-4 text-cyan-400" />
              <h3 className="text-sm font-bold text-cyan-200">جریان دلاری و ولت ({summary.period.label})</h3>
            </div>
            <span className="text-[10px] bg-cyan-500/15 text-cyan-300 px-2 py-0.5 rounded-full">
              نرخ: {formatNumberFa(summary.default_usd_rate)} ت
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 my-2">
            <div className="rounded-xl bg-slate-950/60 p-2.5 border border-slate-800/80">
              <div className="text-[10px] text-slate-400">ورودی دلاری</div>
              <div className="text-sm font-bold text-emerald-400 tabular-nums mt-1">
                ${k.crypto_income_usd.toLocaleString('en-US')}
              </div>
            </div>
            <div className="rounded-xl bg-slate-950/60 p-2.5 border border-slate-800/80">
              <div className="text-[10px] text-slate-400">خرج دلاری</div>
              <div className="text-sm font-bold text-rose-400 tabular-nums mt-1">
                ${k.crypto_expense_usd.toLocaleString('en-US')}
              </div>
            </div>
            <div className="rounded-xl bg-slate-950/60 p-2.5 border border-slate-800/80">
              <div className="text-[10px] text-slate-400">خالص ولت</div>
              <div className={`text-sm font-bold tabular-nums mt-1 ${k.crypto_net_usd >= 0 ? 'text-cyan-300' : 'text-rose-400'}`}>
                ${k.crypto_net_usd.toLocaleString('en-US')}
              </div>
            </div>
          </div>
          <button
            onClick={() => onNavigate('ai')}
            className="w-full mt-1 py-2 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/30 text-indigo-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>دریافت تحلیل کامل این ماه از Gemini AI</span>
          </button>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Daily Income vs Business vs Personal Chart */}
        <div className="lg:col-span-7 card-glass rounded-2xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h3 className="text-sm font-bold text-white">روند روزانه درآمد و مخارج ({summary.period.label})</h3>
            <div className="flex items-center gap-3 text-[11px]">
              <span className="flex items-center gap-1 text-emerald-400">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" /> درآمد
              </span>
              <span className="flex items-center gap-1 text-amber-400">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" /> خرج کاری
              </span>
              <span className="flex items-center gap-1 text-rose-400">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-400 inline-block" /> خرج شخصی
              </span>
            </div>
          </div>

          <div className="h-64 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={summary.daily_series} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="gradInc" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gradBus" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gradPer" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#f43f5e" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  dataKey="day"
                  stroke="#64748b"
                  fontSize={11}
                  tickFormatter={(v) => toPersianDigits(v)}
                />
                <YAxis
                  stroke="#64748b"
                  fontSize={10}
                  tickFormatter={(v) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(0)}M` : v >= 1000 ? `${(v / 1000).toFixed(0)}K` : String(v))}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '12px',
                    direction: 'rtl',
                    fontSize: '12px',
                  }}
                  labelFormatter={(day) => `روز ${toPersianDigits(day)} ${summary.period.month_name}`}
                  formatter={(value: number, name: string) => {
                    const labels: Record<string, string> = {
                      income_irt: 'درآمد',
                      business_expense_irt: 'خرج کاری',
                      personal_expense_irt: 'خرج شخصی',
                    };
                    return [formatToman(value), labels[name] || name];
                  }}
                />
                <Area type="monotone" dataKey="income_irt" stroke="#10b981" strokeWidth={2.5} fill="url(#gradInc)" isAnimationActive={false} />
                <Area type="monotone" dataKey="business_expense_irt" stroke="#f59e0b" strokeWidth={2.5} fill="url(#gradBus)" isAnimationActive={false} />
                <Area type="monotone" dataKey="personal_expense_irt" stroke="#f43f5e" strokeWidth={2.5} fill="url(#gradPer)" isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Category Breakdown Donut + List */}
        <div className="lg:col-span-5 card-glass rounded-2xl p-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-bold text-white">تفکیک دسته‌بندی‌ها</h3>
            <div className="flex bg-slate-900 rounded-xl p-0.5 border border-slate-800 text-[11px]">
              <button
                onClick={() => setBreakdownTab('business')}
                className={`px-2.5 py-1 rounded-lg cursor-pointer transition ${
                  breakdownTab === 'business' ? 'bg-amber-500/20 text-amber-300 font-bold' : 'text-slate-400'
                }`}
              >
                خرج کاری
              </button>
              <button
                onClick={() => setBreakdownTab('personal')}
                className={`px-2.5 py-1 rounded-lg cursor-pointer transition ${
                  breakdownTab === 'personal' ? 'bg-rose-500/20 text-rose-300 font-bold' : 'text-slate-400'
                }`}
              >
                خرج شخصی
              </button>
              <button
                onClick={() => setBreakdownTab('income')}
                className={`px-2.5 py-1 rounded-lg cursor-pointer transition ${
                  breakdownTab === 'income' ? 'bg-emerald-500/20 text-emerald-300 font-bold' : 'text-slate-400'
                }`}
              >
                درآمدها
              </button>
            </div>
          </div>

          {activeBreakdown.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-slate-500 text-xs py-12">
              هنوز تراکنشی در این بخش ثبت نشده است.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center flex-1">
              <div className="h-48" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={activeBreakdown}
                      dataKey="total_irt"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={75}
                      paddingAngle={3}
                      isAnimationActive={false}
                    >
                      {activeBreakdown.map((entry, index) => (
                        <Cell key={index} fill={entry.color} stroke="transparent" />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        borderColor: '#334155',
                        borderRadius: '10px',
                        direction: 'rtl',
                        fontSize: '12px',
                      }}
                      formatter={(val: number) => [formatToman(val), 'مبلغ']}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2 max-h-52 overflow-y-auto pl-1">
                {activeBreakdown.map((item, idx) => (
                  <div key={idx} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 text-slate-200 truncate">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.name}
                      </span>
                      <span className="text-slate-400 tabular-nums shrink-0 mr-1">
                        {toPersianDigits(item.percentage)}٪
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${item.percentage}%`, backgroundColor: item.color }}
                      />
                    </div>
                    <div className="text-[11px] text-slate-400 tabular-nums">
                      {formatToman(item.total_irt)}
                      {item.total_usd_native > 0 && (
                        <span className="text-cyan-400 mr-1.5">(${item.total_usd_native})</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Row: Recent Transactions + Upcoming Recurring / Debts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Recent Transactions */}
        <div className="lg:col-span-8 card-glass rounded-2xl p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-white">آخرین تراکنش‌های {summary.period.label}</h3>
            <button
              onClick={() => onNavigate('transactions')}
              className="text-xs text-emerald-400 hover:text-emerald-300 cursor-pointer"
            >
              مشاهده همه ({toPersianDigits(k.transaction_count)}) ←
            </button>
          </div>

          {recentTransactions.filter((tx) => tx.kind !== 'transfer').length === 0 ? (
            <div className="text-center py-10 text-slate-500 text-sm">
              هنوز تراکنشی برای این ماه ثبت نشده — از کادر هوشمند بالا اولین مورد رو بنویس! ✨
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {recentTransactions
                .filter((tx) => tx.kind !== 'transfer')
                .slice(0, 8)
                .map((tx) => (
                <div
                  key={tx.id}
                  className="py-2.5 flex items-center justify-between gap-3 hover:bg-slate-800/30 rounded-xl px-2 transition group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        tx.kind === 'income'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : tx.kind === 'transfer'
                            ? 'bg-cyan-500/15 text-cyan-400'
                            : tx.scope === 'business'
                              ? 'bg-amber-500/15 text-amber-400'
                              : 'bg-rose-500/15 text-rose-400'
                      }`}
                    >
                      {tx.kind === 'income' ? (
                        <ArrowDownRight className="w-4 h-4" />
                      ) : tx.kind === 'transfer' ? (
                        <ArrowLeftRight className="w-4 h-4" />
                      ) : (
                        <ArrowUpLeft className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-sm font-semibold text-white truncate">{tx.title}</span>
                        {tx.kind !== 'transfer' && (
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded-md ${
                              tx.scope === 'business'
                                ? 'bg-amber-500/15 text-amber-300'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {tx.scope === 'business' ? 'کاری' : 'شخصی'}
                          </span>
                        )}
                        {tx.source === 'telegram' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-sky-500/15 text-sky-300">
                            تلگرام
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 flex items-center gap-2 mt-0.5">
                        <span>{tx.category_name || (tx.kind === 'transfer' ? `← ${tx.to_account_name}` : 'بدون دسته')}</span>
                        <span>•</span>
                        <span>{tx.account_name}</span>
                        <span>•</span>
                        <span className="tabular-nums">{toPersianDigits(tx.jalali_date)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-left">
                      <div
                        className={`text-sm font-bold tabular-nums ${
                          tx.kind === 'income'
                            ? 'text-emerald-400'
                            : tx.kind === 'transfer'
                              ? 'text-cyan-300'
                              : 'text-rose-400'
                        }`}
                      >
                        {tx.kind === 'income' ? '+' : tx.kind === 'expense' ? '−' : ''}
                        {formatCurrency(tx.amount, tx.currency)}
                      </div>
                      {tx.currency !== 'IRT' && (
                        <div className="text-[10px] text-slate-400 tabular-nums">
                          {formatToman(tx.amount_irt)}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition">
                      <button
                        onClick={() => onEditTransaction(tx)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 cursor-pointer"
                        title="ویرایش"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onDeleteTransaction(tx.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                        title="حذف"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Comparison & Debts Quick Box */}
        <div className="lg:col-span-4 space-y-4">
          <div className="card-glass rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <BarChart3 className="w-4 h-4 text-indigo-400" />
                <h3 className="text-sm font-bold text-white">مقایسه با {cmp.prev_label}</h3>
              </div>
              <button
                onClick={() => onNavigate('ai')}
                className="text-xs text-indigo-400 hover:text-indigo-300 cursor-pointer"
              >
                تحلیل عمیق ←
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900/75 border border-slate-800">
                <span className="text-slate-400">درآمد ماه قبل</span>
                <span className="font-bold text-emerald-300 tabular-nums">{formatToman(cmp.prev_total_income_irt)}</span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900/75 border border-slate-800">
                <span className="text-slate-400">خرج کاری ماه قبل</span>
                <span className="font-bold text-amber-300 tabular-nums">{formatToman(cmp.prev_business_expense_irt)}</span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900/75 border border-slate-800">
                <span className="text-slate-400">خرج شخصی ماه قبل</span>
                <span className="font-bold text-rose-300 tabular-nums">{formatToman(cmp.prev_personal_expense_irt)}</span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900/75 border border-slate-800">
                <span className="text-slate-400">خالص ماه قبل</span>
                <span className="font-bold text-white tabular-nums">{formatToman(cmp.prev_overall_net_irt)}</span>
              </div>
            </div>
          </div>

          <div className="card-glass rounded-2xl p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-white">بدهی و طلب‌های باز</h3>
              <button
                onClick={() => onNavigate('debts')}
                className="text-xs text-indigo-400 hover:text-indigo-300 cursor-pointer"
              >
                مدیریت ←
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 p-3">
                <div className="text-[11px] text-emerald-300">طلب از دیگران</div>
                <div className="text-sm font-extrabold text-white tabular-nums mt-1">
                  {formatToman(summary.debts_summary.total_receivable_irt, true)}
                </div>
              </div>
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/20 p-3">
                <div className="text-[11px] text-rose-300">بدهی به دیگران</div>
                <div className="text-sm font-extrabold text-white tabular-nums mt-1">
                  {formatToman(summary.debts_summary.total_payable_irt, true)}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
