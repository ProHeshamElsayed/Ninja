'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { get, all, run, tx, DATA_DIR } = require('../db');
const { requireRole, audit } = require('../auth');
const { ApiError, asyncHandler, nowISO, round2, toNum, parsePaging, truncate, rangeForPreset, dateKeyAdd, dayKeyOf } = require('../utils');
const { captainView, orderView, captainRequestView } = require('../serializers');
const oq = require('../orderQuery');
const notify = require('../notify');
const events = require('../events');

const router = express.Router();
router.use(requireRole('captain'));

const captainDocsDir = path.join(DATA_DIR, 'uploads', 'captain-documents');
fs.mkdirSync(captainDocsDir, { recursive: true });
const captainDocUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, captainDocsDir),
    filename: (req, file, cb) => {
      const ext = ['.png', '.jpg', '.jpeg', '.webp', '.pdf'].includes(path.extname(file.originalname || '').toLowerCase())
        ? path.extname(file.originalname).toLowerCase()
        : '.bin';
      cb(null, `captain-${req.user.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
    }
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!['image/png', 'image/jpeg', 'image/webp', 'application/pdf'].includes(file.mimetype)) {
      return cb(new ApiError(400, 'المستند يجب أن يكون صورة أو PDF'));
    }
    cb(null, true);
  }
});

function myCaptain(userId) {
  return get(
    `SELECT c.*, u.name, u.phone, u.email, u.avatar, u.status, u.created_at, u.address
     FROM captains c JOIN users u ON u.id = c.user_id WHERE c.user_id = ?`,
    [userId]
  );
}

router.get(
  '/documents',
  asyncHandler(async (req, res) => {
    const documents = all(
      `SELECT id, type, file_url, status, note, reviewed_at, created_at, updated_at
       FROM captain_documents WHERE captain_id = ? ORDER BY id DESC`,
      [req.user.id]
    );
    res.json({ ok: true, documents });
  })
);

router.post(
  '/documents',
  captainDocUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new ApiError(400, 'اختر ملف المستند أولًا');
    const allowed = ['national_id', 'criminal_record', 'driving_license', 'vehicle_license', 'vehicle_photo', 'selfie'];
    const type = String(req.body?.type || '');
    if (!allowed.includes(type)) throw new ApiError(400, 'نوع المستند غير صحيح');
    const fileUrl = `/uploads/captain-documents/${req.file.filename}`;
    const id = run(
      `INSERT INTO captain_documents(captain_id,type,file_url,status,created_at,updated_at)
       VALUES(?,?,?,'pending',?,?)`,
      [req.user.id, type, fileUrl, nowISO(), nowISO()]
    ).lastInsertRowid;
    notify.pushAdmins({
      title: 'مستند كابتن جديد للمراجعة',
      body: `${myCaptain(req.user.id)?.name || 'كابتن'} رفع مستندًا جديدًا`,
      link: '/admin.html#/captains',
      type: 'warning'
    });
    audit(req, 'captain.document.upload', 'captain_document', id, { type });
    res.status(201).json({ ok: true, document: get('SELECT * FROM captain_documents WHERE id = ?', [id]) });
  })
);

function activeTrip(userId) {
  const row = get(
    `SELECT id FROM orders WHERE captain_id = ? AND status IN ('accepted','arrived','in_progress') ORDER BY id DESC LIMIT 1`,
    [userId]
  );
  return row ? oq.getOrder(row.id) : null;
}

function pendingPayout(userId) {
  const row = get(
    `SELECT COALESCE(SUM(o.captain_net),0) AS v FROM orders o
     WHERE o.captain_id = ? AND o.status = 'completed' AND o.payment_method <> 'cash' AND o.payment_status = 'paid'
       AND NOT EXISTS (SELECT 1 FROM settlement_orders so WHERE so.order_id = o.id)`,
    [userId]
  );
  return round2(Number(row.v) || 0);
}

function requestsCount(cap) {
  return Number(
    get(
      `SELECT COUNT(*) c FROM orders WHERE status = 'pending' AND captain_id IS NULL AND vehicle_key = ?`,
      [cap.vehicle_type]
    ).c
  );
}

router.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const cap = myCaptain(req.user.id);
    if (!cap) throw new ApiError(404, 'ملف الكابتن غير موجود');
    const earnings = oq.earningsSummary(req.user.id);
    const current = activeTrip(req.user.id);
    const recent = oq.listOrders({
      where: ['o.captain_id = ?', "o.status = 'completed'"],
      params: [req.user.id],
      limit: 5
    });
    const unread = get('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND read_at IS NULL', [req.user.id]).c;
    const c = captainView(cap, 'captain', { viewerId: req.user.id });
    delete c.commission_due;
    res.json({
      ok: true,
      captain: c,
      earnings: {
        today: earnings.today.net,
        week: earnings.week.net,
        month: earnings.month.net,
        total: earnings.total.net,
        today_trips: earnings.today.trips,
        week_trips: earnings.week.trips,
        month_trips: earnings.month.trips,
        total_trips: earnings.total.trips,
        pending_payout: pendingPayout(req.user.id)
      },
      current_trip: current ? orderView(current, req.user) : null,
      requests_count: cap.online && cap.verified ? requestsCount(cap) : 0,
      recent_orders: recent.map((o) => orderView(o, req.user)),
      notifications_unread: Number(unread)
    });
  })
);

router.post(
  '/online',
  asyncHandler(async (req, res) => {
    const cap = myCaptain(req.user.id);
    if (!cap) throw new ApiError(404, 'ملف الكابتن غير موجود');
    const online = !!req.body?.online;
    if (online && !cap.verified) throw new ApiError(403, 'حسابك لسه قيد المراجعة — انتظر تفعيل الإدارة');
    if (!online && activeTrip(req.user.id)) throw new ApiError(400, 'لا يمكنك إيقاف الاستقبال أثناء رحلة نشطة');
    run('UPDATE captains SET online = ?, available = ?, last_seen = ? WHERE user_id = ?', [
      online ? 1 : 0,
      online ? 1 : 0,
      nowISO(),
      req.user.id
    ]);
    const updated = myCaptain(req.user.id);
    events.toPublic('captains:changed', {
      count: get(
        `SELECT COUNT(*) c FROM captains c JOIN users u ON u.id = c.user_id WHERE c.online = 1 AND c.available = 1 AND c.verified = 1 AND u.status = 'active'`
      ).c
    });
    if (online) {
      events.toCaptains('captain:online', { id: updated.id, name: updated.name });
    }
    audit(req, online ? 'captain.online' : 'captain.offline', 'captain', cap.id, null);
    res.json({ ok: true, online, captain: captainView(updated, 'captain', { viewerId: req.user.id }) });
  })
);

router.post(
  '/availability',
  asyncHandler(async (req, res) => {
    const cap = myCaptain(req.user.id);
    if (!cap) throw new ApiError(404, 'ملف الكابتن غير موجود');
    const available = !!req.body?.available;
    if (available && !cap.online) throw new ApiError(400, 'فعّل استقبال الطلبات أولًا');
    if (!available && activeTrip(req.user.id)) throw new ApiError(400, 'لا يمكنك تغيير التوفر أثناء رحلة نشطة');
    run('UPDATE captains SET available = ? WHERE user_id = ?', [available ? 1 : 0, req.user.id]);
    res.json({ ok: true, available });
  })
);

router.get(
  '/requests',
  asyncHandler(async (req, res) => {
    const cap = myCaptain(req.user.id);
    if (!cap) throw new ApiError(404, 'ملف الكابتن غير موجود');
    if (!cap.verified) return res.json({ ok: true, requests: [], message: 'حسابك قيد المراجعة' });
    if (!cap.online) return res.json({ ok: true, requests: [], message: 'فعّل استقبال الطلبات لعرض الطلبات المتاحة' });
    const rows = all(
      `${oq.ORDER_SELECT}
       WHERE o.status = 'pending' AND o.captain_id IS NULL AND o.vehicle_key = ?
       ORDER BY o.created_at DESC LIMIT 50`,
      [cap.vehicle_type]
    );
    res.json({ ok: true, requests: rows.map((o) => captainRequestView(o)), count: rows.length });
  })
);

router.post(
  '/orders/:id/accept',
  asyncHandler(async (req, res) => {
    const cap = myCaptain(req.user.id);
    if (!cap) throw new ApiError(404, 'ملف الكابتن غير موجود');
    if (!cap.verified) throw new ApiError(403, 'حسابك قيد المراجعة — لا يمكنك قبول الطلبات بعد');
    if (!cap.online) throw new ApiError(400, 'فعّل استقبال الطلبات أولًا');
    if (!cap.available) throw new ApiError(400, 'أنت غير متاح الآن');
    const current = activeTrip(req.user.id);
    if (current) throw new ApiError(400, 'لديك رحلة نشطة بالفعل — أكملها أولًا');
    const order = oq.getOrder(Number(req.params.id));
    if (!order) throw new ApiError(404, 'الطلب غير موجود');
    if (order.status !== 'pending' || order.captain_id) throw new ApiError(409, 'هذا الطلب تم قبوله بالفعل');
    if (order.vehicle_key !== cap.vehicle_type) throw new ApiError(400, 'هذا الطلب لا يناسب نوع مركبتك');

    const updated = tx(() => {
      const r = run(
        "UPDATE orders SET captain_id = ?, status = 'accepted', accepted_at = ? WHERE id = ? AND status = 'pending' AND captain_id IS NULL",
        [req.user.id, nowISO(), order.id]
      );
      if (!r.changes) throw new ApiError(409, 'هذا الطلب تم قبوله بالفعل');
      run('UPDATE captains SET available = 0 WHERE user_id = ?', [req.user.id]);
      oq.addEvent(order.id, 'accepted', 'قبل الكابتن الطلب', req.user.id);
      return oq.getOrder(order.id);
    });

    const view = orderView(updated, req.user);
    notify.push(updated.customer_id, {
      title: `كابتن في الطريق إليك 🛵`,
      body: `${cap.name} قبل طلبك ${updated.code}. تقدر تتابعه على الخريطة وتتواصل معاه.`,
      link: `/app.html#/order/${updated.id}`,
      type: 'order'
    });
    notify.pushAdmins({
      title: `تم قبول الطلب ${updated.code}`,
      body: `الكابتن ${cap.name} قبل الطلب.`,
      link: '/admin.html#/orders',
      type: 'order'
    });
    events.toCaptains('order:taken', { id: updated.id });
    events.toAdmins('order:new', view);
    notify.orderUpdated(updated, { id: updated.id, status: 'accepted', captain: view.captain });
    events.toOrder(updated.id, 'order:updated', { id: updated.id, status: 'accepted' });
    audit(req, 'order.accept', 'order', updated.id, { code: updated.code });

    res.json({ ok: true, order: view });
  })
);

router.post(
  '/orders/:id/status',
  asyncHandler(async (req, res) => {
    const order = oq.getOrder(Number(req.params.id));
    if (!order || order.captain_id !== req.user.id) throw new ApiError(404, 'الطلب غير موجود أو غير مسند إليك');
    const next = String(req.body?.status || '');
    const allowed = {
      accepted: ['arrived', 'in_progress'],
      arrived: ['in_progress'],
      in_progress: ['completed']
    };
    if (!allowed[order.status] || !allowed[order.status].includes(next)) {
      throw new ApiError(400, 'تغيير حالة الطلب غير مسموح');
    }
    if (next === 'completed' && order.delivery_otp) {
      const suppliedOtp = String(req.body?.delivery_otp || req.body?.otp || '').trim();
      if (!/^\d{4}$/.test(suppliedOtp) || suppliedOtp !== String(order.delivery_otp)) {
        throw new ApiError(400, 'كود التسليم غير صحيح — خذه من العميل بعد تسليم الطلب');
      }
    }
    const texts = {
      arrived: 'وصل الكابتن إلى مكان الاستلام',
      in_progress: 'بدأت الرحلة والكابتن في الطريق',
      completed: 'تم توصيل الطلب بنجاح'
    };
    tx(() => {
      if (next === 'completed') {
        run(
          `UPDATE orders SET status = 'completed', completed_at = ?, otp_verified_at = CASE WHEN delivery_otp IS NOT NULL THEN ? ELSE otp_verified_at END,
             payment_status = CASE WHEN payment_method = 'cash' THEN 'paid' ELSE payment_status END
           WHERE id = ?`,
          [nowISO(), nowISO(), order.id]
        );
        run('UPDATE captains SET total_trips = total_trips + 1, available = 1, last_seen = ? WHERE user_id = ?', [
          nowISO(),
          req.user.id
        ]);
        oq.recalcCaptain(req.user.id);
      } else {
        run('UPDATE orders SET status = ? WHERE id = ?', [next, order.id]);
      }
      oq.addEvent(order.id, next, texts[next], req.user.id);
    });

    const full = oq.getOrder(order.id);
    notify.push(order.customer_id, {
      title: texts[next],
      body: `الطلب ${order.code} — ${texts[next]}`,
      link: `/app.html#/order/${order.id}`,
      type: next === 'completed' ? 'success' : 'info'
    });
    if (next === 'completed') {
      notify.pushAdmins({
        title: `تم إتمام الطلب ${order.code}`,
        body: `الدفع: ${full.payment_method} — قيمة الطلب ${full.price} — عمولة المنصة ${full.commission}`,
        link: '/admin.html#/orders',
        type: 'money'
      });
      notify.push(order.customer_id, {
        title: 'قيّم رحلتك معنا ⭐',
        body: 'رأيك بيساعدنا نطور الخدمة. قيّم الكابتن من صفحة الطلب.',
        link: `/app.html#/order/${order.id}`,
        type: 'info'
      });
    }
    notify.orderUpdated(full, { id: order.id, status: next, captain: full.captain_id ? { lat: full.captain_lat, lng: full.captain_lng } : null });
    events.toOrder(order.id, 'order:updated', { id: order.id, status: next });
    audit(req, `order.${next}`, 'order', order.id, { code: order.code });

    res.json({ ok: true, order: orderView(full, req.user) });
  })
);

router.post(
  '/orders/:id/abandon',
  asyncHandler(async (req, res) => {
    const order = oq.getOrder(Number(req.params.id));
    if (!order || order.captain_id !== req.user.id) throw new ApiError(404, 'الطلب غير موجود أو غير مسند إليك');
    if (!['accepted', 'arrived'].includes(order.status)) throw new ApiError(400, 'لا يمكن الاعتذار عن الطلب بعد بدء الرحلة');
    const reason = truncate(String(req.body?.reason || 'اعتذر الكابتن عن الطلب').trim(), 300);
    tx(() => {
      run("UPDATE orders SET captain_id = NULL, status = 'pending', accepted_at = NULL WHERE id = ?", [order.id]);
      run('UPDATE captains SET available = 1 WHERE user_id = ?', [req.user.id]);
      oq.addEvent(order.id, 'returned', `تم إرجاع الطلب للمتاح: ${reason}`, req.user.id);
    });
    const full = oq.getOrder(order.id);
    notify.push(order.customer_id, {
      title: 'جاري البحث عن كابتن آخر',
      body: `الطلب ${order.code}: ${reason}. الطلب متاح لكباتن آخرين الآن.`,
      link: `/app.html#/order/${order.id}`,
      type: 'warning'
    });
    notify.pushAdmins({ title: `اعتذار كابتن عن الطلب ${order.code}`, body: reason, link: '/admin.html#/orders', type: 'warning' });
    events.toCaptains('order:new', captainRequestView(full));
    notify.orderUpdated(full, { id: order.id, status: 'pending' });
    audit(req, 'order.abandon', 'order', order.id, { reason });
    res.json({ ok: true });
  })
);

router.get(
  '/orders',
  asyncHandler(async (req, res) => {
    const { limit, offset, page } = parsePaging(req, 20);
    const where = ['o.captain_id = ?'];
    const params = [req.user.id];
    const status = String(req.query.status || '');
    if (status && ['completed', 'cancelled', 'accepted', 'arrived', 'in_progress'].includes(status)) {
      where.push('o.status = ?');
      params.push(status);
    }
    const rows = oq.listOrders({ where, params, limit, offset });
    const total = oq.countOrders(where, params);
    res.json({ ok: true, orders: rows.map((o) => orderView(o, req.user)), total: Number(total), page, limit });
  })
);

router.get(
  '/orders/:id',
  asyncHandler(async (req, res) => {
    const order = oq.getOrder(Number(req.params.id));
    if (!order || order.captain_id !== req.user.id) throw new ApiError(404, 'الطلب غير موجود أو غير مسند إليك');
    res.json({ ok: true, order: orderView(order, req.user), events: oq.eventsForOrder(order.id) });
  })
);

router.get(
  '/earnings',
  asyncHandler(async (req, res) => {
    const preset = String(req.query.preset || 'week');
    const range = rangeForPreset(preset, req.query.from, req.query.to);
    const rows = all(
      `SELECT * FROM orders WHERE captain_id = ? AND status = 'completed' AND completed_at >= ? AND completed_at < ?
       ORDER BY completed_at ASC`,
      [req.user.id, range.startISO, range.endISO]
    );
    const byDay = new Map();
    let total = 0;
    let cash = 0;
    let online = 0;
    for (const o of rows) {
      const net = Number(o.captain_net) || 0;
      const key = dayKeyOf(o.completed_at) || '—';
      if (!byDay.has(key)) byDay.set(key, { day: key, net: 0, trips: 0 });
      const d = byDay.get(key);
      d.net = round2(d.net + net);
      d.trips += 1;
      total += net;
      if (o.payment_method === 'cash') cash += net;
      else online += net;
    }
    const settled = get(
      `SELECT COALESCE(SUM(net),0) v FROM settlements WHERE captain_id = ? AND direction = 'payout' AND status = 'paid'`,
      [req.user.id]
    );
    res.json({
      ok: true,
      range: { start: range.startKey, end: range.endKey, label: range.label },
      summary: {
        net: round2(total),
        trips: rows.length,
        cash_net: round2(cash),
        online_net: round2(online),
        pending_payout: pendingPayout(req.user.id),
        paid_out_total: round2(Number(settled.v) || 0)
      },
      days: [...byDay.values()],
      orders: rows.map((o) => orderView(o, req.user))
    });
  })
);

router.get(
  '/settlements',
  asyncHandler(async (req, res) => {
    const rows = all(
      `SELECT id, period_start, period_end, orders_count, net AS amount, method, status, note, created_at, paid_at
       FROM settlements WHERE captain_id = ? AND direction = 'payout' ORDER BY id DESC LIMIT 100`,
      [req.user.id]
    );
    res.json({ ok: true, settlements: rows, pending_payout: pendingPayout(req.user.id) });
  })
);

router.get(
  '/reviews',
  asyncHandler(async (req, res) => {
    const { limit, offset } = parsePaging(req, 30);
    const rows = all(
      `SELECT r.*, u.name AS customer_name FROM reviews r JOIN users u ON u.id = r.customer_id
       WHERE r.captain_id = ? ORDER BY r.id DESC LIMIT ? OFFSET ?`,
      [req.user.id, limit, offset]
    );
    const summary = get(
      `SELECT COUNT(*) c, COALESCE(AVG(rating),0) avg FROM reviews WHERE captain_id = ? AND status = 'published'`,
      [req.user.id]
    );
    res.json({
      ok: true,
      reviews: rows,
      summary: { count: Number(summary.c) || 0, avg: round2(Number(summary.avg) || 0) }
    });
  })
);

router.post(
  '/location',
  asyncHandler(async (req, res) => {
    const lat = toNum(req.body?.lat, NaN);
    const lng = toNum(req.body?.lng, NaN);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      throw new ApiError(400, 'إحداثيات غير صحيحة');
    }
    run('UPDATE captains SET current_lat = ?, current_lng = ?, last_seen = ? WHERE user_id = ?', [
      lat,
      lng,
      nowISO(),
      req.user.id
    ]);
    const trip = activeTrip(req.user.id);
    if (trip) {
      const payload = { order_id: trip.id, lat, lng, at: nowISO() };
      events.toOrder(trip.id, 'captain:location', payload);
      events.toUser(trip.customer_id, 'captain:location', payload);
      events.toAdmins('captain:location', { captain_id: req.user.id, ...payload });
    }
    events.toPublic('captain:location', { captain_id: req.user.id, lat, lng });
    res.json({ ok: true });
  })
);

router.get(
  '/notifications',
  asyncHandler(async (req, res) => {
    const { limit, offset } = parsePaging(req, 30, 100);
    const rows = all('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT ? OFFSET ?', [req.user.id, limit, offset]);
    const unread = get('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND read_at IS NULL', [req.user.id]).c;
    res.json({ ok: true, notifications: rows, unread: Number(unread) });
  })
);

router.post(
  '/notifications/read',
  asyncHandler(async (req, res) => {
    const id = req.body?.id ? Number(req.body.id) : null;
    if (id) run('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ?', [nowISO(), id, req.user.id]);
    else run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', [nowISO(), req.user.id]);
    res.json({ ok: true });
  })
);

module.exports = { router, myCaptain, activeTrip, pendingPayout };
