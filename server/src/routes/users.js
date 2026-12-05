'use strict';

const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth');
const { asyncHandler } = require('../utils/http');
const users = require('../services/users');

const router = express.Router();

/**
 * GET /api/users (admin)
 * Replaces the old unprotected /users route that returned password hashes.
 */
router.get(
  '/',
  authenticate,
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const data = await users.listUsers();
    res.json({ data, meta: { count: data.length } });
  })
);

module.exports = router;
