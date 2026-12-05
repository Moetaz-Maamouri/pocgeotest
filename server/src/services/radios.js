'use strict';

const db = require('../db');
const { isAdmin } = require('../middleware/auth');

/**
 * Radios never store coordinates in this schema: the last known GPS fix comes
 * from the most recent radio_positions row (see database/schema.sql).
 */
const RADIO_SELECT = `
  SELECT r.id, r.name, r.imei, r.group_id, g.name AS group_name,
         r.status, r.battery_level, r.created_at,
         lp.latitude::float8  AS latitude,
         lp.longitude::float8 AS longitude,
         lp.recorded_at       AS last_position_at,
         lp.signal_quality    AS signal_quality
    FROM radios r
    LEFT JOIN radio_groups g ON g.id = r.group_id
    LEFT JOIN LATERAL (
      SELECT p.latitude, p.longitude, p.recorded_at, p.signal_quality
        FROM radio_positions p
       WHERE p.radio_id = r.id
       ORDER BY p.recorded_at DESC, p.id DESC
       LIMIT 1
    ) lp ON TRUE`;

function mapRadio(row) {
  return {
    id: row.id,
    name: row.name,
    imei: row.imei,
    groupId: row.group_id,
    groupName: row.group_name,
    status: row.status,
    batteryLevel: row.battery_level,
    createdAt: row.created_at,
    latitude: row.latitude,
    longitude: row.longitude,
    lastPositionAt: row.last_position_at,
    signalQuality: row.signal_quality,
  };
}

function scopeFor(user, column, params) {
  if (isAdmin(user)) return null;
  if (!user.groupIds || user.groupIds.length === 0) return 'FALSE';
  params.push(user.groupIds);
  return `${column} = ANY($${params.length}::int[])`;
}

async function listRadios(user, { groupId = null } = {}) {
  const params = [];
  const conditions = [];
  const scope = scopeFor(user, 'r.group_id', params);
  if (scope) conditions.push(scope);
  if (groupId !== null) {
    params.push(groupId);
    conditions.push(`r.group_id = $${params.length}`);
  }
  const sql = `${RADIO_SELECT}
    ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
    ORDER BY r.name NULLS LAST, r.id`;
  const { rows } = await db.query(sql, params);
  return rows.map(mapRadio);
}

async function findRadio(user, id) {
  const params = [id];
  const conditions = ['r.id = $1'];
  const scope = scopeFor(user, 'r.group_id', params);
  if (scope) conditions.push(scope);
  const { rows } = await db.query(`${RADIO_SELECT} WHERE ${conditions.join(' AND ')}`, params);
  return rows[0] ? mapRadio(rows[0]) : null;
}

/** Internal lookup without the visibility scope (used before writes). */
async function findRadioRaw(id, client = db) {
  const { rows } = await client.query(
    'SELECT id, name, imei, group_id, status, battery_level FROM radios WHERE id = $1',
    [id]
  );
  return rows[0] || null;
}

module.exports = { RADIO_SELECT, mapRadio, listRadios, findRadio, findRadioRaw, scopeFor };
