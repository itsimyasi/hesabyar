import React, { useState } from 'react';
import { Sparkles, Loader2, Trash2, AlertCircle, History, Brain, Copy, Check, ExternalLink } from 'lucide-react';
import type { AIReport, AppSettingsView } from '../../../shared/types';
import { PERSIAN_MONTHS, toPersianDigits } from '../../../shared/jalali';
import { api } from '../api';
import { MarkdownView } from './MarkdownView';

interface Props {
  year: number;
  month: number;
  reports: AIReport[];
  settings: AppSettingsView | null;
  onRefreshReports: () => void;
  onOpenSettings: () => void;
}

const FOCUS_PROMPTS = [
  'چقدر از درآمدم صرف هزینه‌های کاری (سرور، ابزار، تبلیغات) شده و حاشیه سود چطور است؟',
  'مخارج شخصی مثل خورد و خوراک و تفریح چقدر روی پس‌اندازم تاثیر گذاشته؟',
  'سهم درآمد ارزی و ولتم چقدر بوده و چه برنامه‌ای برای ماه بعد پیشنهاد میدی؟',
];

export const AIAnalystView: React.FC<Props> = ({
  year,
  month,
  reports,
  settings,
  onRefreshReports,
  onOpenSettings,
}) => {
  const [selectedReportId, setSelectedReportId] = useState<number | null>(reports[0]?.id ?? null);
  const [customFocus, setCustomFocus] = useState('');
  const [loading, setLoading] = useState(false);
  const [copyingPrompt, setCopyingPrompt] = useState(false);
  const [promptCopied, setPromptCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeReport =
    reports.find((r) => r.id === selectedReportId) || reports[0] || null;
  const periodLabel = `${PERSIAN_MONTHS[month - 1]} ${toPersianDigits(year)}`;

  async function handleGenerate() {
    setLoading(true);
    setError(null);
    try {
      const created = await api.aiAnalyze(year, month, customFocus);
      setSelectedReportId(created.id);
      setCustomFocus('');
      onRefreshReports();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تحلیل هوش مصنوعی');
    } finally {
      setLoading(false);
    }
  }

  async function handleCopyForGeminiApp() {
    setCopyingPrompt(true);
    setError(null);
    try {
      const res = await api.aiPrompt(year, month, customFocus);
      await navigator.clipboard.writeText(res.prompt);
      setPromptCopied(true);
      setTimeout(() => setPromptCopied(false), 5000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در کپی پرامپت');
    } finally {
      setCopyingPrompt(false);
    }
  }

  async function handleDelete(id: number) {
    if (!confirm('این گزارش تحلیل حذف شود؟')) return;
    await api.deleteAIReport(id);
    if (selectedReportId === id) setSelectedReportId(null);
    onRefreshReports();
  }

  return (
    <div className="space-y-5">
      {/* Top Generator Card */}
      <div className="ai-glow rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-500 to-emerald-500 flex items-center justify-center text-white shadow-lg">
              <Brain className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base md:text-lg font-extrabold text-white">
                تحلیل‌گر مالی هوشمند Gemini AI
              </h2>
              <p className="text-xs text-slate-300">
                کالبدشکافی کامل مخارج کاری، مخارج شخصی، جریان ارزی و سود خالص واقعی برای{' '}
                <strong className="text-emerald-300">{periodLabel}</strong>
              </p>
            </div>
          </div>

          {settings && !settings.gemini_configured && (
            <button
              onClick={onOpenSettings}
              className="px-3.5 py-2 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-200 text-xs font-bold cursor-pointer"
            >
              ⚠️ ابتدا کلید Gemini API را در تنظیمات وارد کنید
            </button>
          )}
        </div>

        <div className="space-y-2.5">
          <input
            type="text"
            value={customFocus}
            onChange={(e) => setCustomFocus(e.target.value)}
            placeholder="سوال یا تمرکز خاص (اختیاری) — مثلاً: «کدوم دسته بیشترین نشتی مالی رو داشته؟»"
            className="w-full bg-slate-900/90 border border-slate-700 rounded-xl px-4 py-3 text-sm text-white placeholder-slate-500 outline-none focus:border-indigo-400"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {FOCUS_PROMPTS.map((p, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setCustomFocus(p)}
                  className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-slate-700/70 text-slate-300 cursor-pointer"
                >
                  {p}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyForGeminiApp}
                disabled={copyingPrompt}
                className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-indigo-400/40 text-indigo-200 font-bold text-xs md:text-sm transition cursor-pointer"
                title="کل آمار و تراکنش‌های این ماه را آماده کپی می‌کند تا مستقیم در اپ Gemini Pro خودت پیست کنی"
              >
                {copyingPrompt ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : promptCopied ? (
                  <Check className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                <span>{promptCopied ? 'کپی شد! در اپ Gemini پیست کن' : 'کپی پرامپت برای اپ Gemini Pro'}</span>
              </button>

              {promptCopied && (
                <a
                  href="https://gemini.google.com/app"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-3 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-bold text-xs"
                >
                  باز کردن Gemini
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}

              <button
                onClick={handleGenerate}
                disabled={loading}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-l from-indigo-500 to-emerald-500 hover:from-indigo-400 hover:to-emerald-400 disabled:opacity-50 text-white font-bold text-xs md:text-sm shadow-lg cursor-pointer"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>{loading ? 'جمنای در حال تحلیل دقیق...' : `تحلیل مستقیم ${periodLabel}`}</span>
              </button>
            </div>
          </div>
        </div>

        {error && (
          <div className="flex items-center gap-2 text-xs text-rose-300 bg-rose-500/15 border border-rose-500/30 rounded-xl px-3.5 py-2.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Report Viewer + History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Saved History */}
        <div className="lg:col-span-3 card-glass rounded-2xl p-4 space-y-2.5 h-fit">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-300 pb-2 border-b border-slate-800">
            <History className="w-4 h-4 text-indigo-400" />
            آرشیو تحلیل‌های ماهانه ({toPersianDigits(reports.length)})
          </div>
          {reports.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              هنوز گزارشی تولید نشده است.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-[60vh] overflow-y-auto">
              {reports.map((r) => {
                const isSelected = activeReport?.id === r.id;
                return (
                  <div
                    key={r.id}
                    onClick={() => setSelectedReportId(r.id)}
                    className={`p-2.5 rounded-xl border cursor-pointer flex items-center justify-between gap-2 transition ${
                      isSelected
                        ? 'bg-indigo-500/20 border-indigo-400/50 text-white'
                        : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">{r.period_label}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{r.model}</div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDelete(r.id);
                      }}
                      className="p-1 rounded-lg text-slate-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Report Body */}
        <div className="lg:col-span-9 card-glass rounded-2xl p-5 md:p-6 min-h-[380px]">
          {activeReport ? (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-4 border-b border-slate-800">
                <div>
                  <h3 className="text-base font-extrabold text-white">
                    گزارش تحلیل مالی {activeReport.period_label}
                  </h3>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    مدل: {activeReport.model} • ثبت‌شده در {activeReport.created_at}
                  </div>
                </div>
              </div>
              <MarkdownView content={activeReport.report_markdown} />
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center py-16 text-slate-400 space-y-2">
              <Sparkles className="w-10 h-10 text-indigo-400/60" />
              <div className="text-sm font-bold text-slate-200">آماده تحلیل ماهانه با Gemini AI</div>
              <p className="text-xs text-slate-500 max-w-md">
                دکمه بالا را بزن تا جمنای کل درآمدها، مخارج کاری، مخارج شخصی و ولت‌های ارزی تو را به‌صورت دقیق و عددمحور تحلیل کند.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
