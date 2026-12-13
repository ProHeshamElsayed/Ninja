'use strict';

const { all, run, tx } = require('./db');
const { DEFAULT_SETTINGS, ADMIN_ONLY_SETTINGS, SECRET_SETTINGS } = require('./defaults');
const { nowISO } = require('./utils');

function getSettings() {
  const rows = all('SELECT key, value FROM settings');
  const out = { ...DEFAULT_SETTINGS };
  for (const r of rows) out[r.key] = r.value;
  return out;
}

function getSetting(key, fallback = '') {
  const row = all('SELECT value FROM settings WHERE key = ?', [key])[0];
  if (row && row.value !== null) return row.value;
  return DEFAULT_SETTINGS[key] !== undefined ? DEFAULT_SETTINGS[key] : fallback;
}

function getNum(key, fallback = 0) {
  const n = Number(getSetting(key, fallback));
  return Number.isFinite(n) ? n : Number(fallback);
}

function getBool(key, fallback = false) {
  const v = getSetting(key, fallback ? '1' : '0');
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
}

function setSetting(key, value) {
  const val = value === null || value === undefined ? '' : String(value);
  run(
    `INSERT INTO settings(key, value) VALUES(?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, val]
  );
}

function setSettings(obj) {
  const entries = Object.entries(obj || {}).filter(
    ([k, v]) => v !== undefined && (DEFAULT_SETTINGS[k] !== undefined || k.startsWith('custom_'))
  );
  tx(() => {
    for (const [k, v] of entries) setSetting(k, typeof v === 'boolean' ? (v ? '1' : '0') : v);
  });
  return entries.length;
}

function publicSettings() {
  const allSettings = getSettings();
  const out = {};
  for (const [k, v] of Object.entries(allSettings)) {
    if (ADMIN_ONLY_SETTINGS.includes(k) || SECRET_SETTINGS.includes(k)) continue;
    out[k] = v;
  }
  out.server_time = nowISO();
  return out;
}

module.exports = { getSettings, getSetting, getNum, getBool, setSetting, setSettings, publicSettings };
