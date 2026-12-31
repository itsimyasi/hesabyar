import type { Currency } from './types.js';

export const PERSIAN_MONTHS = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
] as const;

// Standard Jalaali-JS / Borkowski astronomical algorithm
const BREAKS = [
  -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097,
  2192, 2262, 2324, 2394, 2456, 3178,
];

function div(a: number, b: number): number {
  return ~~(a / b);
}

function mod(a: number, b: number): number {
  return a - ~~(a / b) * b;
}

function jalCal(jy: number): { leap: number; gy: number; march: number } {
  const bl = BREAKS.length;
  const gy = jy + 621;
  let leapJ = -14;
  let jp = BREAKS[0];
  let jump = 0;

  if (jy < jp || jy >= BREAKS[bl - 1]) {
    throw new Error(`Invalid Jalali year: ${jy}`);
  }

  for (let i = 1; i < bl; i += 1) {
    const jm = BREAKS[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }

  let n = jy - jp;
  leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) {
    leapJ += 1;
  }

  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;

  if (jump - n < 6) {
    n = n - jump + div(jump + 4, 33) * 33;
  }
  let leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) leap = 4;

  return { leap, gy, march };
}

function g2d(gy: number, gm: number, gd: number): number {
  let d =
    div((gy + div(gm - 8, 6) + 100100) * 1461, 4) +
    div(153 * mod(gm + 9, 12) + 2, 5) +
    gd -
    34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

function d2g(jdn: number): { gy: number; gm: number; gd: number } {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

function j2d(jy: number, jm: number, jd: number): number {
  const r = jalCal(jy);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

function d2j(jdn: number): { jy: number; jm: number; jd: number } {
  const gy = d2g(jdn).gy;
  let jy = gy - 621;
  const r = jalCal(jy);
  const jdn1f = g2d(gy, 3, r.march);
  let k = jdn - jdn1f;

  if (k >= 0) {
    if (k <= 185) {
      const jm = 1 + div(k, 31);
      const jd = mod(k, 31) + 1;
      return { jy, jm, jd };
    }
    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r.leap === 1) k += 1;
  }
  const jm = 7 + div(k, 30);
  const jd = mod(k, 30) + 1;
  return { jy, jm, jd };
}

export function gregorianToJalali(gy: number, gm: number, gd: number): {
  jy: number;
  jm: number;
  jd: number;
} {
  return d2j(g2d(gy, gm, gd));
}

export function jalaliToGregorian(jy: number, jm: number, jd: number): {
  gy: number;
  gm: number;
  gd: number;
} {
  return d2g(j2d(jy, jm, jd));
}

export function isLeapJalaliYear(jy: number): boolean {
  return jalCal(jy).leap === 0;
}

export function jalaliMonthLength(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isLeapJalaliYear(jy) ? 30 : 29;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function isoToJalali(iso: string): {
  jy: number;
  jm: number;
  jd: number;
  formatted: string;
  monthName: string;
} {
  const clean = iso.slice(0, 10);
  const [gyStr, gmStr, gdStr] = clean.split('-');
  const gy = Number(gyStr);
  const gm = Number(gmStr);
  const gd = Number(gdStr);
  if (!gy || !gm || !gd) {
    return getTodayJalali();
  }
  const { jy, jm, jd } = gregorianToJalali(gy, gm, gd);
  return {
    jy,
    jm,
    jd,
    formatted: `${jy}/${pad2(jm)}/${pad2(jd)}`,
    monthName: PERSIAN_MONTHS[jm - 1] ?? '',
  };
}

export function jalaliToIso(jy: number, jm: number, jd: number): string {
  const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd);
  return `${gy}-${pad2(gm)}-${pad2(gd)}`;
}

export function parseJalaliStringToIso(input: string): string | null {
  const en = toEnglishDigits(input).trim().replace(/-/g, '/');
  const m = en.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!m) return null;
  const jy = Number(m[1]);
  const jm = Number(m[2]);
  const jd = Number(m[3]);
  if (jy < 1300 || jy > 1500 || jm < 1 || jm > 12 || jd < 1 || jd > jalaliMonthLength(jy, jm)) {
    return null;
  }
  return jalaliToIso(jy, jm, jd);
}

export function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function getTodayJalali(): {
  jy: number;
  jm: number;
  jd: number;
  formatted: string;
  monthName: string;
} {
  return isoToJalali(getTodayIso());
}

export function jalaliMonthDateRange(jy: number, jm: number): {
  startIso: string;
  endIso: string;
  daysInMonth: number;
} {
  const daysInMonth = jalaliMonthLength(jy, jm);
  return {
    startIso: jalaliToIso(jy, jm, 1),
    endIso: jalaliToIso(jy, jm, daysInMonth),
    daysInMonth,
  };
}

export function prevJalaliMonth(jy: number, jm: number): { jy: number; jm: number } {
  if (jm === 1) return { jy: jy - 1, jm: 12 };
  return { jy, jm: jm - 1 };
}

export function nextJalaliMonth(jy: number, jm: number): { jy: number; jm: number } {
  if (jm === 12) return { jy: jy + 1, jm: 1 };
  return { jy, jm: jm + 1 };
}

export function addDaysToIso(iso: string, days: number): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function advanceJalaliDateByCycle(
  iso: string,
  cycle: 'weekly' | 'monthly' | 'yearly',
): { nextIso: string; nextJalali: string } {
  if (cycle === 'weekly') {
    const nextIso = addDaysToIso(iso, 7);
    return { nextIso, nextJalali: isoToJalali(nextIso).formatted };
  }
  const j = isoToJalali(iso);
  if (cycle === 'monthly') {
    const nxt = nextJalaliMonth(j.jy, j.jm);
    const maxD = jalaliMonthLength(nxt.jy, nxt.jm);
    const jd = Math.min(j.jd, maxD);
    const nextIso = jalaliToIso(nxt.jy, nxt.jm, jd);
    return { nextIso, nextJalali: `${nxt.jy}/${pad2(nxt.jm)}/${pad2(jd)}` };
  }
  const ny = j.jy + 1;
  const maxD = jalaliMonthLength(ny, j.jm);
  const jd = Math.min(j.jd, maxD);
  const nextIso = jalaliToIso(ny, j.jm, jd);
  return { nextIso, nextJalali: `${ny}/${pad2(j.jm)}/${pad2(jd)}` };
}

export function daysBetweenIso(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.slice(0, 10).split('-').map(Number);
  const [y2, m2, d2] = toIso.slice(0, 10).split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86_400_000);
}

const PERSIAN_DIGIT_MAP = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function toPersianDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => PERSIAN_DIGIT_MAP[Number(d)] ?? d);
}

export function toEnglishDigits(input: string): string {
  return input
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));
}

export function formatNumberFa(value: number, maxDecimals = 0): string {
  const rounded = maxDecimals === 0 ? Math.round(value) : Number(value.toFixed(maxDecimals));
  const formatted = rounded.toLocaleString('en-US', {
    maximumFractionDigits: maxDecimals,
    minimumFractionDigits: 0,
  });
  return toPersianDigits(formatted);
}

export function formatToman(value: number, compact = false): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '−' : '';
  if (compact) {
    if (abs >= 1_000_000_000) {
      return `${sign}${formatNumberFa(abs / 1_000_000_000, 2)} میلیارد`;
    }
    if (abs >= 1_000_000) {
      return `${sign}${formatNumberFa(abs / 1_000_000, 1)} میلیون`;
    }
    if (abs >= 1_000) {
      return `${sign}${formatNumberFa(abs / 1_000, 0)} هزار`;
    }
  }
  return `${sign}${formatNumberFa(abs, 0)} تومان`;
}

export function formatCurrency(value: number, currency: Currency): string {
  if (currency === 'IRT') return formatToman(value);
  const sign = value < 0 ? '−' : '';
  const abs = Math.abs(value);
  const decimals = currency === 'TON' || currency === 'TRX' ? 2 : 2;
  const numStr = abs.toLocaleString('en-US', {
    maximumFractionDigits: decimals,
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
  });
  if (currency === 'USD') return `${sign}$${numStr}`;
  return `${sign}${numStr} ${currency}`;
}
