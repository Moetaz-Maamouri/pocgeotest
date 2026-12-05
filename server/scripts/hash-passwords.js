#!/usr/bin/env node
'use strict';

/**
 * One-off security migration: replace plain-text password_hash values with
 * bcrypt hashes. Existing passwords keep working, so users do not need to
 * change anything; the stored value simply becomes a hash.
 *
 *   cd server
 *   node scripts/hash-passwords.js            # dry run (default, no write)
 *   node scripts/hash-passwords.js --apply    # write the hashes
 *
 * A backup is strongly recommended first: see docs/DEPLOYMENT.md (backup.sh).
 * The script prints only user ids/names and how many rows changed.
 */

const bcrypt = require('bcryptjs');
const config = require('../src/config');
const db = require('../src/db');

const apply = process.argv.includes('--apply');
const BCRYPT = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

(async () => {
  const { rows } = await db.query('SELECT id, name, password_hash FROM users ORDER BY id');

  const legacy = rows.filter((row) => !BCRYPT.test(row.password_hash || ''));
  console.log(`Utilisateurs: ${rows.length} | à migrer: ${legacy.length}`);

  for (const row of legacy) {
    console.log(`  #${row.id} ${row.name || '(sans nom)'} -> ${row.password_hash ? 'texte clair' : 'VIDE'}`);
  }

  if (legacy.length === 0) {
    console.log('Rien à faire : tous les mots de passe sont déjà hachés.');
    return;
  }

  if (!apply) {
    console.log('\nMode simulation. Relancez avec --apply pour écrire les hachages bcrypt.');
    return;
  }

  let changed = 0;
  for (const row of legacy) {
    if (!row.password_hash) {
      console.warn(`  #${row.id} ignoré (mot de passe vide)`);
      continue;
    }
    const hash = await bcrypt.hash(row.password_hash, config.bcryptRounds);
    await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, row.id]);
    changed += 1;
  }
  console.log(`\n${changed} mot(s) de passe haché(s) avec bcrypt (rounds=${config.bcryptRounds}).`);
  console.log('Les utilisateurs se connectent avec le même mot de passe qu’avant.');
})().catch((err) => {
  console.error('ÉCHEC:', err.message);
  process.exitCode = 1;
}).finally(() => db.closeDatabase().catch(() => {}));
