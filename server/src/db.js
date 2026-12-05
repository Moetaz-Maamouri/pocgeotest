'use strict';

const { Pool } = require('pg');
const config = require('./config');

const pool = new Pool({
  ...config.db,
  max: config.dbPoolMax,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  application_name: 'pocgeo-api',
});

pool.on('error', (err) => {
  // A dead idle client must never crash the API process.
  console.error('[db] erreur sur un client inactif:', err.message);
});

function query(text, params) {
  return pool.query(text, params);
}

async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      console.error('[db] rollback impossible:', rollbackError.message);
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Database health probe. Never returns credentials, rows or SQL details.
 */
async function checkDatabase() {
  const startedAt = Date.now();
  try {
    await pool.query('SELECT 1');
    return { status: 'up', latencyMs: Date.now() - startedAt };
  } catch (err) {
    return { status: 'down', latencyMs: Date.now() - startedAt, error: err.code || 'CONNECTION_ERROR' };
  }
}

async function closeDatabase() {
  await pool.end();
}

module.exports = { pool, query, withTransaction, checkDatabase, closeDatabase };
