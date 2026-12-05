-- ===========================================================================
-- Radio Geolocation POC - structure only (no data).
-- Verified against the live database on 2026-11-06:
--   alert      -> alerts, geofences, radio_groups, radio_positions,
--                 radios, user_groups, users
--
-- Run once on a fresh server:
--   sudo -u postgres psql -d postgres -f database/schema.sql
--
-- This file is idempotent (CREATE ... IF NOT EXISTS) and does NOT drop or
-- truncate anything. Existing data is never touched.
--
-- Note on PostGIS: the live schema stores coordinates as NUMERIC(latitude,
-- longitude) on radio_positions and does not use a geometry column, so
-- PostGIS is NOT required. database/migrations/002_optional_postgis.sql
-- documents how to add it if a future need arises.
-- ===========================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS radio_groups (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(100) NOT NULL,
  description TEXT
);

CREATE TABLE IF NOT EXISTS radios (
  id            SERIAL PRIMARY KEY,
  name          VARCHAR(100),
  imei          VARCHAR(100) NOT NULL,
  group_id      INTEGER REFERENCES radio_groups (id),
  status        VARCHAR(50) DEFAULT 'offline',
  battery_level INTEGER DEFAULT 100,
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS radios_device_identifier_key ON radios (imei);
CREATE INDEX IF NOT EXISTS idx_radios_group ON radios (group_id);

CREATE TABLE IF NOT EXISTS radio_positions (
  id             SERIAL PRIMARY KEY,
  radio_id       INTEGER REFERENCES radios (id),
  latitude       NUMERIC NOT NULL,
  longitude      NUMERIC NOT NULL,
  signal_quality INTEGER,
  battery_level  INTEGER,
  recorded_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_radio_positions_radio_id ON radio_positions (radio_id);
CREATE INDEX IF NOT EXISTS idx_radio_positions_time ON radio_positions (recorded_at);

CREATE TABLE IF NOT EXISTS alerts (
  id         SERIAL PRIMARY KEY,
  radio_id   INTEGER REFERENCES radios (id),
  alert_type VARCHAR(50),
  message    TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS geofences (
  id         SERIAL PRIMARY KEY,
  name       VARCHAR(100),
  latitude   NUMERIC,
  longitude  NUMERIC,
  radius     INTEGER,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  name          VARCHAR(100),
  email         VARCHAR(150) NOT NULL,
  password_hash TEXT NOT NULL,
  role          VARCHAR(50) DEFAULT 'viewer',
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (email);

-- A user belongs to zero or more groups (the USERS table has no group_id).
CREATE TABLE IF NOT EXISTS user_groups (
  user_id  INTEGER NOT NULL REFERENCES users (id),
  group_id INTEGER NOT NULL REFERENCES radio_groups (id),
  PRIMARY KEY (user_id, group_id)
);

COMMIT;

-- ---------------------------------------------------------------------------
-- After the schema, create an administrator (never shipped in this file):
--   cd server
--   node scripts/create-user.js --name admin --email admin@example.com --role admin
-- ---------------------------------------------------------------------------
