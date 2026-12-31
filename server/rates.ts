import type { Currency } from '../shared/types.js';
import { getCurrencyRates, getSetting, setSetting } from './db.js';

export interface LiveRatesResult {
  ok: boolean;
  rates: Record<Currency, number>;
  updated_at: string;
  source: string;
  details?: {
    usdt_source?: string;
    ton_source?: string;
    trx_source?: string;
  };
  error?: string;
}

async function fetchJson<T>(url: string, timeoutMs = 7000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'HesabYar/1.0',
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchNobitexToman(symbol: string): Promise<number | null> {
  const data = await fetchJson<{ status?: string; lastTradePrice?: string }>(
    `https://apiv2.nobitex.ir/v3/orderbook/${symbol}`,
  );
  if (data?.status === 'ok' && data.lastTradePrice) {
    const rial = Number(data.lastTradePrice);
    if (Number.isFinite(rial) && rial > 1000) {
      return Math.round(rial / 10);
    }
  }
  return null;
}

async function fetchWallexRates(): Promise<{ usdt?: number; trx?: number; ton?: number }> {
  const data = await fetchJson<{
    result?: { symbols?: Record<string, { stats?: { lastPrice?: string } }> };
  }>('https://api.wallex.ir/v1/markets', 8000);
  const syms = data?.result?.symbols;
  if (!syms) return {};
  const parse = (k: string) => {
    const v = Number(syms[k]?.stats?.lastPrice);
    return Number.isFinite(v) && v > 0 ? Math.round(v) : undefined;
  };
  return {
    usdt: parse('USDTTMN'),
    trx: parse('TRXTMN'),
    ton: parse('TONTMN'),
  };
}

async function fetchCoinGeckoUsd(): Promise<{ tonUsd?: number; trxUsd?: number }> {
  const data = await fetchJson<{
    'the-open-network'?: { usd?: number };
    tron?: { usd?: number };
  }>('https://api.coingecko.com/api/v3/simple/price?ids=the-open-network,tron&vs_currencies=usd');
  return {
    tonUsd:
      data?.['the-open-network']?.usd && data['the-open-network'].usd > 0
        ? data['the-open-network'].usd
        : undefined,
    trxUsd: data?.tron?.usd && data.tron.usd > 0 ? data.tron.usd : undefined,
  };
}

async function fetchBinanceUsd(symbol: string): Promise<number | null> {
  const data = await fetchJson<{ price?: string }>(
    `https://api.binance.com/api/v3/ticker/price?symbol=${symbol}`,
  );
  const n = Number(data?.price);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export async function refreshLiveExchangeRates(): Promise<LiveRatesResult> {
  const sourcesUsed = new Set<string>();
  const details: LiveRatesResult['details'] = {};

  // Parallel primary probes: Nobitex USDT + TRX, and CoinGecko TON/TRX USD
  const [nobUsdt, nobTrx, cg] = await Promise.all([
    fetchNobitexToman('USDTIRT'),
    fetchNobitexToman('TRXIRT'),
    fetchCoinGeckoUsd(),
  ]);

  let usdtIrt = nobUsdt;
  let trxIrt = nobTrx;
  let wallexCache: { usdt?: number; trx?: number; ton?: number } | null = null;

  if (usdtIrt) {
    sourcesUsed.add('Nobitex');
    details.usdt_source = 'Nobitex';
  } else {
    wallexCache = await fetchWallexRates();
    if (wallexCache.usdt) {
      usdtIrt = wallexCache.usdt;
      sourcesUsed.add('Wallex');
      details.usdt_source = 'Wallex';
    }
  }

  if (!usdtIrt) {
    return {
      ok: false,
      rates: getCurrencyRates(),
      updated_at: getSetting('rates_updated_at'),
      source: getSetting('rates_source'),
      error: 'امکان دریافت نرخ لحظه‌ای دلار/تتر از منابع آنلاین وجود نداشت.',
    };
  }

  // Save live USD / USDT rate
  setSetting('default_usd_rate', String(usdtIrt));

  // Resolve TRX in Toman
  if (trxIrt) {
    sourcesUsed.add('Nobitex');
    details.trx_source = 'Nobitex';
  } else {
    if (!wallexCache) wallexCache = await fetchWallexRates();
    if (wallexCache.trx) {
      trxIrt = wallexCache.trx;
      sourcesUsed.add('Wallex');
      details.trx_source = 'Wallex';
    } else if (cg.trxUsd) {
      trxIrt = Math.round(cg.trxUsd * usdtIrt);
      sourcesUsed.add('CoinGecko');
      details.trx_source = 'CoinGecko';
    } else {
      const binTrx = await fetchBinanceUsd('TRXUSDT');
      if (binTrx) {
        trxIrt = Math.round(binTrx * usdtIrt);
        sourcesUsed.add('Binance');
        details.trx_source = 'Binance';
      }
    }
  }
  if (trxIrt && trxIrt > 0) {
    setSetting('rate_TRX', String(trxIrt));
  }

  // Resolve TON in Toman
  let tonIrt: number | null = null;
  if (cg.tonUsd) {
    tonIrt = Math.round(cg.tonUsd * usdtIrt);
    sourcesUsed.add('CoinGecko');
    details.ton_source = 'CoinGecko';
  } else {
    const binTon = await fetchBinanceUsd('TONUSDT');
    if (binTon) {
      tonIrt = Math.round(binTon * usdtIrt);
      sourcesUsed.add('Binance');
      details.ton_source = 'Binance';
    } else {
      if (!wallexCache) wallexCache = await fetchWallexRates();
      if (wallexCache.ton) {
        tonIrt = wallexCache.ton;
        sourcesUsed.add('Wallex');
        details.ton_source = 'Wallex';
      }
    }
  }
  if (tonIrt && tonIrt > 0) {
    setSetting('rate_TON', String(tonIrt));
  }

  const nowIso = new Date().toISOString();
  const sourceStr = Array.from(sourcesUsed).join(' + ');
  setSetting('rates_updated_at', nowIso);
  setSetting('rates_source', sourceStr);

  return {
    ok: true,
    rates: getCurrencyRates(),
    updated_at: nowIso,
    source: sourceStr,
    details,
  };
}

let autoRatesTimer: NodeJS.Timeout | null = null;

export function startAutoRatesScheduler(): void {
  if (autoRatesTimer) clearInterval(autoRatesTimer);

  const runIfEnabled = async () => {
    if (getSetting('auto_rates_enabled') === 'false') return;
    const res = await refreshLiveExchangeRates();
    if (res.ok) {
      console.log(
        `[Rates] Auto-updated (${res.source}): USDT=${res.rates.USDT}, TON=${res.rates.TON}, TRX=${res.rates.TRX}`,
      );
    } else {
      console.warn(`[Rates] Auto-update failed: ${res.error}`);
    }
  };

  // Initial refresh shortly after boot (2s delay so startup stays instant)
  setTimeout(() => {
    void runIfEnabled();
  }, 2000);

  // Refresh every 15 minutes
  autoRatesTimer = setInterval(() => {
    void runIfEnabled();
  }, 15 * 60 * 1000);
}
