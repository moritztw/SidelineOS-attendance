-- SidelineOS Attendance Plugin — Migration 003 (SDK v3.0 / Unified Space Model & Calendar Entity-Slots)
-- Verlustfreie Umstellung von team_id -> space_id sowie Einführung der lose gekoppelten
-- Event-Verknüpfungstabelle (`entity_uri = 'sideline://calendar/event/<id>'`).

-- 1. Einheitliche space_id auf allen bestehenden Tabellen ergänzen & 1:1 rückbefüllen
ALTER TABLE mod_attendance_team_settings ADD COLUMN IF NOT EXISTS space_id TEXT;
UPDATE mod_attendance_team_settings SET space_id = team_id WHERE space_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_mod_attendance_settings_space
  ON mod_attendance_team_settings (space_id);

ALTER TABLE mod_attendance_user_settings ADD COLUMN IF NOT EXISTS space_id TEXT;
UPDATE mod_attendance_user_settings SET space_id = team_id WHERE space_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_mod_attendance_user_settings_space
  ON mod_attendance_user_settings (space_id, user_uuid);

ALTER TABLE mod_attendance_roster_cache ADD COLUMN IF NOT EXISTS space_id TEXT;
UPDATE mod_attendance_roster_cache SET space_id = team_id WHERE space_id IS NULL;
UPDATE mod_attendance_roster_cache SET rolle = 'SPACE_ADMIN' WHERE rolle IN ('TEAM_ADMIN', 'CLUB_ADMIN');
CREATE INDEX IF NOT EXISTS idx_mod_attendance_roster_space
  ON mod_attendance_roster_cache (space_id, user_uuid);

ALTER TABLE mod_attendance_groups ADD COLUMN IF NOT EXISTS space_id TEXT;
UPDATE mod_attendance_groups SET space_id = team_id WHERE space_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_mod_attendance_groups_space
  ON mod_attendance_groups (space_id, slug);

ALTER TABLE mod_attendance_seasons ADD COLUMN IF NOT EXISTS space_id TEXT;
UPDATE mod_attendance_seasons SET space_id = team_id WHERE space_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_mod_attendance_seasons_space
  ON mod_attendance_seasons (space_id, season_key);

ALTER TABLE mod_attendance_absences ADD COLUMN IF NOT EXISTS space_id TEXT;
UPDATE mod_attendance_absences SET space_id = team_id WHERE space_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_mod_attendance_absences_space_user
  ON mod_attendance_absences (space_id, user_uuid, starts_on, ends_on);

ALTER TABLE mod_attendance_responses ADD COLUMN IF NOT EXISTS space_id TEXT;
ALTER TABLE mod_attendance_responses ADD COLUMN IF NOT EXISTS entity_uri TEXT;
UPDATE mod_attendance_responses SET space_id = team_id WHERE space_id IS NULL;
UPDATE mod_attendance_responses
SET entity_uri = 'sideline://calendar/event/' || event_id
WHERE entity_uri IS NULL;
CREATE INDEX IF NOT EXISTS idx_mod_attendance_responses_space_uri
  ON mod_attendance_responses (space_id, entity_uri);
CREATE INDEX IF NOT EXISTS idx_mod_attendance_responses_user
  ON mod_attendance_responses (user_uuid, space_id);

ALTER TABLE mod_attendance_checkins ADD COLUMN IF NOT EXISTS space_id TEXT;
ALTER TABLE mod_attendance_checkins ADD COLUMN IF NOT EXISTS entity_uri TEXT;
UPDATE mod_attendance_checkins SET space_id = team_id WHERE space_id IS NULL;
UPDATE mod_attendance_checkins
SET entity_uri = 'sideline://calendar/event/' || event_id
WHERE entity_uri IS NULL;
CREATE INDEX IF NOT EXISTS idx_mod_attendance_checkins_space_uri
  ON mod_attendance_checkins (space_id, entity_uri);

-- 2. Lose gekoppelte Event-Verknüpfungstabelle (Snapshot + Einladungs-/Fristregeln je Calendar-Event)
CREATE TABLE IF NOT EXISTS mod_attendance_event_links (
  event_id TEXT PRIMARY KEY,
  entity_uri TEXT NOT NULL UNIQUE,
  space_id TEXT NOT NULL,
  season TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'TRAINING',
  location TEXT NOT NULL DEFAULT '',
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  event_status TEXT NOT NULL DEFAULT 'SCHEDULED',
  cutoff_minutes_override INTEGER,
  target_all BOOLEAN NOT NULL DEFAULT TRUE,
  target_groups_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  target_positions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  target_roles_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  target_user_uuids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  invited_user_uuids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mod_attendance_event_links_space_start
  ON mod_attendance_event_links (space_id, starts_at);

CREATE INDEX IF NOT EXISTS idx_mod_attendance_event_links_space_season
  ON mod_attendance_event_links (space_id, season, starts_at);

-- 3. Verlustfreie Übernahme historischer v2-Termine in die neue Event-Verknüpfungstabelle
INSERT INTO mod_attendance_event_links (
  event_id,
  entity_uri,
  space_id,
  season,
  title,
  description,
  category,
  location,
  starts_at,
  ends_at,
  event_status,
  cutoff_minutes_override,
  target_all,
  target_groups_json,
  target_positions_json,
  target_roles_json,
  target_user_uuids_json,
  invited_user_uuids_json,
  synced_at,
  updated_at
)
SELECT
  e.id,
  'sideline://calendar/event/' || e.id,
  e.team_id,
  e.season,
  e.title,
  e.description,
  e.category,
  e.location,
  e.starts_at,
  e.ends_at,
  'SCHEDULED',
  e.cutoff_minutes_override,
  e.target_all,
  e.target_units_json,
  e.target_positions_json,
  e.target_roles_json,
  e.target_user_uuids_json,
  e.invited_user_uuids_json,
  e.created_at,
  e.updated_at
FROM mod_attendance_events e
ON CONFLICT (event_id) DO NOTHING;
