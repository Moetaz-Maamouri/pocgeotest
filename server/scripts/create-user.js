#!/usr/bin/env node
'use strict';

/**
 * Creates a user with a bcrypt password. Needed on a fresh database because
 * database/schema.sql contains the structure only, never accounts.
 *
 *   cd server
 *   node scripts/create-user.js --name admin --email admin@example.com --role admin --group 1
 *   # password is asked interactively, or taken from USER_PASSWORD
 *
 * Options: --name --email --role <admin|superviseur|client> --group <id> (repeatable)
 */

const readline = require('node:readline');
const bcrypt = require('bcryptjs');
const config = require('../src/config');
const db = require('../src/db');

const ROLES = ['admin', 'superviseur', 'client'];

function arg(name, fallback = null) {
  const index = process.argv.indexOf(`--${name}`);
  return index > -1 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function allArgs(name) {
  const values = [];
  process.argv.forEach((value, index) => {
    if (value === `--${name}` && process.argv[index + 1]) values.push(process.argv[index + 1]);
  });
  return values;
}

function askPassword() {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question('Mot de passe (min. 8 caractères): ', (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

(async () => {
  const name = arg('name');
  const email = arg('email');
  const role = arg('role', 'client');
  const groupIds = allArgs('group').map(Number).filter((id) => Number.isInteger(id) && id > 0);

  if (!name || !email) {
    console.error('Usage: node scripts/create-user.js --name <nom> --email <email> [--role admin] [--group 1]');
    process.exitCode = 1;
    return;
  }
  if (!ROLES.includes(role)) {
    console.error(`Rôle invalide. Valeurs acceptées: ${ROLES.join(', ')}`);
    process.exitCode = 1;
    return;
  }

  const password = process.env.USER_PASSWORD || (await askPassword());
  if (password.length < 8) {
    console.error('Mot de passe trop court (8 caractères minimum).');
    process.exitCode = 1;
    return;
  }

  const hash = await bcrypt.hash(password, config.bcryptRounds);

  const inserted = await db.withTransaction(async (client) => {
    const { rows } = await client.query(
      'INSERT INTO users (name, email, role, password_hash) VALUES ($1, $2, $3, $4) RETURNING id, name, email, role',
      [name, email, role, hash]
    );
    for (const groupId of groupIds) {
      await client.query('INSERT INTO user_groups (user_id, group_id) VALUES ($1, $2)', [
        rows[0].id,
        groupId,
      ]);
    }
    return rows[0];
  });

  console.log(`Utilisateur créé: #${inserted.id} ${inserted.name} <${inserted.email}> rôle=${inserted.role}`);
  if (groupIds.length > 0) console.log(`Groupes: ${groupIds.join(', ')}`);
})().catch((err) => {
  if (err.code === '23505') console.error('Cet email est déjà utilisé.');
  else console.error('ÉCHEC:', err.message);
  process.exitCode = 1;
}).finally(() => db.closeDatabase().catch(() => {}));
