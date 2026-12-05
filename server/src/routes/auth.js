'use strict';

const express = require('express');
const config = require('../config');
const { authenticate, signToken } = require('../middleware/auth');
const { asyncHandler, HttpError, requiredText } = require('../utils/http');
const users = require('../services/users');

const router = express.Router();

/**
 * POST /api/login
 * Body: { "username": "admin" | "admin@test.com", "password": "..." }
 * `email` is accepted as an alias of `username`.
 */
router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const identifier = requiredText(body.username ?? body.email, 'username', { max: 150 });
    const password = typeof body.password === 'string' ? body.password : '';

    if (!password) throw new HttpError(400, 'Le mot de passe est obligatoire', 'MISSING_FIELD');

    const user = await users.findUserByLogin(identifier);
    if (!user) {
      throw new HttpError(401, 'Identifiants invalides', 'INVALID_CREDENTIALS');
    }

    const { valid, legacy } = await users.verifyPassword(password, user.password_hash);
    if (!valid) {
      throw new HttpError(401, 'Identifiants invalides', 'INVALID_CREDENTIALS');
    }

    // Transparent security upgrade: plain-text rows become bcrypt on first login.
    if (legacy) {
      try {
        await users.upgradePasswordHash(user.id, password);
        console.warn(`[auth] mot de passe migré vers bcrypt pour l'utilisateur #${user.id}`);
      } catch (err) {
        console.error('[auth] échec de la migration du mot de passe:', err.message);
      }
    }

    const groupIds = await users.getGroupIds(user.id);
    const groups = await users.getGroups(user.id);
    const token = signToken({ ...user, groupIds });

    res.json({
      data: {
        token,
        tokenType: 'Bearer',
        expiresIn: config.jwtExpiresIn,
        user: { ...users.publicUser(user, groupIds), groups },
      },
    });
  })
);

/** GET /api/me - current session, refreshed from the database. */
router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const user = await users.findUserById(req.user.id);
    if (!user) throw new HttpError(401, 'Utilisateur introuvable', 'INVALID_TOKEN');
    const groupIds = await users.getGroupIds(user.id);
    const groups = await users.getGroups(user.id);
    res.json({ data: { ...users.publicUser(user, groupIds), groups } });
  })
);

module.exports = router;
