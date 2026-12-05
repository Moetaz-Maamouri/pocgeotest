'use strict';

const jwt = require('jsonwebtoken');
const config = require('../config');

/**
 * Accepts the standard `Authorization: Bearer <token>` header.
 * A bare token is still accepted so old clients keep working during migration.
 */
function extractToken(req) {
  const header = req.headers.authorization || req.headers.Authorization;
  if (header) {
    const match = /^Bearer\s+(.+)$/i.exec(String(header));
    return (match ? match[1] : String(header)).trim();
  }
  if (req.query && typeof req.query.token === 'string') return req.query.token.trim();
  return null;
}

function toUser(payload) {
  const groupIds = Array.isArray(payload.groupIds)
    ? payload.groupIds.map(Number).filter((id) => Number.isInteger(id) && id > 0)
    : [];
  return {
    id: Number(payload.sub),
    name: payload.name,
    email: payload.email,
    role: payload.role || 'client',
    groupIds,
  };
}

function authenticate(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentification requise', code: 'AUTH_REQUIRED' });
  }
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    req.user = toUser(payload);
    return next();
  } catch (err) {
    const expired = err.name === 'TokenExpiredError';
    return res.status(401).json({
      error: expired ? 'Session expirée, veuillez vous reconnecter' : 'Token invalide',
      code: expired ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
    });
  }
}

function isAdmin(user) {
  return Boolean(user) && user.role === 'admin';
}

/** admin and superviseur may write; client is read-only. */
function canManage(user) {
  return isAdmin(user) || (Boolean(user) && user.role === 'superviseur');
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentification requise', code: 'AUTH_REQUIRED' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Droits insuffisants pour cette opération', code: 'FORBIDDEN' });
    }
    return next();
  };
}

/** true when the user may see the given group. */
function canAccessGroup(user, groupId) {
  if (isAdmin(user)) return true;
  if (!user || groupId === null || groupId === undefined) return false;
  return user.groupIds.includes(Number(groupId));
}

function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      groupIds: user.groupIds,
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

module.exports = {
  authenticate,
  requireRole,
  extractToken,
  toUser,
  isAdmin,
  canManage,
  canAccessGroup,
  signToken,
  JWT_EXPIRES_IN: config.jwtExpiresIn,
};
