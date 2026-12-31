import React, { useState } from 'react';
import {
  MessageSquareText,
  Check,
  XCircle,
  Trash2,
  Copy,
  RefreshCw,
  Send,
  Loader2,
  ArrowDownRight,
  ArrowUpLeft,
  ArrowLeftRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Smartphone,
} from 'lucide-react';
import type {
  Account,
  AppSettingsView,
  Category,
  SmsInboxItem,
  TransactionKind,
  TransactionScope,
} from '../../../shared/types';
import { formatToman, toPersianDigits } from '../../../shared/jalali';
import { api } from '../api';

interface Props {
  items: SmsInboxItem[];
  accounts: Account[];
  categories: Category[];
  settings: AppSettingsView | null;
  onRefresh: () => void;
}

interface RowDraft {
  title: string;
  kind: TransactionKind;
  scope: TransactionScope;
  amount_toman: string;
  account_id: number;
  to_account_id: number | '';
  category_id: number | '';
}

const SAMPLE_SMS_LIST = [
  {
    label: 'نمونه واریز ۱۰ میلیون (بانک ملت)',
    sender: 'BankMellat',
    text: 'بانک ملت\nواریز 100,000,000 ریال به حساب شما\nموجودی: 125,000,000 ریال',
  },
  {
    label: 'نمونه برداشت ۵۰۰ هزار (بانک سامان)',
    sender: 'SamanBank',
    text: 'بانک سامان\nبرداشت: 5,000,000 ریال\nمانده: 45,000,000 ریال',
  },
];

export const SmsInboxView: React.FC<Props> = ({
  items,
  accounts,
  categories,
  settings,
  onRefresh,
}) => {
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [showGuide, setShowGuide] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<number, RowDraft>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Simulator state
  const [simSender, setSimSender] = useState('');
  const [simText, setSimText] = useState('');
  const [simLoading, setSimLoading] = useState(false);
  const [simNotice, setSimNotice] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:4000';
  const secret = settings?.sms_webhook_secret || '';
  const webhookUrl = `${origin}/api/webhook/sms?token=${secret}`;
  const jsonTemplate = `{\n  "from": "%from%",\n  "text": "%text%"\n}`;

  const visibleItems = filter === 'pending' ? items.filter((i) => i.status === 'pending') : items;
  const pendingCount = items.filter((i) => i.status === 'pending').length;

  function getDraft(item: SmsInboxItem): RowDraft {
    if (drafts[item.id]) return drafts[item.id];
    const defaultIrt = accounts.find((a) => a.currency === 'IRT') || accounts[0];
    return {
      title: '',
      kind: item.kind,
      scope: item.scope,
      amount_toman: String(item.amount_toman || ''),
      account_id: item.account_id || defaultIrt?.id || 1,
      to_account_id: item.to_account_id ?? '',
      category_id: item.category_id ?? '',
    };
  }

  function patchDraft(item: SmsInboxItem, patch: Partial<RowDraft>) {
    const curr = getDraft(item);
    setDrafts((prev) => ({ ...prev, [item.id]: { ...curr, ...patch } }));
  }

  function copyText(val: string, tag: string) {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopied(tag);
    setTimeout(() => setCopied(null), 2000);
  }

  async function handleRegenerate() {
    if (!confirm('با ساخت توکن جدید، لینک قبلی در SMS Forwarder از کار می‌افتد. ادامه؟')) return;
    await api.regenerateWebhookSecret();
    onRefresh();
  }

  async function handleApprove(item: SmsInboxItem) {
    const d = getDraft(item);
    setBusyId(item.id);
    setError(null);
    try {
      await api.approveSms(item.id, {
        title: d.title.trim() || item.title,
        kind: d.kind,
        scope: d.kind === 'transfer' ? 'neutral' : d.scope,
        amount_toman: Number(d.amount_toman) || item.amount_toman,
        account_id: d.account_id,
        to_account_id: d.kind === 'transfer' && d.to_account_id ? Number(d.to_account_id) : null,
        category_id: d.kind === 'transfer' ? null : d.category_id || null,
      });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تایید پیامک');
    } finally {
      setBusyId(null);
    }
  }

  async function handleIgnore(id: number) {
    setBusyId(id);
    try {
      await api.ignoreSms(id);
      onRefresh();
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: number) {
    setBusyId(id);
    try {
      await api.deleteSms(id);
      onRefresh();
    } finally {
      setBusyId(null);
    }
  }

  async function handleSimulate(e: React.FormEvent) {
    e.preventDefault();
    if (!simText.trim()) return;
    setSimLoading(true);
    setError(null);
    setSimNotice(null);
    try {
      const res = await api.testSms(simText.trim(), simSender.trim());
      if (res.skipped) {
        setSimNotice(res.message || 'این پیامک مبلغ تراکنش نداشت و خودکار فیلتر شد.');
      } else {
        setSimText('');
        setSimSender('');
        setFilter('pending');
        onRefresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در شبیه‌سازی پیامک');
    } finally {
      setSimLoading(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
            <MessageSquareText className="w-5 h-5 text-emerald-400" />
            صندوق پیامک‌های بانکی (SMS Forwarder)
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            پیامک‌های واریز و برداشتت خودکار اینجا (و در ربات تلگرام) میان؛ فقط توضیحش رو بنویس و ثبت کن!
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex bg-slate-900 rounded-xl p-1 border border-slate-800 text-xs">
            <button
              onClick={() => setFilter('pending')}
              className={`px-3 py-1.5 rounded-lg cursor-pointer transition ${
                filter === 'pending'
                  ? 'bg-emerald-500/20 text-emerald-300 font-bold'
                  : 'text-slate-400'
              }`}
            >
              در انتظار تایید ({toPersianDigits(pendingCount)})
            </button>
            <button
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 rounded-lg cursor-pointer transition ${
                filter === 'all' ? 'bg-indigo-500/20 text-indigo-300 font-bold' : 'text-slate-400'
              }`}
            >
              همه ({toPersianDigits(items.length)})
            </button>
          </div>
          <button
            onClick={() => setShowGuide((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 cursor-pointer"
          >
            <Smartphone className="w-4 h-4 text-cyan-400" />
            <span>راهنمای اتصال و تست</span>
            {showGuide ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {error && (
        <div className="text-xs text-rose-300 bg-rose-500/15 border border-rose-500/30 rounded-xl px-4 py-2.5">
          {error}
        </div>
      )}

      {/* Pending / All SMS Cards */}
      <div className="space-y-3">
        {visibleItems.length === 0 ? (
          <div className="card-glass rounded-2xl p-10 text-center space-y-2">
            <CheckCircle2 className="w-9 h-9 text-emerald-400/70 mx-auto" />
            <div className="text-sm font-bold text-slate-200">
              {filter === 'pending'
                ? 'همه پیامک‌های بانکی تعیین تکلیف شده‌اند!'
                : 'هنوز پیامک بانکی دریافت نشده است.'}
            </div>
            <p className="text-xs text-slate-500">
              از بخش پایین می‌تونی همین الان یه پیامک بانکی نمونه تست کنی یا اپلیکیشن SMS Forwarder رو وصل کنی.
            </p>
          </div>
        ) : (
          visibleItems.map((item) => {
            const d = getDraft(item);
            const isPending = item.status === 'pending';
            const matchingCats = categories.filter(
              (c) => c.type === (d.kind === 'income' ? 'income' : 'expense'),
            );

            return (
              <div
                key={item.id}
                className={`rounded-2xl p-4 border space-y-3 transition ${
                  isPending
                    ? 'card-glass border-emerald-500/30'
                    : 'bg-slate-900/50 border-slate-800/80 opacity-70'
                }`}
              >
                {/* Top Info Row */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        d.kind === 'income'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : d.kind === 'transfer'
                            ? 'bg-cyan-500/15 text-cyan-300'
                            : 'bg-rose-500/15 text-rose-400'
                      }`}
                    >
                      {d.kind === 'income' ? (
                        <ArrowDownRight className="w-5 h-5" />
                      ) : d.kind === 'transfer' ? (
                        <ArrowLeftRight className="w-5 h-5" />
                      ) : (
                        <ArrowUpLeft className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-white text-sm">
                          {item.bank_name || 'پیامک بانکی'}
                        </span>
                        <span
                          className={`text-xs font-extrabold tabular-nums px-2 py-0.5 rounded-lg ${
                            d.kind === 'income'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {d.kind === 'income' ? '+' : '−'}
                          {formatToman(Number(d.amount_toman) || item.amount_toman)}
                        </span>
                        {item.reported_balance_toman !== null && (
                          <span className="text-[11px] text-slate-400 tabular-nums">
                            مانده بانکی: {formatToman(item.reported_balance_toman)}
                          </span>
                        )}
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {toPersianDigits(item.jalali_date)}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1.5 bg-slate-950/70 border border-slate-800/80 rounded-lg px-2.5 py-1.5 whitespace-pre-wrap leading-5">
                        {item.raw_text}
                      </p>
                    </div>
                  </div>

                  {!isPending && (
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-[11px] px-2.5 py-1 rounded-lg font-bold ${
                          item.status === 'approved'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {item.status === 'approved' ? `✅ ثبت‌شده (${item.title})` : 'نادیده گرفته‌شده'}
                      </span>
                      <button
                        onClick={() => void handleDelete(item.id)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Editable Description & Confirmation Form for Pending Items */}
                {isPending && (
                  <div className="pt-3 border-t border-slate-800/80 space-y-2.5">
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                      <div className="md:col-span-4">
                        <input
                          type="text"
                          value={d.title}
                          onChange={(e) => patchDraft(item, { title: e.target.value })}
                          placeholder="توضیح / دلیل را بنویس (مثلاً: درآمد پروژه، خرید سوپرمارکت)"
                          className="w-full bg-slate-950 border border-indigo-500/50 focus:border-emerald-400 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-400 outline-none"
                        />
                      </div>

                      <div className="md:col-span-2">
                        <input
                          type="number"
                          value={d.amount_toman}
                          onChange={(e) => patchDraft(item, { amount_toman: e.target.value })}
                          placeholder="مبلغ (تومان)"
                          className="w-full bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-white tabular-nums outline-none"
                        />
                      </div>

                      <div className="md:col-span-2">
                        <select
                          value={d.account_id}
                          onChange={(e) => patchDraft(item, { account_id: Number(e.target.value) })}
                          className="w-full bg-slate-900 border border-slate-700 rounded-xl px-2 py-2 text-xs text-slate-200 outline-none"
                        >
                          {accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="md:col-span-2">
                        <select
                          value={d.kind}
                          onChange={(e) => {
                            const kind = e.target.value as TransactionKind;
                            patchDraft(item, {
                              kind,
                              scope: kind === 'transfer' ? 'neutral' : d.scope === 'neutral' ? 'business' : d.scope,
                            });
                          }}
                          className="w-full bg-slate-900 border border-slate-700 rounded-xl px-2 py-2 text-xs text-slate-200 outline-none"
                        >
                          <option value="income">💚 واریز</option>
                          <option value="expense">🔴 برداشت</option>
                          <option value="transfer">🔄 واریز به خود (انتقال داخلی)</option>
                        </select>
                      </div>

                      <div className="md:col-span-2">
                        {d.kind === 'transfer' ? (
                          <select
                            value={d.to_account_id}
                            onChange={(e) =>
                              patchDraft(item, { to_account_id: e.target.value ? Number(e.target.value) : '' })
                            }
                            className="w-full bg-slate-900 border border-cyan-500/40 rounded-xl px-2 py-2 text-xs text-cyan-200 outline-none"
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
                            value={d.category_id}
                            onChange={(e) => {
                              const val = e.target.value ? Number(e.target.value) : '';
                              const cat = categories.find((c) => c.id === val);
                              patchDraft(item, {
                                category_id: val,
                                ...(cat ? { scope: cat.scope } : {}),
                              });
                            }}
                            className="w-full bg-slate-900 border border-slate-700 rounded-xl px-2 py-2 text-xs text-slate-200 outline-none"
                          >
                            <option value="">✨ دسته خودکار از توضیح</option>
                            {matchingCats.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.scope === 'business' ? 'کاری' : 'شخصی'})
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {d.kind !== 'transfer' ? (
                        <div className="flex items-center gap-1.5 text-xs">
                          <button
                            type="button"
                            onClick={() => patchDraft(item, { scope: 'business' })}
                            className={`px-2.5 py-1 rounded-lg border cursor-pointer ${
                              d.scope === 'business'
                                ? 'bg-amber-500/20 border-amber-400 text-amber-300 font-bold'
                                : 'bg-slate-900 border-slate-700 text-slate-400'
                            }`}
                          >
                            🏢 کاری
                          </button>
                          <button
                            type="button"
                            onClick={() => patchDraft(item, { scope: 'personal' })}
                            className={`px-2.5 py-1 rounded-lg border cursor-pointer ${
                              d.scope === 'personal'
                                ? 'bg-indigo-500/20 border-indigo-400 text-indigo-300 font-bold'
                                : 'bg-slate-900 border-slate-700 text-slate-400'
                            }`}
                          >
                            👤 شخصی
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-cyan-300">انتقال داخلی بدون تغییر آمار درآمد/خرج</span>
                      )}

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => void handleIgnore(item.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          نادیده بگیر
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => void handleApprove(item)}
                          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                        >
                          {busyId === item.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                          تایید و ثبت در حساب
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Setup Guide + Live Simulator */}
      {showGuide && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Webhook Setup */}
          <div className="lg:col-span-7 card-glass rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-cyan-400" />
                تنظیمات اتصال اپلیکیشن SMS Forwarder
              </h3>
              <button
                onClick={() => void handleRegenerate()}
                className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-amber-300 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                تغییر توکن امنیتی
              </button>
            </div>

            <div className="space-y-2">
              <label className="block text-xs text-slate-400">۱. آدرس Webhook (متد POST):</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  readOnly
                  value={webhookUrl}
                  dir="ltr"
                  className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-emerald-300 font-mono outline-none"
                />
                <button
                  type="button"
                  onClick={() => copyText(webhookUrl, 'url')}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-white flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copied === 'url' ? 'کپی شد!' : 'کپی'}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs text-slate-400">۲. بدنه JSON در SMS Forwarder (یا هر فیلد message / body / text):</label>
                <button
                  type="button"
                  onClick={() => copyText(jsonTemplate, 'json')}
                  className="text-[11px] text-cyan-300 hover:text-cyan-200 cursor-pointer"
                >
                  {copied === 'json' ? 'کپی شد!' : 'کپی JSON'}
                </button>
              </div>
              <pre
                dir="ltr"
                className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-indigo-300 font-mono overflow-x-auto"
              >
                {jsonTemplate}
              </pre>
            </div>

            <div className="text-[11px] text-slate-300 bg-indigo-500/10 border border-indigo-500/25 rounded-xl p-3 leading-6 space-y-1">
              <div>
                💡 <strong>نکته مهم دسترسی از گوشی:</strong> اگر حساب‌یار روی کامپیوتر خودت در خانه اجراست:
              </div>
              <div>
                • روی همان وای‌فای: جای <code className="text-emerald-300">localhost</code> آی‌پی شبکه سیستم‌ات (مثل <code className="text-emerald-300">192.168.1.5</code>) را بگذار.
              </div>
              <div>
                • از هر جای دنیا (اینترنت موبایل): برنامه را روی VPS بگذار یا یک تانل رایگان مثل <strong>Cloudflare Tunnel</strong> (<code className="text-emerald-300">cloudflared tunnel --url http://localhost:4000</code>) بزن و دامنه‌اش را در SMS Forwarder بگذار!
              </div>
              <div>
                • اگر ربات تلگرام را هم روشن کرده باشی، هر پیامک بانکی که بیاد بلافاصله در تلگرام هم میاد و فقط با <strong>Reply کردن توضیحش</strong> (مثل «درآمد پروژه») ثبت میشه!
              </div>
            </div>
          </div>

          {/* Live SMS Simulator */}
          <form onSubmit={handleSimulate} className="lg:col-span-5 card-glass rounded-2xl p-5 space-y-3 flex flex-col justify-between">
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-white">تست زنده دریافت پیامک بانکی</h3>
              <p className="text-xs text-slate-400">
                متن یک پیامک بانکی واقعی (یا نمونه‌های زیر) رو بزن تا ببینی چطور خودکار ریال به تومان تبدیل میشه و وارد صف بالا میشه:
              </p>

              <div className="flex flex-wrap gap-1.5">
                {SAMPLE_SMS_LIST.map((s, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setSimSender(s.sender);
                      setSimText(s.text);
                    }}
                    className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-cyan-300 cursor-pointer"
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={simSender}
                onChange={(e) => setSimSender(e.target.value)}
                placeholder="فرستنده (اختیاری — مثلاً BankMellat یا SamanBank)"
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none"
              />
              <textarea
                rows={4}
                required
                value={simText}
                onChange={(e) => setSimText(e.target.value)}
                placeholder="متن پیامک بانکی را اینجا پیست کنید..."
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none resize-none"
              />
            </div>

            {simNotice && (
              <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
                {simNotice}
              </div>
            )}

            <button
              type="submit"
              disabled={simLoading || !simText.trim()}
              className="w-full py-2.5 rounded-xl bg-gradient-to-l from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              {simLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              شبیه‌سازی دریافت از SMS Forwarder
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
