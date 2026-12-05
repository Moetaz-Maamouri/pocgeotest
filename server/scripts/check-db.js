#!/usr/bin/env node
'use strict';

/**
 * Database diagnostic (replaces the old test_db.js which hard-coded credentials).
 *
 *   cd server && node scripts/check-db.js
 *
 * Prints connection status and row counts only. Never prints credentials,
 * password hashes or row contents.
 */

const config = require('../src/config');
const db = require('../src/db');

const EXPECTED_TABLES = [
  'alerts',
  'geofences',
  'radio_groups',
  'radio_positions',
  'radios',
  'user_groups',
  'users',
];

(async () => {
  const host = config.db.connectionString
    ? '(DATABASE_URL)'
    : `${config.db.host}:${config.db.port}/${config.db.database}`;

  console.log(`Cible      : ${host}`);
  console.log(`Utilisateur: ${config.db.connectionString ? '(DATABASE_URL)' : config.db.user}`);

  try {
    const version = await db.query('SELECT version() AS version, current_database() AS db');
    console.log(`Connexion  : OK`);
    console.log(`Base       : ${version.rows[0].db}`);
    console.log(`Version    : ${version.rows[0].version.split(',')[0]}`);
  } catch (err) {
    console.error(`Connexion  : ÉCHEC (${err.code || err.message})`);
    process.exitCode = 1;
    return;
  }

  const { rows: extRows } = await db.query(
    "SELECT extname FROM pg_extension WHERE extname IN ('postgis', 'plpgsql')"
  );
  console.log(`Extensions : ${extRows.map((row) => row.extname).join(', ') || 'aucune'}`);

  const { rows: tableRows } = await db.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name"
  );
  const present = tableRows.map((row) => row.table_name);
  const missing = EXPECTED_TABLES.filter((table) => !present.includes(table));

  console.log(`Tables     : ${present.length} (${present.join(', ')})`);
  if (missing.length > 0) {
    console.warn(`Manquantes : ${missing.join(', ')} -> exécutez database/schema.sql`);
    process.exitCode = 1;
  }

  for (const table of EXPECTED_TABLES.filter((table) => present.includes(table))) {
    const { rows } = await db.query(`SELECT count(*)::int AS n FROM ${table}`);
    console.log(`  ${table.padEnd(16)} ${rows[0].n} ligne(s)`);
  }

  const { rows: legacy } = await db.query(
    "SELECT count(*)::int AS n FROM users WHERE password_hash NOT LIKE '$2%'"
  );
  if (legacy[0].n > 0) {
    console.warn(
      `Sécurité   : ${legacy[0].n} mot(s) de passe non hachés. Lancez: node scripts/hash-passwords.js --apply`
    );
  } else {
    console.log('Sécurité   : tous les mots de passe sont hachés (bcrypt)');
  }

  await db.closeDatabase();
})().catch(async (err) => {
  console.error('Erreur inattendue:', err.message);
  process.exitCode = 1;
  try {
    await db.closeDatabase();
  } catch {
    /* ignore */
  }
});
