'use strict';

/** ناقل الأحداث اللحظية (Socket.IO) مع بدائل آمنة إذا لم يكن متاحًا. */
let io = null;

function setIO(instance) {
  io = instance;
}

function emit(room, event, payload) {
  if (!io) return;
  try {
    if (room) io.to(room).emit(event, payload);
    else io.emit(event, payload);
  } catch {
    /* ignore */
  }
}

const toUser = (userId, event, payload) => emit(`user:${userId}`, event, payload);
const toOrder = (orderId, event, payload) => emit(`order:${orderId}`, event, payload);
const toAdmins = (event, payload) => emit('admins', event, payload);
const toCaptains = (event, payload) => emit('captains', event, payload);
const toCustomers = (event, payload) => emit('customers', event, payload);
const toPublic = (event, payload) => emit('public', event, payload);

module.exports = { setIO, emit, toUser, toOrder, toAdmins, toCaptains, toCustomers, toPublic };
