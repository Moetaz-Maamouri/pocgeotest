'use strict';

const bcrypt = require('bcryptjs');
const config = require('../config');
const db = require('../db');

const BCRYPT_PATTERN = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

/** Groups a user is attached to (users.group_id does not exist in this schema). */
async function getGroupIds(userId) {
  const { rows } = await db.query('SELECT group_id FROM user_groups WHERE user_id = $1 ORDER BY group_id', [userId]);
  return rows.map((row) => row.group_id);
}

async function getGroups(userId) {
  const { rows } = await db.query(
    `SELECT g.id, g.name, g.description
       FROM radio_groups g
       JOIN user_groups ug ON ug.group_id = g.id
      WHERE ug.user_id = $1
      ORDER BY g.name`,
    [userId]
  );
  return rows;
}

function publicUser(row, groupIds) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    groupIds,
  };
}

async function findUserByLogin(identifier) {
  const { rows } = await db.query(
    `SELECT id, name, email, role, password_hash
       FROM users
      WHERE lower(name) = lower($1) OR lower(email) = lower($1)
      ORDER BY id
      LIMIT 1`,
    [identifier]
  );
  return rows[0] || null;
}

async function findUserById(id) {
  const { rows } = await db.query('SELECT id, name, email, role FROM users WHERE id = $1', [id]);
  return rows[0] || null;
}

async function listUsers() {
  const { rows } = await db.query(
    `SELECT u.id, u.name, u.email, u.role, u.created_at,
            COALESCE(array_agg(ug.group_id ORDER BY ug.group_id) FILTER (WHERE ug.group_id IS NOT NULL), '{}') AS group_ids
       FROM users u
       LEFT JOIN user_groups ug ON ug.user_id = u.id
      GROUP BY u.id
      ORDER BY u.name`
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    createdAt: row.created_at,
    groupIds: row.group_ids,
  }));
}

/**
 * Verifies a password. Legacy rows in this database store plain text, so a
 * successful legacy check is transparently upgraded to a bcrypt hash.
 */
async function verifyPassword(plain, storedHash) {
  if (!storedHash) return { valid: false, legacy: false };

  if (BCRYPT_PATTERN.test(storedHash)) {
    return { valid: await bcrypt.compare(plain, storedHash), legacy: false };
  }

  // Rows created before the security fix are plain text in this database.
  return { valid: plain === storedHash, legacy: true };
}

async function hashPassword(plain) {
  return bcrypt.hash(plain, config.bcryptRounds);
}

async function upgradePasswordHash(userId, plain) {
  const hash = await hashPassword(plain);
  await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, userId]);
}

module.exports = {
  getGroupIds,
  getGroups,
  publicUser,
  findUserByLogin,
  findUserById,
  listUsers,
  verifyPassword,
  hashPassword,
  upgradePasswordHash,
};
