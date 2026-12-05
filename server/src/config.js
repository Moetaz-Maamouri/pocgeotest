'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const dotenv = require('dotenv');

// Always load server/.env regardless of the process working directory.
dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

function parseOrigins(value) {
  return String(value || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

// Behind Nginx the browser calls the same origin, so CORS is only needed when
// the frontend is served by the Vite dev server or hosted on another host.
let corsOrigins = parseOrigins(process.env.ALLOWED_ORIGINS);
if (corsOrigins.length === 0 && !isProduction) {
  corsOrigins = ['http://localhost:5173', 'http://127.0.0.1:5173'];
}

let jwtSecret = String(process.env.JWT_SECRET || '').trim();
if (!jwtSecret) {
  if (isProduction) {
    throw new Error(
      'JWT_SECRET is missing. Set a long random value in server/.env before running in production.'
    );
  }
  // Development only: keeps tokens stable across nodemon restarts.
  jwtSecret = crypto.createHash('sha256').update('pocgeo-development-only').digest('hex');
  console.warn('[config] JWT_SECRET is not set - using an insecure development secret.');
}

const database = process.env.DATABASE_URL
  ? {
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
    }
  : {
      host: process.env.DB_HOST || '127.0.0.1',
      port: Number(process.env.DB_PORT || 5432),
      database: process.env.DB_NAME || 'radio_poc',
      user: process.env.DB_USER || 'postgres',
      password: process.env.DB_PASSWORD || '1234',
      ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
    };

module.exports = {
  nodeEnv,
  isProduction,
  host: process.env.HOST || '0.0.0.0',
  port: Number(process.env.PORT || 5000),
  corsOrigins,
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS || 10),
  db: database,
  dbPoolMax: Number(process.env.DB_POOL_MAX || 10),
  logRequests: process.env.LOG_REQUESTS ? process.env.LOG_REQUESTS === 'true' : !isProduction,
};
