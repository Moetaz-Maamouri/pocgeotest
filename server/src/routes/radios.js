'use strict';

const express = require('express');
const db = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { emitToRadioAudience } = require('../sockets');
const radios = require('../services/radios');
const { listPositions } = require('../services/positions');
const {
  asyncHandler,
  HttpError,
  parseId,
  requiredText,
  optionalInt,
  requiredInt,
} = require('../utils/http');

const router = express.Router();

const ALLOWED_STATUSES = ['active', 'inactive', 'offline'];

function pick(body, ...keys) {
  for (const key of keys) {
    if (body[key] !== undefined) return body[key];
  }
  return undefined;
}

function parseStatus(value, fallback = undefined) {
  if (value === undefined || value === null || value === '') return fallback;
  const status = String(value).toLowerCase();
  if (!ALLOWED_STATUSES.includes(status)) {
    throw new HttpError(400, `status doit être l'un de : ${ALLOWED_STATUSES.join(', ')}`, 'INVALID_FIELD');
  }
  return status;
}

async function assertGroupExists(groupId) {
  const { rows } = await db.query('SELECT id FROM radio_groups WHERE id = $1', [groupId]);
  if (rows.length === 0) throw new HttpError(400, `Le groupe #${groupId} n'existe pas`, 'GROUP_NOT_FOUND');
}

/** GET /api/radios?groupId=1 - scoped by the user's groups unless admin. */
router.get(
  '/',
  authenticate,
  asyncHandler(async (req, res) => {
    const groupId = req.query.groupId !== undefined ? parseId(req.query.groupId, 'groupId') : null;
    const data = await radios.listRadios(req.user, { groupId });
    res.json({ data, meta: { count: data.length } });
  })
);

/** GET /api/radios/:id */
router.get(
  '/:id',
  authenticate,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'id');
    const radio = await radios.findRadio(req.user, id);
    if (!radio) throw new HttpError(404, 'Radio introuvable', 'RADIO_NOT_FOUND');
    res.json({ data: radio });
  })
);

/**
 * POST /api/radios  (admin)
 * Body: { imei, name, groupId, status?, batteryLevel? }
 * Coordinates are NOT written here: they live in radio_positions.
 */
router.post(
  '/',
  authenticate,
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const imei = requiredText(body.imei, 'imei', { max: 100 });
    const name = requiredText(body.name, 'name', { max: 100 });
    const groupId = requiredInt(pick(body, 'groupId', 'group_id'), 'groupId', { min: 1 });
    const status = parseStatus(pick(body, 'status'), 'offline');
    const batteryLevel = optionalInt(pick(body, 'batteryLevel', 'battery_level'), 'batteryLevel', {
      min: 0,
      max: 100,
    });

    await assertGroupExists(groupId);

    const { rows } = await db.query(
      `INSERT INTO radios (imei, name, group_id, status, battery_level)
       VALUES ($1, $2, $3, $4, COALESCE($5, 100))
       RETURNING id`,
      [imei, name, groupId, status, batteryLevel]
    );

    const radio = await radios.findRadio(req.user, rows[0].id);
    emitToRadioAudience(req.app.get('io'), 'radio:created', { radio }, groupId);
    res.status(201).json({ data: radio });
  })
);

/** PUT /api/radios/:id  (admin) - partial update of radio metadata. */
router.put(
  '/:id',
  authenticate,
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'id');
    const body = req.body || {};
    const fields = [];
    const params = [];

    if (body.name !== undefined) {
      params.push(requiredText(body.name, 'name', { max: 100 }));
      fields.push(`name = $${params.length}`);
    }
    if (body.imei !== undefined) {
      params.push(requiredText(body.imei, 'imei', { max: 100 }));
      fields.push(`imei = $${params.length}`);
    }
    if (pick(body, 'groupId', 'group_id') !== undefined) {
      const groupId = requiredInt(pick(body, 'groupId', 'group_id'), 'groupId', { min: 1 });
      await assertGroupExists(groupId);
      params.push(groupId);
      fields.push(`group_id = $${params.length}`);
    }
    if (body.status !== undefined) {
      params.push(parseStatus(body.status));
      fields.push(`status = $${params.length}`);
    }
    if (pick(body, 'batteryLevel', 'battery_level') !== undefined) {
      params.push(optionalInt(pick(body, 'batteryLevel', 'battery_level'), 'batteryLevel', {
        min: 0,
        max: 100,
      }));
      fields.push(`battery_level = $${params.length}`);
    }

    if (fields.length === 0) throw new HttpError(400, 'Aucun champ à mettre à jour', 'NOTHING_TO_UPDATE');

    params.push(id);
    const { rowCount } = await db.query(`UPDATE radios SET ${fields.join(', ')} WHERE id = $${params.length}`, params);
    if (rowCount === 0) throw new HttpError(404, 'Radio introuvable', 'RADIO_NOT_FOUND');

    const radio = await radios.findRadio(req.user, id);
    emitToRadioAudience(req.app.get('io'), 'radio:updated', { radio }, radio.groupId);
    res.json({ data: radio });
  })
);

/**
 * DELETE /api/radios/:id  (admin)
 * Deletes the radio and its GPS history/alert rows in one transaction, because
 * radio_positions.radio_id and alerts.radio_id have no ON DELETE CASCADE.
 */
router.delete(
  '/:id',
  authenticate,
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'id');

    const deletedGroup = await db.withTransaction(async (client) => {
      const { rows } = await client.query('SELECT id, name, group_id FROM radios WHERE id = $1 FOR UPDATE', [id]);
      if (rows.length === 0) throw new HttpError(404, 'Radio introuvable', 'RADIO_NOT_FOUND');

      await client.query('DELETE FROM alerts WHERE radio_id = $1', [id]);
      await client.query('DELETE FROM radio_positions WHERE radio_id = $1', [id]);
      await client.query('DELETE FROM radios WHERE id = $1', [id]);
      return rows[0];
    });

    emitToRadioAudience(req.app.get('io'), 'radio:deleted', { id, groupId: deletedGroup.group_id }, deletedGroup.group_id);
    res.json({ data: { id, name: deletedGroup.name }, message: 'Radio supprimée' });
  })
);

/** GET /api/radios/:id/positions?limit=200 - history for one radio. */
router.get(
  '/:id/positions',
  authenticate,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'id');
    const limit = req.query.limit !== undefined ? Math.min(Math.max(Number(req.query.limit) || 200, 1), 1000) : 200;

    const radio = await radios.findRadio(req.user, id);
    if (!radio) throw new HttpError(404, 'Radio introuvable', 'RADIO_NOT_FOUND');

    const data = await listPositions(req.user, { radioId: id, limit });
    res.json({ data, meta: { count: data.length, radioId: id } });
  })
);

module.exports = router;
