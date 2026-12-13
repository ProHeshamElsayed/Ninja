'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { db, all, get, run, tx, DATA_DIR } = require('../db');
const { requireRole, audit } = require('../auth');
const { getSettings, setSettings } = require('../settings');
const {
  ApiError,
  asyncHandler,
  nowISO,
  round2,
  toInt,
  toNum,
  parsePaging,
  truncate,
  rangeForPreset,
  cairoStartISO,
  dateKeyAdd,
  dayKeyOf
} = require('../utils');
const { orderView, captainView, reviewView, ORDER_STATUS, PAYMENT_STATUS, PAYMENT_METHODS } = require('../serializers');
const oq = require('../orderQuery');
const notify = require('../notify');
const events = require('../events');
const { pendingPayout } = require('./captain');

const router = express.Router();
router.use(requireRole('admin'));

const statusList = Object.keys(ORDER_STATUS);
const paymentStatusList = Object.keys(PAYMENT_STATUS);

/* ------------------------------- رفع الصور ------------------------------- */
const uploadDir = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = (path.extname(file.originalname || '') || '.png').toLowerCase();
    const safe = ['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext) ? ext : '.png';
    cb(null, `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${safe}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!/^image\//.test(file.mimetype || '')) return cb(new Error('الملف يجب أن يكون صورة'));
    cb(null, true);
  }
});

router.post(
  '/upload',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new ApiError(400, 'لم يتم اختيار صورة');
    const url = `/uploads/${req.file.filename}`;
    audit(req, 'upload.image', 'file', req.file.filename, { size: req.file.size });
    res.status(201).json({ ok: true, url });
  })
);

/* ------------------------------- لوحة المعلومات ------------------------------- */
router.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const today = rangeForPreset('today');
    const month = rangeForPreset('month');
    const todayStats = get(
      `SELECT COUNT(*) c, COALESCE(SUM(price),0) gross, COALESCE(SUM(commission),0) commission, COALESCE(SUM(captain_net),0) net
       FROM orders WHERE status = 'completed' AND completed_at >= ? AND completed_at < ?`,
      [today.startISO, today.endISO]
    );
    const monthStats = get(
      `SELECT COUNT(*) c, COALESCE(SUM(price),0) gross, COALESCE(SUM(commission),0) commission, COALESCE(SUM(captain_net),0) net
       FROM orders WHERE status = 'completed' AND completed_at >= ? AND completed_at < ?`,
      [month.startISO, month.endISO]
    );
    const allStats = get(
      `SELECT COUNT(*) c, COALESCE(SUM(price),0) gross, COALESCE(SUM(commission),0) commission, COALESCE(SUM(captain_net),0) net
       FROM orders WHERE status = 'completed'`
    );
    const counts = get(
      `SELECT
        (SELECT COUNT(*) FROM orders) total_orders,
        (SELECT COUNT(*) FROM orders WHERE status IN ('pending','accepted','arrived','in_progress')) active_orders,
        (SELECT COUNT(*) FROM orders WHERE status = 'pending') pending_orders,
        (SELECT COUNT(*) FROM orders WHERE status = 'completed') completed_orders,
        (SELECT COUNT(*) FROM orders WHERE status = 'cancelled') cancelled_orders,
        (SELECT COUNT(*) FROM users WHERE role = 'customer' AND status = 'active') customers,
        (SELECT COUNT(*) FROM users WHERE role = 'captain' AND status = 'active') captains,
        (SELECT COUNT(*) FROM captains c JOIN users u ON u.id = c.user_id WHERE c.online = 1 AND c.verified = 1 AND u.status = 'active') online_captains,
        (SELECT COUNT(*) FROM orders WHERE payment_status = 'pending_review') pending_payments,
        (SELECT COALESCE(SUM(price),0) FROM orders WHERE payment_status = 'pending_review') pending_payments_value,
        (SELECT COUNT(*) FROM contact_messages WHERE status = 'new') new_messages`
    );
    const outstanding = get(
      `SELECT
        (SELECT COALESCE(SUM(o.commission),0) FROM orders o
          WHERE o.status='completed' AND o.payment_method='cash'
            AND NOT EXISTS (SELECT 1 FROM settlement_orders so WHERE so.order_id=o.id)) commission,
        (SELECT COALESCE(SUM(o.captain_net),0) FROM orders o
          WHERE o.status='completed' AND o.payment_method<>'cash' AND o.payment_status='paid'
            AND NOT EXISTS (SELECT 1 FROM settlement_orders so WHERE so.order_id=o.id)) payout`
    );
    const recent = oq.listOrders({ limit: 8 });
    const topCaptains = all(
      `SELECT u.id, u.name, COUNT(*) trips, COALESCE(SUM(o.captain_net),0) net, cp.rating_avg
       FROM orders o JOIN users u ON u.id = o.captain_id LEFT JOIN captains cp ON cp.user_id = u.id
       WHERE o.status = 'completed' AND o.completed_at >= ? GROUP BY u.id ORDER BY net DESC LIMIT 5`,
      [rangeForPreset('month').startISO]
    );
    const weekStart = cairoStartISO(dateKeyAdd(rangeForPreset('today').startKey, -6));
    const seriesRows = all(
      `SELECT completed_at, price, commission, captain_net FROM orders
       WHERE status='completed' AND completed_at >= ? ORDER BY completed_at`,
      [weekStart]
    );
    const seriesMap = new Map();
    for (let i = 0; i < 7; i++) {
      const key = dateKeyAdd(rangeForPreset('today').startKey, -6 + i);
      seriesMap.set(key, { day: key, gross: 0, commission: 0, net: 0, trips: 0 });
    }
    for (const r of seriesRows) {
      const key = dayKeyOf(r.completed_at);
      if (!seriesMap.has(key)) continue;
      const d = seriesMap.get(key);
      d.gross = round2(d.gross + Number(r.price));
      d.commission = round2(d.commission + Number(r.commission));
      d.net = round2(d.net + Number(r.captain_net));
      d.trips += 1;
    }
    const byMethod = all(
      `SELECT payment_method, COUNT(*) c, COALESCE(SUM(price),0) gross FROM orders WHERE status='completed' GROUP BY payment_method`
    );
    res.json({
      ok: true,
      today: { orders: Number(todayStats.c), gross: round2(todayStats.gross), commission: round2(todayStats.commission), net: round2(todayStats.net) },
      month: { orders: Number(monthStats.c), gross: round2(monthStats.gross), commission: round2(monthStats.commission), net: round2(monthStats.net) },
      totals: { orders: Number(allStats.c), gross: round2(allStats.gross), commission: round2(allStats.commission), net: round2(allStats.net) },
      counts: {
        total_orders: Number(counts.total_orders),
        active_orders: Number(counts.active_orders),
        pending_orders: Number(counts.pending_orders),
        completed_orders: Number(counts.completed_orders),
        cancelled_orders: Number(counts.cancelled_orders),
        customers: Number(counts.customers),
        captains: Number(counts.captains),
        online_captains: Number(counts.online_captains),
        pending_payments: Number(counts.pending_payments),
        new_messages: Number(counts.new_messages)
      },
      pending_payments_value: round2(counts.pending_payments_value),
      outstanding: { commission: round2(outstanding.commission), payout: round2(outstanding.payout) },
      recent_orders: recent.map((o) => orderView(o, req.user)),
      top_captains: topCaptains.map((c) => ({ ...c, net: round2(c.net) })),
      series: [...seriesMap.values()],
      payment_methods: byMethod.map((m) => ({
        key: m.payment_method,
        label: PAYMENT_METHODS[m.payment_method] || m.payment_method,
        count: Number(m.c),
        gross: round2(m.gross)
      }))
    });
  })
);

/* ------------------------------- الطلبات ------------------------------- */
function ordersQuery(req) {
  const where = [];
  const params = [];
  const status = String(req.query.status || '').trim();
  if (status && status !== 'all') {
    const list = status
      .split(',')
      .map((s) => s.trim())
      .filter((s) => statusList.includes(s));
    if (status === 'active') where.push("(o.status IN ('pending','accepted','arrived','in_progress'))");
    else if (list.length) {
      where.push(`o.status IN (${list.map(() => '?').join(',')})`);
      params.push(...list);
    }
  }
  const q = String(req.query.q || '').trim();
  if (q) {
    where.push('(o.code LIKE ? OR o.from_address LIKE ? OR o.to_address LIKE ? OR cu.name LIKE ? OR cu.phone LIKE ? OR ca.name LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (req.query.payment_status && paymentStatusList.includes(String(req.query.payment_status))) {
    where.push('o.payment_status = ?');
    params.push(String(req.query.payment_status));
  }
  if (req.query.payment_method) {
    where.push('o.payment_method = ?');
    params.push(String(req.query.payment_method));
  }
  if (req.query.captain_id) {
    where.push('o.captain_id = ?');
    params.push(toInt(req.query.captain_id));
  }
  if (req.query.customer_id) {
    where.push('o.customer_id = ?');
    params.push(toInt(req.query.customer_id));
  }
  if (req.query.from || req.query.to) {
    const range = rangeForPreset('custom', req.query.from, req.query.to);
    where.push('o.created_at >= ? AND o.created_at < ?');
    params.push(range.startISO, range.endISO);
  }
  return { where, params };
}

const ORDERS_FROM = `FROM orders o
  LEFT JOIN users cu ON cu.id = o.customer_id
  LEFT JOIN users ca ON ca.id = o.captain_id`;

router.get(
  '/orders',
  asyncHandler(async (req, res) => {
    const { limit, offset, page } = parsePaging(req, 20);
    const { where, params } = ordersQuery(req);
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = oq.listOrders({ where, params, limit, offset });
    const total = Number(get(`SELECT COUNT(*) c ${ORDERS_FROM} ${clause}`, params).c);
    const statusCounts = all('SELECT status, COUNT(*) c FROM orders GROUP BY status');
    res.json({
      ok: true,
      orders: rows.map((o) => orderView(o, req.user)),
      total,
      page,
      limit,
      status_counts: Object.fromEntries(statusCounts.map((r) => [r.status, Number(r.c)]))
    });
  })
);

router.get(
  '/orders/:id',
  asyncHandler(async (req, res) => {
    const order = oq.getOrder(Number(req.params.id));
    if (!order) throw new ApiError(404, 'الطلب غير موجود');
    const messages = all(
      `SELECT m.*, u.name AS sender_name, u.role AS sender_role FROM messages m
       JOIN users u ON u.id = m.sender_id WHERE m.order_id = ? AND m.kind = 'chat' ORDER BY m.id ASC`,
      [order.id]
    );
    res.json({ ok: true, order: orderView(order, req.user), events: oq.eventsForOrder(order.id), messages });
  })
);

router.patch(
  '/orders/:id',
  asyncHandler(async (req, res) => {
    const order = oq.getOrder(Number(req.params.id));
    if (!order) throw new ApiError(404, 'الطلب غير موجود');
    const b = req.body || {};
    const sets = [];
    const params = [];
    let captainChanged = false;
    let newStatus = null;

    if (b.status !== undefined) {
      const st = String(b.status);
      if (!statusList.includes(st)) throw new ApiError(400, 'حالة غير صحيحة');
      newStatus = st;
      sets.push('status = ?');
      params.push(st);
      if (st === 'completed' && order.status !== 'completed') {
        sets.push('completed_at = ?');
        params.push(nowISO());
        if (order.payment_method === 'cash') {
          sets.push('payment_status = ?');
          params.push('paid');
        }
      }
      if (st === 'cancelled' && order.status !== 'cancelled') {
        sets.push('cancelled_at = ?');
        params.push(nowISO());
        sets.push('cancel_reason = ?');
        params.push(truncate(String(b.cancel_reason || 'ألغي بواسطة الإدارة'), 300));
      }
    }

    if (b.captain_id !== undefined) {
      if (b.captain_id === null || b.captain_id === '') {
        sets.push('captain_id = NULL');
      } else {
        const captainUser = get("SELECT * FROM users WHERE id = ? AND role = 'captain'", [toInt(b.captain_id)]);
        if (!captainUser) throw new ApiError(400, 'الكابتن غير موجود');
        const cap = get('SELECT * FROM captains WHERE user_id = ?', [captainUser.id]);
        if (!cap || !cap.verified) throw new ApiError(400, 'حساب الكابتن غير مفعّل');
        sets.push('captain_id = ?');
        params.push(captainUser.id);
        captainChanged = true;
        if (!newStatus && order.status === 'pending') {
          sets.push("status = 'accepted'");
          newStatus = 'accepted';
          sets.push('accepted_at = ?');
          params.push(nowISO());
        }
        run('UPDATE captains SET available = 0 WHERE user_id = ?', [captainUser.id]);
      }
    }

    if (b.payment_status !== undefined) {
      const ps = String(b.payment_status);
      if (!paymentStatusList.includes(ps)) throw new ApiError(400, 'حالة دفع غير صحيحة');
      sets.push('payment_status = ?');
      params.push(ps);
    }
    if (b.payment_ref !== undefined) {
      sets.push('payment_ref = ?');
      params.push(truncate(String(b.payment_ref), 120));
    }
    if (b.payment_method !== undefined) {
      if (!PAYMENT_METHODS[b.payment_method]) throw new ApiError(400, 'طريقة دفع غير صحيحة');
      sets.push('payment_method = ?');
      params.push(String(b.payment_method));
    }
    if (b.admin_notes !== undefined) {
      sets.push('admin_notes = ?');
      params.push(truncate(String(b.admin_notes), 2000));
    }
    if (!sets.length) throw new ApiError(400, 'لا يوجد تغييرات');

    const prevCaptain = order.captain_id;
    tx(() => {
      run(`UPDATE orders SET ${sets.join(', ')} WHERE id = ?`, [...params, order.id]);
      if (newStatus === 'completed' && order.status !== 'completed' && (b.captain_id || order.captain_id)) {
        const capUserId = b.captain_id || order.captain_id;
        run('UPDATE captains SET total_trips = total_trips + 1, available = 1 WHERE user_id = ?', [capUserId]);
        oq.recalcCaptain(capUserId);
      }
      if (newStatus === 'cancelled' && prevCaptain) {
        run('UPDATE captains SET available = 1 WHERE user_id = ?', [prevCaptain]);
        oq.recalcCaptain(prevCaptain);
      }
      if (newStatus) oq.addEvent(order.id, newStatus, `تحديث إداري: ${ORDER_STATUS[newStatus]}`, req.user.id);
    });

    const full = oq.getOrder(order.id);
    if (newStatus && newStatus !== order.status) {
      const msgs = {
        accepted: 'تم قبول طلبك وتعيين كابتن',
        arrived: 'الكابتن وصل لمكان الاستلام',
        in_progress: 'بدأت الرحلة',
        completed: 'تم توصيل الطلب بنجاح',
        cancelled: 'تم إلغاء الطلب'
      };
      notify.push(full.customer_id, {
        title: msgs[newStatus] || 'تحديث على طلبك',
        body: `الطلب ${full.code}: ${msgs[newStatus] || ''}`,
        link: `/app.html#/order/${full.id}`,
        type: newStatus === 'completed' ? 'success' : newStatus === 'cancelled' ? 'warning' : 'info'
      });
      if (full.captain_id) {
        notify.push(full.captain_id, {
          title: `تحديث الطلب ${full.code}`,
          body: msgs[newStatus] || '',
          link: '/captain.html',
          type: 'info'
        });
      }
    }
    if (b.payment_status === 'paid') {
      notify.push(full.customer_id, {
        title: 'تم تأكيد الدفع ✅',
        body: `تم تأكيد دفع الطلب ${full.code}. شكرًا لك.`,
        link: `/app.html#/order/${full.id}`,
        type: 'success'
      });
      if (full.captain_id) {
        notify.push(full.captain_id, {
          title: 'تم تأكيد دفع الطلب',
          body: `الطلب ${full.code} أصبح مدفوعًا عبر ${PAYMENT_METHODS[full.payment_method] || full.payment_method}.`,
          link: '/captain.html',
          type: 'money'
        });
      }
    }
    notify.orderUpdated(full, { id: full.id, status: full.status });
    audit(req, 'admin.order.update', 'order', full.id, { status: newStatus, payment_status: b.payment_status, captain: captainChanged });
    res.json({ ok: true, order: orderView(full, req.user) });
  })
);

/* ------------------------------- الكباتن ------------------------------- */
const CAPTAIN_SELECT = `
SELECT c.*, u.name, u.phone, u.email, u.avatar, u.status, u.address, u.created_at, u.notes,
  (SELECT COUNT(*) FROM orders o WHERE o.captain_id = u.id AND o.status = 'completed') AS trips_done,
  (SELECT COALESCE(SUM(o.captain_net),0) FROM orders o WHERE o.captain_id = u.id AND o.status = 'completed') AS net_earnings,
  (SELECT COALESCE(SUM(o.commission),0) FROM orders o WHERE o.captain_id = u.id AND o.status = 'completed') AS commission_total,
  (SELECT COALESCE(SUM(o.price),0) FROM orders o WHERE o.captain_id = u.id AND o.status = 'completed') AS gross_total,
  (SELECT COUNT(*) FROM captain_documents d WHERE d.captain_id = u.id) AS documents_total,
  (SELECT COUNT(*) FROM captain_documents d WHERE d.captain_id = u.id AND d.status = 'pending') AS documents_pending,
  (SELECT COALESCE(MAX(o.created_at),'') FROM orders o WHERE o.captain_id = u.id) AS last_order_at
FROM captains c JOIN users u ON u.id = c.user_id`;

function captainAdminView(c) {
  return {
    id: c.id,
    user_id: c.user_id,
    name: c.name,
    phone: c.phone,
    email: c.email,
    avatar: c.avatar,
    status: c.status,
    address: c.address,
    city: c.city,
    vehicle_type: c.vehicle_type,
    plate_number: c.plate_number,
    license_number: c.license_number,
    vehicle_model: c.vehicle_model,
    vehicle_color: c.vehicle_color,
    online: !!c.online,
    available: !!c.available,
    verified: !!c.verified,
    rating_avg: round2(c.rating_avg),
    rating_count: Number(c.rating_count) || 0,
    total_trips: Number(c.total_trips) || 0,
    trips_done: Number(c.trips_done) || 0,
    net_earnings: round2(c.net_earnings),
    commission_total: round2(c.commission_total),
    gross_total: round2(c.gross_total),
    commission_due: round2(c.commission_due),
    documents_total: Number(c.documents_total) || 0,
    documents_pending: Number(c.documents_pending) || 0,
    lat: c.current_lat,
    lng: c.current_lng,
    last_seen: c.last_seen,
    last_order_at: c.last_order_at,
    bio: c.bio,
    notes: c.notes,
    created_at: c.created_at
  };
}

router.get(
  '/captains',
  asyncHandler(async (req, res) => {
    const { limit, offset, page } = parsePaging(req, 20);
    const where = [];
    const params = [];
    if (req.query.q) {
      where.push('(u.name LIKE ? OR u.phone LIKE ? OR c.plate_number LIKE ? OR c.license_number LIKE ?)');
      params.push(`%${req.query.q}%`, `%${req.query.q}%`, `%${req.query.q}%`, `%${req.query.q}%`);
    }
    if (req.query.status) {
      where.push('u.status = ?');
      params.push(String(req.query.status));
    }
    if (req.query.online === '1' || req.query.online === '0') {
      where.push('c.online = ?');
      params.push(toInt(req.query.online));
    }
    if (req.query.verified === '1' || req.query.verified === '0') {
      where.push('c.verified = ?');
      params.push(toInt(req.query.verified));
    }
    if (req.query.vehicle) {
      where.push('c.vehicle_type = ?');
      params.push(String(req.query.vehicle));
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = all(`${CAPTAIN_SELECT} ${clause} ORDER BY c.online DESC, u.created_at DESC LIMIT ? OFFSET ?`, [...params, limit, offset]);
    const total = get(`SELECT COUNT(*) c FROM captains c JOIN users u ON u.id = c.user_id ${clause}`, params).c;
    res.json({ ok: true, captains: rows.map(captainAdminView), total: Number(total), page, limit });
  })
);

router.get(
  '/captains/:id',
  asyncHandler(async (req, res) => {
    const cap = get(`${CAPTAIN_SELECT} WHERE c.id = ?`, [toInt(req.params.id)]);
    if (!cap) throw new ApiError(404, 'الكابتن غير موجود');
    const orders = oq.listOrders({ where: ['o.captain_id = ?'], params: [cap.user_id], limit: 12 });
    const reviews = all(
      `SELECT r.*, u.name AS customer_name FROM reviews r JOIN users u ON u.id = r.customer_id
       WHERE r.captain_id = ? ORDER BY r.id DESC LIMIT 20`,
      [cap.user_id]
    );
    const settlements = all('SELECT * FROM settlements WHERE captain_id = ? ORDER BY id DESC LIMIT 20', [cap.user_id]);
    const documents = all(
      `SELECT id, type, file_url, status, note, reviewed_at, created_at, updated_at
       FROM captain_documents WHERE captain_id = ? ORDER BY id DESC`,
      [cap.user_id]
    );
    res.json({
      ok: true,
      captain: captainAdminView(cap),
      orders: orders.map((o) => orderView(o, req.user)),
      reviews: reviews.map(reviewView),
      settlements,
      documents
    });
  })
);

router.patch(
  '/captain-documents/:id',
  asyncHandler(async (req, res) => {
    const id = toInt(req.params.id);
    const doc = get('SELECT * FROM captain_documents WHERE id = ?', [id]);
    if (!doc) throw new ApiError(404, 'المستند غير موجود');
    const status = String(req.body?.status || '');
    if (!['pending', 'verified', 'rejected'].includes(status)) throw new ApiError(400, 'حالة المستند غير صحيحة');
    const note = truncate(String(req.body?.note || '').trim(), 500) || null;
    run(
      'UPDATE captain_documents SET status = ?, note = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ?',
      [status, note, req.user.id, nowISO(), nowISO(), id]
    );
    const updated = get('SELECT * FROM captain_documents WHERE id = ?', [id]);
    notify.push(doc.captain_id, {
      title: status === 'verified' ? 'تم اعتماد مستندك ✅' : status === 'rejected' ? 'تم رفض مستندك' : 'تم تحديث حالة مستندك',
      body: note || 'راجع بوابة الكابتن لمعرفة التفاصيل.',
      link: '/captain.html#/profile',
      type: status === 'verified' ? 'success' : status === 'rejected' ? 'warning' : 'info'
    });
    audit(req, 'admin.captain_document.review', 'captain_document', id, { status });
    res.json({ ok: true, document: updated });
  })
);

router.patch(
  '/captains/:id',
  asyncHandler(async (req, res) => {
    const cap = get('SELECT c.*, u.name FROM captains c JOIN users u ON u.id = c.user_id WHERE c.id = ?', [toInt(req.params.id)]);
    if (!cap) throw new ApiError(404, 'الكابتن غير موجود');
    const b = req.body || {};
    const userSets = [];
    const userParams = [];
    if (b.status && ['active', 'suspended', 'pending'].includes(String(b.status))) {
      userSets.push('status = ?');
      userParams.push(String(b.status));
    }
    for (const f of ['name', 'email', 'address', 'city', 'notes']) {
      if (b[f] !== undefined) {
        userSets.push(`${f} = ?`);
        userParams.push(truncate(String(b[f]), 300));
      }
    }
    if (userSets.length) {
      run(`UPDATE users SET ${userSets.join(', ')}, updated_at = ? WHERE id = ?`, [...userParams, nowISO(), cap.user_id]);
    }
    const capSets = [];
    const capParams = [];
    for (const f of ['vehicle_type', 'plate_number', 'license_number', 'vehicle_model', 'vehicle_color', 'city', 'bio']) {
      if (b[f] !== undefined) {
        capSets.push(`${f} = ?`);
        capParams.push(truncate(String(b[f]), 300));
      }
    }
    for (const f of ['verified', 'online', 'available']) {
      if (b[f] !== undefined) {
        capSets.push(`${f} = ?`);
        capParams.push(b[f] ? 1 : 0);
      }
    }
    if (capSets.length) run(`UPDATE captains SET ${capSets.join(', ')} WHERE id = ?`, [...capParams, cap.id]);
    const updated = get(`${CAPTAIN_SELECT} WHERE c.id = ?`, [cap.id]);
    audit(req, 'admin.captain.update', 'captain', cap.id, Object.keys(b));
    if (b.verified === true) {
      notify.push(cap.user_id, {
        title: 'تم تفعيل حساب الكابتن ✅',
        body: 'حسابك جاهز الآن. فعّل استقبال الطلبات وابدأ العمل.',
        link: '/captain.html',
        type: 'success'
      });
    }
    res.json({ ok: true, captain: captainAdminView(updated) });
  })
);

/* ------------------------------- العملاء ------------------------------- */
const CUSTOMER_SELECT = `
SELECT u.*,
  (SELECT COUNT(*) FROM orders o WHERE o.customer_id = u.id) AS orders_count,
  (SELECT COUNT(*) FROM orders o WHERE o.customer_id = u.id AND o.status = 'completed') AS completed_count,
  (SELECT COALESCE(SUM(o.price),0) FROM orders o WHERE o.customer_id = u.id AND o.status = 'completed') AS total_spent,
  (SELECT COALESCE(MAX(o.created_at),'') FROM orders o WHERE o.customer_id = u.id) AS last_order_at
FROM users u WHERE u.role = 'customer'`;

router.get(
  '/customers',
  asyncHandler(async (req, res) => {
    const { limit, offset, page } = parsePaging(req, 20);
    const where = [];
    const params = [];
    if (req.query.q) {
      where.push('(u.name LIKE ? OR u.phone LIKE ? OR u.email LIKE ? OR u.city LIKE ?)');
      params.push(`%${req.query.q}%`, `%${req.query.q}%`, `%${req.query.q}%`, `%${req.query.q}%`);
    }
    if (req.query.status) {
      where.push('u.status = ?');
      params.push(String(req.query.status));
    }
    const clause = where.length ? `AND ${where.join(' AND ')}` : '';
    const rows = all(`${CUSTOMER_SELECT} ${clause} ORDER BY u.created_at DESC LIMIT ? OFFSET ?`, [...params, limit, offset]);
    const total = get(`SELECT COUNT(*) c FROM users u WHERE u.role='customer' ${clause}`, params).c;
    res.json({
      ok: true,
      customers: rows.map((u) => ({
        id: u.id,
        name: u.name,
        phone: u.phone,
        email: u.email,
        city: u.city,
        address: u.address,
        status: u.status,
        notes: u.notes,
        created_at: u.created_at,
        orders_count: Number(u.orders_count) || 0,
        completed_count: Number(u.completed_count) || 0,
        total_spent: round2(u.total_spent),
        last_order_at: u.last_order_at
      })),
      total: Number(total),
      page,
      limit
    });
  })
);

router.get(
  '/customers/:id',
  asyncHandler(async (req, res) => {
    const u = get(`${CUSTOMER_SELECT} AND u.id = ?`, [toInt(req.params.id)]);
    if (!u) throw new ApiError(404, 'العميل غير موجود');
    const orders = oq.listOrders({ where: ['o.customer_id = ?'], params: [u.id], limit: 20 });
    const reviews = all(
      `SELECT r.*, ca.name AS captain_name FROM reviews r JOIN users ca ON ca.id = r.captain_id
       WHERE r.customer_id = ? ORDER BY r.id DESC LIMIT 20`,
      [u.id]
    );
    res.json({
      ok: true,
      customer: {
        id: u.id,
        name: u.name,
        phone: u.phone,
        email: u.email,
        city: u.city,
        address: u.address,
        status: u.status,
        notes: u.notes,
        created_at: u.created_at,
        orders_count: Number(u.orders_count) || 0,
        completed_count: Number(u.completed_count) || 0,
        total_spent: round2(u.total_spent),
        last_order_at: u.last_order_at
      },
      orders: orders.map((o) => orderView(o, req.user)),
      reviews: reviews.map(reviewView)
    });
  })
);

router.patch(
  '/customers/:id',
  asyncHandler(async (req, res) => {
    const u = get("SELECT * FROM users WHERE id = ? AND role = 'customer'", [toInt(req.params.id)]);
    if (!u) throw new ApiError(404, 'العميل غير موجود');
    const b = req.body || {};
    const sets = [];
    const params = [];
    if (b.status && ['active', 'suspended', 'pending'].includes(String(b.status))) {
      sets.push('status = ?');
      params.push(String(b.status));
    }
    for (const f of ['name', 'email', 'address', 'city', 'notes']) {
      if (b[f] !== undefined) {
        sets.push(`${f} = ?`);
        params.push(truncate(String(b[f]), 300));
      }
    }
    if (!sets.length) throw new ApiError(400, 'لا يوجد تغييرات');
    run(`UPDATE users SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, [...params, nowISO(), u.id]);
    audit(req, 'admin.customer.update', 'user', u.id, Object.keys(b));
    res.json({ ok: true });
  })
);

/* ------------------------------- الخدمات والأسعار ------------------------------- */
router.get('/services', (req, res) => {
  res.json({
    ok: true,
    services: all('SELECT * FROM services ORDER BY sort, id'),
    vehicles: all('SELECT * FROM vehicles ORDER BY sort, id'),
    zones: all('SELECT * FROM zones ORDER BY id')
  });
});

router.post(
  '/services',
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    const key = String(b.key || '').trim();
    if (!key || get('SELECT id FROM services WHERE key = ?', [key])) throw new ApiError(400, 'مفتاح الخدمة مطلوب وفريد');
    const id = run(
      `INSERT INTO services(key,name,description,icon,base_fare,per_km,per_min,min_fare,multiplier,active,sort)
       VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      [
        key,
        String(b.name || key),
        String(b.description || ''),
        String(b.icon || 'bag'),
        toNum(b.base_fare, 10),
        toNum(b.per_km, 5),
        toNum(b.per_min, 0),
        toNum(b.min_fare, 15),
        toNum(b.multiplier, 1),
        b.active === false ? 0 : 1,
        toInt(b.sort, 0)
      ]
    ).lastInsertRowid;
    audit(req, 'admin.service.create', 'service', id, { key });
    res.status(201).json({ ok: true, id, services: all('SELECT * FROM services ORDER BY sort, id') });
  })
);

router.patch(
  '/services/:id',
  asyncHandler(async (req, res) => {
    const s = get('SELECT * FROM services WHERE id = ?', [toInt(req.params.id)]);
    if (!s) throw new ApiError(404, 'الخدمة غير موجودة');
    const b = req.body || {};
    const fields = {};
    for (const f of ['name', 'description', 'icon']) if (b[f] !== undefined) fields[f] = String(b[f]);
    for (const f of ['base_fare', 'per_km', 'per_min', 'min_fare', 'multiplier']) if (b[f] !== undefined) fields[f] = toNum(b[f], 0);
    if (b.sort !== undefined) fields.sort = toInt(b.sort);
    if (b.active !== undefined) fields.active = b.active ? 1 : 0;
    if (!Object.keys(fields).length) throw new ApiError(400, 'لا يوجد تغييرات');
    run(`UPDATE services SET ${Object.keys(fields).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...Object.values(fields), s.id]);
    audit(req, 'admin.service.update', 'service', s.id, fields);
    res.json({ ok: true, services: all('SELECT * FROM services ORDER BY sort, id') });
  })
);

router.post(
  '/vehicles',
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    const key = String(b.key || '').trim();
    if (!key || get('SELECT id FROM vehicles WHERE key = ?', [key])) throw new ApiError(400, 'مفتاح المركبة مطلوب وفريد');
    run(
      `INSERT INTO vehicles(key,name,description,icon,multiplier,capacity,active,sort) VALUES(?,?,?,?,?,?,?,?)`,
      [
        key,
        String(b.name || key),
        String(b.description || ''),
        String(b.icon || 'scooter'),
        toNum(b.multiplier, 1),
        String(b.capacity || ''),
        b.active === false ? 0 : 1,
        toInt(b.sort, 0)
      ]
    );
    audit(req, 'admin.vehicle.create', 'vehicle', key, null);
    res.status(201).json({ ok: true, vehicles: all('SELECT * FROM vehicles ORDER BY sort, id') });
  })
);

router.patch(
  '/vehicles/:id',
  asyncHandler(async (req, res) => {
    const v = get('SELECT * FROM vehicles WHERE id = ?', [toInt(req.params.id)]);
    if (!v) throw new ApiError(404, 'المركبة غير موجودة');
    const b = req.body || {};
    const fields = {};
    for (const f of ['name', 'description', 'icon', 'capacity']) if (b[f] !== undefined) fields[f] = String(b[f]);
    if (b.multiplier !== undefined) fields.multiplier = toNum(b.multiplier, 1);
    if (b.sort !== undefined) fields.sort = toInt(b.sort);
    if (b.active !== undefined) fields.active = b.active ? 1 : 0;
    if (!Object.keys(fields).length) throw new ApiError(400, 'لا يوجد تغييرات');
    run(`UPDATE vehicles SET ${Object.keys(fields).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...Object.values(fields), v.id]);
    audit(req, 'admin.vehicle.update', 'vehicle', v.id, fields);
    res.json({ ok: true, vehicles: all('SELECT * FROM vehicles ORDER BY sort, id') });
  })
);

router.patch(
  '/zones/:id',
  asyncHandler(async (req, res) => {
    const z = get('SELECT * FROM zones WHERE id = ?', [toInt(req.params.id)]);
    if (!z) throw new ApiError(404, 'المنطقة غير موجودة');
    const b = req.body || {};
    run(
      'UPDATE zones SET name = ?, center_lat = ?, center_lng = ?, radius_km = ?, outside_multiplier = ?, active = ? WHERE id = ?',
      [
        b.name !== undefined ? String(b.name) : z.name,
        b.center_lat !== undefined ? toNum(b.center_lat, z.center_lat) : z.center_lat,
        b.center_lng !== undefined ? toNum(b.center_lng, z.center_lng) : z.center_lng,
        b.radius_km !== undefined ? toNum(b.radius_km, z.radius_km) : z.radius_km,
        b.outside_multiplier !== undefined ? toNum(b.outside_multiplier, z.outside_multiplier) : z.outside_multiplier,
        b.active !== undefined ? (b.active ? 1 : 0) : z.active,
        z.id
      ]
    );
    audit(req, 'admin.zone.update', 'zone', z.id, b);
    res.json({ ok: true, zones: all('SELECT * FROM zones ORDER BY id') });
  })
);

/* ------------------------------- التقييمات ------------------------------- */
router.get(
  '/reviews',
  asyncHandler(async (req, res) => {
    const { limit, offset } = parsePaging(req, 20);
    const where = [];
    const params = [];
    if (req.query.status) {
      where.push('r.status = ?');
      params.push(String(req.query.status));
    }
    if (req.query.q) {
      where.push('(r.comment LIKE ? OR cu.name LIKE ? OR ca.name LIKE ?)');
      params.push(`%${req.query.q}%`, `%${req.query.q}%`, `%${req.query.q}%`);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = all(
      `SELECT r.*, o.code AS order_code, cu.name AS customer_name, ca.name AS captain_name
       FROM reviews r JOIN orders o ON o.id = r.order_id
       JOIN users cu ON cu.id = r.customer_id JOIN users ca ON ca.id = r.captain_id
       ${clause} ORDER BY r.id DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );
    const avg = get(`SELECT COALESCE(AVG(r.rating),0) avg, COUNT(*) c FROM reviews r ${clause}`, params);
    res.json({ ok: true, reviews: rows.map(reviewView), summary: { avg: round2(avg.avg), count: Number(avg.c) } });
  })
);

router.patch(
  '/reviews/:id',
  asyncHandler(async (req, res) => {
    const r = get('SELECT * FROM reviews WHERE id = ?', [toInt(req.params.id)]);
    if (!r) throw new ApiError(404, 'التقييم غير موجود');
    const status = String(req.body?.status || '');
    if (!['published', 'hidden'].includes(status)) throw new ApiError(400, 'حالة غير صحيحة');
    run('UPDATE reviews SET status = ? WHERE id = ?', [status, r.id]);
    oq.recalcCaptain(r.captain_id);
    audit(req, 'admin.review.update', 'review', r.id, { status });
    res.json({ ok: true });
  })
);

/* ------------------------------- الأسئلة الشائعة ------------------------------- */
router.get('/faqs', (req, res) => res.json({ ok: true, faqs: all('SELECT * FROM faqs ORDER BY sort, id') }));

router.post(
  '/faqs',
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    if (!String(b.question || '').trim() || !String(b.answer || '').trim()) throw new ApiError(400, 'اكتب السؤال والإجابة');
    run('INSERT INTO faqs(question,answer,sort,active) VALUES(?,?,?,?)', [
      String(b.question).trim(),
      String(b.answer).trim(),
      toInt(b.sort, 99),
      b.active === false ? 0 : 1
    ]);
    audit(req, 'admin.faq.create', 'faq', null, null);
    res.status(201).json({ ok: true, faqs: all('SELECT * FROM faqs ORDER BY sort, id') });
  })
);

router.patch(
  '/faqs/:id',
  asyncHandler(async (req, res) => {
    const f = get('SELECT * FROM faqs WHERE id = ?', [toInt(req.params.id)]);
    if (!f) throw new ApiError(404, 'السؤال غير موجود');
    const b = req.body || {};
    run('UPDATE faqs SET question = ?, answer = ?, sort = ?, active = ? WHERE id = ?', [
      b.question !== undefined ? String(b.question) : f.question,
      b.answer !== undefined ? String(b.answer) : f.answer,
      b.sort !== undefined ? toInt(b.sort, f.sort) : f.sort,
      b.active !== undefined ? (b.active ? 1 : 0) : f.active,
      f.id
    ]);
    audit(req, 'admin.faq.update', 'faq', f.id, b);
    res.json({ ok: true, faqs: all('SELECT * FROM faqs ORDER BY sort, id') });
  })
);

router.delete(
  '/faqs/:id',
  asyncHandler(async (req, res) => {
    run('DELETE FROM faqs WHERE id = ?', [toInt(req.params.id)]);
    audit(req, 'admin.faq.delete', 'faq', req.params.id, null);
    res.json({ ok: true });
  })
);

/* ------------------------------- البنرات ------------------------------- */
router.get('/banners', (req, res) => res.json({ ok: true, banners: all('SELECT * FROM banners ORDER BY sort, id') }));

router.post(
  '/banners',
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    if (!String(b.title || '').trim()) throw new ApiError(400, 'اكتب عنوان البنر');
    run('INSERT INTO banners(title,subtitle,image,link,cta,placement,active,sort,created_at) VALUES(?,?,?,?,?,?,?,?,?)', [
      String(b.title),
      String(b.subtitle || ''),
      String(b.image || ''),
      String(b.link || ''),
      String(b.cta || 'اعرف المزيد'),
      ['landing', 'app'].includes(String(b.placement)) ? String(b.placement) : 'landing',
      b.active === false ? 0 : 1,
      toInt(b.sort, 0),
      nowISO()
    ]);
    audit(req, 'admin.banner.create', 'banner', null, null);
    res.status(201).json({ ok: true, banners: all('SELECT * FROM banners ORDER BY sort, id') });
  })
);

router.patch(
  '/banners/:id',
  asyncHandler(async (req, res) => {
    const b = get('SELECT * FROM banners WHERE id = ?', [toInt(req.params.id)]);
    if (!b) throw new ApiError(404, 'البنر غير موجود');
    const x = req.body || {};
    run('UPDATE banners SET title=?,subtitle=?,image=?,link=?,cta=?,placement=?,active=?,sort=? WHERE id=?', [
      x.title !== undefined ? String(x.title) : b.title,
      x.subtitle !== undefined ? String(x.subtitle) : b.subtitle,
      x.image !== undefined ? String(x.image) : b.image,
      x.link !== undefined ? String(x.link) : b.link,
      x.cta !== undefined ? String(x.cta) : b.cta,
      x.placement !== undefined ? String(x.placement) : b.placement,
      x.active !== undefined ? (x.active ? 1 : 0) : b.active,
      x.sort !== undefined ? toInt(x.sort, b.sort) : b.sort,
      b.id
    ]);
    audit(req, 'admin.banner.update', 'banner', b.id, x);
    res.json({ ok: true, banners: all('SELECT * FROM banners ORDER BY sort, id') });
  })
);

router.delete(
  '/banners/:id',
  asyncHandler(async (req, res) => {
    run('DELETE FROM banners WHERE id = ?', [toInt(req.params.id)]);
    audit(req, 'admin.banner.delete', 'banner', req.params.id, null);
    res.json({ ok: true });
  })
);

/* ------------------------------- النوافذ المنبثقة ------------------------------- */
router.get('/popups', (req, res) => res.json({ ok: true, popups: all('SELECT * FROM popups ORDER BY id DESC') }));

router.post(
  '/popups',
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    if (!String(b.title || '').trim()) throw new ApiError(400, 'اكتب عنوان النافذة');
    run(
      'INSERT INTO popups(title,body,image,cta_text,cta_link,audience,frequency,active,starts_at,ends_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      [
        String(b.title),
        String(b.body || ''),
        String(b.image || ''),
        String(b.cta_text || ''),
        String(b.cta_link || ''),
        ['all', 'customer', 'captain'].includes(String(b.audience)) ? String(b.audience) : 'all',
        ['once_session', 'once_day', 'always'].includes(String(b.frequency)) ? String(b.frequency) : 'once_day',
        b.active === false ? 0 : 1,
        b.starts_at || null,
        b.ends_at || null,
        nowISO()
      ]
    );
    audit(req, 'admin.popup.create', 'popup', null, null);
    res.status(201).json({ ok: true, popups: all('SELECT * FROM popups ORDER BY id DESC') });
  })
);

router.patch(
  '/popups/:id',
  asyncHandler(async (req, res) => {
    const p = get('SELECT * FROM popups WHERE id = ?', [toInt(req.params.id)]);
    if (!p) throw new ApiError(404, 'النافذة غير موجودة');
    const b = req.body || {};
    run(
      'UPDATE popups SET title=?,body=?,image=?,cta_text=?,cta_link=?,audience=?,frequency=?,active=?,starts_at=?,ends_at=? WHERE id=?',
      [
        b.title !== undefined ? String(b.title) : p.title,
        b.body !== undefined ? String(b.body) : p.body,
        b.image !== undefined ? String(b.image) : p.image,
        b.cta_text !== undefined ? String(b.cta_text) : p.cta_text,
        b.cta_link !== undefined ? String(b.cta_link) : p.cta_link,
        b.audience !== undefined ? String(b.audience) : p.audience,
        b.frequency !== undefined ? String(b.frequency) : p.frequency,
        b.active !== undefined ? (b.active ? 1 : 0) : p.active,
        b.starts_at !== undefined ? b.starts_at || null : p.starts_at,
        b.ends_at !== undefined ? b.ends_at || null : p.ends_at,
        p.id
      ]
    );
    audit(req, 'admin.popup.update', 'popup', p.id, b);
    res.json({ ok: true, popups: all('SELECT * FROM popups ORDER BY id DESC') });
  })
);

router.delete(
  '/popups/:id',
  asyncHandler(async (req, res) => {
    run('DELETE FROM popups WHERE id = ?', [toInt(req.params.id)]);
    audit(req, 'admin.popup.delete', 'popup', req.params.id, null);
    res.json({ ok: true });
  })
);

/* ------------------------------- الصفحات ------------------------------- */
router.get('/pages', (req, res) => res.json({ ok: true, pages: all('SELECT * FROM pages ORDER BY id') }));

router.patch(
  '/pages/:key',
  asyncHandler(async (req, res) => {
    const p = get('SELECT * FROM pages WHERE key = ?', [String(req.params.key)]);
    if (!p) throw new ApiError(404, 'الصفحة غير موجودة');
    const b = req.body || {};
    run('UPDATE pages SET title = ?, body = ?, active = ?, updated_at = ? WHERE id = ?', [
      b.title !== undefined ? String(b.title) : p.title,
      b.body !== undefined ? String(b.body) : p.body,
      b.active !== undefined ? (b.active ? 1 : 0) : p.active,
      nowISO(),
      p.id
    ]);
    audit(req, 'admin.page.update', 'page', p.id, { key: p.key });
    res.json({ ok: true, pages: all('SELECT * FROM pages ORDER BY id') });
  })
);

/* ------------------------------- الإشعارات ------------------------------- */
router.get(
  '/notifications',
  asyncHandler(async (req, res) => {
    const sent = all(
      `SELECT title, body, link, type, COUNT(*) recipients, MAX(created_at) created_at, SUM(CASE WHEN read_at IS NULL THEN 1 ELSE 0 END) unread
       FROM notifications GROUP BY title, body, link, type ORDER BY MAX(id) DESC LIMIT 40`
    );
    const mine = all('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 30', [req.user.id]);
    res.json({ ok: true, sent, mine });
  })
);

router.post(
  '/notifications/send',
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    const title = truncate(String(b.title || '').trim(), 150);
    const body = truncate(String(b.body || '').trim(), 1000);
    if (!title) throw new ApiError(400, 'اكتب عنوان الإشعار');
    const audience = String(b.audience || 'all');
    let users = [];
    if (audience === 'customers') users = all("SELECT id FROM users WHERE role='customer' AND status='active'");
    else if (audience === 'captains') users = all("SELECT id FROM users WHERE role='captain' AND status='active'");
    else if (audience === 'user') {
      const u = get('SELECT id FROM users WHERE id = ?', [toInt(b.user_id)]);
      if (!u) throw new ApiError(400, 'المستخدم غير موجود');
      users = [u];
    } else users = all("SELECT id FROM users WHERE status='active'");
    if (!users.length) throw new ApiError(400, 'لا يوجد مستخدمون مطابقون');
    const payload = { title, body, link: b.link ? String(b.link) : null, type: b.type || 'info' };
    for (const u of users) notify.push(u.id, payload);
    if (audience === 'all') events.toPublic('notification', payload);
    if (audience === 'customers') events.toCustomers('notification', payload);
    if (audience === 'captains') events.toCaptains('notification', payload);
    audit(req, 'admin.notification.send', 'notification', null, { audience, recipients: users.length });
    res.json({ ok: true, recipients: users.length });
  })
);

/* ------------------------------- التقارير ------------------------------- */
router.get(
  '/reports',
  asyncHandler(async (req, res) => {
    const range = rangeForPreset(String(req.query.preset || 'month'), req.query.from, req.query.to);
    const completed = all(
      `SELECT * FROM orders WHERE status='completed' AND completed_at >= ? AND completed_at < ?`,
      [range.startISO, range.endISO]
    );
    const allInRange = all(`SELECT * FROM orders WHERE created_at >= ? AND created_at < ?`, [range.startISO, range.endISO]);
    let gross = 0;
    let commission = 0;
    let net = 0;
    const byDay = new Map();
    const byService = new Map();
    const byCaptain = new Map();
    const byMethod = new Map();
    for (const o of completed) {
      const g = Number(o.price) || 0;
      const c = Number(o.commission) || 0;
      const n = Number(o.captain_net) || 0;
      gross += g;
      commission += c;
      net += n;
      const dk = dayKeyOf(o.completed_at);
      if (!byDay.has(dk)) byDay.set(dk, { day: dk, orders: 0, gross: 0, commission: 0, net: 0 });
      const d = byDay.get(dk);
      d.orders += 1;
      d.gross = round2(d.gross + g);
      d.commission = round2(d.commission + c);
      d.net = round2(d.net + n);
      if (!byService.has(o.service_key)) byService.set(o.service_key, { key: o.service_key, orders: 0, gross: 0 });
      const sv = byService.get(o.service_key);
      sv.orders += 1;
      sv.gross = round2(sv.gross + g);
      if (!byCaptain.has(o.captain_id)) byCaptain.set(o.captain_id, { captain_id: o.captain_id, name: '—', orders: 0, gross: 0, commission: 0, net: 0 });
      const cp = byCaptain.get(o.captain_id);
      cp.orders += 1;
      cp.gross = round2(cp.gross + g);
      cp.commission = round2(cp.commission + c);
      cp.net = round2(cp.net + n);
      if (!byMethod.has(o.payment_method)) byMethod.set(o.payment_method, { key: o.payment_method, orders: 0, gross: 0, commission: 0 });
      const m = byMethod.get(o.payment_method);
      m.orders += 1;
      m.gross = round2(m.gross + g);
      m.commission = round2(m.commission + c);
    }
    for (const cp of byCaptain.values()) {
      const u = get('SELECT name FROM users WHERE id = ?', [cp.captain_id]);
      cp.name = u ? u.name : '—';
    }
    const settled = get(
      `SELECT
        (SELECT COALESCE(SUM(net),0) FROM settlements WHERE direction='payout' AND status='paid' AND created_at >= ? AND created_at < ?) payout_paid,
        (SELECT COALESCE(SUM(commission),0) FROM settlements WHERE direction='collect' AND status='paid' AND created_at >= ? AND created_at < ?) collect_paid`,
      [range.startISO, range.endISO, range.startISO, range.endISO]
    );
    const outstanding = get(
      `SELECT
        (SELECT COALESCE(SUM(o.commission),0) FROM orders o WHERE o.status='completed' AND o.payment_method='cash'
          AND NOT EXISTS (SELECT 1 FROM settlement_orders so WHERE so.order_id=o.id)) commission,
        (SELECT COALESCE(SUM(o.captain_net),0) FROM orders o WHERE o.status='completed' AND o.payment_method<>'cash' AND o.payment_status='paid'
          AND NOT EXISTS (SELECT 1 FROM settlement_orders so WHERE so.order_id=o.id)) payout`
    );
    const newCustomers = get(
      `SELECT COUNT(*) c FROM users WHERE role='customer' AND created_at >= ? AND created_at < ?`,
      [range.startISO, range.endISO]
    ).c;
    const newCaptains = get(
      `SELECT COUNT(*) c FROM users WHERE role='captain' AND created_at >= ? AND created_at < ?`,
      [range.startISO, range.endISO]
    ).c;
    res.json({
      ok: true,
      range,
      totals: {
        orders_created: allInRange.length,
        completed: completed.length,
        cancelled: allInRange.filter((o) => o.status === 'cancelled').length,
        gross: round2(gross),
        commission: round2(commission),
        captain_net: round2(net),
        avg_order: completed.length ? round2(gross / completed.length) : 0
      },
      series: [...byDay.values()].sort((a, b) => (a.day > b.day ? 1 : -1)),
      by_service: [...byService.values()],
      by_captain: [...byCaptain.values()].sort((a, b) => b.net - a.net),
      by_method: [...byMethod.values()],
      settlements: {
        payout_paid: round2(settled.payout_paid),
        collect_paid: round2(settled.collect_paid),
        outstanding_commission: round2(outstanding.commission),
        outstanding_payout: round2(outstanding.payout)
      },
      new_customers: Number(newCustomers),
      new_captains: Number(newCaptains)
    });
  })
);

/* ------------------------------- التسويات المالية ------------------------------- */
router.get(
  '/settlements',
  asyncHandler(async (req, res) => {
    const where = [];
    const params = [];
    if (req.query.captain_id) {
      where.push('s.captain_id = ?');
      params.push(toInt(req.query.captain_id));
    }
    if (req.query.status) {
      where.push('s.status = ?');
      params.push(String(req.query.status));
    }
    if (req.query.direction) {
      where.push('s.direction = ?');
      params.push(String(req.query.direction));
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = all(
      `SELECT s.*, u.name AS captain_name, u.phone AS captain_phone
       FROM settlements s JOIN users u ON u.id = s.captain_id ${clause} ORDER BY s.id DESC LIMIT 200`,
      params
    );
    res.json({ ok: true, settlements: rows.map((s) => ({ ...s, gross: round2(s.gross), commission: round2(s.commission), net: round2(s.net) })) });
  })
);

function settlementOrders(captainUserId, startISO, endISO, direction) {
  if (direction === 'collect') {
    return all(
      `${oq.ORDER_SELECT}
       WHERE o.captain_id = ? AND o.status='completed' AND o.payment_method='cash'
         AND o.completed_at >= ? AND o.completed_at < ?
         AND NOT EXISTS (SELECT 1 FROM settlement_orders so WHERE so.order_id=o.id)
       ORDER BY o.completed_at`,
      [captainUserId, startISO, endISO]
    );
  }
  return all(
    `${oq.ORDER_SELECT}
     WHERE o.captain_id = ? AND o.status='completed' AND o.payment_method<>'cash' AND o.payment_status='paid'
       AND o.completed_at >= ? AND o.completed_at < ?
       AND NOT EXISTS (SELECT 1 FROM settlement_orders so WHERE so.order_id=o.id)
     ORDER BY o.completed_at`,
    [captainUserId, startISO, endISO]
  );
}

router.get(
  '/settlements/preview',
  asyncHandler(async (req, res) => {
    const captainId = toInt(req.query.captain_id);
    const cap = get("SELECT u.* FROM users u WHERE u.id = ? AND u.role='captain'", [captainId]);
    if (!cap) throw new ApiError(404, 'الكابتن غير موجود');
    const range = rangeForPreset('custom', req.query.from, req.query.to);
    const collectOrders = settlementOrders(captainId, range.startISO, range.endISO, 'collect');
    const payoutOrders = settlementOrders(captainId, range.startISO, range.endISO, 'payout');
    const sum = (rows, key) => round2(rows.reduce((a, o) => a + Number(o[key] || 0), 0));
    res.json({
      ok: true,
      captain: { id: cap.id, name: cap.name, phone: cap.phone },
      range,
      collect: {
        direction: 'collect',
        count: collectOrders.length,
        gross: sum(collectOrders, 'price'),
        commission: sum(collectOrders, 'commission'),
        net: sum(collectOrders, 'captain_net'),
        orders: collectOrders.map((o) => orderView(o, req.user))
      },
      payout: {
        direction: 'payout',
        count: payoutOrders.length,
        gross: sum(payoutOrders, 'price'),
        commission: sum(payoutOrders, 'commission'),
        net: sum(payoutOrders, 'captain_net'),
        orders: payoutOrders.map((o) => orderView(o, req.user))
      }
    });
  })
);

router.post(
  '/settlements',
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    const captainId = toInt(b.captain_id);
    const cap = get("SELECT u.* FROM users u WHERE u.id = ? AND u.role='captain'", [captainId]);
    if (!cap) throw new ApiError(404, 'الكابتن غير موجود');
    const direction = b.direction === 'collect' ? 'collect' : 'payout';
    const range = rangeForPreset('custom', b.from, b.to);
    const orders = settlementOrders(captainId, range.startISO, range.endISO, direction);
    if (!orders.length) throw new ApiError(400, 'لا يوجد طلبات غير مسوّاة في هذه الفترة');
    const gross = round2(orders.reduce((a, o) => a + Number(o.price), 0));
    const commission = round2(orders.reduce((a, o) => a + Number(o.commission), 0));
    const net = round2(orders.reduce((a, o) => a + Number(o.captain_net), 0));
    const amount = direction === 'collect' ? commission : net;
    const id = tx(() => {
      const sid = run(
        `INSERT INTO settlements(captain_id,period_start,period_end,orders_count,gross,commission,net,direction,method,status,note,created_at,created_by)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          captainId,
          range.startISO,
          range.endISO,
          orders.length,
          gross,
          commission,
          net,
          direction,
          String(b.method || (direction === 'collect' ? 'cash' : 'bank')),
          'pending',
          truncate(String(b.note || ''), 500) || null,
          nowISO(),
          req.user.id
        ]
      ).lastInsertRowid;
      for (const o of orders) run('INSERT INTO settlement_orders(settlement_id,order_id) VALUES(?,?)', [sid, o.id]);
      return sid;
    });
    if (direction === 'payout') {
      notify.push(captainId, {
        title: 'تم تجهيز مستحقاتك 💰',
        body: `تم إعداد تسوية بمبلغ ${amount} ${getSettings().currency || 'ج.م'} عن ${orders.length} رحلة. في انتظار التحويل.`,
        link: '/captain.html#/earnings',
        type: 'money'
      });
    }
    audit(req, 'admin.settlement.create', 'settlement', id, { captainId, direction, amount, orders: orders.length });
    res.status(201).json({ ok: true, id, direction, amount, orders: orders.length });
  })
);

router.patch(
  '/settlements/:id',
  asyncHandler(async (req, res) => {
    const s = get('SELECT * FROM settlements WHERE id = ?', [toInt(req.params.id)]);
    if (!s) throw new ApiError(404, 'التسوية غير موجودة');
    const b = req.body || {};
    const status = String(b.status || s.status);
    if (!['pending', 'paid', 'cancelled'].includes(status)) throw new ApiError(400, 'حالة غير صحيحة');
    if (status === 'cancelled' && s.status === 'paid') throw new ApiError(400, 'لا يمكن إلغاء تسوية مدفوعة');
    if (status === 'cancelled') {
      tx(() => {
        run('DELETE FROM settlement_orders WHERE settlement_id = ?', [s.id]);
        run("UPDATE settlements SET status='cancelled', note = ? WHERE id = ?", [b.note !== undefined ? String(b.note) : s.note, s.id]);
      });
    } else {
      run('UPDATE settlements SET status = ?, method = ?, note = ?, paid_at = ? WHERE id = ?', [
        status,
        b.method !== undefined ? String(b.method) : s.method,
        b.note !== undefined ? String(b.note) : s.note,
        status === 'paid' ? nowISO() : s.paid_at,
        s.id
      ]);
      if (status === 'paid' && s.direction === 'payout') {
        notify.push(s.captain_id, {
          title: 'تم تحويل مستحقاتك ✅',
          body: `تم صرف ${round2(s.net)} ${getSettings().currency || 'ج.م'} عن ${s.orders_count} رحلة.`,
          link: '/captain.html#/earnings',
          type: 'money'
        });
      }
    }
    oq.recalcCaptain(s.captain_id);
    audit(req, 'admin.settlement.update', 'settlement', s.id, { status });
    res.json({ ok: true });
  })
);

/* ------------------------------- الرسائل والتواصل ------------------------------- */
router.get(
  '/contact-messages',
  asyncHandler(async (req, res) => {
    const where = [];
    const params = [];
    if (req.query.status) {
      where.push('status = ?');
      params.push(String(req.query.status));
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    res.json({ ok: true, messages: all(`SELECT * FROM contact_messages ${clause} ORDER BY id DESC LIMIT 200`, params) });
  })
);

router.patch(
  '/contact-messages/:id',
  asyncHandler(async (req, res) => {
    const m = get('SELECT * FROM contact_messages WHERE id = ?', [toInt(req.params.id)]);
    if (!m) throw new ApiError(404, 'الرسالة غير موجودة');
    const status = String(req.body?.status || 'read');
    if (!['new', 'read', 'replied', 'closed'].includes(status)) throw new ApiError(400, 'حالة غير صحيحة');
    run('UPDATE contact_messages SET status = ? WHERE id = ?', [status, m.id]);
    audit(req, 'admin.contact.update', 'contact', m.id, { status });
    res.json({ ok: true });
  })
);

router.get(
  '/chats',
  asyncHandler(async (req, res) => {
    const rows = all(
      `SELECT m.*, u.name AS sender_name, u.role AS sender_role, o.code AS order_code
       FROM messages m JOIN users u ON u.id = m.sender_id LEFT JOIN orders o ON o.id = m.order_id
       WHERE m.kind = 'chat' ORDER BY m.id DESC LIMIT 300`
    );
    res.json({ ok: true, messages: rows });
  })
);

/* ------------------------------- المظهر والإعدادات ------------------------------- */
router.get('/settings', (req, res) => {
  res.json({ ok: true, settings: getSettings() });
});

router.patch(
  '/settings',
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    if (b.commission_rate !== undefined) {
      const v = toNum(b.commission_rate, -1);
      if (v < 0 || v > 0.9) throw new ApiError(400, 'نسبة العمولة يجب أن تكون بين 0% و 90%');
    }
    if (b.outside_multiplier !== undefined) {
      const v = toNum(b.outside_multiplier, 0);
      if (v < 1 || v > 5) throw new ApiError(400, 'معامل خارج البلد يجب أن يكون بين 1 و 5');
    }
    for (const c of ['primary_color', 'accent_color']) {
      if (b[c] !== undefined && !/^#[0-9a-fA-F]{6}$/.test(String(b[c]))) throw new ApiError(400, 'كود اللون غير صحيح');
    }
    if (b.map_center_lat !== undefined && (toNum(b.map_center_lat, 999) < -90 || toNum(b.map_center_lat, 999) > 90)) throw new ApiError(400, 'خط عرض غير صحيح');
    if (b.map_center_lng !== undefined && (toNum(b.map_center_lng, 999) < -180 || toNum(b.map_center_lng, 999) > 180)) throw new ApiError(400, 'خط طول غير صحيح');
    const count = setSettings(b);
    audit(req, 'admin.settings.update', 'settings', null, Object.keys(b));
    res.json({ ok: true, updated: count, settings: getSettings() });
  })
);

/* ------------------------------- فرض التحديث ------------------------------- */
router.post(
  '/force-update',
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    const version = String(b.version || '').trim();
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new ApiError(400, 'اكتب إصدارًا صحيحًا مثل 1.2.0');
    setSettings({
      latest_app_version: version,
      min_app_version: b.force ? version : getSettings().min_app_version,
      force_update: b.force ? '1' : '0',
      update_notes: String(b.notes || ''),
      android_url: b.android_url !== undefined ? String(b.android_url) : getSettings().android_url,
      ios_url: b.ios_url !== undefined ? String(b.ios_url) : getSettings().ios_url
    });
    if (b.force) {
      const users = all("SELECT id FROM users WHERE status='active'");
      for (const u of users) {
        notify.push(u.id, {
          title: 'تحديث مهم للتطبيق',
          body: `يرجى تحديث التطبيق للإصدار ${version} للمتابعة.`,
          link: '/',
          type: 'warning'
        });
      }
    }
    audit(req, 'admin.force_update', 'settings', null, { version, force: !!b.force });
    res.json({ ok: true });
  })
);

/* ------------------------------- الأمان والسجل ------------------------------- */
router.get(
  '/logs',
  asyncHandler(async (req, res) => {
    const { limit, offset } = parsePaging(req, 40, 200);
    const where = [];
    const params = [];
    if (req.query.action) {
      where.push('l.action LIKE ?');
      params.push(`%${req.query.action}%`);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = all(
      `SELECT l.*, u.name AS user_name, u.role AS user_role FROM audit_logs l
       LEFT JOIN users u ON u.id = l.user_id ${clause} ORDER BY l.id DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );
    const total = get(`SELECT COUNT(*) c FROM audit_logs l ${clause}`, params).c;
    res.json({ ok: true, logs: rows, total: Number(total) });
  })
);

router.get(
  '/security/overview',
  asyncHandler(async (req, res) => {
    const sessions = get('SELECT COUNT(*) c FROM sessions WHERE expires_at > ?', [nowISO()]).c;
    const admins = get("SELECT COUNT(*) c FROM users WHERE role='admin'").c;
    const suspended = get("SELECT COUNT(*) c FROM users WHERE status='suspended'").c;
    const failed = get("SELECT COUNT(*) c FROM audit_logs WHERE action LIKE '%login%' AND created_at >= ?", [dateKeyAdd(rangeForPreset('today').startKey, -6)]);
    res.json({
      ok: true,
      active_sessions: Number(sessions),
      admins: Number(admins),
      suspended_users: Number(suspended),
      login_events_week: Number(failed.c || 0)
    });
  })
);

/* ------------------------------- النسخ الاحتياطي والمزامنة ------------------------------- */
const TABLES_FOR_BACKUP = [
  'settings',
  'users',
  'captains',
  'services',
  'vehicles',
  'zones',
  'orders',
  'order_events',
  'messages',
  'reviews',
  'banners',
  'popups',
  'faqs',
  'pages',
  'notifications',
  'contact_messages',
  'settlements',
  'settlement_orders',
  'audit_logs'
];

router.get(
  '/backup/info',
  asyncHandler(async (req, res) => {
    const backupsDir = path.join(DATA_DIR, 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });
    const files = fs.readdirSync(backupsDir).filter((f) => f.endsWith('.db'));
    const stat = fs.statSync(path.join(DATA_DIR, 'delevary.db'));
    res.json({
      ok: true,
      db_size: stat.size,
      backups: files
        .map((f) => ({ name: f, size: fs.statSync(path.join(backupsDir, f)).size, at: fs.statSync(path.join(backupsDir, f)).mtime.toISOString() }))
        .sort((a, b) => (a.at < b.at ? 1 : -1))
        .slice(0, 10),
      counts: {
        users: get('SELECT COUNT(*) c FROM users').c,
        orders: get('SELECT COUNT(*) c FROM orders').c,
        captains: get('SELECT COUNT(*) c FROM captains').c
      }
    });
  })
);

router.post(
  '/backup/db',
  asyncHandler(async (req, res) => {
    const backupsDir = path.join(DATA_DIR, 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });
    const name = `delevary-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
    const target = path.join(backupsDir, name).replace(/\\/g, '/');
    db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    audit(req, 'admin.backup.db', 'database', name, null);
    res.json({ ok: true, name, size: fs.statSync(path.join(backupsDir, name)).size, url: `/api/admin/backup/file/${encodeURIComponent(name)}` });
  })
);

router.get(
  '/backup/file/:name',
  asyncHandler(async (req, res) => {
    const name = path.basename(String(req.params.name));
    const file = path.join(DATA_DIR, 'backups', name);
    if (!fs.existsSync(file) || !name.endsWith('.db')) throw new ApiError(404, 'النسخة غير موجودة');
    audit(req, 'admin.backup.download', 'database', name, null);
    res.download(file, name);
  })
);

router.get(
  '/backup/json',
  asyncHandler(async (req, res) => {
    const data = { generated_at: nowISO(), app: 'delevary', tables: {} };
    for (const t of TABLES_FOR_BACKUP) data.tables[t] = all(`SELECT * FROM ${t}`);
    audit(req, 'admin.backup.json', 'database', null, null);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="delevary-export-${Date.now()}.json"`);
    res.send(JSON.stringify(data, null, 2));
  })
);

router.post(
  '/backup/restore',
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    if (String(b.confirm || '') !== 'RESTORE') throw new ApiError(400, 'للتأكيد اكتب RESTORE');
    const data = b.data?.tables ? b.data : b.data;
    if (!data || typeof data !== 'object' || !data.tables) throw new ApiError(400, 'ملف النسخة غير صالح');
    const tables = Object.keys(data.tables).filter((t) => TABLES_FOR_BACKUP.includes(t));
    if (!tables.length) throw new ApiError(400, 'لا توجد جداول صالحة');
    db.exec('PRAGMA foreign_keys = OFF');
    try {
      tx(() => {
        for (const t of [...tables].reverse()) run(`DELETE FROM ${t}`);
        for (const t of tables) {
          const rows = data.tables[t];
          if (!Array.isArray(rows) || !rows.length) continue;
          const cols = Object.keys(rows[0]);
          const allowed = all(`PRAGMA table_info(${t})`).map((c) => c.name);
          const safeCols = cols.filter((c) => allowed.includes(c));
          if (!safeCols.length) continue;
          const sql = `INSERT OR REPLACE INTO ${t}(${safeCols.join(',')}) VALUES(${safeCols.map(() => '?').join(',')})`;
          for (const row of rows) {
            run(
              sql,
              safeCols.map((c) => (row[c] === undefined ? null : typeof row[c] === 'boolean' ? (row[c] ? 1 : 0) : row[c]))
            );
          }
        }
      });
    } finally {
      db.exec('PRAGMA foreign_keys = ON');
    }
    audit(req, 'admin.backup.restore', 'database', null, { tables });
    res.json({ ok: true, tables: tables.length });
  })
);

module.exports = router;
