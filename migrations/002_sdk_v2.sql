-- SidelineOS Attendance & Availability Plugin — Migration 002 (SDK v2.0)
-- Ergänzt plugin-eigene Gruppen, Saisons und Storage-Attachment-Metadaten
-- sowie die sportartneutrale Rollen-Normalisierung (COACH -> STAFF, PLAYER -> MEMBER).

CREATE TABLE IF NOT EXISTS mod_attendance_groups (
  team_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  label TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (team_id, slug)
);

CREATE TABLE IF NOT EXISTS mod_attendance_seasons (
  team_id TEXT NOT NULL,
  season_key TEXT NOT NULL,
  label TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (team_id, season_key)
);

ALTER TABLE mod_attendance_event_attachments
  ADD COLUMN IF NOT EXISTS storage_key TEXT;

ALTER TABLE mod_attendance_event_attachments
  ADD COLUMN IF NOT EXISTS file_size_bytes BIGINT;

UPDATE mod_attendance_roster_cache
SET rolle = 'STAFF'
WHERE rolle = 'COACH';

UPDATE mod_attendance_roster_cache
SET rolle = 'MEMBER'
WHERE rolle = 'PLAYER';

UPDATE mod_attendance_roster_cache
SET status = 'ACTIVE'
WHERE status = 'AKTIV';

UPDATE mod_attendance_roster_cache
SET status = 'PENDING'
WHERE status = 'WARTET_AUF_FREIGABE';
