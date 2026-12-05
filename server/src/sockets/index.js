'use strict';

const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const config = require('../config');
const { getGroupIds } = require('../services/users');

/**
 * Realtime events
 * ---------------
 * Server -> client
 *   session:ready  { userId, role, groupIds, rooms }        after a successful handshake
 *   radio:position { radio, position }                      a new GPS fix was committed
 *   radio:created  { radio }                                admin created a radio
 *   radio:updated  { radio }                                radio metadata changed
 *   radio:deleted  { id, groupId }                          radio removed
 * Client -> server
 *   ping:app       (callback) -> { ok, at }                 latency / liveness check
 *
 * Rooms: `group:<id>` for the user's groups, `admins` for administrators.
 * A client never subscribes manually: rooms are derived from the JWT.
 */
function initSockets(server) {
  const io = new Server(server, {
    path: '/socket.io',
    cors: {
      origin: config.corsOrigins.length > 0 ? config.corsOrigins : true,
      methods: ['GET', 'POST'],
      credentials: false,
    },
    pingInterval: 25_000,
    pingTimeout: 20_000,
    maxHttpBufferSize: 1e6,
    // WebSocket first, polling kept as a fallback behind restrictive proxies.
    transports: ['websocket', 'polling'],
  });

  io.use(async (socket, next) => {
    try {
      const handshake = socket.handshake;
      const header = handshake.headers.authorization || '';
      const bearer = /^Bearer\s+(.+)$/i.exec(String(header));
      const token =
        (handshake.auth && handshake.auth.token) ||
        (bearer ? bearer[1] : null) ||
        (typeof handshake.query.token === 'string' ? handshake.query.token : null);

      if (!token) return next(new Error('AUTH_REQUIRED'));

      const payload = jwt.verify(token, config.jwtSecret);
      // Groups are read from the database so a regroup takes effect on reconnect.
      const groupIds = await getGroupIds(Number(payload.sub));

      socket.data.user = {
        id: Number(payload.sub),
        name: payload.name,
        email: payload.email,
        role: payload.role || 'client',
        groupIds,
      };
      return next();
    } catch (err) {
      const reason = err.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN';
      return next(new Error(reason));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;

    socket.join(`user:${user.id}`);
    if (user.role === 'admin') socket.join('admins');
    for (const groupId of user.groupIds) socket.join(`group:${groupId}`);

    socket.emit('session:ready', {
      userId: user.id,
      role: user.role,
      groupIds: user.groupIds,
    });

    socket.on('ping:app', (callback) => {
      const payload = { ok: true, at: Date.now() };
      if (typeof callback === 'function') callback(payload);
      else socket.emit('pong:app', payload);
    });

    socket.on('error', (err) => {
      console.error(`[socket] erreur client #${user.id}:`, err.message);
    });
  });

  io.on('error', (err) => console.error('[socket] erreur serveur:', err.message));

  return io;
}

/**
 * Emits to the admins room and to the owning group's room in a single call so
 * sockets belonging to both rooms receive the event exactly once.
 */
function emitToRadioAudience(io, event, payload, groupId) {
  if (!io) return;
  let target = io.to('admins');
  if (groupId !== null && groupId !== undefined) target = target.to(`group:${groupId}`);
  target.emit(event, payload);
}

module.exports = { initSockets, emitToRadioAudience };
