'use strict';

const express = require('express');
const { all, get, run } = require('../db');
const { publicSettings } = require('../settings');
const { ApiError, asyncHandler, nowISO, normalizePhone, isEmail, truncate } = require('../utils');
const { rateLimit } = require('../auth');
const { captainView } = require('../serializers');
const { estimate, paymentMethods } = require('../pricing');
const notify = require('../notify');

const router = express.Router();

function approvedPopups() {
  const now = nowISO();
  return all(
    `SELECT * FROM popups WHERE active = 1
      AND (starts_at IS NULL OR starts_at = '' OR starts_at <= ?)
      AND (ends_at IS NULL OR ends_at = '' OR ends_at >= ?)
      ORDER BY id DESC`,
    [now, now]
  );
}

router.get(
  '/meta',
  asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const settings = publicSettings();
    const services = all('SELECT * FROM services ORDER BY sort, id');
    const vehicles = all('SELECT * FROM vehicles ORDER BY sort, id');
    const faqs = all('SELECT * FROM faqs WHERE active = 1 ORDER BY sort, id');
    const banners = all('SELECT * FROM banners WHERE active = 1 ORDER BY sort, id');
    const pages = all('SELECT key,title,active,updated_at FROM pages WHERE active = 1');
    const zones = all('SELECT * FROM zones WHERE active = 1');
    const stats = {
      online_captains: get(
        `SELECT COUNT(*) c FROM captains c JOIN users u ON u.id = c.user_id
         WHERE c.online = 1 AND c.available = 1 AND c.verified = 1 AND u.status = 'active'`
      ).c,
      completed_orders: get("SELECT COUNT(*) c FROM orders WHERE status = 'completed'").c,
      customers: get("SELECT COUNT(*) c FROM users WHERE role = 'customer' AND status = 'active'").c,
      rating: Number(get("SELECT COALESCE(AVG(rating),0) r FROM reviews WHERE status = 'published'").r || 0)
    };
    res.json({
      ok: true,
      app: {
        name: settings.site_name,
        name_en: settings.site_name_en,
        tagline: settings.tagline,
        version: settings.latest_app_version,
        server_time: nowISO()
      },
      settings,
      services,
      vehicles,
      faqs,
      banners,
      popups: approvedPopups(),
      pages,
      zones,
      stats,
      payment_methods: paymentMethods()
    });
  })
);

router.get('/services', (req, res) => {
  res.json({ ok: true, services: all('SELECT * FROM services ORDER BY sort, id'), vehicles: all('SELECT * FROM vehicles ORDER BY sort, id') });
});

router.get('/faqs', (req, res) => {
  res.json({ ok: true, faqs: all('SELECT * FROM faqs WHERE active = 1 ORDER BY sort, id') });
});

router.get('/banners', (req, res) => {
  const placement = req.query.placement;
  const rows = placement
    ? all('SELECT * FROM banners WHERE active = 1 AND placement = ? ORDER BY sort, id', [String(placement)])
    : all('SELECT * FROM banners WHERE active = 1 ORDER BY sort, id');
  res.json({ ok: true, banners: rows });
});

router.get('/pages/:key', (req, res, next) => {
  const page = get('SELECT * FROM pages WHERE key = ? AND active = 1', [String(req.params.key)]);
  if (!page) return next(new ApiError(404, 'الصفحة غير موجودة'));
  res.json({ ok: true, page });
});

router.get(
  '/captains',
  asyncHandler(async (req, res) => {
    const vehicle = req.query.vehicle ? String(req.query.vehicle) : null;
    const rows = all(
      `SELECT c.*, u.name, u.avatar, u.status
       FROM captains c JOIN users u ON u.id = c.user_id
       WHERE c.verified = 1 AND u.status = 'active' ${vehicle ? 'AND c.vehicle_type = ?' : ''}
       ORDER BY c.online DESC, c.available DESC, c.rating_avg DESC`,
      vehicle ? [vehicle] : []
    );
    const captains = rows.map((c) => {
      const v = captainView(c, 'public');
      delete v.phone;
      if (v.current_lat) v.current_lat = Math.round(v.current_lat * 1000) / 1000;
      if (v.current_lng) v.current_lng = Math.round(v.current_lng * 1000) / 1000;
      return v;
    });
    res.json({ ok: true, captains });
  })
);

router.get(
  '/reviews',
  asyncHandler(async (req, res) => {
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 12));
    const rows = all(
      `SELECT r.*, cu.name AS customer_name, ca.name AS captain_name
       FROM reviews r
       JOIN users cu ON cu.id = r.customer_id
       JOIN users ca ON ca.id = r.captain_id
       WHERE r.status = 'published'
       ORDER BY r.id DESC LIMIT ?`,
      [limit]
    );
    res.json({
      ok: true,
      reviews: rows.map((r) => ({
        id: r.id,
        rating: r.rating,
        comment: r.comment,
        created_at: r.created_at,
        customer_name: String(r.customer_name || '').split(' ')[0],
        captain_name: r.captain_name
      }))
    });
  })
);

router.post(
  '/estimate',
  rateLimit('estimate', 60, 10 * 60_000),
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    const quote = await estimate({
      serviceKey: String(b.service_key || b.serviceKey || ''),
      vehicleKey: String(b.vehicle_key || b.vehicleKey || 'motorcycle'),
      fromLat: b.from_lat,
      fromLng: b.from_lng,
      toLat: b.to_lat,
      toLng: b.to_lng
    });
    delete quote.commission;
    delete quote.commission_rate;
    quote.captain_net = undefined;
    delete quote.captain_net;
    res.json({ ok: true, quote });
  })
);

router.post(
  '/contact',
  rateLimit('contact', 8, 30 * 60_000),
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    if (b.website) return res.json({ ok: true }); // مصيدة سبام
    const name = String(b.name || '').trim();
    const phone = normalizePhone(b.phone);
    const email = String(b.email || '').trim();
    const subject = truncate(String(b.subject || 'رسالة من الموقع').trim(), 150);
    const body = truncate(String(b.body || '').trim(), 3000);
    if (name.length < 2) throw new ApiError(400, 'اكتب اسمك');
    if (!phone && !email) throw new ApiError(400, 'اكتب رقم هاتف أو بريد إلكتروني للتواصل');
    if (email && !isEmail(email)) throw new ApiError(400, 'البريد الإلكتروني غير صحيح');
    if (body.length < 5) throw new ApiError(400, 'اكتب تفاصيل رسالتك');
    const id = run('INSERT INTO contact_messages(name,phone,email,subject,body,status,created_at) VALUES(?,?,?,?,?,?,?)', [
      name,
      phone || null,
      email || null,
      subject,
      body,
      'new',
      nowISO()
    ]).lastInsertRowid;
    notify.pushAdmins({ title: 'رسالة جديدة من صفحة الاتصال', body: `${name}: ${truncate(body, 80)}`, link: '/admin.html#/messages', type: 'message' });
    res.status(201).json({ ok: true, id, message: 'تم إرسال رسالتك، هنتواصل معاك في أقرب وقت.' });
  })
);

router.get('/version', (req, res) => {
  const s = publicSettings();
  res.json({
    ok: true,
    latest: s.latest_app_version,
    min: s.min_app_version,
    force: String(s.force_update) === '1',
    notes: s.update_notes,
    android_url: s.android_url,
    ios_url: s.ios_url
  });
});

router.get('/health', (req, res) => res.json({ ok: true, at: nowISO(), uptime: process.uptime() }));

module.exports = router;
