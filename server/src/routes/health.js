'use strict';

const express = require('express');
const db = require('../db');
const config = require('../config');
const { asyncHandler } = require('../utils/http');

const router = express.Router();

/**
 * GET /api/health
 * Public on purpose (load balancers, Nginx and PM2 checks). Returns only the
 * API status and the database reachability - no credentials, rows or SQL.
 */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const database = await db.checkDatabase();
    const healthy = database.status === 'up';
    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      service: 'pocgeo-api',
      environment: config.nodeEnv,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      database: { status: database.status, latencyMs: database.latencyMs },
    });
  })
);

module.exports = router;
