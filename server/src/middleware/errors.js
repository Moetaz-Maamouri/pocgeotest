'use strict';

const config = require('../config');
const { HttpError } = require('../utils/http');

function notFound(req, res) {
  res.status(404).json({
    error: `Route introuvable : ${req.method} ${req.originalUrl}`,
    code: 'NOT_FOUND',
  });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err instanceof HttpError) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code || 'REQUEST_ERROR',
      ...(err.details ? { details: err.details } : {}),
    });
  }

  // PostgreSQL integrity errors mapped to meaningful HTTP statuses.
  if (err && err.code === '23505') {
    return res.status(409).json({ error: 'Cette valeur existe déjà', code: 'CONFLICT' });
  }
  if (err && err.code === '23503') {
    return res.status(409).json({
      error: 'Référence invalide : la ressource liée est utilisée ou inexistante',
      code: 'FOREIGN_KEY_CONFLICT',
    });
  }
  if (err && err.code === '23514') {
    return res.status(400).json({ error: 'Valeur refusée par une contrainte de la base', code: 'CHECK_VIOLATION' });
  }
  if (err && (err.code === 'ECONNREFUSED' || err.code === 'ETIMEDOUT' || err.code === '57P01')) {
    console.error('[error] base de données indisponible:', err.message);
    return res.status(503).json({ error: 'Base de données indisponible', code: 'DATABASE_UNAVAILABLE' });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Corps de requête JSON invalide', code: 'INVALID_JSON' });
  }

  console.error('[error]', err);
  const message = config.isProduction ? 'Erreur interne du serveur' : err.message || 'Erreur interne du serveur';
  return res.status(500).json({ error: message, code: 'INTERNAL_ERROR' });
}

module.exports = { notFound, errorHandler };
