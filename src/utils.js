'use strict';

const crypto = require('crypto');

const TZ = process.env.APP_TZ || 'Africa/Cairo';

class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

const nowISO = () => new Date().toISOString();
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const toNum = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const toInt = (v, d = 0) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : d;
};
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function haversineKm(aLat, aLng, bLat, bLng) {
  if ([aLat, aLng, bLat, bLng].some((v) => v == null || !Number.isFinite(Number(v)))) return 0;
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** مسافة تقديرية للطريق: OSRM إن توفر، وإلا خط مستقيم × 1.3 */
async function roadDistance(fromLat, fromLng, toLat, toLng) {
  const straight = haversineKm(fromLat, fromLng, toLat, toLng);
  if (straight < 0.05) return { distanceKm: 0, durationMin: 0, source: 'straight' };
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=false`;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 3500);
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'delevary/1.0' } });
    clearTimeout(t);
    if (res.ok) {
      const data = await res.json();
      const route = data && data.routes && data.routes[0];
      if (route) {
        return {
          distanceKm: round2(route.distance / 1000),
          durationMin: Math.round(route.duration / 60),
          source: 'osrm'
        };
      }
    }
  } catch {
    /* fallback below */
  }
  return {
    distanceKm: round2(straight * 1.3),
    durationMin: Math.max(3, Math.round((straight * 1.3) / 28 * 60)),
    source: 'approx'
  };
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

function orderCode() {
  const d = new Date();
  const y = String(d.getFullYear()).slice(2);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const rnd = crypto.randomInt(1000, 9999);
  return `DLV-${y}${m}${day}-${rnd}`;
}

function deliveryOtp() {
  return String(crypto.randomInt(1000, 10000));
}

function normalizePhone(raw) {
  let digits = String(raw || '').replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (digits.startsWith('0020')) digits = digits.slice(4);
  else if (digits.startsWith('20') && digits.length >= 12) digits = digits.slice(2);
  if (digits.length === 10 && digits.startsWith('1')) digits = `0${digits}`;
  return digits;
}

function isValidPhone(phone) {
  return /^01[0-9]{9}$/.test(String(phone || ''));
}

function phoneLooksValid(phone) {
  return /^0\d{9,10}$/.test(String(phone || ''));
}

/* ------------------------------ التواريخ ------------------------------ */

function tzOffsetMinutes(date) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  const parts = {};
  for (const p of dtf.formatToParts(date)) if (p.type !== 'literal') parts[p.type] = p.value;
  const hour = parts.hour === '24' ? '00' : parts.hour;
  const asUTC = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +hour, +parts.minute, +parts.second);
  return (asUTC - date.getTime()) / 60000;
}

function cairoDateKey(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function dateKeyAdd(key, days) {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function cairoStartISO(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  if (!y || !m || !d) return new Date(0).toISOString();
  const base = Date.UTC(y, m - 1, d, 0, 0, 0);
  let ts = base - tzOffsetMinutes(new Date(base)) * 60000;
  ts = base - tzOffsetMinutes(new Date(ts)) * 60000;
  return new Date(ts).toISOString();
}

function rangeForPreset(preset, from, to) {
  const today = cairoDateKey();
  let startKey = today;
  let endKey = today;
  if (preset === 'yesterday') {
    startKey = endKey = dateKeyAdd(today, -1);
  } else if (preset === 'week') {
    startKey = dateKeyAdd(today, -6);
  } else if (preset === 'month') {
    startKey = `${today.slice(0, 7)}-01`;
  } else if (preset === 'year') {
    startKey = `${today.slice(0, 4)}-01-01`;
  } else if (preset === 'custom') {
    startKey = /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : dateKeyAdd(today, -6);
    endKey = /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : today;
    if (startKey > endKey) [startKey, endKey] = [endKey, startKey];
  }
  return {
    startKey,
    endKey,
    startISO: cairoStartISO(startKey),
    endISO: cairoStartISO(dateKeyAdd(endKey, 1)),
    label: startKey === endKey ? startKey : `${startKey} → ${endKey}`
  };
}

function dayKeyOf(iso) {
  if (!iso) return '';
  return cairoDateKey(new Date(iso));
}

function formatDateAr(iso) {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      timeZone: TZ,
      dateStyle: 'medium',
      timeStyle: 'short',
      numberingSystem: 'latn',
      hour12: true
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/* ------------------------------ متفرقات ------------------------------ */

function pickDefined(obj, keys) {
  const out = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

function parsePaging(req, defLimit = 20, max = 100) {
  const limit = clamp(toInt(req.query.limit, defLimit), 1, max);
  const page = Math.max(1, toInt(req.query.page, 1));
  return { limit, page, offset: (page - 1) * limit };
}

function bool(v, d = false) {
  if (v === undefined || v === null || v === '') return d;
  if (typeof v === 'boolean') return v;
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
}

function isEmail(v) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || ''));
}

function truncate(str, n = 200) {
  const s = String(str || '');
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

module.exports = {
  ApiError,
  asyncHandler,
  nowISO,
  round2,
  toNum,
  toInt,
  clamp,
  escapeHtml,
  haversineKm,
  roadDistance,
  randomToken,
  orderCode,
  deliveryOtp,
  normalizePhone,
  isValidPhone,
  phoneLooksValid,
  cairoDateKey,
  dateKeyAdd,
  cairoStartISO,
  rangeForPreset,
  dayKeyOf,
  formatDateAr,
  pickDefined,
  parsePaging,
  bool,
  isEmail,
  truncate,
  TZ
};
