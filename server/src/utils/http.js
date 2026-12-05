'use strict';

const http = require('node:http');

class HttpError extends Error {
  constructor(status, message, code, details) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    if (code) this.code = code;
    if (details) this.details = details;
  }
}

/** Express 5 forwards rejected promises, but wrapping keeps intent explicit. */
function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function parseId(value, field = 'id') {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, `${field} invalide`, 'INVALID_ID');
  }
  return id;
}

function optionalText(value, field, { max = 255 } = {}) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') {
    throw new HttpError(400, `${field} doit être une chaîne de caractères`, 'INVALID_FIELD');
  }
  const trimmed = value.trim();
  if (trimmed.length > max) {
    throw new HttpError(400, `${field} dépasse ${max} caractères`, 'INVALID_FIELD');
  }
  return trimmed;
}

function requiredText(value, field, { max = 255 } = {}) {
  const text = optionalText(value, field, { max });
  if (!text) throw new HttpError(400, `${field} est obligatoire`, 'MISSING_FIELD');
  return text;
}

function optionalInt(value, field, { min = null, max = null } = {}) {
  if (value === undefined || value === null || value === '') return null;
  const num = Number(value);
  if (!Number.isInteger(num)) {
    throw new HttpError(400, `${field} doit être un entier`, 'INVALID_FIELD');
  }
  if ((min !== null && num < min) || (max !== null && num > max)) {
    throw new HttpError(400, `${field} doit être compris entre ${min} et ${max}`, 'INVALID_FIELD');
  }
  return num;
}

function requiredInt(value, field, options = {}) {
  const num = optionalInt(value, field, options);
  if (num === null) throw new HttpError(400, `${field} est obligatoire`, 'MISSING_FIELD');
  return num;
}

function requiredCoordinate(value, field, limit) {
  if (value === undefined || value === null || value === '') {
    throw new HttpError(400, `${field} est obligatoire`, 'MISSING_FIELD');
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < -limit || num > limit) {
    throw new HttpError(400, `${field} doit être comprise entre -${limit} et ${limit}`, 'INVALID_FIELD');
  }
  return num;
}

function parseDate(value, field) {
  if (value === undefined || value === null || value === '') return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new HttpError(400, `${field} n'est pas une date valide (ISO 8601 attendu)`, 'INVALID_DATE');
  }
  return date;
}

/** Keeps only relative, finite coordinates, so the UI never plots garbage. */
function isValidCoordinate(latitude, longitude) {
  const lat = Number(latitude);
  const lon = Number(longitude);
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180 &&
    !(lat === 0 && lon === 0)
  );
}

module.exports = {
  HttpError,
  asyncHandler,
  parseId,
  optionalText,
  requiredText,
  optionalInt,
  requiredInt,
  requiredCoordinate,
  parseDate,
  isValidCoordinate,
  http,
};
