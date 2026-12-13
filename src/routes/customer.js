'use strict';

const express = require('express');
const { get, all, run, tx } = require('../db');
const { requireRole, audit } = require('../auth');
const { ApiError, asyncHandler, nowISO, round2, toNum, orderCode, deliveryOtp, parsePaging, truncate } = require('../utils');
const { orderView, captainRequestView, ORDER_STATUS } = require('../serializers');
const { estimate, paymentMethods } = require('../pricing');
const oq = require('../orderQuery');
const notify = require('../notify');
const events = require('../events');

const router = express.Router();
router.use(requireRole('customer'));

function coord(value, min, max, label) {
  const n = toNum(value, NaN);
  if (!Number.isFinite(n) || n < min || n > max) throw new ApiError(400, `إحداثيات ${label} غير صحيحة — حدد الموقع على الخريطة`);
  return n;
}

function activeOrderFor(userId) {
  const row = get(
    `SELECT id FROM orders WHERE customer_id = ? AND status IN ('pending','accepted','arrived','in_progress')
     ORDER BY id DESC LIMIT 1`,
    [userId]
  );
  return row ? oq.getOrder(row.id) : null;
}

function customerStats(userId) {
  const row = get(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN status = 'completed' THEN price ELSE 0 END),0) AS spent,
            COALESCE(SUM(CASE WHEN status IN ('pending','accepted','arrived','in_progress') THEN 1 ELSE 0 END),0) AS active
     FROM orders WHERE customer_id = ?`,
    [userId]
  );
  return { total: Number(row.total) || 0, spent: round2(Number(row.spent) || 0), active: Number(row.active) || 0 };
}

router.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const active = activeOrderFor(req.user.id);
    const recent = oq.listOrders({ where: ['o.customer_id = ?'], params: [req.user.id], limit: 5 });
    const unread = get('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND read_at IS NULL', [req.user.id]).c;
    const captainsOnline = get(
      `SELECT COUNT(*) c FROM captains c JOIN users u ON u.id = c.user_id
       WHERE c.online = 1 AND c.available = 1 AND c.verified = 1 AND u.status = 'active'`
    ).c;
    res.json({
      ok: true,
      active_order: active ? orderView(active, req.user) : null,
      recent_orders: recent.map((o) => orderView(o, req.user)),
      stats: { ...customerStats(req.user.id), notifications_unread: Number(unread), online_captains: Number(captainsOnline) }
    });
  })
);

router.post(
  '/orders',
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    const activeCount = get(
      "SELECT COUNT(*) c FROM orders WHERE customer_id = ? AND status IN ('pending','accepted','arrived','in_progress')",
      [req.user.id]
    ).c;
    if (activeCount >= 3) throw new ApiError(400, 'لديك 3 طلبات نشطة بالفعل — انتظر إتمام أحدها أو ألغِ طلبًا');

    const from = b.from || {};
    const to = b.to || {};
    const fromAddress = truncate(String(from.address || b.from_address || '').trim(), 300);
    const toAddress = truncate(String(to.address || b.to_address || '').trim(), 300);
    if (fromAddress.length < 3) throw new ApiError(400, 'حدد عنوان الاستلام بالتفصيل');
    if (toAddress.length < 3) throw new ApiError(400, 'حدد عنوان التسليم بالتفصيل');

    const fromLat = coord(from.lat ?? b.from_lat, -90, 90, 'الاستلام');
    const fromLng = coord(from.lng ?? b.from_lng, -180, 180, 'الاستلام');
    const toLat = coord(to.lat ?? b.to_lat, -90, 90, 'التسليم');
    const toLng = coord(to.lng ?? b.to_lng, -180, 180, 'التسليم');

    const serviceKey = String(b.service_key || b.serviceKey || '');
    const vehicleKey = String(b.vehicle_key || b.vehicleKey || 'motorcycle');
    const quote = await estimate({ serviceKey, vehicleKey, fromLat, fromLng, toLat, toLng });

    const allowedMethods = paymentMethods().map((m) => m.key);
    const paymentMethod = String(b.payment_method || b.paymentMethod || 'cash');
    if (!allowedMethods.includes(paymentMethod)) throw new ApiError(400, 'طريقة الدفع غير متاحة حاليًا');

    const paymentRef = truncate(String(b.payment_ref || '').trim(), 120) || null;
    const paymentStatus = paymentMethod === 'cash' ? 'unpaid' : paymentRef ? 'pending_review' : 'unpaid';

    const details = truncate(String(b.details || '').trim(), 2000) || null;
    const packageDesc = truncate(String(b.package_desc || '').trim(), 300) || null;
    const packageWeight = truncate(String(b.package_weight || '').trim(), 80) || null;
    const fromPhone = truncate(String(from.phone || req.user.phone || '').trim(), 30);
    const toPhone = truncate(String(to.phone || req.user.phone || '').trim(), 30);

    let code = orderCode();
    for (let i = 0; i < 5 && get('SELECT id FROM orders WHERE code = ?', [code]); i++) code = orderCode();

    const created = nowISO();
    const otp = deliveryOtp();
    const orderId = tx(() => {
      const id = run(
        `INSERT INTO orders(code,customer_id,service_key,vehicle_key,status,from_address,from_lat,from_lng,from_phone,from_notes,to_address,to_lat,to_lng,to_phone,to_notes,distance_km,duration_min,details,package_desc,package_weight,payment_method,payment_status,payment_ref,price,commission_rate,commission,captain_net,outside_city,created_at,delivery_otp)
         VALUES(?,?,?,?,'pending',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          code,
          req.user.id,
          serviceKey,
          vehicleKey,
          fromAddress,
          fromLat,
          fromLng,
          fromPhone,
          truncate(String(from.notes || '').trim(), 500) || null,
          toAddress,
          toLat,
          toLng,
          toPhone,
          truncate(String(to.notes || '').trim(), 500) || null,
          quote.distance_km,
          quote.duration_min,
          details,
          packageDesc,
          packageWeight,
          paymentMethod,
          paymentStatus,
          paymentRef,
          quote.price,
          quote.commission_rate,
          quote.commission,
          quote.captain_net,
          quote.area?.outside ? 1 : 0,
          created,
          otp
        ]
      ).lastInsertRowid;
      oq.addEvent(id, 'created', 'تم إنشاء الطلب وبانتظار قبول كابتن', req.user.id);
      return id;
    });

    const full = oq.getOrder(orderId);
    notify.pushAdmins({
      title: `طلب جديد ${full.code}`,
      body: `${full.service_name} — من ${full.from_address} إلى ${full.to_address}`,
      link: `/admin.html#/orders`,
      type: 'order'
    });
    const captainPayload = captainRequestView(full);
    events.toCaptains('order:new', captainPayload);
    events.toAdmins('order:new', captainPayload);
    notify.push(req.user.id, {
      title: `تم استلام طلبك ${full.code}`,
      body: 'جاري البحث عن أقرب كابتن متاح... هيتحدّث الطلب تلقائيًا.',
      link: `/app.html#/order/${full.id}`,
      type: 'order'
    });
    audit(req, 'order.create', 'order', full.id, { code: full.code, price: full.price, method: paymentMethod });

    res.status(201).json({ ok: true, order: orderView(full, req.user) });
  })
);

router.get(
  '/orders',
  asyncHandler(async (req, res) => {
    const { limit, offset, page } = parsePaging(req, 20);
    const where = ['o.customer_id = ?'];
    const params = [req.user.id];
    const status = String(req.query.status || '');
    if (status === 'active') where.push("o.status IN ('pending','accepted','arrived','in_progress')");
    else if (status && Object.prototype.hasOwnProperty.call(ORDER_STATUS, status)) {
      where.push('o.status = ?');
      params.push(status);
    }
    const q = String(req.query.q || '').trim();
    if (q) {
      where.push('(o.code LIKE ? OR o.from_address LIKE ? OR o.to_address LIKE ?)');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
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
    if (!order || order.customer_id !== req.user.id) throw new ApiError(404, 'الطلب غير موجود');
    res.json({
      ok: true,
      order: orderView(order, req.user),
      events: oq.eventsForOrder(order.id),
      captain_live:
        order.captain_id && order.status !== 'completed'
          ? { lat: order.captain_lat, lng: order.captain_lng, last_seen: order.captain_lat ? nowISO() : null }
          : null
    });
  })
);

router.post(
  '/orders/:id/cancel',
  asyncHandler(async (req, res) => {
    const order = oq.getOrder(Number(req.params.id));
    if (!order || order.customer_id !== req.user.id) throw new ApiError(404, 'الطلب غير موجود');
    if (!['pending', 'accepted', 'arrived'].includes(order.status)) {
      throw new ApiError(400, 'لا يمكن إلغاء الطلب في هذه المرحلة — تواصل مع الدعم');
    }
    const reason = truncate(String(req.body?.reason || 'ألغى العميل الطلب').trim(), 300);
    tx(() => {
      run('UPDATE orders SET status = ?, cancelled_at = ?, cancel_reason = ? WHERE id = ?', ['cancelled', nowISO(), reason, order.id]);
      if (order.captain_id) run('UPDATE captains SET available = 1, online = online WHERE user_id = ?', [order.captain_id]);
      oq.addEvent(order.id, 'cancelled', `تم إلغاء الطلب: ${reason}`, req.user.id);
    });
    const full = oq.getOrder(order.id);
    if (order.captain_id) {
      notify.push(order.captain_id, {
        title: 'تم إلغاء الطلب',
        body: `الطلب ${order.code} تم إلغاؤه من العميل.`,
        link: '/captain.html',
        type: 'warning'
      });
    }
    notify.pushAdmins({ title: `إلغاء طلب ${order.code}`, body: reason, link: '/admin.html#/orders', type: 'warning' });
    notify.orderUpdated(full);
    audit(req, 'order.cancel', 'order', order.id, { reason });
    res.json({ ok: true, order: orderView(full, req.user) });
  })
);

router.post(
  '/orders/:id/review',
  asyncHandler(async (req, res) => {
    const order = oq.getOrder(Number(req.params.id));
    if (!order || order.customer_id !== req.user.id) throw new ApiError(404, 'الطلب غير موجود');
    if (order.status !== 'completed') throw new ApiError(400, 'يمكن التقييم بعد إتمام الطلب فقط');
    if (order.review_rating) throw new ApiError(400, 'تم تقييم هذا الطلب بالفعل');
    if (!order.captain_id) throw new ApiError(400, 'لا يوجد كابتن مرتبط بالطلب');
    const rating = Math.min(5, Math.max(1, parseInt(req.body?.rating, 10) || 0));
    if (!rating) throw new ApiError(400, 'اختر تقييمًا من 1 إلى 5');
    const comment = truncate(String(req.body?.comment || '').trim(), 1000) || null;
    run('INSERT INTO reviews(order_id,customer_id,captain_id,rating,comment,status,created_at) VALUES(?,?,?,?,?,?,?)', [
      order.id,
      req.user.id,
      order.captain_id,
      rating,
      comment,
      'published',
      nowISO()
    ]);
    oq.recalcCaptain(order.captain_id);
    oq.addEvent(order.id, 'reviewed', `تم تقييم الرحلة بـ ${rating} نجوم`, req.user.id);
    notify.push(order.captain_id, {
      title: `تقييم جديد ${'★'.repeat(rating)}`,
      body: comment || 'عميل قيّم رحلتك.',
      link: '/captain.html#/reviews',
      type: 'success'
    });
    const full = oq.getOrder(order.id);
    notify.orderUpdated(full);
    audit(req, 'order.review', 'order', order.id, { rating });
    res.status(201).json({ ok: true, order: orderView(full, req.user) });
  })
);

router.post(
  '/orders/:id/payment',
  asyncHandler(async (req, res) => {
    const order = oq.getOrder(Number(req.params.id));
    if (!order || order.customer_id !== req.user.id) throw new ApiError(404, 'الطلب غير موجود');
    if (order.payment_status === 'paid') throw new ApiError(400, 'الطلب مدفوع بالفعل');
    const method = String(req.body?.payment_method || order.payment_method);
    if (!paymentMethods().some((m) => m.key === method)) throw new ApiError(400, 'طريقة الدفع غير متاحة');
    const ref = truncate(String(req.body?.payment_ref || '').trim(), 120) || null;
    const note = truncate(String(req.body?.payment_note || '').trim(), 500) || null;
    if (method !== 'cash' && !ref) throw new ApiError(400, 'أضف رقم العملية أو مرجع التحويل');
    const status = method === 'cash' ? 'unpaid' : 'pending_review';
    run('UPDATE orders SET payment_method = ?, payment_ref = ?, payment_note = ?, payment_status = ? WHERE id = ?', [
      method,
      ref,
      note,
      status,
      order.id
    ]);
    oq.addEvent(order.id, 'payment', status === 'pending_review' ? 'تم إرسال بيانات التحويل لتأكيد الدفع' : 'تم اختيار الدفع نقدًا', req.user.id);
    notify.pushAdmins({
      title: status === 'pending_review' ? 'دفع بانتظار التأكيد' : 'تحديث طريقة دفع',
      body: `الطلب ${order.code} — ${method}${ref ? ` — ${ref}` : ''}`,
      link: '/admin.html#/payments',
      type: 'payment'
    });
    const full = oq.getOrder(order.id);
    notify.orderUpdated(full);
    res.json({ ok: true, order: orderView(full, req.user) });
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

router.get(
  '/profile',
  asyncHandler(async (req, res) => {
    const reviews = all(
      `SELECT r.*, ca.name AS captain_name FROM reviews r JOIN users ca ON ca.id = r.captain_id
       WHERE r.customer_id = ? ORDER BY r.id DESC LIMIT 20`,
      [req.user.id]
    );
    res.json({ ok: true, stats: customerStats(req.user.id), reviews });
  })
);

module.exports = router;
