'use strict';

const express = require('express');
const db = require('../db');
const { authenticate, requireRole, isAdmin } = require('../middleware/auth');
const { asyncHandler, HttpError, parseId, requiredText, optionalText } = require('../utils/http');

const router = express.Router();

/**
 * GET /api/groups
 * Admins see every group; other roles only the groups attached to them
 * through user_groups (the users table has no group_id column).
 */
router.get(
  '/',
  authenticate,
  asyncHandler(async (req, res) => {
    const params = [];
    let where = '';
    if (!isAdmin(req.user)) {
      if (req.user.groupIds.length === 0) {
        where = 'WHERE FALSE';
      } else {
        params.push(req.user.groupIds);
        where = `WHERE g.id = ANY($${params.length}::int[])`;
      }
    }

    const { rows } = await db.query(
      `SELECT g.id, g.name, g.description, count(r.id)::int AS radio_count
         FROM radio_groups g
         LEFT JOIN radios r ON r.group_id = g.id
         ${where}
        GROUP BY g.id
        ORDER BY g.name, g.id`,
      params
    );

    const data = rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      radioCount: row.radio_count,
    }));
    res.json({ data, meta: { count: data.length } });
  })
);

/** POST /api/groups  (admin) */
router.post(
  '/',
  authenticate,
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const name = requiredText(body.name, 'name', { max: 100 });
    const description = optionalText(body.description, 'description', { max: 2000 });

    const { rows } = await db.query(
      'INSERT INTO radio_groups (name, description) VALUES ($1, $2) RETURNING id, name, description',
      [name, description]
    );
    res.status(201).json({ data: { ...rows[0], radioCount: 0 } });
  })
);

/** PUT /api/groups/:id  (admin) */
router.put(
  '/:id',
  authenticate,
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'id');
    const body = req.body || {};
    const name = requiredText(body.name, 'name', { max: 100 });
    const description = optionalText(body.description, 'description', { max: 2000 });

    const { rows } = await db.query(
      'UPDATE radio_groups SET name = $1, description = $2 WHERE id = $3 RETURNING id, name, description',
      [name, description, id]
    );
    if (rows.length === 0) throw new HttpError(404, 'Groupe introuvable', 'GROUP_NOT_FOUND');
    res.json({ data: rows[0] });
  })
);

/** DELETE /api/groups/:id  (admin) - refused when radios still use the group. */
router.delete(
  '/:id',
  authenticate,
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'id');

    const { rows: radiosInGroup } = await db.query('SELECT count(*)::int AS n FROM radios WHERE group_id = $1', [id]);
    if (radiosInGroup[0].n > 0) {
      throw new HttpError(
        409,
        `Impossible de supprimer ce groupe : ${radiosInGroup[0].n} radio(s) y sont rattachées`,
        'GROUP_IN_USE'
      );
    }

    const deleted = await db.withTransaction(async (client) => {
      await client.query('DELETE FROM user_groups WHERE group_id = $1', [id]);
      const { rows } = await client.query(
        'DELETE FROM radio_groups WHERE id = $1 RETURNING id, name',
        [id]
      );
      return rows[0] || null;
    });

    if (!deleted) throw new HttpError(404, 'Groupe introuvable', 'GROUP_NOT_FOUND');
    res.json({ data: deleted, message: 'Groupe supprimé' });
  })
);

module.exports = router;
