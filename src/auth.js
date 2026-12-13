'use strict';

const bcrypt = require('bcryptjs');
const { all, get, run } = require('./db');
const { randomToken, nowISO, ApiError } = require('./utils');

const COOKIE = 'dlv_sid';
const SESSION_DAYS = 30;

function hashPassword(pwd) {
  return bcrypt.hashSync(String(pwd), 10);
}

function verifyPassword(pwd, hash) {
  try {
    return bcrypt.compareSync(String(pwd), String(hash || ''));
  } catch {
    return false;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function tokenFromReq(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  if (req.headers['x-token']) return String(req.headers['x-token']);
  if (req.headers['x-auth-token']) return String(req.headers['x-auth-token']);
  return parseCookies(req)[COOKIE] || null;
}

function createSession(userId, req) {
  const token = randomToken(32);
  const created = new Date();
  const expires = new Date(created.getTime() + SESSION_DAYS * 86400_000);
  const ip = (req && (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '')).toString().split(',')[0].trim();
  run('INSERT INTO sessions(token,user_id,created_at,expires_at,ip,ua) VALUES(?,?,?,?,?,?)', [
    token,
    userId,
    created.toISOString(),
    expires.toISOString(),
    ip,
    String(req?.headers['user-agent'] || '').slice(0, 250)
  ]);
  return { token, expires };
}

function setSessionCookie(res, token, expires) {
  const secure = process.env.COOKIE_SECURE === '1';
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    expires,
    path: '/'
  });
}

function clearSessionCookie(res) {
  res.clearCookie(COOKIE, { path: '/' });
}

function userFromToken(token) {
  if (!token) return null;
  const row = get(
    `SELECT u.*, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token = ? AND s.expires_at > ?`,
    [token, nowISO()]
  );
  if (!row) return null;
  if (row.status !== 'active') return null;
  return row;
}

function userFromReq(req) {
  if (req._user !== undefined) return req._user;
  const token = tokenFromReq(req);
  req._sessionToken = token;
  req._user = token ? userFromToken(token) : null;
  return req._user;
}

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    role: user.role,
    name: user.name,
    phone: user.phone,
    email: user.email,
    city: user.city,
    address: user.address,
    avatar: user.avatar,
    status: user.status,
    created_at: user.created_at
  };
}

function requireAuth(req, res, next) {
  const user = userFromReq(req);
  if (!user) return next(new ApiError(401, 'يجب تسجيل الدخول أولًا'));
  req.user = user;
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    const user = userFromReq(req);
    if (!user) return next(new ApiError(401, 'يجب تسجيل الدخول أولًا'));
    if (!roles.includes(user.role)) return next(new ApiError(403, 'غير مصرح لك بهذا الإجراء'));
    req.user = user;
    next();
  };
}

function optionalAuth(req, res, next) {
  req.user = userFromReq(req);
  next();
}

function destroySession(req, res) {
  const token = tokenFromReq(req);
  if (token) run('DELETE FROM sessions WHERE token = ?', [token]);
  clearSessionCookie(res);
}

function cleanupSessions() {
  try {
    run('DELETE FROM sessions WHERE expires_at <= ?', [nowISO()]);
  } catch {
    /* ignore */
  }
}

/* ---------------------------- حماية بسيطة من المحاولات المتكررة ---------------------------- */
const buckets = new Map();
function rateLimit(key, max = 20, windowMs = 10 * 60_000) {
  return (req, res, next) => {
    const id = `${key}:${(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0]}:${req.body?.phone || ''}`;
    const now = Date.now();
    const arr = (buckets.get(id) || []).filter((t) => now - t < windowMs);
    arr.push(now);
    buckets.set(id, arr);
    if (arr.length > max) return next(new ApiError(429, 'محاولات كثيرة، حاول مرة أخرى بعد قليل'));
    next();
  };
}

function audit(req, action, entity = null, entityId = null, meta = null) {
  try {
    const ip = (req?.headers['x-forwarded-for'] || req?.socket?.remoteAddress || '').toString().split(',')[0].trim();
    run('INSERT INTO audit_logs(user_id,action,entity,entity_id,meta,ip,created_at) VALUES(?,?,?,?,?,?,?)', [
      req?.user?.id || null,
      action,
      entity,
      entityId == null ? null : String(entityId),
      meta ? JSON.stringify(meta).slice(0, 4000) : null,
      ip,
      nowISO()
    ]);
  } catch {
    /* لا نوقف العملية بسبب سجل */
  }
}

module.exports = {
  COOKIE,
  hashPassword,
  verifyPassword,
  parseCookies,
  tokenFromReq,
  createSession,
  setSessionCookie,
  clearSessionCookie,
  userFromToken,
  userFromReq,
  publicUser,
  requireAuth,
  requireRole,
  optionalAuth,
  destroySession,
  cleanupSessions,
  rateLimit,
  audit
};
