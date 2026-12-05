-- ===========================================================================
-- OPTIONAL - not applied automatically.
--
-- The application stores GPS coordinates as NUMERIC columns
-- (radio_positions.latitude / longitude) and does not require PostGIS.
-- Apply this only if you later need spatial SQL (ST_DWithin, geography, ...).
--
--   sudo -u postgres psql -d postgres -f database/migrations/002_optional_postgis.sql
--
-- It ADDS an extension, a generated column and an index. It never modifies or
-- removes existing columns, so the current API keeps working unchanged.
-- ===========================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS postgis;

-- Generated column: cannot drift from latitude/longitude.
ALTER TABLE radio_positions
  ADD COLUMN IF NOT EXISTS geom geometry(Point, 4326)
  GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(longitude::float8, latitude::float8), 4326)) STORED;

CREATE INDEX IF NOT EXISTS idx_radio_positions_geom ON radio_positions USING GIST (geom);

COMMIT;

-- Verification:
--   SELECT postgis_version();
--   SELECT radio_id, ST_AsText(geom) FROM radio_positions LIMIT 5;
