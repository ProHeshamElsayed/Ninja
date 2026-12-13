'use strict';

const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');

const { all, get, DATA_DIR } = require('./src/db');
const { seedAll } = require('./src/seed');
const { cleanupSessions } = require('./src/auth');
const { getSettings } = require('./src/settings');
const { ApiError } = require('./src/utils');
const realtime = require('./src/realtime');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');

seedAll();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), microphone=(), camera=()');
  if (process.env.COOKIE_SECURE === '1') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

/* ------------------------------ الصفحات والملفات ------------------------------ */
const staticOptions = {
  etag: true,
  lastModified: true,
  setHeaders(res, filePath) {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.html' || ext === '.webmanifest' || filePath.endsWith('sw.js')) {
      res.setHeader('Cache-Control', 'no-cache');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=604800');
    }
  }
};
app.use(express.static(PUBLIC_DIR, staticOptions));
app.use('/uploads', express.static(path.join(DATA_DIR, 'uploads'), { maxAge: '7d', fallthrough: true }));

/* ------------------------------ واجهات API ------------------------------ */
app.use('/api/auth', require('./src/routes/auth').router);
app.use('/api', require('./src/routes/public'));
app.use('/api/customer', require('./src/routes/customer'));
app.use('/api/captain', require('./src/routes/captain').router);
app.use('/api/admin', require('./src/routes/admin'));
app.use('/api/chat', require('./src/routes/chat').router);

/* نقطة فحص خفيفة لخدمات الاستضافة والمراقبة — لا تحتاج تسجيل دخول */
app.get('/health', (req, res) => {
  res.status(200).json({
    ok: true,
    service: 'ninja-delivery',
    status: 'healthy',
    time: new Date().toISOString()
  });
});

app.get('/api', (req, res) => {
  res.json({
    ok: true,
    name: 'NINJA Delivery API',
    version: getSettings().latest_app_version,
    docs: '/README.md',
    time: new Date().toISOString()
  });
});

/* صفحات مختصرة */
app.get('/app', (req, res) => res.redirect('/app.html'));
app.get('/admin', (req, res) => res.redirect('/admin.html'));
app.get('/captain', (req, res) => res.redirect('/captain.html'));
app.get('/login', (req, res) => res.redirect('/login.html'));
app.get('/register', (req, res) => res.redirect('/register.html'));

app.use('/api', (req, res) => res.status(404).json({ ok: false, error: 'المسار غير موجود' }));

app.use((req, res, next) => {
  if (req.method === 'GET' && req.accepts('html')) {
    return res.status(404).sendFile(path.join(PUBLIC_DIR, '404.html'), (err) => {
      if (err) res.status(404).send('الصفحة غير موجودة');
    });
  }
  next();
});

/* ------------------------------ معالجة الأخطاء ------------------------------ */
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  let status = err.status || 500;
  let message = err.message || 'حدث خطأ غير متوقع';
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    status = 400;
    message = 'بيانات غير صالحة';
  }
  if (err.code === 'LIMIT_FILE_SIZE') {
    status = 400;
    message = 'حجم الملف أكبر من 5 ميجابايت';
  }
  if (String(err.message || '').includes('UNIQUE constraint failed')) {
    status = 409;
    message = 'هذه البيانات مسجلة بالفعل';
  }
  if (status >= 500) console.error('[api-error]', err);
  res.status(status).json({ ok: false, error: message, details: err.details || undefined });
});

const server = http.createServer(app);
const io = realtime.init(server);

cleanupSessions();
setInterval(cleanupSessions, 60 * 60 * 1000).unref();

server.listen(PORT, HOST, () => {
  const settings = getSettings();
  console.log('');
  console.log('  🥷  نينجا — NINJA Delivery');
  console.log(`  ✅  يعمل الآن على: http://localhost:${PORT}`);
  console.log(`  🧭  لوحة التحكم:   http://localhost:${PORT}/admin.html`);
  console.log(`  👤  العميل:        http://localhost:${PORT}/app.html`);
  console.log(`  🏍️  الكابتن:       http://localhost:${PORT}/captain.html`);
  console.log(`  🌐  الموقع:        http://localhost:${PORT}/`);
  console.log(`  ⚙️  SQLite:        ${path.join(DATA_DIR, 'delevary.db')}`);
  console.log(`  🕒  ${new Date().toLocaleString('ar-EG')}`);
  console.log('');
  const demo = all("SELECT role, phone FROM users WHERE phone IN ('01000000000','01011111111','01033333333')");
  if (demo.length) {
    console.log('  🔑 حسابات تجريبية:');
    for (const u of demo) {
      const pwd = u.role === 'admin' ? 'admin123' : u.role === 'captain' ? 'captain123' : 'customer123';
      console.log(`     ${u.role.padEnd(8)} ${u.phone} / ${pwd}`);
    }
    console.log('');
  }
});

function shutdown(signal) {
  console.log(`\n${signal} — إيقاف الخادم...`);
  io.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

module.exports = { app, server, io };
