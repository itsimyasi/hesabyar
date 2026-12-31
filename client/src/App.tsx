import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  ReceiptText,
  Wallet,
  Sparkles,
  HandCoins,
  Settings,
  Plus,
  ChevronRight,
  ChevronLeft,
  Bot,
  Menu,
  X,
  MessageSquareText,
  LogOut,
  Loader2,
  RefreshCw,
  Sun,
  Moon,
  ArrowLeftRight,
} from 'lucide-react';
import type {
  Account,
  AIReport,
  AppSettingsView,
  Category,
  DashboardSummary,
  Debt,
  SmsInboxItem,
  Transaction,
  TransactionKind,
} from '../../shared/types';
import {
  formatNumberFa,
  getTodayJalali,
  nextJalaliMonth,
  PERSIAN_MONTHS,
  prevJalaliMonth,
  toPersianDigits,
} from '../../shared/jalali';
import { api } from './api';
import { DashboardView } from './components/DashboardView';
import { TransactionsView } from './components/TransactionsView';
import { SelfTransfersView } from './components/SelfTransfersView';
import { AccountsView } from './components/AccountsView';
import { AIAnalystView } from './components/AIAnalystView';
import { DebtsView } from './components/DebtsView';
import { SmsInboxView } from './components/SmsInboxView';
import { SettingsView } from './components/SettingsView';
import { TransactionModal } from './components/TransactionModal';

type TabKey = 'dashboard' | 'transactions' | 'transfers' | 'sms' | 'accounts' | 'ai' | 'debts' | 'settings';

const NAV_ITEMS: Array<{ key: TabKey; label: string; icon: React.FC<{ className?: string }> }> = [
  { key: 'dashboard', label: 'داشبورد کلی', icon: LayoutDashboard },
  { key: 'transactions', label: 'تراکنش‌ها', icon: ReceiptText },
  { key: 'transfers', label: 'واریز به خود', icon: ArrowLeftRight },
  { key: 'sms', label: 'پیامک‌های بانکی', icon: MessageSquareText },
  { key: 'accounts', label: 'حساب‌ها و ولت‌ها', icon: Wallet },
  { key: 'ai', label: 'تحلیل جمنای AI', icon: Sparkles },
  { key: 'debts', label: 'بدهی و طلب', icon: HandCoins },
  { key: 'settings', label: 'تنظیمات و تلگرام', icon: Settings },
];

export default function App() {
  const todayJ = getTodayJalali();
  const [authChecked, setAuthChecked] = useState(false);
  const [authEnabled, setAuthEnabled] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [tab, setTab] = useState<TabKey>(() => {
    const q = new URLSearchParams(window.location.search).get('tab') as TabKey | null;
    const valid: TabKey[] = ['dashboard', 'transactions', 'transfers', 'sms', 'accounts', 'ai', 'debts', 'settings'];
    return q && valid.includes(q) ? q : 'dashboard';
  });
  const [year, setYear] = useState<number>(todayJ.jy);
  const [month, setMonth] = useState<number>(todayJ.jm);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window === 'undefined') return 'dark';
    const q = new URLSearchParams(window.location.search).get('theme');
    if (q === 'light' || q === 'dark') return q;
    return localStorage.getItem('hesabyar_theme') === 'light' ? 'light' : 'dark';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'light') {
      root.classList.remove('dark');
      root.classList.add('light');
    } else {
      root.classList.remove('light');
      root.classList.add('dark');
    }
    localStorage.setItem('hesabyar_theme', theme);
  }, [theme]);

  function toggleTheme() {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [debts, setDebts] = useState<Debt[]>([]);
  const [smsItems, setSmsItems] = useState<SmsInboxItem[]>([]);
  const [reports, setReports] = useState<AIReport[]>([]);
  const [settings, setSettings] = useState<AppSettingsView | null>(null);

  // Transaction Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [modalKind, setModalKind] = useState<TransactionKind>('expense');
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  // Quick USD Rate inline edit
  const [editingRate, setEditingRate] = useState(false);
  const [rateDraft, setRateDraft] = useState('');
  const [refreshingRates, setRefreshingRates] = useState(false);

  async function handleRefreshRates() {
    setRefreshingRates(true);
    try {
      await api.refreshRates();
      await loadAll();
    } finally {
      setRefreshingRates(false);
    }
  }

  const loadAll = useCallback(async () => {
    const [sum, txs, accs, cats, dbs, sms, reps, sets] = await Promise.all([
      api.getDashboard(year, month),
      api.getTransactions({ year, month, limit: 1000 }),
      api.getAccounts(),
      api.getCategories(),
      api.getDebts(),
      api.getSmsInbox(),
      api.getAIReports(),
      api.getSettings(),
    ]);
    setSummary(sum);
    setTransactions(txs);
    setAccounts(accs);
    setCategories(cats);
    setDebts(dbs);
    setSmsItems(sms);
    setReports(reps);
    setSettings(sets);
  }, [year, month]);

  const pendingSmsCount = smsItems.filter((i) => i.status === 'pending').length;

  useEffect(() => {
    api
      .getAuthStatus()
      .then((st) => {
        setAuthEnabled(st.enabled);
        setAuthenticated(st.authenticated);
      })
      .catch(() => {
        setAuthenticated(true);
      })
      .finally(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    if (authChecked && authenticated) {
      void loadAll();
    }
  }, [authChecked, authenticated, loadAll]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoggingIn(true);
    setLoginError(null);
    try {
      await api.login(loginPassword);
      setLoginPassword('');
      setAuthenticated(true);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'رمز عبور اشتباه است');
    } finally {
      setLoggingIn(false);
    }
  }

  async function handleLogout() {
    await api.logout();
    setAuthenticated(false);
  }

  function handlePrevMonth() {
    const p = prevJalaliMonth(year, month);
    setYear(p.jy);
    setMonth(p.jm);
  }

  function handleNextMonth() {
    const n = nextJalaliMonth(year, month);
    setYear(n.jy);
    setMonth(n.jm);
  }

  async function handleDeleteTx(id: number) {
    if (!confirm('این تراکنش حذف شود؟')) return;
    await api.deleteTransaction(id);
    void loadAll();
  }

  async function handleQuickSaveRate(e: React.FormEvent) {
    e.preventDefault();
    const num = Number(rateDraft);
    if (num > 0) {
      await api.updateSettings({ default_usd_rate: num });
      void loadAll();
    }
    setEditingRate(false);
  }

  const periodLabel = `${PERSIAN_MONTHS[month - 1]} ${toPersianDigits(year)}`;

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#090d16] flex items-center justify-center text-slate-400">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  if (authEnabled && !authenticated) {
    return (
      <div className="min-h-screen bg-[#090d16] flex items-center justify-center p-4">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm card-glass rounded-3xl p-6 space-y-5 border border-slate-700/80"
        >
          <div className="text-center space-y-2">
            <img
              src="/logo.png"
              alt="حساب‌یار هوشمند"
              className="w-16 h-16 mx-auto rounded-2xl shadow-xl border border-slate-700/70 object-cover"
            />
            <h1 className="text-lg font-extrabold text-white">ورود به حساب‌یار هوشمند</h1>
            <p className="text-xs text-slate-400">
              برای محافظت از اطلاعات مالیت، رمز عبور را وارد کن
            </p>
          </div>

          <div className="space-y-3">
            <input
              type="password"
              autoFocus
              required
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              placeholder="رمز عبور..."
              dir="ltr"
              className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl px-4 py-3 text-sm text-white text-center outline-none"
            />
            {loginError && (
              <div className="text-xs text-rose-300 bg-rose-500/15 border border-rose-500/30 rounded-xl px-3 py-2 text-center">
                {loginError}
              </div>
            )}
            <button
              type="submit"
              disabled={loggingIn}
              className="w-full py-3 rounded-xl bg-gradient-to-l from-emerald-500 to-indigo-500 hover:from-emerald-400 hover:to-indigo-400 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              {loggingIn && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>ورود</span>
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-[#090d16] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-l border-slate-800/80 bg-[#0c1220] p-4 sticky top-0 h-screen">
        <div className="flex items-center gap-3 px-2 py-2 mb-6">
          <img
            src="/logo.png"
            alt="حساب‌یار هوشمند"
            className="w-10 h-10 rounded-2xl shadow-lg shadow-emerald-950/60 border border-slate-700/60 object-cover shrink-0"
          />
          <div>
            <div className="font-extrabold text-white text-base leading-tight">حساب‌یار هوشمند</div>
            <div className="text-[11px] text-slate-400">مدیریت مالی شخصی، کاری و ارزی</div>
          </div>
        </div>

        <nav className="space-y-1 flex-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                onClick={() => setTab(item.key)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition cursor-pointer ${
                  active
                    ? 'bg-gradient-to-l from-emerald-500/20 to-indigo-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/50 border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="flex-1 text-right">{item.label}</span>
                {item.key === 'sms' && pendingSmsCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-emerald-500 text-slate-950 text-[10px] font-black tabular-nums">
                    {toPersianDigits(pendingSmsCount)}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Status Footer */}
        <div className="pt-4 border-t border-slate-800/80 space-y-2 text-xs">
          <div className="flex items-center justify-between px-2 py-1.5 rounded-xl bg-slate-900/80 border border-slate-800">
            <span className="flex items-center gap-1.5 text-slate-400">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              Gemini AI
            </span>
            <span className={settings?.gemini_configured ? 'text-emerald-400 font-bold' : 'text-amber-400'}>
              {settings?.gemini_configured ? 'فعال' : 'نیاز به کلید'}
            </span>
          </div>
          <div className="flex items-center justify-between px-2 py-1.5 rounded-xl bg-slate-900/80 border border-slate-800">
            <span className="flex items-center gap-1.5 text-slate-400">
              <Bot className="w-3.5 h-3.5 text-sky-400" />
              ربات تلگرام
            </span>
            <span className={settings?.telegram_bot_status.running ? 'text-emerald-400 font-bold' : 'text-slate-500'}>
              {settings?.telegram_bot_status.running ? 'آنلاین' : 'آفلاین'}
            </span>
          </div>
          {authEnabled && (
            <button
              onClick={() => void handleLogout()}
              className="w-full flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-300 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>خروج از حساب</span>
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-black/70 backdrop-blur-sm flex">
          <div className="w-64 bg-[#0c1220] border-l border-slate-800 p-4 flex flex-col">
            <div className="flex items-center justify-between mb-6">
              <span className="font-extrabold text-white">حساب‌یار هوشمند</span>
              <button onClick={() => setMobileMenuOpen(false)} className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="space-y-1 flex-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = tab === item.key;
                return (
                  <button
                    key={item.key}
                    onClick={() => {
                      setTab(item.key);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold ${
                      active ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 bg-[#090d16]/85 backdrop-blur-md border-b border-slate-800/80 px-4 md:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-slate-800 text-slate-200"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Shamsi Month Selector */}
            <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-xl p-1">
              <button
                onClick={handlePrevMonth}
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
                title="ماه قبل"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  setYear(todayJ.jy);
                  setMonth(todayJ.jm);
                }}
                className="px-3 py-1 text-xs md:text-sm font-bold text-white min-w-[115px] text-center cursor-pointer hover:text-emerald-300 transition"
                title="بازگشت به ماه جاری"
              >
                {periodLabel}
              </button>
              <button
                onClick={handleNextMonth}
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
                title="ماه بعد"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Inline USD Rate Pill */}
            {editingRate ? (
              <form onSubmit={handleQuickSaveRate} className="flex items-center gap-1 bg-slate-900 border border-cyan-500/50 rounded-xl px-2 py-1">
                <span className="text-[11px] text-cyan-300">دلار:</span>
                <input
                  type="number"
                  autoFocus
                  value={rateDraft}
                  onChange={(e) => setRateDraft(e.target.value)}
                  className="w-20 bg-transparent text-xs text-white tabular-nums outline-none"
                />
                <button type="submit" className="text-[11px] px-2 py-0.5 rounded bg-cyan-500 text-slate-950 font-bold cursor-pointer">
                  ثبت
                </button>
              </form>
            ) : (
              <div className="hidden sm:inline-flex items-center bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
                <button
                  onClick={() => {
                    setRateDraft(String(settings?.default_usd_rate || 85000));
                    setEditingRate(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 hover:bg-slate-800 text-xs text-cyan-300 cursor-pointer"
                  title={
                    settings
                      ? `USDT/USD: ${formatNumberFa(settings.currency_rates.USDT)} ت | TON: ${formatNumberFa(settings.currency_rates.TON)} ت | TRX: ${formatNumberFa(settings.currency_rates.TRX)} ت${settings.rates_source ? ` (${settings.rates_source})` : ''} — کلیک برای ویرایش دستی`
                      : 'کلیک برای ویرایش نرخ'
                  }
                >
                  <span>دلار/تتر:</span>
                  <strong className="tabular-nums text-white">
                    {formatNumberFa(settings?.default_usd_rate || 85000)} ت
                  </strong>
                </button>
                <button
                  type="button"
                  onClick={() => void handleRefreshRates()}
                  disabled={refreshingRates}
                  className="px-2 py-2 border-r border-slate-800 hover:bg-slate-800 text-cyan-400 hover:text-emerald-300 cursor-pointer"
                  title="به‌روزرسانی لحظه‌ای نرخ دلار، تتر، تون و ترون"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshingRates ? 'animate-spin' : ''}`} />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-amber-400 hover:text-amber-300 transition cursor-pointer"
              title={theme === 'dark' ? 'تغییر به تم روشن ملایم' : 'تغییر به تم تاریک'}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4 text-indigo-400" />}
            </button>

            <button
              onClick={() => {
                setEditingTx(null);
                setModalKind('expense');
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs md:text-sm shadow-lg shadow-emerald-950/50 transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>ثبت تراکنش</span>
            </button>
          </div>
        </header>

        {/* Active View */}
        <main className="flex-1 p-4 md:p-6 max-w-[1440px] w-full mx-auto">
          {tab === 'dashboard' && (
            <DashboardView
              summary={summary}
              recentTransactions={transactions}
              accounts={accounts}
              categories={categories}
              pendingSmsCount={pendingSmsCount}
              onRefresh={() => void loadAll()}
              onEditTransaction={(tx) => {
                setEditingTx(tx);
                setModalOpen(true);
              }}
              onDeleteTransaction={(id) => void handleDeleteTx(id)}
              onNavigate={(t) => setTab(t as TabKey)}
            />
          )}

          {tab === 'sms' && (
            <SmsInboxView
              items={smsItems}
              accounts={accounts}
              categories={categories}
              settings={settings}
              onRefresh={() => void loadAll()}
            />
          )}

          {tab === 'transactions' && (
            <TransactionsView
              transactions={transactions}
              accounts={accounts}
              categories={categories}
              year={year}
              month={month}
              onAdd={() => {
                setEditingTx(null);
                setModalKind('expense');
                setModalOpen(true);
              }}
              onEdit={(tx) => {
                setEditingTx(tx);
                setModalOpen(true);
              }}
              onDelete={(id) => void handleDeleteTx(id)}
            />
          )}

          {tab === 'transfers' && (
            <SelfTransfersView
              transactions={transactions}
              accounts={accounts}
              onAddTransfer={() => {
                setEditingTx(null);
                setModalKind('transfer');
                setModalOpen(true);
              }}
              onEdit={(tx) => {
                setEditingTx(tx);
                setModalOpen(true);
              }}
              onDelete={(id) => void handleDeleteTx(id)}
            />
          )}

          {tab === 'accounts' && (
            <AccountsView
              accounts={accounts}
              onRefresh={() => void loadAll()}
              onOpenTransfer={() => {
                setEditingTx(null);
                setModalKind('transfer');
                setModalOpen(true);
              }}
            />
          )}

          {tab === 'ai' && (
            <AIAnalystView
              year={year}
              month={month}
              reports={reports}
              settings={settings}
              onRefreshReports={() => void loadAll()}
              onOpenSettings={() => setTab('settings')}
            />
          )}

          {tab === 'debts' && (
            <DebtsView
              debts={debts}
              accounts={accounts}
              onRefresh={() => void loadAll()}
            />
          )}

          {tab === 'settings' && (
            <SettingsView
              settings={settings}
              categories={categories}
              onRefresh={() => void loadAll()}
            />
          )}
        </main>
      </div>

      {/* Add / Edit Transaction Modal */}
      <TransactionModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingTx(null);
        }}
        onSaved={() => void loadAll()}
        accounts={accounts}
        categories={categories}
        currencyRates={
          settings?.currency_rates || { IRT: 1, USD: 85000, USDT: 85000, TON: 420000, TRX: 22000 }
        }
        editing={editingTx}
        initialKind={modalKind}
      />
    </div>
  );
}
