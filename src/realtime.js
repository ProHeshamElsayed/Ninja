'use strict';

const { Server } = require('socket.io');
const { get, run } = require('./db');
const { parseCookies, userFromToken } = require('./auth');
const { nowISO } = require('./utils');
const events = require('./events');

function init(httpServer) {
  const io = new Server(httpServer, {
    cors: { origin: true, credentials: true },
    maxHttpBufferSize: 200_000,
    pingInterval: 20_000,
    pingTimeout: 25_000
  });
  events.setIO(io);

  io.use((socket, next) => {
    try {
      const cookieToken = parseCookies(socket.request)[require('./auth').COOKIE];
      const token = socket.handshake.auth?.token || cookieToken;
      socket.user = token ? userFromToken(token) : null;
      next();
    } catch (err) {
      next(err);
    }
  });

  io.on('connection', (socket) => {
    const user = socket.user;
    socket.join('public');
    if (user) {
      socket.join(`user:${user.id}`);
      if (user.role === 'admin') socket.join('admins');
      if (user.role === 'customer') socket.join('customers');
      if (user.role === 'captain') socket.join('captains');
    }
    socket.emit('hello', {
      ok: true,
      user: user ? { id: user.id, role: user.role, name: user.name } : null,
      at: nowISO()
    });

    socket.on('order:join', (payload, ack) => {
      try {
        const orderId = Number(payload?.orderId || payload);
        if (!orderId) throw new Error('bad id');
        const order = get('SELECT * FROM orders WHERE id = ?', [orderId]);
        if (!order) throw new Error('not found');
        const allowed =
          user?.role === 'admin' ||
          (user?.role === 'customer' && order.customer_id === user.id) ||
          (user?.role === 'captain' && order.captain_id === user.id);
        if (!allowed) throw new Error('forbidden');
        socket.join(`order:${orderId}`);
        if (typeof ack === 'function') ack({ ok: true });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('order:leave', (payload) => {
      const orderId = Number(payload?.orderId || payload);
      if (orderId) socket.leave(`order:${orderId}`);
    });

    socket.on('chat:typing', (payload) => {
      if (!user) return;
      const orderId = Number(payload?.orderId);
      if (!orderId) return;
      socket.to(`order:${orderId}`).emit('chat:typing', { orderId, user_id: user.id, name: user.name });
    });

    let lastLoc = 0;
    socket.on('captain:location', (payload) => {
      if (!user || user.role !== 'captain') return;
      const now = Date.now();
      if (now - lastLoc < 2000) return;
      lastLoc = now;
      const lat = Number(payload?.lat);
      const lng = Number(payload?.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      run('UPDATE captains SET current_lat = ?, current_lng = ?, last_seen = ? WHERE user_id = ?', [lat, lng, nowISO(), user.id]);
      const trip = get(
        "SELECT * FROM orders WHERE captain_id = ? AND status IN ('accepted','arrived','in_progress') ORDER BY id DESC LIMIT 1",
        [user.id]
      );
      if (trip) {
        const data = { order_id: trip.id, lat, lng, at: nowISO() };
        io.to(`order:${trip.id}`).emit('captain:location', data);
        io.to(`user:${trip.customer_id}`).emit('captain:location', data);
        io.to('admins').emit('captain:location', { captain_id: user.id, ...data });
      }
      io.emit('captain:location', { captain_id: user.id, lat, lng });
    });

    socket.on('disconnect', () => {
      /* presence handled manually by captain toggle */
    });
  });

  return io;
}

module.exports = { init };
