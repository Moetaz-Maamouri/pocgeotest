'use strict';

const express = require('express');
const { authenticate, canManage } = require('../middleware/auth');
const { emitToRadioAudience } = require('../sockets');
const positions = require('../services/positions');
const {
  asyncHandler,
  HttpError,
  parseId,
  requiredCoordinate,
  optionalInt,
  requiredInt,
  parseDate,
} = require('../utils/http');

const router = express.Router();

function pick(body, ...keys) {
  for (const key of keys) {
    if (body[key] !== undefined) return body[key];
  }
  return undefined;
}

/**
 * GET /api/radio-positions?radioId=1&from=ISO&to=ISO&limit=200
 * Newest first, limited to the radios the user is allowed to see.
 */
router.get(
  '/',
  authenticate,
  asyncHandler(async (req, res) => {
    const radioId = req.query.radioId !== undefined ? parseId(req.query.radioId, 'radioId') : null;
    const from = req.query.from ? parseDate(req.query.from, 'from') : null;
    const to = req.query.to ? parseDate(req.query.to, 'to') : null;
    const requestedLimit = req.query.limit !== undefined ? Number(req.query.limit) : 200;
    const limit = Math.min(Math.max(Number.isFinite(requestedLimit) ? requestedLimit : 200, 1), 1000);

    const data = await positions.listPositions(req.user, { radioId, from, to, limit });
    res.json({ data, meta: { count: data.length, limit } });
  })
);

/** GET /api/radio-positions/latest - last fix per visible radio. */
router.get(
  '/latest',
  authenticate,
  asyncHandler(async (req, res) => {
    const data = await positions.listLatestPositions(req.user);
    res.json({ data, meta: { count: data.length } });
  })
);

/**
 * POST /api/radio-positions  (admin, superviseur)
 * Body: { radioId, latitude, longitude, signalQuality?, batteryLevel?, recordedAt? }
 * The position is stored first; the Socket.IO broadcast happens after the commit.
 */
router.post(
  '/',
  authenticate,
  asyncHandler(async (req, res) => {
    if (!canManage(req.user)) {
      throw new HttpError(403, "Droits insuffisants : rôle admin ou superviseur requis", 'FORBIDDEN');
    }

    const body = req.body || {};
    const radioId = requiredInt(pick(body, 'radioId', 'radio_id'), 'radioId', { min: 1 });
    const latitude = requiredCoordinate(body.latitude, 'latitude', 90);
    const longitude = requiredCoordinate(body.longitude, 'longitude', 180);
    const signalQuality = optionalInt(pick(body, 'signalQuality', 'signal_quality'), 'signalQuality', {
      min: -200,
      max: 100,
    });
    const batteryLevel = optionalInt(pick(body, 'batteryLevel', 'battery_level'), 'batteryLevel', {
      min: 0,
      max: 100,
    });
    const recordedAt = parseDate(pick(body, 'recordedAt', 'recorded_at'), 'recordedAt');

    const { radio, position } = await positions.recordPosition(
      { radioId, latitude, longitude, signalQuality, batteryLevel, recordedAt },
      req.user
    );

    emitToRadioAudience(req.app.get('io'), 'radio:position', { radio, position }, radio.groupId);
    res.status(201).json({ data: position });
  })
);

module.exports = router;
