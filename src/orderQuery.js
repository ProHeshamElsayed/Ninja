'use strict';

const { all, get, run } = require('./db');
const { nowISO, round2, rangeForPreset } = require('./utils');

const ORDER_SELECT = `
SELECT o.*,
  s.name AS service_name, s.icon AS service_icon,
  v.name AS vehicle_name,
  cu.name AS customer_name, cu.phone AS customer_phone, cu.email AS customer_email,
  ca.name AS captain_name, ca.phone AS captain_phone, ca.avatar AS captain_avatar,
  cp.vehicle_type AS captain_vehicle, cp.vehicle_model AS captain_vehicle_model,
  cp.plate_number AS captain_plate, cp.rating_avg AS captain_rating,
  cp.current_lat AS captain_lat, cp.current_lng AS captain_lng,
  r.rating AS review_rating, r.comment AS review_comment, r.created_at AS review_created_at
FROM orders o
LEFT JOIN services s ON s.key = o.service_key
LEFT JOIN vehicles v ON v.key = o.vehicle_key
LEFT JOIN users cu ON cu.id = o.customer_id
LEFT JOIN users ca ON ca.id = o.captain_id
LEFT JOIN captains cp ON cp.user_id = o.captain_id
LEFT JOIN reviews r ON r.order_id = o.id
`;

function getOrder(id) {
  return get(`${ORDER_SELECT} WHERE o.id = ?`, [id]);
}

function getOrderByCode(code) {
  return get(`${ORDER_SELECT} WHERE o.code = ?`, [code]);
}

function listOrders({ where = [], params = [], limit = 50, offset = 0, orderBy = 'o.created_at DESC' } = {}) {
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return all(`${ORDER_SELECT} ${clause} ORDER BY ${orderBy} LIMIT ? OFFSET ?`, [...params, limit, offset]);
}

function countOrders(where = [], params = []) {
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return get(`SELECT COUNT(*) AS c FROM orders o ${clause}`, params).c;
}

function addEvent(orderId, type, text, actorId = null, lat = null, lng = null) {
  return run('INSERT INTO order_events(order_id,type,text,lat,lng,actor_id,created_at) VALUES(?,?,?,?,?,?,?)', [
    orderId,
    type,
    text,
    lat,
    lng,
    actorId,
    nowISO()
  ]).lastInsertRowid;
}

function eventsForOrder(orderId) {
  return all('SELECT * FROM order_events WHERE order_id = ? ORDER BY id ASC', [orderId]);
}

function pendingCommission(captainUserId) {
  return get(
    `SELECT COALESCE(SUM(o.commission),0) AS c
     FROM orders o
     WHERE o.captain_id = ? AND o.status = 'completed' AND o.payment_method = 'cash'
       AND NOT EXISTS (SELECT 1 FROM settlement_orders so WHERE so.order_id = o.id)`,
    [captainUserId]
  ).c;
}

function recalcCaptain(captainUserId) {
  const cap = get('SELECT * FROM captains WHERE user_id = ?', [captainUserId]);
  if (!cap) return;
  const rating = get(
    `SELECT COALESCE(AVG(rating),0) AS avg, COUNT(*) AS c FROM reviews WHERE captain_id = ? AND status = 'published'`,
    [captainUserId]
  );
  const due = Number(pendingCommission(captainUserId));
  run('UPDATE captains SET rating_avg = ?, rating_count = ?, commission_due = ? WHERE user_id = ?', [
    round2(Number(rating.avg)),
    Number(rating.c),
    round2(due),
    captainUserId
  ]);
}

function earningsFor(captainUserId, startISO, endISO) {
  const row = get(
    `SELECT COUNT(*) AS trips, COALESCE(SUM(price),0) AS gross,
            COALESCE(SUM(commission),0) AS commission, COALESCE(SUM(captain_net),0) AS net
     FROM orders
     WHERE captain_id = ? AND status = 'completed' AND completed_at >= ? AND completed_at < ?`,
    [captainUserId, startISO, endISO]
  );
  return {
    trips: Number(row.trips) || 0,
    gross: round2(Number(row.gross) || 0),
    commission: round2(Number(row.commission) || 0),
    net: round2(Number(row.net) || 0)
  };
}

function earningsSummary(captainUserId) {
  const today = rangeForPreset('today');
  const week = rangeForPreset('week');
  const month = rangeForPreset('month');
  const total = get(
    `SELECT COUNT(*) AS trips, COALESCE(SUM(captain_net),0) AS net
     FROM orders WHERE captain_id = ? AND status = 'completed'`,
    [captainUserId]
  );
  return {
    today: earningsFor(captainUserId, today.startISO, today.endISO),
    week: earningsFor(captainUserId, week.startISO, week.endISO),
    month: earningsFor(captainUserId, month.startISO, month.endISO),
    total: { trips: Number(total.trips) || 0, net: round2(Number(total.net) || 0) },
    pending_commission: round2(Number(pendingCommission(captainUserId)))
  };
}

module.exports = {
  ORDER_SELECT,
  getOrder,
  getOrderByCode,
  listOrders,
  countOrders,
  addEvent,
  eventsForOrder,
  pendingCommission,
  recalcCaptain,
  earningsFor,
  earningsSummary
};
