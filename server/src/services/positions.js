'use strict';

const db = require('../db');
const { isAdmin } = require('../middleware/auth');
const { HttpError } = require('../utils/http');
const { findRadioRaw } = require('./radios');

const POSITION_SELECT = `
  SELECT p.id, p.radio_id, r.name AS radio_name,
         p.latitude::float8  AS latitude,
         p.longitude::float8 AS longitude,
         p.signal_quality, p.battery_level, p.recorded_at
    FROM radio_positions p
    JOIN radios r ON r.id = p.radio_id`;

function mapPosition(row) {
  return {
    id: row.id,
    radioId: row.radio_id,
    radioName: row.radio_name,
    latitude: row.latitude,
    longitude: row.longitude,
    signalQuality: row.signal_quality,
    batteryLevel: row.battery_level,
    recordedAt: row.recorded_at,
  };
}

/**
 * Position history, newest first. Non-admin users are limited to the radios of
 * their own groups through a subquery on radios.group_id.
 */
async function listPositions(user, { radioId = null, from = null, to = null, limit = 200 } = {}) {
  const params = [];
  const conditions = [];

  if (radioId !== null) {
    params.push(radioId);
    conditions.push(`p.radio_id = $${params.length}`);
  }
  if (from) {
    params.push(from);
    conditions.push(`p.recorded_at >= $${params.length}`);
  }
  if (to) {
    params.push(to);
    conditions.push(`p.recorded_at <= $${params.length}`);
  }
  if (!isAdmin(user)) {
    if (!user.groupIds || user.groupIds.length === 0) {
      conditions.push('FALSE');
    } else {
      params.push(user.groupIds);
      conditions.push(
        `p.radio_id IN (SELECT id FROM radios WHERE group_id = ANY($${params.length}::int[]))`
      );
    }
  }

  params.push(limit);
  const sql = `${POSITION_SELECT}
    ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
    ORDER BY p.recorded_at DESC, p.id DESC
    LIMIT $${params.length}`;
  const { rows } = await db.query(sql, params);
  return rows.map(mapPosition);
}

/** Latest known fix for every visible radio. */
async function listLatestPositions(user) {
  const params = [];
  let scope = '';
  if (!isAdmin(user)) {
    if (!user.groupIds || user.groupIds.length === 0) {
      scope = 'AND FALSE';
    } else {
      params.push(user.groupIds);
      scope = `AND r.group_id = ANY($${params.length}::int[])`;
    }
  }
  const sql = `
    SELECT p.id, p.radio_id, r.name AS radio_name,
           p.latitude::float8 AS latitude, p.longitude::float8 AS longitude,
           p.signal_quality, p.battery_level, p.recorded_at
      FROM radio_positions p
      JOIN radios r ON r.id = p.radio_id
     WHERE p.id IN (
       SELECT DISTINCT ON (radio_id) id
         FROM radio_positions
        ORDER BY radio_id, recorded_at DESC, id DESC
     )
     ${scope}
     ORDER BY p.recorded_at DESC`;
  const { rows } = await db.query(sql, params);
  return rows.map(mapPosition);
}

/**
 * Stores a real GPS fix. The radio status/battery are refreshed in the same
 * transaction so a broadcast is only sent after a committed write.
 */
async function recordPosition({ radioId, latitude, longitude, signalQuality, batteryLevel, recordedAt }, user) {
  const radio = await findRadioRaw(radioId);
  if (!radio) throw new HttpError(404, 'Radio introuvable', 'RADIO_NOT_FOUND');
  if (!isAdmin(user) && !user.groupIds.includes(radio.group_id)) {
    throw new HttpError(403, 'Cette radio appartient à un autre groupe', 'FORBIDDEN');
  }

  const result = await db.withTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO radio_positions (radio_id, latitude, longitude, signal_quality, battery_level, recorded_at)
       VALUES ($1, $2, $3, $4, $5, COALESCE($6, CURRENT_TIMESTAMP))
       RETURNING id, radio_id, latitude::float8 AS latitude, longitude::float8 AS longitude,
                 signal_quality, battery_level, recorded_at`,
      [radioId, latitude, longitude, signalQuality, batteryLevel, recordedAt]
    );
    await client.query(
      `UPDATE radios
          SET status = 'active',
              battery_level = COALESCE($2, battery_level)
        WHERE id = $1`,
      [radioId, batteryLevel]
    );
    return rows[0];
  });

  return {
    radio: {
      id: radio.id,
      name: radio.name,
      imei: radio.imei,
      groupId: radio.group_id,
      status: 'active',
      batteryLevel: batteryLevel !== null && batteryLevel !== undefined ? batteryLevel : radio.battery_level,
    },
    position: {
      id: result.id,
      radioId: result.radio_id,
      radioName: radio.name,
      latitude: result.latitude,
      longitude: result.longitude,
      signalQuality: result.signal_quality,
      batteryLevel: result.battery_level,
      recordedAt: result.recorded_at,
    },
  };
}

module.exports = { listPositions, listLatestPositions, recordPosition, mapPosition };
