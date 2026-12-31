import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  Bot,
  Save,
  Play,
  Square,
  Download,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Tag,
  RefreshCw,
  ArrowUpCircle,
} from 'lucide-react';
import type { AppSettingsView, Category } from '../../../shared/types';
import { api } from '../api';

interface Props {
  settings: AppSettingsView | null;
  categories: Category[];
  onRefresh: () => void;
}

export const SettingsView: React.FC<Props> = ({ settings, categories, onRefresh }) => {
  const [geminiKey, setGeminiKey] = useState('');
  const [geminiModel, setGeminiModel] = useState('gemini-helium');
  const [models, setModels] = useState<Array<{ id: string; label: string }>>([]);
  const [telegramToken, setTelegramToken] = useState('');
  const [allowedUsers, setAllowedUsers] = useState('');
  const [remindersEnabled, setRemindersEnabled] = useState(true);
  const [usdRate, setUsdRate] = useState('85000');
  const [tonRate, setTonRate] = useState('215000');
  const [trxRate, setTrxRate] = useState('87000');
  const [autoRatesEnabled, setAutoRatesEnabled] = useState(true);
  const [refreshingRates, setRefreshingRates] = useState(false);
  const [ratesMsg, setRatesMsg] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [testingAI, setTestingAI] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [botBusy, setBotBusy] = useState(false);
  const [botMsg, setBotMsg] = useState<string | null>(null);

  // New Category state
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<'income' | 'expense'>('expense');
  const [catScope, setCatScope] = useState<'business' | 'personal'>('business');
  const [catColor, setCatColor] = useState('#f59e0b');
  const [newPassword, setNewPassword] = useState('');
  const [passMsg, setPassMsg] = useState<string | null>(null);

  // GitHub Auto-Updater state
  const [updateInfo, setUpdateInfo] = useState<{
    repo: string;
    current_version: string;
    current_commit: string;
    latest_commit: string;
    latest_message: string;
    update_available: boolean;
    error?: string;
  } | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);

  useEffect(() => {
    api.getAIModels().then(setModels).catch(() => {});
  }, []);

  useEffect(() => {
    if (!settings) return;
    setGeminiModel(settings.gemini_model);
    setAllowedUsers(settings.telegram_allowed_users);
    setRemindersEnabled(settings.telegram_reminders_enabled);
    setUsdRate(String(settings.default_usd_rate));
    setTonRate(String(settings.currency_rates.TON));
    setTrxRate(String(settings.currency_rates.TRX));
    setAutoRatesEnabled(settings.auto_rates_enabled);
  }, [settings]);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaveMsg(null);
    try {
      const payload: Record<string, unknown> = {
        gemini_model: geminiModel,
        telegram_allowed_users: allowedUsers,
        telegram_reminders_enabled: remindersEnabled,
        default_usd_rate: Number(usdRate) || 85000,
        rate_TON: Number(tonRate) || 215000,
        rate_TRX: Number(trxRate) || 87000,
        auto_rates_enabled: autoRatesEnabled,
      };
      if (geminiKey.trim()) payload.gemini_api_key = geminiKey.trim();
      if (telegramToken.trim()) {
        payload.telegram_bot_token = telegramToken.trim();
        payload.restart_telegram = true;
      }
      await api.updateSettings(payload);
      setGeminiKey('');
      setTelegramToken('');
      setSaveMsg('✅ تنظیمات با موفقیت ذخیره شد.');
      onRefresh();
    } finally {
      setSaving(false);
    }
  }

  async function handleTestAI() {
    setTestingAI(true);
    setAiTestResult(null);
    try {
      const res = await api.aiTest(geminiKey.trim() || undefined, geminiModel);
      if (res.ok && geminiKey.trim()) {
        await api.updateSettings({
          gemini_api_key: geminiKey.trim(),
          gemini_model: geminiModel,
        });
        setGeminiKey('');
        onRefresh();
      }
      setAiTestResult({
        ok: res.ok,
        msg: res.ok ? `✅ اتصال برقرار و کلید ذخیره شد (${res.model}): ${res.reply}` : `❌ ${res.error}`,
      });
    } finally {
      setTestingAI(false);
    }
  }

  async function handleStartBot() {
    setBotBusy(true);
    setBotMsg(null);
    try {
      if (telegramToken.trim()) {
        await api.updateSettings({ telegram_bot_token: telegramToken.trim() });
        setTelegramToken('');
      }
      const res = await api.startTelegram();
      setBotMsg(res.ok ? `✅ ربات @${res.username} روشن شد!` : `❌ ${res.error}`);
      onRefresh();
    } finally {
      setBotBusy(false);
    }
  }

  async function handleRefreshRates() {
    setRefreshingRates(true);
    setRatesMsg(null);
    try {
      const res = await api.refreshRates();
      setRatesMsg(
        res.ok
          ? `✅ نرخ‌ها از ${res.source} به‌روز شدند!`
          : `❌ ${res.error || 'خطا در دریافت نرخ'}`,
      );
      onRefresh();
    } catch (err) {
      setRatesMsg(`❌ ${err instanceof Error ? err.message : 'خطا در دریافت نرخ'}`);
    } finally {
      setRefreshingRates(false);
    }
  }

  async function handleStopBot() {
    setBotBusy(true);
    setBotMsg(null);
    try {
      await api.stopTelegram();
      setBotMsg('ربات متوقف شد.');
      onRefresh();
    } finally {
      setBotBusy(false);
    }
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!catName.trim()) return;
    await api.createCategory({
      name: catName.trim(),
      type: catType,
      scope: catScope,
      color: catColor,
    });
    setCatName('');
    onRefresh();
  }

  async function handleSavePassword(e: React.FormEvent) {
    e.preventDefault();
    await api.setPassword(newPassword);
    setPassMsg(newPassword.trim() ? '✅ رمز عبور ورود با موفقیت تغییر کرد.' : '🔓 قفل رمز عبور غیرفعال شد.');
    setNewPassword('');
  }

  async function handleCheckUpdate() {
    setCheckingUpdate(true);
    setUpdateMsg(null);
    try {
      const info = await api.checkUpdate();
      setUpdateInfo(info);
      if (!info.ok && info.error) setUpdateMsg(`❌ ${info.error}`);
    } catch (err) {
      setUpdateMsg(`❌ ${err instanceof Error ? err.message : 'خطا در بررسی آپدیت'}`);
    } finally {
      setCheckingUpdate(false);
    }
  }

  async function handleApplyUpdate() {
    if (!confirm('آخرین نسخه از گیت‌هاب دانلود، بیلد و سرویس خودکار ری‌استارت شود؟ (دیتابیس و تنظیمات شما دست‌نخورده می‌مانند)')) {
      return;
    }
    setApplyingUpdate(true);
    setUpdateMsg('⏳ در حال دانلود و بیلد نسخه جدید از گیت‌هاب... لطفاً صفحه را نبندید (۳۰ تا ۶۰ ثانیه)');
    try {
      const res = await api.applyUpdate();
      if (!res.ok) {
        setUpdateMsg(`❌ ${res.error || 'خطا در نصب آپدیت'}`);
        setApplyingUpdate(false);
        return;
      }
      setUpdateMsg(`✅ آپدیت به نسخه ${res.updated_to} نصب شد! در حال ری‌استارت و بارگذاری مجدد...`);
      // Poll /api/health until server comes back up, then reload
      const poll = setInterval(async () => {
        try {
          const r = await fetch('/api/health');
          if (r.ok) {
            clearInterval(poll);
            window.location.reload();
          }
        } catch {
          // still restarting
        }
      }, 2000);
    } catch (err) {
      setUpdateMsg(`❌ ${err instanceof Error ? err.message : 'خطا در اجرای آپدیت'}`);
      setApplyingUpdate(false);
    }
  }

  async function handleDeleteCategory(id: number) {
    if (!confirm('این دسته‌بندی حذف شود؟')) return;
    await api.deleteCategory(id);
    onRefresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-extrabold text-white">تنظیمات سیستم، Gemini AI، ربات تلگرام و دسته‌بندی‌ها</h2>
        <p className="text-xs text-slate-400">
          همه کلیدها به‌صورت محلی در دیتابیس SQLite سیستم خودت ذخیره می‌شوند و هیچ دیتایی به سرور ثالث نمی‌رود.
        </p>
      </div>

      <form onSubmit={handleSaveSettings} className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Gemini API Box */}
        <div className="card-glass rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-indigo-400" />
              <h3 className="font-bold text-white text-sm">اتصال به Gemini API</h3>
            </div>
            <span
              className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold ${
                settings?.gemini_configured
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-amber-500/15 text-amber-300'
              }`}
            >
              {settings?.gemini_configured ? `متصل (${settings.gemini_api_key_masked})` : 'تنظیم نشده'}
            </span>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">
              Gemini API Key (برای تغییر یا ثبت اولیه وارد کنید)
            </label>
            <input
              type="password"
              value={geminiKey}
              onChange={(e) => setGeminiKey(e.target.value)}
              placeholder={settings?.gemini_configured ? 'ثبت شده — برای تغییر کلید جدید وارد کنید' : 'AIzaSy...'}
              className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-400"
              dir="ltr"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">مدل هوش مصنوعی جمنای</label>
            <select
              value={geminiModel}
              onChange={(e) => setGeminiModel(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white outline-none"
            >
              {(models.length > 0
                ? models
                : [{ id: 'gemini-helium', label: 'Gemini Helium (پیشنهادی)' }]
              ).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleTestAI}
              disabled={testingAI}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 text-xs font-bold cursor-pointer"
            >
              {testingAI ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              تست اتصال جمنای
            </button>
          </div>

          {aiTestResult && (
            <div
              className={`text-xs rounded-xl px-3 py-2 flex items-center gap-2 ${
                aiTestResult.ok
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-rose-500/15 text-rose-300'
              }`}
            >
              {aiTestResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
              <span>{aiTestResult.msg}</span>
            </div>
          )}
        </div>

        {/* Telegram Bot Box */}
        <div className="card-glass rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bot className="w-5 h-5 text-sky-400" />
              <h3 className="font-bold text-white text-sm">ربات تلگرام ثبت سریع</h3>
            </div>
            <span
              className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold ${
                settings?.telegram_bot_status.running
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              {settings?.telegram_bot_status.running
                ? `آنلاین (@${settings.telegram_bot_status.username})`
                : 'آفلاین'}
            </span>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">
              توکن ربات تلگرام (از @BotFather بگیرید)
            </label>
            <input
              type="password"
              value={telegramToken}
              onChange={(e) => setTelegramToken(e.target.value)}
              placeholder={
                settings?.telegram_configured
                  ? `ثبت شده (${settings.telegram_bot_token_masked})`
                  : '123456789:AAH...'
              }
              className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-sky-400"
              dir="ltr"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">
              آیدی عددی تلگرام مجاز (امنیت — برای پیدا کردن آیدی، به ربات /myid بفرست)
            </label>
            <input
              type="text"
              value={allowedUsers}
              onChange={(e) => setAllowedUsers(e.target.value)}
              placeholder="مثلاً: 123456789 (خالی = آزاد)"
              className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white outline-none"
              dir="ltr"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={botBusy}
              onClick={handleStartBot}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-xs font-bold cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {settings?.telegram_bot_status.running ? 'راه‌اندازی مجدد ربات' : 'روشن کردن ربات'}
            </button>
            {settings?.telegram_bot_status.running && (
              <button
                type="button"
                disabled={botBusy}
                onClick={handleStopBot}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-bold cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                توقف ربات
              </button>
            )}
          </div>

          {(botMsg || settings?.telegram_bot_status.last_error) && (
            <div className="text-xs text-sky-200 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2">
              {botMsg || settings?.telegram_bot_status.last_error}
            </div>
          )}
        </div>

        {/* Exchange Rates & Backup */}
        <div className="lg:col-span-2 card-glass rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-white">نرخ لحظه‌ای دلار، تتر (USDT)، تون (TON) و ترون (TRX)</h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {settings?.rates_source
                  ? `منبع آخرین آپدیت: ${settings.rates_source}`
                  : 'به‌روزرسانی خودکار از Nobitex / Wallex / CoinGecko'}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoRatesEnabled}
                  onChange={(e) => setAutoRatesEnabled(e.target.checked)}
                  className="accent-cyan-400 w-4 h-4"
                />
                آپدیت خودکار هر ۱۵ دقیقه
              </label>
              <button
                type="button"
                onClick={() => void handleRefreshRates()}
                disabled={refreshingRates}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs font-bold cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingRates ? 'animate-spin' : ''}`} />
                آپدیت لحظه‌ای الان
              </button>
            </div>
          </div>

          {ratesMsg && (
            <div className="text-xs text-cyan-200 bg-cyan-500/10 border border-cyan-500/25 rounded-xl px-3 py-2">
              {ratesMsg}
            </div>
          )}

          <div className="flex flex-col md:flex-row items-start md:items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1 w-full">
            <div>
              <label className="block text-xs text-slate-400 mb-1">نرخ دلار / تتر (تومان)</label>
              <input
                type="number"
                value={usdRate}
                onChange={(e) => setUsdRate(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white tabular-nums outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">نرخ TON (تومان)</label>
              <input
                type="number"
                value={tonRate}
                onChange={(e) => setTonRate(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white tabular-nums outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">نرخ TRX (تومان)</label>
              <input
                type="number"
                value={trxRate}
                onChange={(e) => setTrxRate(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white tabular-nums outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/api/backup/sqlite"
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 font-semibold"
            >
              <Download className="w-4 h-4 text-emerald-400" />
              بکاپ SQLite
            </a>
            <a
              href="/api/backup/json"
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 font-semibold"
            >
              <Download className="w-4 h-4 text-indigo-400" />
              بکاپ JSON
            </a>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              ذخیره همه تنظیمات
            </button>
          </div>
          </div>
        </div>

        {saveMsg && (
          <div className="lg:col-span-2 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-4 py-2.5">
            {saveMsg}
          </div>
        )}
      </form>

      {/* GitHub One-Click Updater */}
      <div className="card-glass rounded-2xl p-5 space-y-3 border border-indigo-500/25">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
              <ArrowUpCircle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">به‌روزرسانی خودکار برنامه از گیت‌هاب</h3>
              <p className="text-[11px] text-slate-400">
                {updateInfo
                  ? `نسخه فعلی: v${updateInfo.current_version} (${updateInfo.current_commit}) • آخرین نسخه گیت‌هاب: ${updateInfo.latest_commit || '-'}`
                  : 'با یک کلیک بررسی کن آیا آپدیت جدیدی روی گیت‌هاب منتشر شده و مستقیم روی پنل نصبش کن'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCheckUpdate()}
              disabled={checkingUpdate || applyingUpdate}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
              بررسی آپدیت
            </button>

            <button
              type="button"
              onClick={() => void handleApplyUpdate()}
              disabled={applyingUpdate}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                updateInfo?.update_available
                  ? 'bg-gradient-to-l from-emerald-500 to-indigo-500 hover:from-emerald-400 hover:to-indigo-400 text-white shadow-lg'
                  : 'bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-indigo-200'
              }`}
            >
              {applyingUpdate ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ArrowUpCircle className="w-3.5 h-3.5" />
              )}
              {applyingUpdate ? 'در حال نصب آپدیت...' : 'نصب آپدیت از گیت‌هاب'}
            </button>
          </div>
        </div>

        {updateInfo && !updateInfo.error && (
          <div
            className={`text-xs rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
              updateInfo.update_available
                ? 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-200'
                : 'bg-slate-900/70 border border-slate-800 text-slate-300'
            }`}
          >
            <span>
              {updateInfo.update_available
                ? `🚀 آپدیت جدید موجود است! (${updateInfo.latest_commit}): ${updateInfo.latest_message}`
                : `✅ برنامه روی آخرین نسخه است (${updateInfo.current_commit})`}
            </span>
            <a
              href={`https://github.com/${updateInfo.repo}`}
              target="_blank"
              rel="noreferrer"
              className="text-indigo-300 hover:underline font-mono text-[11px]"
              dir="ltr"
            >
              github.com/{updateInfo.repo}
            </a>
          </div>
        )}

        {updateMsg && (
          <div className="text-xs text-cyan-200 bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2">
            {updateMsg}
          </div>
        )}
      </div>

      {/* Password Lock Manager */}
      <form onSubmit={handleSavePassword} className="card-glass rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-end justify-between gap-3">
        <div className="flex-1 w-full">
          <label className="block text-xs font-bold text-white mb-1.5">
            🔒 تغییر رمز عبور ورود به وب‌اپ (خالی بگذارید تا قفل برداشته شود)
          </label>
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="رمز عبور جدید..."
            dir="ltr"
            className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-sm text-white outline-none focus:border-emerald-400"
          />
          {passMsg && <div className="text-xs text-emerald-300 mt-1.5">{passMsg}</div>}
        </div>
        <button
          type="submit"
          className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-white cursor-pointer shrink-0"
        >
          ثبت رمز ورود
        </button>
      </form>

      {/* Categories Manager */}
      <div className="card-glass rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Tag className="w-4 h-4 text-amber-400" />
          <h3 className="text-sm font-bold text-white">مدیریت دسته‌بندی‌های کاری و شخصی</h3>
        </div>

        <form onSubmit={handleAddCategory} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <input
            type="text"
            required
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
            placeholder="نام دسته‌بندی جدید (مثلاً: تبلیغ اینستاگرام)"
            className="lg:col-span-2 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none"
          />
          <select
            value={catType}
            onChange={(e) => setCatType(e.target.value as 'income' | 'expense')}
            className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 outline-none"
          >
            <option value="expense">هزینه / خرج</option>
            <option value="income">درآمد / واریز</option>
          </select>
          <select
            value={catScope}
            onChange={(e) => setCatScope(e.target.value as 'business' | 'personal')}
            className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 outline-none"
          >
            <option value="business">🏢 کاری</option>
            <option value="personal">👤 شخصی</option>
          </select>
          <div className="flex gap-2">
            <input
              type="color"
              value={catColor}
              onChange={(e) => setCatColor(e.target.value)}
              className="w-10 h-9 rounded-xl bg-slate-900 border border-slate-700 p-1 cursor-pointer"
            />
            <button
              type="submit"
              className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white font-bold text-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              افزودن
            </button>
          </div>
        </form>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
          {[
            { title: '💚 درآمدها', list: categories.filter((c) => c.type === 'income') },
            { title: '🏢 خرج‌های کاری', list: categories.filter((c) => c.type === 'expense' && c.scope === 'business') },
            { title: '👤 خرج‌های شخصی', list: categories.filter((c) => c.type === 'expense' && c.scope === 'personal') },
          ].map((group, idx) => (
            <div key={idx} className="rounded-xl bg-slate-900/70 border border-slate-800 p-3 space-y-2">
              <div className="text-xs font-bold text-slate-300 pb-1.5 border-b border-slate-800">{group.title}</div>
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {group.list.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between text-xs py-1 px-2 rounded-lg hover:bg-slate-800/60"
                  >
                    <span className="flex items-center gap-2 text-slate-200">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c.color }} />
                      {c.name}
                    </span>
                    <button
                      onClick={() => void handleDeleteCategory(c.id)}
                      className="text-slate-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
