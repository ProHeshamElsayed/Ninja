'use strict';

const express = require('express');
const { all, get, run } = require('../db');
const { requireAuth, audit } = require('../auth');
const { ApiError, asyncHandler, nowISO, truncate } = require('../utils');
const events = require('../events');
const { orderView } = require('../serializers');

const router = express.Router();

function accessOrder(orderId, user) {
  const order = get('SELECT * FROM orders WHERE id = ?', [orderId]);
  if (!order) throw new ApiError(404, 'الطلب غير موجود');
  const allowed =
    user.role === 'admin' ||
    (user.role === 'customer' && order.customer_id === user.id) ||
    (user.role === 'captain' && order.captain_id === user.id);
  if (!allowed) throw new ApiError(403, 'غير مصرح لك بالوصول لهذه المحادثة');
  return order;
}

function messageView(m) {
  return {
    id: m.id,
    order_id: m.order_id,
    sender_id: m.sender_id,
    sender_name: m.sender_name,
    sender_role: m.sender_role,
    receiver_id: m.receiver_id,
    body: m.body,
    kind: m.kind,
    read_at: m.read_at,
    created_at: m.created_at,
    mine: undefined
  };
}

function listMessages(orderId, viewerId) {
  const rows = all(
    `SELECT m.*, u.name AS sender_name, u.role AS sender_role
     FROM messages m JOIN users u ON u.id = m.sender_id
     WHERE m.order_id = ? AND m.kind = 'chat' ORDER BY m.id ASC LIMIT 500`,
    [orderId]
  );
  return rows.map((m) => ({ ...messageView(m), mine: m.sender_id === viewerId }));
}

router.get(
  '/:orderId/messages',
  requireAuth,
  asyncHandler(async (req, res) => {
    const order = accessOrder(Number(req.params.orderId), req.user);
    run("UPDATE messages SET read_at = ? WHERE order_id = ? AND receiver_id = ? AND read_at IS NULL", [
      nowISO(),
      order.id,
      req.user.id
    ]);
    res.json({ ok: true, messages: listMessages(order.id, req.user.id) });
  })
);

router.post(
  '/:orderId/messages',
  requireAuth,
  asyncHandler(async (req, res) => {
    const order = accessOrder(Number(req.params.orderId), req.user);
    if (order.status === 'cancelled') throw new ApiError(400, 'لا يمكن إرسال رسائل في طلب ملغي');
    const body = truncate(String(req.body?.body || '').trim(), 1500);
    if (!body) throw new ApiError(400, 'اكتب رسالة');
    const receiver =
      req.user.role === 'admin' ? (order.captain_id || order.customer_id) : req.user.role === 'customer' ? order.captain_id : order.customer_id;
    const t = nowISO();
    const id = run('INSERT INTO messages(order_id,sender_id,receiver_id,body,kind,created_at) VALUES(?,?,?,?,?,?)', [
      order.id,
      req.user.id,
      receiver || null,
      body,
      'chat',
      t
    ]).lastInsertRowid;
    const msg = {
      id,
      order_id: order.id,
      sender_id: req.user.id,
      sender_name: req.user.name,
      sender_role: req.user.role,
      receiver_id: receiver || null,
      body,
      kind: 'chat',
      read_at: null,
      created_at: t
    };
    events.toOrder(order.id, 'chat:message', msg);
    if (receiver) events.toUser(receiver, 'chat:message', msg);
    res.status(201).json({ ok: true, message: { ...msg, mine: true } });
  })
);

router.get(
  '/inbox',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (req.user.role !== 'admin') throw new ApiError(403, 'غير مصرح');
    const rows = all(
      `SELECT m.*, u.name AS sender_name, u.role AS sender_role
       FROM messages m JOIN users u ON u.id = m.sender_id
       WHERE m.kind = 'chat' ORDER BY m.id DESC LIMIT 300`
    );
    res.json({ ok: true, messages: rows });
  })
);

module.exports = { router, accessOrder, listMessages, messageView };
