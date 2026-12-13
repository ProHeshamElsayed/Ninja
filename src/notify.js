'use strict';

const { all, get, run } = require('./db');
const { nowISO } = require('./utils');
const events = require('./events');

function push(userId, { title, body = null, link = null, type = 'info' }) {
  const t = nowISO();
  const id = run('INSERT INTO notifications(user_id,title,body,link,type,created_at) VALUES(?,?,?,?,?,?)', [
    userId,
    title,
    body,
    link,
    type,
    t
  ]).lastInsertRowid;
  const row = { id, user_id: userId, title, body, link, type, read_at: null, created_at: t };
  events.toUser(userId, 'notification', row);
  return row;
}

function pushMany(userIds, payload) {
  const unique = [...new Set(userIds.filter(Boolean))];
  const out = [];
  for (const uid of unique) out.push(push(uid, payload));
  return out;
}

function admins() {
  return all("SELECT id FROM users WHERE role = 'admin' AND status = 'active'").map((r) => r.id);
}

function pushAdmins(payload) {
  const rows = pushMany(admins(), payload);
  events.toAdmins('notification', payload);
  return rows;
}

function onlineCaptains(vehicleType = null) {
  return all(
    `SELECT u.id FROM captains c JOIN users u ON u.id = c.user_id
     WHERE u.status = 'active' AND c.verified = 1 AND c.online = 1 AND c.available = 1
       ${vehicleType ? 'AND c.vehicle_type = ?' : ''}`,
    vehicleType ? [vehicleType] : []
  ).map((r) => r.id);
}

function pushCaptains(payload, vehicleType = null) {
  const rows = pushMany(onlineCaptains(vehicleType), payload);
  events.toCaptains('notification', payload);
  return rows;
}

function orderUpdated(order, extra = {}) {
  events.toUser(order.customer_id, 'order:updated', extra);
  if (order.captain_id) events.toUser(order.captain_id, 'order:updated', extra);
  events.toAdmins('order:updated', extra);
  events.toOrder(order.id, 'order:updated', extra);
}

module.exports = { push, pushMany, admins, pushAdmins, onlineCaptains, pushCaptains, orderUpdated };
