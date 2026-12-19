import crypto from 'node:crypto';
import fs from 'node:fs';
import type {
  EntityHookKontext,
  NotificationPayload,
  PickableEntityItem,
  PluginBackendKontext,
  PluginDbScope,
  PluginSearchResultItem,
  ResolveEntityRequestItem,
  ResolvedEntitySummary,
  SidelineBackendPlugin,
  SpaceRolle,
} from '@sidelineos/plugin-sdk';
import manifest from '../plugin.json';

const initSql = fs.readFileSync(new URL('../migrations/001_init.sql', import.meta.url), 'utf8');
const sdkV2Sql = fs.readFileSync(new URL('../migrations/002_sdk_v2.sql', import.meta.url), 'utf8');
const sdkV3Sql = fs.readFileSync(
  new URL('../migrations/003_sdk_v3_unified_spaces.sql', import.meta.url),
  'utf8'
);

import { findMatchingAbsenceForEvent, isValidIsoDateOnly } from './services/absences.ts';
import { canEditRsvp, getCutoffDeadlineIso, getEffectiveCutoffMinutes } from './services/cutoff.ts';
import { findDueReminders } from './services/reminders.ts';
import { buildStatsCsv, calculateStatsReport } from './services/stats.ts';
import { resolveInvitedUserUuids } from './services/targeting.ts';
import {
  buildCalendarEventUri,
  extractEventIdFromUri,
  isGuestRole,
  isStaffRole,
  normalizeCalendarStatus,
  normalizeEventCategory,
  normalizeLegacyRole,
  normalizeLegacyStatus,
  type AbsenceReasonType,
  type AttendanceCheckIn,
  type AttendanceEvent,
  type AttendanceGroup,
  type AttendanceResponse,
  type AttendanceSeason,
  type AttendanceStatus,
  type CalendarEventSnapshot,
  type CheckInStatus,
  type EntityBadgeSummary,
  type EventDetailView,
  type EventParticipantView,
  type EventSummaryView,
  type LongTermAbsence,
  type NonInvitedVisibility,
  type PersonalEventAttendanceItem,
  type ReminderLogEntry,
  type ResponseVisibility,
  type RosterMember,
  type SpaceAttendanceSettings,
  type UserAttendanceSettings,
} from './types.ts';

const VALID_STATUSES = new Set<AttendanceStatus>(['PRESENT', 'INACTIVE', 'UNCERTAIN', 'ABSENT']);
const VALID_CHECKIN_STATUSES = new Set<CheckInStatus>(['PRESENT', 'INACTIVE', 'ABSENT']);
const VALID_ROLES = new Set<SpaceRolle>(['SPACE_ADMIN', 'STAFF', 'MEMBER', 'GUEST']);
const VALID_ABSENCE_TYPES = new Set<AbsenceReasonType>(['VACATION', 'INJURY', 'PERSONAL']);

function parseJsonArray<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function toIsoString(raw: unknown): string {
  if (raw instanceof Date) return raw.toISOString();
  return String(raw ?? '');
}

function sanitizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9äöüß_-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function mapSpaceSettings(spaceId: string, row?: Record<string, unknown>): SpaceAttendanceSettings {
  return {
    spaceId,
    nonInvitedVisibility:
      row?.non_invited_visibility === 'HIDDEN' ? 'HIDDEN' : ('TRANSPARENT' as NonInvitedVisibility),
    responseVisibility:
      row?.response_visibility === 'STAFF_ONLY' ? 'STAFF_ONLY' : ('SPACE' as ResponseVisibility),
    defaultCutoffMinutes:
      typeof row?.default_cutoff_minutes === 'number' && row.default_cutoff_minutes >= 0
        ? row.default_cutoff_minutes
        : 240,
    liveCheckinEnabled: Boolean(row?.live_checkin_enabled ?? false),
    reminderHoursBefore:
      typeof row?.reminder_hours_before === 'number' && row.reminder_hours_before >= 1
        ? row.reminder_hours_before
        : 24,
    updatedAt: row?.updated_at ? toIsoString(row.updated_at) : undefined,
  };
}

function mapUserSettings(
  spaceId: string,
  userUuid: string,
  row?: Record<string, unknown>
): UserAttendanceSettings {
  return {
    spaceId,
    userUuid,
    notifyOnInvite: row?.notify_on_invite === undefined ? true : Boolean(row.notify_on_invite),
    notifyBeforeCutoff:
      row?.notify_before_cutoff === undefined ? true : Boolean(row.notify_before_cutoff),
    updatedAt: row?.updated_at ? toIsoString(row.updated_at) : undefined,
  };
}

function mapRosterRow(row: Record<string, unknown>): RosterMember {
  const tags = parseJsonArray<unknown>(row.units_json)
    .map((g) => String(g ?? '').trim())
    .filter(Boolean);
  return {
    userUuid: String(row.user_uuid),
    vollerName: String(row.voller_name ?? ''),
    benutzername: String(row.benutzername ?? ''),
    rolle: normalizeLegacyRole(row.rolle),
    tags,
    position: String(row.position ?? ''),
    trikotNummer: String(row.trikot_nummer ?? ''),
    status: normalizeLegacyStatus(row.status),
  };
}

function mapGroupRow(row: Record<string, unknown>): AttendanceGroup {
  return {
    spaceId: String(row.space_id ?? row.team_id ?? ''),
    slug: String(row.slug),
    label: String(row.label),
    createdAt: row.created_at ? toIsoString(row.created_at) : undefined,
  };
}

function mapSeasonRow(row: Record<string, unknown>): AttendanceSeason {
  return {
    spaceId: String(row.space_id ?? row.team_id ?? ''),
    seasonKey: String(row.season_key),
    label: String(row.label),
    isActive: Boolean(row.is_active),
    createdAt: row.created_at ? toIsoString(row.created_at) : undefined,
  };
}

function mapEventLinkRow(row: Record<string, unknown>): AttendanceEvent {
  const id = String(row.event_id ?? row.id ?? '');
  return {
    id,
    entityUri: String(row.entity_uri || buildCalendarEventUri(id)),
    spaceId: String(row.space_id ?? row.team_id ?? ''),
    season: String(row.season ?? String(new Date().getFullYear())),
    title: String(row.title ?? ''),
    description: String(row.description ?? ''),
    category: normalizeEventCategory(row.category),
    location: String(row.location ?? ''),
    startsAt: toIsoString(row.starts_at),
    endsAt: toIsoString(row.ends_at),
    eventStatus: normalizeCalendarStatus(row.event_status),
    cutoffMinutesOverride:
      typeof row.cutoff_minutes_override === 'number' ? row.cutoff_minutes_override : null,
    targetAll: row.target_all === undefined ? true : Boolean(row.target_all),
    targetGroups: parseJsonArray<unknown>(row.target_groups_json ?? row.target_units_json)
      .map((g) => String(g ?? '').trim())
      .filter(Boolean),
    targetPositions: parseJsonArray<string>(row.target_positions_json).map((p) => String(p)),
    targetRoles: parseJsonArray<unknown>(row.target_roles_json)
      .map((r) => normalizeLegacyRole(r))
      .filter((r) => VALID_ROLES.has(r)),
    targetUserUuids: parseJsonArray<string>(row.target_user_uuids_json).map((u) => String(u)),
    invitedUserUuids: parseJsonArray<string>(row.invited_user_uuids_json).map((u) => String(u)),
    syncedAt: toIsoString(row.synced_at ?? row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapResponseRow(row: Record<string, unknown>): AttendanceResponse {
  const eventId = String(row.event_id);
  return {
    eventId,
    entityUri: String(row.entity_uri || buildCalendarEventUri(eventId)),
    spaceId: String(row.space_id ?? row.team_id ?? ''),
    userUuid: String(row.user_uuid),
    status: VALID_STATUSES.has(row.status as AttendanceStatus)
      ? (row.status as AttendanceStatus)
      : 'UNCERTAIN',
    comment: String(row.comment ?? ''),
    source: row.source === 'LONG_TERM_ABSENCE' ? 'LONG_TERM_ABSENCE' : 'MANUAL',
    absenceId: row.absence_id ? String(row.absence_id) : null,
    manualOverride: Boolean(row.manual_override),
    updatedBy: String(row.updated_by),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapCheckInRow(row: Record<string, unknown>): AttendanceCheckIn {
  const eventId = String(row.event_id);
  return {
    eventId,
    entityUri: String(row.entity_uri || buildCalendarEventUri(eventId)),
    spaceId: String(row.space_id ?? row.team_id ?? ''),
    userUuid: String(row.user_uuid),
    actualStatus: VALID_CHECKIN_STATUSES.has(row.actual_status as CheckInStatus)
      ? (row.actual_status as CheckInStatus)
      : 'ABSENT',
    note: String(row.note ?? ''),
    checkedBy: String(row.checked_by),
    checkedAt: toIsoString(row.checked_at),
  };
}

function mapAbsenceRow(row: Record<string, unknown>): LongTermAbsence {
  return {
    id: String(row.id),
    spaceId: String(row.space_id ?? row.team_id ?? ''),
    userUuid: String(row.user_uuid),
    reasonType: VALID_ABSENCE_TYPES.has(row.reason_type as AbsenceReasonType)
      ? (row.reason_type as AbsenceReasonType)
      : 'VACATION',
    reasonText: String(row.reason_text ?? ''),
    startsOn: String(row.starts_on),
    endsOn: String(row.ends_on),
    createdAt: toIsoString(row.created_at),
  };
}

async function safeEmitMetric(
  ctx: PluginBackendKontext,
  metricKey: string,
  amount = 1
): Promise<void> {
  if (!ctx.metrics || !ctx.hasPermission('metrics:emit')) return;
  try {
    await ctx.metrics.increment(metricKey, amount);
  } catch {
    // DSGVO-Metrikfehler blockieren keine fachlichen Operationen
  }
}

async function safeSendNotification(
  ctx: PluginBackendKontext,
  payload: NotificationPayload
): Promise<void> {
  if (!ctx.notifications || !ctx.hasPermission('notifications:send')) {
    return;
  }
  try {
    await ctx.notifications.send(payload);
  } catch {
    // Benachrichtigungsfehler blockieren keine fachlichen Kern-Operationen
  }
}

function buildReadOnlyErrorResponse(ctx: PluginBackendKontext): { status: number; body: unknown } {
  if (ctx.space?.status === 'LOCKED') {
    return {
      status: 423,
      body: {
        fehler: 'Dieser Space ist vorübergehend gesperrt (Ausgecheckt).',
        code: 'SPACE_LOCKED',
        lockOwnerNode: ctx.lockInfo?.ownerNode ?? ctx.space.lockOwnerNode ?? null,
        lockExpiresAt: ctx.lockInfo?.expiresAt ?? ctx.space.lockExpiresAt ?? null,
      },
    };
  }
  if (isGuestRole(ctx.effectiveRole)) {
    return {
      status: 403,
      body: {
        fehler: 'Gäste haben in diesem Space nur Lesezugriff.',
        code: 'SPACE_GUEST_READ_ONLY',
      },
    };
  }
  return {
    status: 409,
    body: {
      fehler: 'Dieser Space ist archiviert und schreibgeschützt.',
      code: 'SPACE_ARCHIVED',
    },
  };
}

async function getSpaceSettings(
  db: PluginDbScope,
  spaceId: string
): Promise<SpaceAttendanceSettings> {
  const res = await db.query<Record<string, unknown>>(
    `SELECT * FROM mod_attendance_team_settings WHERE space_id = $1 OR team_id = $1 LIMIT 1`,
    [spaceId]
  );
  return mapSpaceSettings(spaceId, res.rows[0]);
}

async function getRoster(db: PluginDbScope, spaceId: string): Promise<RosterMember[]> {
  const res = await db.query<Record<string, unknown>>(
    `SELECT * FROM mod_attendance_roster_cache
     WHERE space_id = $1 OR team_id = $1
     ORDER BY voller_name ASC`,
    [spaceId]
  );
  return res.rows.map(mapRosterRow);
}

async function getGroups(db: PluginDbScope, spaceId: string): Promise<AttendanceGroup[]> {
  const res = await db.query<Record<string, unknown>>(
    `SELECT * FROM mod_attendance_groups
     WHERE space_id = $1 OR team_id = $1
     ORDER BY label ASC`,
    [spaceId]
  );
  return res.rows.map(mapGroupRow);
}

async function ensureSpaceSeasons(
  db: PluginDbScope,
  spaceId: string,
  isReadOnly: boolean
): Promise<{ seasons: AttendanceSeason[]; activeSeason: string }> {
  const res = await db.query<Record<string, unknown>>(
    `SELECT * FROM mod_attendance_seasons
     WHERE space_id = $1 OR team_id = $1
     ORDER BY is_active DESC, season_key DESC`,
    [spaceId]
  );
  let seasons = res.rows.map(mapSeasonRow);

  if (seasons.length === 0) {
    const defaultKey = String(new Date().getFullYear());
    const fallback: AttendanceSeason = {
      spaceId,
      seasonKey: defaultKey,
      label: defaultKey,
      isActive: true,
    };
    if (!isReadOnly) {
      await db.query(
        `INSERT INTO mod_attendance_seasons (team_id, space_id, season_key, label, is_active)
         VALUES ($1, $1, $2, $3, TRUE)
         ON CONFLICT (team_id, season_key) DO UPDATE SET space_id = EXCLUDED.space_id`,
        [spaceId, defaultKey, defaultKey]
      );
    }
    seasons = [fallback];
  }

  const active = seasons.find((s) => s.isActive) ?? seasons[0];
  return { seasons, activeSeason: active.seasonKey };
}

async function ensureCallerInRoster(
  ctx: PluginBackendKontext,
  spaceId: string,
  role: SpaceRolle,
  isReadOnly: boolean
): Promise<void> {
  if (isReadOnly || isGuestRole(role)) return;
  const user = ctx.user;
  const metadata = (user.metadata ?? {}) as Record<string, unknown>;
  const position = typeof metadata.position === 'string' ? metadata.position.trim() : '';
  const trikotNummer =
    typeof metadata.trikotNummer === 'string'
      ? metadata.trikotNummer.trim()
      : typeof metadata.jerseyNumber === 'string'
        ? metadata.jerseyNumber.trim()
        : '';
  const tags = Array.isArray(ctx.userTags)
    ? ctx.userTags.map((g) => String(g ?? '').trim()).filter(Boolean)
    : [];

  await ctx.db.query(
    `INSERT INTO mod_attendance_roster_cache (
       team_id, space_id, user_uuid, voller_name, benutzername, rolle, units_json, position, trikot_nummer, status, synced_at
     ) VALUES ($1, $1, $2, $3, $4, $5, $6::jsonb, $7, $8, 'ACTIVE', NOW())
     ON CONFLICT (team_id, user_uuid) DO UPDATE SET
       space_id = EXCLUDED.space_id,
       voller_name = EXCLUDED.voller_name,
       benutzername = EXCLUDED.benutzername,
       rolle = EXCLUDED.rolle,
       units_json = CASE
         WHEN jsonb_array_length(EXCLUDED.units_json) > 0 THEN EXCLUDED.units_json
         ELSE mod_attendance_roster_cache.units_json
       END,
       position = CASE
         WHEN EXCLUDED.position <> '' THEN EXCLUDED.position
         ELSE mod_attendance_roster_cache.position
       END,
       trikot_nummer = CASE
         WHEN EXCLUDED.trikot_nummer <> '' THEN EXCLUDED.trikot_nummer
         ELSE mod_attendance_roster_cache.trikot_nummer
       END,
       status = 'ACTIVE',
       synced_at = NOW()`,
    [
      spaceId,
      user.uuid,
      user.vollerName || user.benutzername || user.uuid,
      user.benutzername || user.uuid,
      role,
      JSON.stringify(tags),
      position,
      trikotNummer,
    ]
  );
}

async function applyAbsencesForEvent(
  db: PluginDbScope,
  spaceId: string,
  event: AttendanceEvent
): Promise<void> {
  if (event.invitedUserUuids.length === 0) return;

  const absRes = await db.query<Record<string, unknown>>(
    `SELECT * FROM mod_attendance_absences WHERE space_id = $1 OR team_id = $1`,
    [spaceId]
  );
  const absences = absRes.rows.map(mapAbsenceRow);
  if (absences.length === 0) return;

  const byUser = new Map<string, LongTermAbsence[]>();
  for (const abs of absences) {
    const list = byUser.get(abs.userUuid) ?? [];
    list.push(abs);
    byUser.set(abs.userUuid, list);
  }

  for (const userUuid of event.invitedUserUuids) {
    const userAbsences = byUser.get(userUuid);
    if (!userAbsences) continue;
    const match = findMatchingAbsenceForEvent(event.startsAt, userAbsences);
    if (!match) continue;

    await db.query(
      `INSERT INTO mod_attendance_responses (
         event_id, entity_uri, team_id, space_id, user_uuid, status, comment, source, absence_id, manual_override, updated_by, updated_at
       ) VALUES ($1, $2, $3, $3, $4, 'ABSENT', $5, 'LONG_TERM_ABSENCE', $6, FALSE, $4, NOW())
       ON CONFLICT (event_id, user_uuid) DO NOTHING`,
      [
        event.id,
        event.entityUri,
        spaceId,
        userUuid,
        match.reasonText || match.reasonType,
        match.id,
      ]
    );
  }
}

async function syncSingleAbsenceToUpcomingEvents(
  db: PluginDbScope,
  spaceId: string,
  absence: LongTermAbsence,
  now: Date = new Date()
): Promise<number> {
  const eventsRes = await db.query<Record<string, unknown>>(
    `SELECT * FROM mod_attendance_event_links
     WHERE space_id = $1 AND starts_at >= $2 AND event_status <> 'CANCELLED'`,
    [spaceId, now.toISOString()]
  );
  const events = eventsRes.rows.map(mapEventLinkRow);
  let appliedCount = 0;

  for (const ev of events) {
    if (!ev.invitedUserUuids.includes(absence.userUuid)) continue;
    if (!findMatchingAbsenceForEvent(ev.startsAt, [absence])) continue;

    const existing = await db.query<Record<string, unknown>>(
      `SELECT manual_override FROM mod_attendance_responses WHERE event_id = $1 AND user_uuid = $2`,
      [ev.id, absence.userUuid]
    );
    if (existing.rows[0]?.manual_override) {
      continue;
    }

    await db.query(
      `INSERT INTO mod_attendance_responses (
         event_id, entity_uri, team_id, space_id, user_uuid, status, comment, source, absence_id, manual_override, updated_by, updated_at
       ) VALUES ($1, $2, $3, $3, $4, 'ABSENT', $5, 'LONG_TERM_ABSENCE', $6, FALSE, $4, NOW())
       ON CONFLICT (event_id, user_uuid) DO UPDATE SET
         entity_uri = EXCLUDED.entity_uri,
         space_id = EXCLUDED.space_id,
         status = 'ABSENT',
         comment = EXCLUDED.comment,
         source = 'LONG_TERM_ABSENCE',
         absence_id = EXCLUDED.absence_id,
         updated_at = NOW()
       WHERE mod_attendance_responses.manual_override = FALSE`,
      [
        ev.id,
        ev.entityUri,
        spaceId,
        absence.userUuid,
        absence.reasonText || absence.reasonType,
        absence.id,
      ]
    );
    appliedCount += 1;
  }

  return appliedCount;
}

/**
 * Synchronisiert (lazy & idempotent) einen Calendar-Termin-Snapshot in `mod_attendance_event_links`.
 * Bereits hinterlegte Zielgruppen- oder Fristregeln bleiben bei Updates unangetastet.
 */
async function upsertEventLinkFromSnapshot(params: {
  db: PluginDbScope;
  spaceId: string;
  snapshot: CalendarEventSnapshot;
  roster: RosterMember[];
  activeSeason: string;
  isReadOnly: boolean;
}): Promise<AttendanceEvent> {
  const eventId = extractEventIdFromUri(params.snapshot.eventId || params.snapshot.entityUri);
  const entityUri = buildCalendarEventUri(eventId);
  const existingRes = await params.db.query<Record<string, unknown>>(
    `SELECT * FROM mod_attendance_event_links WHERE event_id = $1 AND space_id = $2`,
    [eventId, params.spaceId]
  );

  const title = (params.snapshot.title || '').trim() || 'Termin';
  const description = (params.snapshot.description || '').trim();
  const category = normalizeEventCategory(params.snapshot.category);
  const location = (params.snapshot.location || '').trim();
  const startsAt = params.snapshot.startsAt || new Date().toISOString();
  const endsAt = params.snapshot.endsAt || startsAt;
  const eventStatus = normalizeCalendarStatus(params.snapshot.status);

  if (existingRes.rows.length > 0) {
    const current = mapEventLinkRow(existingRes.rows[0]);
    const refreshedInvited = resolveInvitedUserUuids(params.roster, current);
    const updated: AttendanceEvent = {
      ...current,
      title,
      description,
      category,
      location,
      startsAt,
      endsAt,
      eventStatus,
      invitedUserUuids: refreshedInvited.length > 0 ? refreshedInvited : current.invitedUserUuids,
      syncedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (!params.isReadOnly) {
      await params.db.query(
        `UPDATE mod_attendance_event_links
         SET title = $1,
             description = $2,
             category = $3,
             location = $4,
             starts_at = $5,
             ends_at = $6,
             event_status = $7,
             invited_user_uuids_json = $8::jsonb,
             synced_at = NOW(),
             updated_at = NOW()
         WHERE event_id = $9 AND space_id = $10`,
        [
          updated.title,
          updated.description,
          updated.category,
          updated.location,
          updated.startsAt,
          updated.endsAt,
          updated.eventStatus,
          JSON.stringify(updated.invitedUserUuids),
          eventId,
          params.spaceId,
        ]
      );
      await applyAbsencesForEvent(params.db, params.spaceId, updated);
    }
    return updated;
  }

  const invitedUserUuids = resolveInvitedUserUuids(params.roster, {
    targetAll: true,
    targetGroups: [],
    targetPositions: [],
    targetRoles: [],
    targetUserUuids: [],
  });

  const created: AttendanceEvent = {
    id: eventId,
    entityUri,
    spaceId: params.spaceId,
    season: params.activeSeason,
    title,
    description,
    category,
    location,
    startsAt,
    endsAt,
    eventStatus,
    cutoffMinutesOverride: null,
    targetAll: true,
    targetGroups: [],
    targetPositions: [],
    targetRoles: [],
    targetUserUuids: [],
    invitedUserUuids,
    syncedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  if (!params.isReadOnly) {
    await params.db.query(
      `INSERT INTO mod_attendance_event_links (
         event_id, entity_uri, space_id, season, title, description, category, location,
         starts_at, ends_at, event_status, cutoff_minutes_override,
         target_all, target_groups_json, target_positions_json, target_roles_json,
         target_user_uuids_json, invited_user_uuids_json, synced_at, updated_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8,
         $9, $10, $11, NULL,
         TRUE, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
         '[]'::jsonb, $12::jsonb, NOW(), NOW()
       )
       ON CONFLICT (event_id) DO UPDATE SET
         title = EXCLUDED.title,
         description = EXCLUDED.description,
         category = EXCLUDED.category,
         location = EXCLUDED.location,
         starts_at = EXCLUDED.starts_at,
         ends_at = EXCLUDED.ends_at,
         event_status = EXCLUDED.event_status,
         synced_at = NOW(),
         updated_at = NOW()`,
      [
        created.id,
        created.entityUri,
        created.spaceId,
        created.season,
        created.title,
        created.description,
        created.category,
        created.location,
        created.startsAt,
        created.endsAt,
        created.eventStatus,
        JSON.stringify(created.invitedUserUuids),
      ]
    );
    await applyAbsencesForEvent(params.db, params.spaceId, created);
  }

  return created;
}

function buildEventSummary(params: {
  event: AttendanceEvent;
  userUuid: string;
  spaceRole: SpaceRolle;
  isReadOnly: boolean;
  settings: SpaceAttendanceSettings;
  responses: AttendanceResponse[];
  now?: Date;
}): EventSummaryView {
  const isInvited =
    params.event.invitedUserUuids.includes(params.userUuid) ||
    (params.event.targetAll && params.event.invitedUserUuids.length === 0 && !isGuestRole(params.spaceRole));
  const effectiveCutoffMinutes = getEffectiveCutoffMinutes(
    params.event.cutoffMinutesOverride,
    params.settings.defaultCutoffMinutes
  );
  const cutoffEval = canEditRsvp({
    startsAtIso: params.event.startsAt,
    cutoffMinutes: effectiveCutoffMinutes,
    spaceRole: params.spaceRole,
    isInvited,
    isReadOnly: params.isReadOnly || params.event.eventStatus === 'CANCELLED',
    now: params.now,
  });

  const invitedSet = new Set(params.event.invitedUserUuids);
  let present = 0;
  let inactive = 0;
  let uncertain = 0;
  let absent = 0;
  let myResponse: AttendanceResponse | null = null;

  for (const r of params.responses) {
    if (r.userUuid === params.userUuid) {
      myResponse = r;
    }
    if (invitedSet.size > 0 && !invitedSet.has(r.userUuid)) continue;
    if (r.status === 'PRESENT') present += 1;
    else if (r.status === 'INACTIVE') inactive += 1;
    else if (r.status === 'UNCERTAIN') uncertain += 1;
    else if (r.status === 'ABSENT') absent += 1;
  }

  const invited = params.event.invitedUserUuids.length;
  const answered = present + inactive + uncertain + absent;
  const unanswered = Math.max(0, invited - answered);

  return {
    ...params.event,
    isInvited,
    canRespond: isInvited && cutoffEval.allowed,
    effectiveCutoffMinutes,
    cutoffDeadlineAt: getCutoffDeadlineIso(params.event.startsAt, effectiveCutoffMinutes),
    isCutoffLockedForPlayers: cutoffEval.lockedForPlayers,
    myResponse,
    counts: {
      invited,
      present,
      inactive,
      uncertain,
      absent,
      unanswered,
    },
  };
}

async function buildEventDetailPayload(params: {
  db: PluginDbScope;
  spaceId: string;
  event: AttendanceEvent;
  userUuid: string;
  spaceRole: SpaceRolle;
  isReadOnly: boolean;
  settings: SpaceAttendanceSettings;
  roster: RosterMember[];
}): Promise<EventDetailView> {
  const [respRes, checkinRes] = await Promise.all([
    params.db.query<Record<string, unknown>>(
      `SELECT * FROM mod_attendance_responses WHERE event_id = $1 AND (space_id = $2 OR team_id = $2)`,
      [params.event.id, params.spaceId]
    ),
    params.db.query<Record<string, unknown>>(
      `SELECT * FROM mod_attendance_checkins WHERE event_id = $1 AND (space_id = $2 OR team_id = $2)`,
      [params.event.id, params.spaceId]
    ),
  ]);

  const responses = respRes.rows.map(mapResponseRow);
  const checkins = checkinRes.rows.map(mapCheckInRow);
  const responseMap = new Map(responses.map((r) => [r.userUuid, r]));
  const checkinMap = new Map(checkins.map((c) => [c.userUuid, c]));
  const rosterMap = new Map(params.roster.map((m) => [m.userUuid, m]));

  const summary = buildEventSummary({
    event: params.event,
    userUuid: params.userUuid,
    spaceRole: params.spaceRole,
    isReadOnly: params.isReadOnly,
    settings: params.settings,
    responses,
  });

  const responsesHiddenForRole =
    !isStaffRole(params.spaceRole) && params.settings.responseVisibility === 'STAFF_ONLY';

  const participants: EventParticipantView[] = [];
  for (const invitedUuid of params.event.invitedUserUuids) {
    const member = rosterMap.get(invitedUuid) ?? {
      userUuid: invitedUuid,
      vollerName: invitedUuid,
      benutzername: invitedUuid,
      rolle: 'MEMBER' as SpaceRolle,
      tags: [],
      position: '',
      trikotNummer: '',
      status: 'ACTIVE' as const,
    };
    const rawResp = responseMap.get(invitedUuid) ?? null;
    const visibleResp = responsesHiddenForRole && invitedUuid !== params.userUuid ? null : rawResp;
    participants.push({
      member,
      response: visibleResp,
      checkin: isStaffRole(params.spaceRole) ? (checkinMap.get(invitedUuid) ?? null) : null,
    });
  }

  participants.sort((a, b) => a.member.vollerName.localeCompare(b.member.vollerName, 'de'));

  return {
    event: summary,
    participants,
    responsesHiddenForRole,
    liveCheckinEnabled: params.settings.liveCheckinEnabled,
  };
}

/**
 * Vorbereiteter Hook für den Core-Cron / Scheduler.
 */
export async function dispatchDueReminders(
  ctx: PluginBackendKontext,
  now: Date = new Date(),
  spaceIdOverride?: string
): Promise<{ batchesSent: number; recipientsNotified: number }> {
  const spaceId = spaceIdOverride ?? ctx.space?.id;
  if (!spaceId || ctx.isReadOnly || ctx.space?.status !== 'ACTIVE') {
    return { batchesSent: 0, recipientsNotified: 0 };
  }
  const settings = await getSpaceSettings(ctx.db, spaceId);

  const [eventsRes, responsesRes, logRes, userSettingsRes] = await Promise.all([
    ctx.db.query<Record<string, unknown>>(
      `SELECT * FROM mod_attendance_event_links WHERE space_id = $1 AND starts_at > $2 AND event_status <> 'CANCELLED'`,
      [spaceId, now.toISOString()]
    ),
    ctx.db.query<Record<string, unknown>>(
      `SELECT * FROM mod_attendance_responses WHERE space_id = $1 OR team_id = $1`,
      [spaceId]
    ),
    ctx.db.query<Record<string, unknown>>(
      `SELECT l.* FROM mod_attendance_reminder_log l
       JOIN mod_attendance_event_links e ON e.event_id = l.event_id
       WHERE e.space_id = $1`,
      [spaceId]
    ),
    ctx.db.query<Record<string, unknown>>(
      `SELECT * FROM mod_attendance_user_settings WHERE space_id = $1 OR team_id = $1`,
      [spaceId]
    ),
  ]);

  const events = eventsRes.rows.map(mapEventLinkRow);
  const responses = responsesRes.rows.map(mapResponseRow);
  const reminderLog: ReminderLogEntry[] = logRes.rows.map((r) => ({
    eventId: String(r.event_id),
    userUuid: String(r.user_uuid),
    reminderKind: String(r.reminder_kind),
    sentAt: toIsoString(r.sent_at),
  }));

  const userSettingsMap = new Map<string, UserAttendanceSettings>();
  for (const row of userSettingsRes.rows) {
    const mapped = mapUserSettings(spaceId, String(row.user_uuid), row);
    userSettingsMap.set(mapped.userUuid, mapped);
  }

  const dueBatches = findDueReminders({
    events,
    responses,
    reminderLog,
    spaceSettings: settings,
    userSettingsMap,
    now,
  });

  let batchesSent = 0;
  let recipientsNotified = 0;

  for (const batch of dueBatches) {
    await safeSendNotification(ctx, {
      eventType: 'attendance.reminder_due',
      title: `Rückmeldung offen: ${batch.event.title}`,
      message: `Bitte trage deine Anwesenheit vor Ablauf der Frist ein.`,
      linkPath: `/spaces/${encodeURIComponent(spaceId)}/modules/calendar/event/${encodeURIComponent(batch.event.id)}`,
      priority: 'warning',
      recipientUserUuids: batch.recipientUserUuids,
      metadata: {
        eventId: batch.event.id,
        entityUri: batch.event.entityUri,
        spaceId,
        startsAt: batch.event.startsAt,
        deadlineAt: batch.deadlineAt,
      },
    });

    for (const userUuid of batch.recipientUserUuids) {
      await ctx.db.query(
        `INSERT INTO mod_attendance_reminder_log (event_id, user_uuid, reminder_kind, sent_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (event_id, user_uuid, reminder_kind) DO NOTHING`,
        [batch.event.id, userUuid, batch.reminderKind]
      );
    }

    batchesSent += 1;
    recipientsNotified += batch.recipientUserUuids.length;
  }

  return { batchesSent, recipientsNotified };
}

function parseSnapshotFromBody(raw: unknown, fallbackSpaceId: string): CalendarEventSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawId = String(obj.eventId ?? obj.id ?? '').trim();
  const rawUri = String(obj.entityUri ?? '').trim();
  const eventId = rawId || (rawUri ? extractEventIdFromUri(rawUri) : '');
  if (!eventId) return null;
  return {
    eventId,
    entityUri: buildCalendarEventUri(eventId),
    spaceId: String(obj.spaceId ?? fallbackSpaceId).trim() || fallbackSpaceId,
    title: String(obj.title ?? '').trim() || 'Termin',
    description: typeof obj.description === 'string' ? obj.description : '',
    category: typeof obj.category === 'string' ? obj.category : 'TRAINING',
    location: typeof obj.location === 'string' ? obj.location : '',
    startsAt: typeof obj.startsAt === 'string' && obj.startsAt ? obj.startsAt : new Date().toISOString(),
    endsAt: typeof obj.endsAt === 'string' && obj.endsAt ? obj.endsAt : new Date().toISOString(),
    status: normalizeCalendarStatus(obj.status),
  };
}

function formatShortGermanDateTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso.slice(0, 16);
  const d = new Date(ts);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return `${dd}.${mm}. ${hh}:${min}`;
}

async function resolveOpenRsvpsPreset(
  req: ResolveEntityRequestItem,
  ctx: EntityHookKontext
): Promise<ResolvedEntitySummary> {
  const effectiveSubjectMode = req.subjectMode ?? req.config?.subjectMode ?? 'viewer';
  const requestedSubjectUser = req.subjectUserUuid ?? req.config?.subjectUserUuid ?? null;

  // Strikte Datenschutzregel: Offene Rückmeldungen dürfen nur für den Betrachter selbst aufgelöst werden.
  if (
    effectiveSubjectMode !== 'viewer' ||
    (requestedSubjectUser && requestedSubjectUser !== ctx.user.uuid)
  ) {
    return {
      uri: req.uri,
      pluginId: ctx.pluginId,
      entityType: req.entityType,
      id: req.id,
      kind: 'preset',
      accessible: false,
      title: 'Geschützter Inhalt',
      unavailableReason: 'FORBIDDEN',
    };
  }

  const isSpaceScope = ctx.activeScope.type === 'space' && Boolean(ctx.space?.id);
  const allowedSpaceIds = isSpaceScope && ctx.space
    ? [ctx.space.id]
    : ctx.memberSpaces.map((s) => s.spaceId).filter(Boolean);

  if (allowedSpaceIds.length === 0) {
    return {
      uri: req.uri,
      pluginId: ctx.pluginId,
      entityType: 'preset',
      id: 'open-rsvps',
      kind: 'preset',
      accessible: true,
      title: 'Offene Rückmeldungen',
      subtitle: 'Alle Rückmeldungen erledigt',
      badge: '0 offen',
      icon: 'clipboard-check',
      routeSegment: 'overview',
      supportedModes: ['card', 'embed'],
      summaryFields: [{ label: 'Status', value: 'Keine offenen Einladungen' }],
    };
  }

  const cutoffIso = new Date(Date.now() - 3600_000).toISOString();
  const [eventsRes, respRes] = await Promise.all([
    ctx.db.query<Record<string, unknown>>(
      `SELECT event_id, space_id, title, starts_at, ends_at, event_status, target_all, invited_user_uuids_json, updated_at
       FROM mod_attendance_event_links
       WHERE space_id = ANY($1)
         AND ends_at >= $2
         AND event_status <> 'CANCELLED'
       ORDER BY starts_at ASC
       LIMIT 100`,
      [allowedSpaceIds, cutoffIso]
    ),
    ctx.db.query<Record<string, unknown>>(
      `SELECT event_id, space_id, status
       FROM mod_attendance_responses
       WHERE space_id = ANY($1)
         AND user_uuid = $2`,
      [allowedSpaceIds, ctx.user.uuid]
    ),
  ]);

  const respondedKeys = new Set(
    respRes.rows.map((r) => `${String(r.space_id)}::${String(r.event_id)}`)
  );
  const spaceNameMap = new Map(ctx.memberSpaces.map((s) => [s.spaceId, s.name]));
  if (ctx.space) {
    spaceNameMap.set(ctx.space.id, ctx.space.name);
  }

  const openEvents = eventsRes.rows.filter((row) => {
    const spaceId = String(row.space_id);
    const eventId = String(row.event_id);
    if (respondedKeys.has(`${spaceId}::${eventId}`)) return false;
    const invited = parseJsonArray<string>(row.invited_user_uuids_json);
    const isInvited = invited.length > 0 ? invited.includes(ctx.user.uuid) : Boolean(row.target_all);
    return isInvited;
  });

  const summaryFields: Array<{ label: string; value: string }> =
    openEvents.length === 0
      ? [{ label: 'Status', value: 'Alle Rückmeldungen erledigt' }]
      : openEvents.slice(0, 6).map((row) => {
          const spaceLabel = !isSpaceScope ? spaceNameMap.get(String(row.space_id)) : undefined;
          const title = String(row.title ?? 'Termin');
          return {
            label: formatShortGermanDateTime(toIsoString(row.starts_at)),
            value: spaceLabel ? `${title} (${spaceLabel})` : title,
          };
        });

  const subtitle =
    openEvents.length === 0
      ? isSpaceScope && ctx.space
        ? `Alle erledigt · ${ctx.space.name}`
        : 'Alle Rückmeldungen erledigt'
      : isSpaceScope && ctx.space
        ? `${openEvents.length} offen · ${ctx.space.name}`
        : `${openEvents.length} offene Rückmeldungen über deine Bereiche`;

  return {
    uri: req.uri,
    pluginId: ctx.pluginId,
    entityType: 'preset',
    id: 'open-rsvps',
    kind: 'preset',
    accessible: true,
    title: 'Offene Rückmeldungen',
    subtitle,
    badge: openEvents.length === 0 ? 'Erledigt' : `${openEvents.length} offen`,
    icon: 'clipboard-check',
    accentColor: ctx.space?.accentColor,
    summaryFields,
    routeSegment: 'overview',
    supportedModes: ['card', 'embed'],
    updatedAt: openEvents[0]?.updated_at ? toIsoString(openEvents[0].updated_at) : undefined,
  };
}

async function resolveNextEventStatusPreset(
  req: ResolveEntityRequestItem,
  ctx: EntityHookKontext
): Promise<ResolvedEntitySummary> {
  const effectiveSubjectMode = req.subjectMode ?? req.config?.subjectMode ?? 'space';

  if (!ctx.space?.id || !ctx.effectiveRole || effectiveSubjectMode !== 'space') {
    return {
      uri: req.uri,
      pluginId: ctx.pluginId,
      entityType: req.entityType,
      id: req.id,
      kind: 'preset',
      accessible: false,
      title: 'Geschützter Inhalt',
      unavailableReason: 'FORBIDDEN',
    };
  }

  const cutoffIso = new Date(Date.now() - 3600_000).toISOString();
  const eventRes = await ctx.db.query<Record<string, unknown>>(
    `SELECT event_id, space_id, title, location, starts_at, ends_at, event_status, invited_user_uuids_json, updated_at
     FROM mod_attendance_event_links
     WHERE space_id = $1
       AND ends_at >= $2
       AND event_status <> 'CANCELLED'
     ORDER BY starts_at ASC
     LIMIT 1`,
    [ctx.space.id, cutoffIso]
  );

  const nextRow = eventRes.rows[0];
  if (!nextRow) {
    return {
      uri: req.uri,
      pluginId: ctx.pluginId,
      entityType: 'preset',
      id: 'next-event-status',
      kind: 'preset',
      accessible: true,
      title: 'Status nächster Termin',
      subtitle: `Kein anstehender Termin · ${ctx.space.name}`,
      badge: 'Keine Termine',
      icon: 'activity',
      accentColor: ctx.space.accentColor,
      summaryFields: [{ label: 'Hinweis', value: 'Aktuell keine anstehenden Termine im Bereich' }],
      routeSegment: 'overview',
      supportedModes: ['card', 'embed'],
    };
  }

  const eventId = String(nextRow.event_id);
  const invited = parseJsonArray<string>(nextRow.invited_user_uuids_json);
  const respRes = await ctx.db.query<Record<string, unknown>>(
    `SELECT user_uuid, status
     FROM mod_attendance_responses
     WHERE space_id = $1
       AND event_id = $2`,
    [ctx.space.id, eventId]
  );

  let present = 0;
  let inactive = 0;
  let uncertain = 0;
  let absent = 0;
  const respondedUsers = new Set<string>();
  for (const r of respRes.rows) {
    const status = String(r.status);
    respondedUsers.add(String(r.user_uuid));
    if (status === 'PRESENT') present += 1;
    else if (status === 'INACTIVE') inactive += 1;
    else if (status === 'UNCERTAIN') uncertain += 1;
    else if (status === 'ABSENT') absent += 1;
  }

  const invitedCount = Math.max(invited.length, respondedUsers.size);
  const openCount =
    invited.length > 0
      ? invited.filter((u) => !respondedUsers.has(u)).length
      : Math.max(0, invitedCount - respondedUsers.size);

  const title = String(nextRow.title ?? 'Nächster Termin');
  const loc = String(nextRow.location ?? '').trim();
  const dateLabel = formatShortGermanDateTime(toIsoString(nextRow.starts_at));

  return {
    uri: req.uri,
    pluginId: ctx.pluginId,
    entityType: 'preset',
    id: 'next-event-status',
    kind: 'preset',
    accessible: true,
    title,
    subtitle: [dateLabel, loc, ctx.space.name].filter(Boolean).join(' · '),
    badge: invitedCount > 0 ? `${present}/${invitedCount} dabei` : `${present} dabei`,
    icon: 'activity',
    accentColor: ctx.space.accentColor,
    summaryFields: [
      { label: 'Anwesend', value: String(present) },
      { label: 'Inaktiv', value: String(inactive) },
      { label: 'Unsicher', value: String(uncertain) },
      { label: 'Abgesagt', value: String(absent) },
      { label: 'Offen', value: String(openCount) },
      { label: 'Eingeladen', value: String(invitedCount) },
    ],
    routeSegment: 'overview',
    supportedModes: ['card', 'embed'],
    updatedAt: nextRow.updated_at ? toIsoString(nextRow.updated_at) : undefined,
  };
}

async function resolveSingleAttendanceEntity(
  req: ResolveEntityRequestItem,
  ctx: EntityHookKontext
): Promise<ResolvedEntitySummary> {
  if (req.entityType === 'preset' && req.id === 'open-rsvps') {
    return resolveOpenRsvpsPreset(req, ctx);
  }
  if (req.entityType === 'preset' && req.id === 'next-event-status') {
    return resolveNextEventStatusPreset(req, ctx);
  }
  return {
    uri: req.uri,
    pluginId: ctx.pluginId,
    entityType: req.entityType,
    id: req.id,
    kind: req.entityType === 'preset' ? 'preset' : 'item',
    accessible: false,
    title: 'Nicht gefunden',
    unavailableReason: 'NOT_FOUND',
  };
}

export const backendPlugin: SidelineBackendPlugin = {
  manifest: manifest as SidelineBackendPlugin['manifest'],
  migrations: [
    { name: '001_init.sql', sql: initSql },
    { name: '002_sdk_v2.sql', sql: sdkV2Sql },
    { name: '003_sdk_v3_unified_spaces.sql', sql: sdkV3Sql },
  ],

  /**
   * Globale Core-Suche (`⌘K`, max. 10 Treffer, mandantensicher über `space` / `memberSpaces`).
   */
  async searchEntities(query, ctx): Promise<readonly PluginSearchResultItem[]> {
    const trimmed = query.trim();
    if (trimmed.length < 2) return [];

    const allowedSpaceIds = ctx.space?.id
      ? [ctx.space.id]
      : ctx.memberSpaces.map((s) => s.spaceId).filter(Boolean);

    if (allowedSpaceIds.length === 0) return [];

    const likePattern = `%${trimmed.toLowerCase()}%`;
    const spaceNameMap = new Map(ctx.memberSpaces.map((s) => [s.spaceId, s.name]));
    if (ctx.space) {
      spaceNameMap.set(ctx.space.id, ctx.space.name);
    }

    const [eventRes, absenceRes] = await Promise.all([
      ctx.db.query<Record<string, unknown>>(
        `SELECT event_id, entity_uri, space_id, title, location, category, starts_at
         FROM mod_attendance_event_links
         WHERE space_id = ANY($1)
           AND (
             LOWER(title) LIKE $2
             OR LOWER(location) LIKE $2
             OR LOWER(category) LIKE $2
           )
         ORDER BY starts_at DESC
         LIMIT 7`,
        [allowedSpaceIds, likePattern]
      ),
      ctx.db.query<Record<string, unknown>>(
        `SELECT id, space_id, reason_type, reason_text, starts_on, ends_on
         FROM mod_attendance_absences
         WHERE space_id = ANY($1)
           AND user_uuid = $2
           AND (LOWER(reason_text) LIKE $3 OR LOWER(reason_type) LIKE $3)
         ORDER BY starts_on DESC
         LIMIT 3`,
        [allowedSpaceIds, ctx.user.uuid, likePattern]
      ),
    ]);

    const items: PluginSearchResultItem[] = [];

    for (const row of eventRes.rows) {
      const eventId = String(row.event_id);
      const spaceId = String(row.space_id);
      const spaceLabel = spaceNameMap.get(spaceId);
      const dateStr = toIsoString(row.starts_at).slice(0, 10);
      const loc = String(row.location ?? '').trim();
      items.push({
        id: eventId,
        entityType: 'event',
        title: String(row.title),
        subtitle: [dateStr, loc, spaceLabel].filter(Boolean).join(' · '),
        uri: String(row.entity_uri || buildCalendarEventUri(eventId)),
        spaceId,
        badge: 'Anwesenheit',
      });
    }

    for (const row of absenceRes.rows) {
      const spaceId = String(row.space_id);
      items.push({
        id: String(row.id),
        entityType: 'absence',
        title: String(row.reason_text || row.reason_type || 'Abwesenheit'),
        subtitle: `${String(row.starts_on)} – ${String(row.ends_on)}`,
        uri: `/spaces/${encodeURIComponent(spaceId)}/modules/attendance/absences`,
        spaceId,
        badge: 'Abwesenheit',
      });
    }

    return items.slice(0, 10);
  },

  /**
   * Speist den globalen Core-Entity-Picker (`GET /api/v3/entities/pick`) mit den
   * verfügbaren dynamischen Anwesenheits-Presets im aktiven Scope.
   */
  async listPickableEntities(params, ctx): Promise<readonly PickableEntityItem[]> {
    if (params.entityType && params.entityType !== 'preset') {
      return [];
    }

    const limit = Math.max(1, Math.min(50, Math.floor(params.limit || 20)));
    const q = params.query.trim().toLowerCase();
    const isSpaceScope = ctx.activeScope.type === 'space' && Boolean(ctx.space?.id);

    const presets: PickableEntityItem[] = [
      {
        uri: `sideline://${ctx.pluginId}/preset/open-rsvps`,
        pluginId: ctx.pluginId,
        entityType: 'preset',
        id: 'open-rsvps',
        kind: 'preset',
        title: 'Offene Rückmeldungen',
        subtitle: isSpaceScope
          ? `Deine offenen Zu-/Absagen in ${ctx.space?.name ?? 'diesem Bereich'}`
          : 'Deine offenen Zu-/Absagen über alle Bereiche',
        badge: 'Persönlich',
        icon: 'clipboard-check',
        spaceId: ctx.space?.id ?? null,
      },
    ];

    if (isSpaceScope && ctx.space) {
      presets.push({
        uri: `sideline://${ctx.pluginId}/preset/next-event-status`,
        pluginId: ctx.pluginId,
        entityType: 'preset',
        id: 'next-event-status',
        kind: 'preset',
        title: 'Status nächster Termin',
        subtitle: `Aggregierte Zu-/Absagen für den nächsten Termin in ${ctx.space.name}`,
        badge: 'Bereich',
        icon: 'activity',
        spaceId: ctx.space.id,
      });
    }

    const filtered = q
      ? presets.filter(
          (item) =>
            item.title.toLowerCase().includes(q) ||
            (item.subtitle ?? '').toLowerCase().includes(q) ||
            item.id.toLowerCase().includes(q)
        )
      : presets;

    return filtered.slice(0, limit);
  },

  /**
   * Batch-Auflösung (max. 50 URIs) für Web-UI, Startseiten-Pins & Mobile-Clients.
   * Erzwingt strikte Bezugskontext- und Zugriffsregeln (`viewer` vs. `space`).
   */
  async resolveEntities(params, ctx): Promise<readonly ResolvedEntitySummary[]> {
    const requests = params.requests.slice(0, 50);
    const results: ResolvedEntitySummary[] = [];

    for (const req of requests) {
      results.push(await resolveSingleAttendanceEntity(req, ctx));
    }

    return results;
  },

  async handleRequest(req, ctx) {
    const method = req.method.toUpperCase();
    const path = req.path || '/';
    let body: Record<string, unknown> = {};
    if (typeof req.body === 'string' && req.body.trim()) {
      try {
        const parsed = JSON.parse(req.body);
        if (parsed && typeof parsed === 'object') {
          body = parsed as Record<string, unknown>;
        }
      } catch {
        body = {};
      }
    } else if (req.body && typeof req.body === 'object') {
      body = req.body as Record<string, unknown>;
    }

    const userUuid = ctx.user.uuid;
    const querySpaceId =
      typeof req.query.spaceId === 'string' && req.query.spaceId.trim()
        ? req.query.spaceId.trim()
        : null;
    const bodySpaceId =
      typeof body.spaceId === 'string' && body.spaceId.trim() ? body.spaceId.trim() : null;
    const resolvedSpaceId = ctx.space?.id ?? querySpaceId ?? bodySpaceId;

    const role: SpaceRolle =
      ctx.effectiveRole ?? (ctx.user.istSysadmin ? 'SPACE_ADMIN' : 'MEMBER');
    const isReadOnly = Boolean(
      ctx.isReadOnly ||
        ctx.space?.status === 'ARCHIVED' ||
        ctx.space?.status === 'LOCKED' ||
        isGuestRole(role)
    );

    // -----------------------------------------------------------------------
    // A. DSGVO-Metrik-Trigger für pdfme-Exporte (auch auf Read-Only-Spaces erlaubt)
    // -----------------------------------------------------------------------
    if (method === 'POST' && path === '/metrics/pdfme-export') {
      await safeEmitMetric(ctx, 'attendance.pdfme_exported');
      return { status: 200, body: { ok: true } };
    }

    // -----------------------------------------------------------------------
    // B. Account- & Space-Einstellungen (funktionieren in user / space / system)
    // -----------------------------------------------------------------------
    if (method === 'GET' && path === '/settings') {
      const targetSpaceId = resolvedSpaceId ?? '__account__';
      const [settings, userPrefRes, groups, seasonsInfo] = await Promise.all([
        getSpaceSettings(ctx.db, targetSpaceId),
        ctx.db.query<Record<string, unknown>>(
          `SELECT * FROM mod_attendance_user_settings
           WHERE (space_id = $1 OR team_id = $1) AND user_uuid = $2
           LIMIT 1`,
          [targetSpaceId, userUuid]
        ),
        resolvedSpaceId ? getGroups(ctx.db, resolvedSpaceId) : Promise.resolve([]),
        resolvedSpaceId
          ? ensureSpaceSeasons(ctx.db, resolvedSpaceId, isReadOnly)
          : Promise.resolve({ seasons: [], activeSeason: String(new Date().getFullYear()) }),
      ]);
      return {
        status: 200,
        body: {
          settings,
          userSettings: mapUserSettings(targetSpaceId, userUuid, userPrefRes.rows[0]),
          groups,
          seasons: seasonsInfo.seasons,
          activeSeason: seasonsInfo.activeSeason,
        },
      };
    }

    if (method === 'PUT' && path === '/settings/user') {
      const targetSpaceId = resolvedSpaceId ?? '__account__';
      if (isReadOnly && ctx.space?.id === targetSpaceId) {
        return buildReadOnlyErrorResponse(ctx);
      }
      const notifyOnInvite = body.notifyOnInvite !== false;
      const notifyBeforeCutoff = body.notifyBeforeCutoff !== false;

      await ctx.db.query(
        `INSERT INTO mod_attendance_user_settings (team_id, space_id, user_uuid, notify_on_invite, notify_before_cutoff, updated_at)
         VALUES ($1, $1, $2, $3, $4, NOW())
         ON CONFLICT (team_id, user_uuid) DO UPDATE SET
           space_id = EXCLUDED.space_id,
           notify_on_invite = EXCLUDED.notify_on_invite,
           notify_before_cutoff = EXCLUDED.notify_before_cutoff,
           updated_at = NOW()`,
        [targetSpaceId, userUuid, notifyOnInvite, notifyBeforeCutoff]
      );

      return {
        status: 200,
        body: {
          userSettings: {
            spaceId: targetSpaceId,
            userUuid,
            notifyOnInvite,
            notifyBeforeCutoff,
            updatedAt: new Date().toISOString(),
          } satisfies UserAttendanceSettings,
        },
      };
    }

    // -----------------------------------------------------------------------
    // C. Persönlicher Bereich (`user`-Scope / `/me/*` Aggregation über memberSpaces)
    // -----------------------------------------------------------------------
    if (method === 'GET' && (path === '/me/overview' || (req.scope === 'user' && path === '/overview'))) {
      const spaces = ctx.memberSpaces ?? [];
      const spaceIds = spaces.map((s) => s.spaceId).filter(Boolean);
      if (spaceIds.length === 0) {
        return { status: 200, body: { events: [], absences: [], spaces: [] } };
      }

      const spaceMetaMap = new Map(spaces.map((s) => [s.spaceId, s]));
      const now = new Date();
      const windowStartIso = new Date(now.getTime() - 6 * 3_600_000).toISOString();

      const [linksRes, responsesRes, settingsRes, absencesRes] = await Promise.all([
        ctx.db.query<Record<string, unknown>>(
          `SELECT * FROM mod_attendance_event_links
           WHERE space_id = ANY($1) AND ends_at >= $2
           ORDER BY starts_at ASC`,
          [spaceIds, windowStartIso]
        ),
        ctx.db.query<Record<string, unknown>>(
          `SELECT * FROM mod_attendance_responses WHERE space_id = ANY($1) OR team_id = ANY($1)`,
          [spaceIds]
        ),
        ctx.db.query<Record<string, unknown>>(
          `SELECT * FROM mod_attendance_team_settings WHERE space_id = ANY($1) OR team_id = ANY($1)`,
          [spaceIds]
        ),
        ctx.db.query<Record<string, unknown>>(
          `SELECT * FROM mod_attendance_absences
           WHERE (space_id = ANY($1) OR team_id = ANY($1)) AND user_uuid = $2
           ORDER BY starts_on DESC`,
          [spaceIds, userUuid]
        ),
      ]);

      const settingsBySpace = new Map<string, SpaceAttendanceSettings>();
      for (const row of settingsRes.rows) {
        const sid = String(row.space_id ?? row.team_id);
        settingsBySpace.set(sid, mapSpaceSettings(sid, row));
      }

      const responsesByEvent = new Map<string, AttendanceResponse[]>();
      for (const row of responsesRes.rows) {
        const r = mapResponseRow(row);
        const list = responsesByEvent.get(r.eventId) ?? [];
        list.push(r);
        responsesByEvent.set(r.eventId, list);
      }

      const items: PersonalEventAttendanceItem[] = [];
      for (const row of linksRes.rows) {
        const ev = mapEventLinkRow(row);
        const spaceMeta = spaceMetaMap.get(ev.spaceId);
        if (!spaceMeta) continue;

        const settings = settingsBySpace.get(ev.spaceId) ?? mapSpaceSettings(ev.spaceId);
        const spaceReadOnly =
          spaceMeta.status !== 'ACTIVE' || isGuestRole(spaceMeta.effectiveRole);
        const isInvited =
          ev.invitedUserUuids.includes(userUuid) ||
          (ev.targetAll && ev.invitedUserUuids.length === 0 && !isGuestRole(spaceMeta.effectiveRole));

        if (!isStaffRole(spaceMeta.effectiveRole) && !isInvited && settings.nonInvitedVisibility === 'HIDDEN') {
          continue;
        }

        const summary = buildEventSummary({
          event: ev,
          userUuid,
          spaceRole: spaceMeta.effectiveRole,
          isReadOnly: spaceReadOnly,
          settings,
          responses: responsesByEvent.get(ev.id) ?? [],
          now,
        });

        items.push({
          ...summary,
          spaceName: spaceMeta.name,
          spaceAccentColor: spaceMeta.accentColor,
          spaceStatus: spaceMeta.status,
          effectiveRole: spaceMeta.effectiveRole,
        });
      }

      return {
        status: 200,
        body: {
          events: items,
          absences: absencesRes.rows.map(mapAbsenceRow),
          spaces,
        },
      };
    }

    if (method === 'POST' && (path === '/me/sync-events' || (req.scope === 'user' && path === '/events/sync'))) {
      const incoming = Array.isArray(body.events) ? body.events : [];
      const memberSpaceMap = new Map((ctx.memberSpaces ?? []).map((s) => [s.spaceId, s]));
      let synced = 0;

      for (const rawItem of incoming) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const candidateSpaceId = String((rawItem as Record<string, unknown>).spaceId ?? '').trim();
        const spaceMeta = memberSpaceMap.get(candidateSpaceId);
        if (!spaceMeta || spaceMeta.status !== 'ACTIVE' || isGuestRole(spaceMeta.effectiveRole)) {
          continue;
        }
        const snap = parseSnapshotFromBody(rawItem, candidateSpaceId);
        if (!snap) continue;
        await ensureCallerInRoster(ctx, candidateSpaceId, spaceMeta.effectiveRole, false);
        const [roster, seasonsInfo] = await Promise.all([
          getRoster(ctx.db, candidateSpaceId),
          ensureSpaceSeasons(ctx.db, candidateSpaceId, false),
        ]);
        await upsertEventLinkFromSnapshot({
          db: ctx.db,
          spaceId: candidateSpaceId,
          snapshot: snap,
          roster,
          activeSeason: seasonsInfo.activeSeason,
          isReadOnly: false,
        });
        synced += 1;
      }

      return { status: 200, body: { synced } };
    }

    // -----------------------------------------------------------------------
    // D. Ab hier: Space-Kontext erforderlich
    // -----------------------------------------------------------------------
    if (!resolvedSpaceId) {
      return {
        status: 400,
        body: { fehler: 'Für diese Aktion wird ein aktiver Space-Kontext benötigt.' },
      };
    }
    const spaceId = resolvedSpaceId;

    // Batch-Abruf für Kalender-Karten-Badges (`calendar.event.card.badges`) — lesend, auch bei Read-Only erlaubt!
    if (method === 'POST' && path === '/entities/summary') {
      const rawIds = Array.isArray(body.eventIds) ? body.eventIds : [];
      const rawUris = Array.isArray(body.entityUris) ? body.entityUris : [];
      const eventIds = Array.from(
        new Set([
          ...rawIds.map((v) => String(v ?? '').trim()).filter(Boolean),
          ...rawUris.map((u) => extractEventIdFromUri(String(u ?? ''))).filter(Boolean),
        ])
      ).slice(0, 120);

      if (eventIds.length === 0) {
        return { status: 200, body: { summaries: [] } };
      }

      const [linksRes, responsesRes] = await Promise.all([
        ctx.db.query<Record<string, unknown>>(
          `SELECT * FROM mod_attendance_event_links
           WHERE space_id = $1 AND event_id = ANY($2)`,
          [spaceId, eventIds]
        ),
        ctx.db.query<Record<string, unknown>>(
          `SELECT * FROM mod_attendance_responses
           WHERE (space_id = $1 OR team_id = $1) AND event_id = ANY($2)`,
          [spaceId, eventIds]
        ),
      ]);

      const linkMap = new Map(linksRes.rows.map((r) => {
        const ev = mapEventLinkRow(r);
        return [ev.id, ev] as const;
      }));
      const responsesByEvent = new Map<string, AttendanceResponse[]>();
      for (const row of responsesRes.rows) {
        const r = mapResponseRow(row);
        const list = responsesByEvent.get(r.eventId) ?? [];
        list.push(r);
        responsesByEvent.set(r.eventId, list);
      }

      const summaries: EntityBadgeSummary[] = eventIds.map((eventId) => {
        const ev = linkMap.get(eventId);
        const responses = responsesByEvent.get(eventId) ?? [];
        let present = 0;
        let inactive = 0;
        let uncertain = 0;
        let absent = 0;
        let myStatus: AttendanceStatus | null = null;
        const invitedSet = ev ? new Set(ev.invitedUserUuids) : null;

        for (const r of responses) {
          if (r.userUuid === userUuid) myStatus = r.status;
          if (invitedSet && invitedSet.size > 0 && !invitedSet.has(r.userUuid)) continue;
          if (r.status === 'PRESENT') present += 1;
          else if (r.status === 'INACTIVE') inactive += 1;
          else if (r.status === 'UNCERTAIN') uncertain += 1;
          else if (r.status === 'ABSENT') absent += 1;
        }

        const invited = ev ? ev.invitedUserUuids.length : responses.length;
        const unanswered = Math.max(0, invited - (present + inactive + uncertain + absent));

        return {
          eventId,
          entityUri: buildCalendarEventUri(eventId),
          myStatus,
          isInvited: ev
            ? ev.invitedUserUuids.includes(userUuid) || (ev.targetAll && ev.invitedUserUuids.length === 0)
            : true,
          counts: { invited, present, inactive, uncertain, absent, unanswered },
        };
      });

      return { status: 200, body: { summaries } };
    }

    // Read-Only-Schutz auf allen verbleibenden mutierenden Space-Routen (`409 SPACE_ARCHIVED`, `423 SPACE_LOCKED`, `403 GUEST`)
    const isMutating =
      method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
    const isEntityEnsure = method === 'POST' && /^\/entities\/[^/]+\/ensure$/.test(path);
    if (isMutating && isReadOnly && !isEntityEnsure) {
      return buildReadOnlyErrorResponse(ctx);
    }

    // 1. Roster-Synchronisation
    if (method === 'POST' && path === '/roster-sync') {
      const incoming = Array.isArray(body.members) ? body.members : [];
      const syncedMembers: RosterMember[] = [];

      for (const item of incoming) {
        if (!item || typeof item !== 'object') continue;
        const m = item as Record<string, unknown>;
        const uuid = String(m.userUuid ?? '').trim();
        if (!uuid) continue;

        const rawTags = Array.isArray(m.tags)
          ? m.tags
          : Array.isArray(m.groups)
            ? m.groups
            : Array.isArray(m.units)
              ? m.units
              : [];
        const tags = rawTags.map((g) => String(g ?? '').trim()).filter(Boolean);

        const member: RosterMember = {
          userUuid: uuid,
          vollerName: String(m.vollerName ?? '').trim() || uuid,
          benutzername: String(m.benutzername ?? '').trim(),
          rolle: normalizeLegacyRole(m.rolle),
          tags,
          position: String(m.position ?? '').trim(),
          trikotNummer: String(m.trikotNummer ?? '').trim(),
          status: normalizeLegacyStatus(m.status),
        };
        syncedMembers.push(member);

        await ctx.db.query(
          `INSERT INTO mod_attendance_roster_cache (
             team_id, space_id, user_uuid, voller_name, benutzername, rolle, units_json, position, trikot_nummer, status, synced_at
           ) VALUES ($1, $1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, NOW())
           ON CONFLICT (team_id, user_uuid) DO UPDATE SET
             space_id = EXCLUDED.space_id,
             voller_name = EXCLUDED.voller_name,
             benutzername = EXCLUDED.benutzername,
             rolle = EXCLUDED.rolle,
             units_json = EXCLUDED.units_json,
             position = EXCLUDED.position,
             trikot_nummer = EXCLUDED.trikot_nummer,
             status = EXCLUDED.status,
             synced_at = NOW()`,
          [
            spaceId,
            member.userUuid,
            member.vollerName,
            member.benutzername,
            member.rolle,
            JSON.stringify(member.tags),
            member.position,
            member.trikotNummer,
            member.status,
          ]
        );
      }

      if (syncedMembers.length > 0) {
        const upcomingRes = await ctx.db.query<Record<string, unknown>>(
          `SELECT * FROM mod_attendance_event_links WHERE space_id = $1 AND starts_at >= $2`,
          [spaceId, new Date().toISOString()]
        );
        for (const row of upcomingRes.rows) {
          const ev = mapEventLinkRow(row);
          const refreshedInvited = resolveInvitedUserUuids(syncedMembers, ev);
          if (JSON.stringify(refreshedInvited) !== JSON.stringify(ev.invitedUserUuids)) {
            await ctx.db.query(
              `UPDATE mod_attendance_event_links SET invited_user_uuids_json = $1::jsonb, updated_at = NOW() WHERE event_id = $2`,
              [JSON.stringify(refreshedInvited), ev.id]
            );
            await applyAbsencesForEvent(ctx.db, spaceId, {
              ...ev,
              invitedUserUuids: refreshedInvited,
            });
          }
        }
      }

      return { status: 200, body: { synced: syncedMembers.length } };
    }

    // 2. Event-Snapshot-Synchronisation aus SidelineOS-calendar
    if (method === 'POST' && path === '/events/sync') {
      await ensureCallerInRoster(ctx, spaceId, role, isReadOnly);
      const [roster, seasonsInfo] = await Promise.all([
        getRoster(ctx.db, spaceId),
        ensureSpaceSeasons(ctx.db, spaceId, isReadOnly),
      ]);
      const incoming = Array.isArray(body.events) ? body.events : [];
      const syncedIds: string[] = [];

      for (const rawItem of incoming) {
        const snap = parseSnapshotFromBody(rawItem, spaceId);
        if (!snap) continue;
        const link = await upsertEventLinkFromSnapshot({
          db: ctx.db,
          spaceId,
          snapshot: snap,
          roster,
          activeSeason: seasonsInfo.activeSeason,
          isReadOnly,
        });
        syncedIds.push(link.id);
      }

      return { status: 200, body: { synced: syncedIds.length, eventIds: syncedIds } };
    }

    // 3. Space-Bootstrap
    if (method === 'GET' && path === '/bootstrap') {
      await ensureCallerInRoster(ctx, spaceId, role, isReadOnly);
      const seasonsInfo = await ensureSpaceSeasons(ctx.db, spaceId, isReadOnly);
      const season =
        typeof req.query.season === 'string' && req.query.season.trim()
          ? req.query.season.trim()
          : seasonsInfo.activeSeason;

      const [settings, userPrefRes, eventsRes, responsesRes, absencesRes, roster, groups] =
        await Promise.all([
          getSpaceSettings(ctx.db, spaceId),
          ctx.db.query<Record<string, unknown>>(
            `SELECT * FROM mod_attendance_user_settings
             WHERE (space_id = $1 OR team_id = $1) AND user_uuid = $2
             LIMIT 1`,
            [spaceId, userUuid]
          ),
          ctx.db.query<Record<string, unknown>>(
            `SELECT * FROM mod_attendance_event_links
             WHERE space_id = $1 AND ($2 = 'ALL' OR season = $2)
             ORDER BY starts_at ASC`,
            [spaceId, season]
          ),
          ctx.db.query<Record<string, unknown>>(
            `SELECT * FROM mod_attendance_responses WHERE space_id = $1 OR team_id = $1`,
            [spaceId]
          ),
          isStaffRole(role)
            ? ctx.db.query<Record<string, unknown>>(
                `SELECT * FROM mod_attendance_absences WHERE space_id = $1 OR team_id = $1 ORDER BY starts_on DESC`,
                [spaceId]
              )
            : ctx.db.query<Record<string, unknown>>(
                `SELECT * FROM mod_attendance_absences
                 WHERE (space_id = $1 OR team_id = $1) AND user_uuid = $2
                 ORDER BY starts_on DESC`,
                [spaceId, userUuid]
              ),
          getRoster(ctx.db, spaceId),
          getGroups(ctx.db, spaceId),
        ]);

      const userSettings = mapUserSettings(spaceId, userUuid, userPrefRes.rows[0]);
      const responsesByEvent = new Map<string, AttendanceResponse[]>();
      for (const row of responsesRes.rows) {
        const r = mapResponseRow(row);
        const list = responsesByEvent.get(r.eventId) ?? [];
        list.push(r);
        responsesByEvent.set(r.eventId, list);
      }

      const now = new Date();
      const summaries: EventSummaryView[] = [];
      for (const row of eventsRes.rows) {
        const ev = mapEventLinkRow(row);
        const isInvited =
          ev.invitedUserUuids.includes(userUuid) ||
          (ev.targetAll && ev.invitedUserUuids.length === 0 && !isGuestRole(role));
        if (!isStaffRole(role) && !isInvited && settings.nonInvitedVisibility === 'HIDDEN') {
          continue;
        }
        summaries.push(
          buildEventSummary({
            event: ev,
            userUuid,
            spaceRole: role,
            isReadOnly,
            settings,
            responses: responsesByEvent.get(ev.id) ?? [],
            now,
          })
        );
      }

      return {
        status: 200,
        body: {
          settings,
          userSettings,
          events: summaries,
          absences: absencesRes.rows.map(mapAbsenceRow),
          roster,
          groups,
          seasons: seasonsInfo.seasons,
          activeSeason: seasonsInfo.activeSeason,
        },
      };
    }

    // 4. Entity-Slot Ensure & Detail (`POST /entities/:eventId/ensure`, `GET /entities/:eventId`, `GET /events/:eventId`)
    const ensureMatch = /^\/entities\/([^/]+)\/ensure$/.exec(path);
    if (method === 'POST' && ensureMatch) {
      const eventId = decodeURIComponent(ensureMatch[1]);
      await ensureCallerInRoster(ctx, spaceId, role, isReadOnly);
      const [settings, roster, seasonsInfo] = await Promise.all([
        getSpaceSettings(ctx.db, spaceId),
        getRoster(ctx.db, spaceId),
        ensureSpaceSeasons(ctx.db, spaceId, isReadOnly),
      ]);

      const snap = parseSnapshotFromBody({ ...body, eventId }, spaceId) ?? {
        eventId,
        entityUri: buildCalendarEventUri(eventId),
        spaceId,
        title: 'Termin',
        startsAt: new Date().toISOString(),
        endsAt: new Date().toISOString(),
      };

      const event = await upsertEventLinkFromSnapshot({
        db: ctx.db,
        spaceId,
        snapshot: snap,
        roster,
        activeSeason: seasonsInfo.activeSeason,
        isReadOnly,
      });

      const isInvited =
        event.invitedUserUuids.includes(userUuid) ||
        (event.targetAll && event.invitedUserUuids.length === 0);
      if (!isStaffRole(role) && !isInvited && settings.nonInvitedVisibility === 'HIDDEN') {
        return { status: 403, body: { fehler: 'Kein Zugriff auf diesen Termin.' } };
      }

      const detail = await buildEventDetailPayload({
        db: ctx.db,
        spaceId,
        event,
        userUuid,
        spaceRole: role,
        isReadOnly,
        settings,
        roster,
      });
      return { status: 200, body: detail };
    }

    const detailMatch = /^\/(?:entities|events)\/([^/]+)$/.exec(path);
    if (method === 'GET' && detailMatch) {
      const eventId = decodeURIComponent(detailMatch[1]);
      const [settings, evRes, roster] = await Promise.all([
        getSpaceSettings(ctx.db, spaceId),
        ctx.db.query<Record<string, unknown>>(
          `SELECT * FROM mod_attendance_event_links WHERE event_id = $1 AND space_id = $2`,
          [eventId, spaceId]
        ),
        getRoster(ctx.db, spaceId),
      ]);

      if (evRes.rows.length === 0) {
        return { status: 404, body: { fehler: 'Termin-Verknüpfung nicht gefunden.' } };
      }

      const event = mapEventLinkRow(evRes.rows[0]);
      const isInvited = event.invitedUserUuids.includes(userUuid);
      if (!isStaffRole(role) && !isInvited && settings.nonInvitedVisibility === 'HIDDEN') {
        return { status: 403, body: { fehler: 'Kein Zugriff auf diesen Termin.' } };
      }

      const detail = await buildEventDetailPayload({
        db: ctx.db,
        spaceId,
        event,
        userUuid,
        spaceRole: role,
        isReadOnly,
        settings,
        roster,
      });
      return { status: 200, body: detail };
    }

    // 5. Anwesenheits-Regeln pro Calendar-Termin anpassen (`PATCH /entities/:eventId/rules`)
    const rulesMatch = /^\/entities\/([^/]+)\/rules$/.exec(path);
    if (method === 'PATCH' && rulesMatch) {
      if (!isStaffRole(role)) {
        return {
          status: 403,
          body: { fehler: 'Nur Staff oder Space Admins dürfen Einladungsregeln ändern.' },
        };
      }
      const eventId = decodeURIComponent(rulesMatch[1]);
      const [evRes, roster, settings] = await Promise.all([
        ctx.db.query<Record<string, unknown>>(
          `SELECT * FROM mod_attendance_event_links WHERE event_id = $1 AND space_id = $2`,
          [eventId, spaceId]
        ),
        getRoster(ctx.db, spaceId),
        getSpaceSettings(ctx.db, spaceId),
      ]);
      if (evRes.rows.length === 0) {
        return { status: 404, body: { fehler: 'Termin-Verknüpfung nicht gefunden.' } };
      }

      const existing = mapEventLinkRow(evRes.rows[0]);
      const targetAll = body.targetAll !== undefined ? Boolean(body.targetAll) : existing.targetAll;
      const targetGroups = Array.isArray(body.targetGroups)
        ? body.targetGroups.map((g) => String(g ?? '').trim()).filter(Boolean)
        : existing.targetGroups;
      const targetPositions = Array.isArray(body.targetPositions)
        ? body.targetPositions.map((p) => String(p).trim().toUpperCase()).filter(Boolean)
        : existing.targetPositions;
      const targetRoles = Array.isArray(body.targetRoles)
        ? body.targetRoles.map((r) => normalizeLegacyRole(r)).filter((r) => VALID_ROLES.has(r))
        : existing.targetRoles;
      const targetUserUuids = Array.isArray(body.targetUserUuids)
        ? body.targetUserUuids.map((u) => String(u).trim()).filter(Boolean)
        : existing.targetUserUuids;
      const cutoffMinutesOverride =
        body.cutoffMinutesOverride === null
          ? null
          : typeof body.cutoffMinutesOverride === 'number' &&
              Number.isFinite(body.cutoffMinutesOverride) &&
              body.cutoffMinutesOverride >= 0
            ? Math.floor(body.cutoffMinutesOverride)
            : existing.cutoffMinutesOverride;

      const invitedUserUuids = resolveInvitedUserUuids(roster, {
        targetAll,
        targetGroups,
        targetPositions,
        targetRoles,
        targetUserUuids,
      });

      await ctx.db.query(
        `UPDATE mod_attendance_event_links
         SET cutoff_minutes_override = $1,
             target_all = $2,
             target_groups_json = $3::jsonb,
             target_positions_json = $4::jsonb,
             target_roles_json = $5::jsonb,
             target_user_uuids_json = $6::jsonb,
             invited_user_uuids_json = $7::jsonb,
             updated_at = NOW()
         WHERE event_id = $8 AND space_id = $9`,
        [
          cutoffMinutesOverride,
          targetAll,
          JSON.stringify(targetGroups),
          JSON.stringify(targetPositions),
          JSON.stringify(targetRoles),
          JSON.stringify(targetUserUuids),
          JSON.stringify(invitedUserUuids),
          eventId,
          spaceId,
        ]
      );

      const updatedEvent: AttendanceEvent = {
        ...existing,
        cutoffMinutesOverride,
        targetAll,
        targetGroups,
        targetPositions,
        targetRoles,
        targetUserUuids,
        invitedUserUuids,
        updatedAt: new Date().toISOString(),
      };
      await applyAbsencesForEvent(ctx.db, spaceId, updatedEvent);

      const detail = await buildEventDetailPayload({
        db: ctx.db,
        spaceId,
        event: updatedEvent,
        userUuid,
        spaceRole: role,
        isReadOnly,
        settings,
        roster,
      });
      return { status: 200, body: detail };
    }

    // 6. 4-Stufen-Rückmeldung (RSVP) (`PUT /entities/:eventId/rsvp` & `/events/:eventId/rsvp`)
    const rsvpMatch = /^\/(?:entities|events)\/([^/]+)\/rsvp$/.exec(path);
    if (method === 'PUT' && rsvpMatch) {
      const eventId = decodeURIComponent(rsvpMatch[1]);
      const status = String(body.status ?? '').toUpperCase() as AttendanceStatus;
      if (!VALID_STATUSES.has(status)) {
        return {
          status: 400,
          body: { fehler: 'Ungültiger Status (PRESENT, INACTIVE, UNCERTAIN, ABSENT).' },
        };
      }
      const comment = String(body.comment ?? '').trim().slice(0, 500);
      const targetUserUuid =
        typeof body.targetUserUuid === 'string' && body.targetUserUuid.trim()
          ? body.targetUserUuid.trim()
          : userUuid;

      if (targetUserUuid !== userUuid && !isStaffRole(role)) {
        return {
          status: 403,
          body: { fehler: 'Nur Staff oder Space Admins dürfen für andere Personen antworten.' },
        };
      }

      await ensureCallerInRoster(ctx, spaceId, role, isReadOnly);
      const [settings, evRes, roster, seasonsInfo] = await Promise.all([
        getSpaceSettings(ctx.db, spaceId),
        ctx.db.query<Record<string, unknown>>(
          `SELECT * FROM mod_attendance_event_links WHERE event_id = $1 AND space_id = $2`,
          [eventId, spaceId]
        ),
        getRoster(ctx.db, spaceId),
        ensureSpaceSeasons(ctx.db, spaceId, isReadOnly),
      ]);

      let ev: AttendanceEvent;
      if (evRes.rows.length > 0) {
        ev = mapEventLinkRow(evRes.rows[0]);
      } else if (body.eventSnapshot) {
        const snap = parseSnapshotFromBody({ ...(body.eventSnapshot as Record<string, unknown>), eventId }, spaceId);
        if (!snap) {
          return { status: 404, body: { fehler: 'Termin-Verknüpfung nicht gefunden.' } };
        }
        ev = await upsertEventLinkFromSnapshot({
          db: ctx.db,
          spaceId,
          snapshot: snap,
          roster,
          activeSeason: seasonsInfo.activeSeason,
          isReadOnly,
        });
      } else {
        return { status: 404, body: { fehler: 'Termin-Verknüpfung nicht gefunden.' } };
      }

      if (ev.eventStatus === 'CANCELLED') {
        return { status: 409, body: { fehler: 'Dieser Termin wurde abgesagt.' } };
      }

      const isTargetInvited =
        ev.invitedUserUuids.includes(targetUserUuid) ||
        (ev.targetAll && ev.invitedUserUuids.length === 0);

      const effectiveCutoff = getEffectiveCutoffMinutes(
        ev.cutoffMinutesOverride,
        settings.defaultCutoffMinutes
      );
      const cutoffEval = canEditRsvp({
        startsAtIso: ev.startsAt,
        cutoffMinutes: effectiveCutoff,
        spaceRole: role,
        isInvited: isTargetInvited,
        isReadOnly,
      });

      if (!cutoffEval.allowed) {
        const errMsg =
          cutoffEval.reason === 'DEADLINE_PASSED'
            ? 'Die Rückmeldefrist ist abgelaufen.'
            : cutoffEval.reason === 'NOT_INVITED'
              ? 'Du bist zu diesem Termin nicht eingeladen.'
              : 'Rückmeldung nicht erlaubt.';
        return { status: 403, body: { fehler: errMsg, reason: cutoffEval.reason } };
      }

      await ctx.db.query(
        `INSERT INTO mod_attendance_responses (
           event_id, entity_uri, team_id, space_id, user_uuid, status, comment, source, absence_id, manual_override, updated_by, updated_at
         ) VALUES ($1, $2, $3, $3, $4, $5, $6, 'MANUAL', NULL, TRUE, $7, NOW())
         ON CONFLICT (event_id, user_uuid) DO UPDATE SET
           entity_uri = EXCLUDED.entity_uri,
           space_id = EXCLUDED.space_id,
           status = EXCLUDED.status,
           comment = EXCLUDED.comment,
           source = 'MANUAL',
           absence_id = NULL,
           manual_override = TRUE,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()`,
        [eventId, ev.entityUri, spaceId, targetUserUuid, status, comment, userUuid]
      );

      await safeEmitMetric(ctx, 'attendance.rsvp_submitted');

      if (targetUserUuid !== userUuid) {
        await safeSendNotification(ctx, {
          eventType: 'attendance.staff_override',
          title: `Anwesenheit aktualisiert: ${ev.title}`,
          message: `Dein Status wurde durch Staff auf „${status}“ gesetzt.`,
          linkPath: `/spaces/${encodeURIComponent(spaceId)}/modules/calendar/event/${encodeURIComponent(ev.id)}`,
          priority: 'info',
          recipientUserUuids: [targetUserUuid],
          metadata: { eventId: ev.id, entityUri: ev.entityUri, status },
        });
      }

      const savedResponse: AttendanceResponse = {
        eventId,
        entityUri: ev.entityUri,
        spaceId,
        userUuid: targetUserUuid,
        status,
        comment,
        source: 'MANUAL',
        absenceId: null,
        manualOverride: true,
        updatedBy: userUuid,
        updatedAt: new Date().toISOString(),
      };

      return { status: 200, body: { ok: true, response: savedResponse } };
    }

    // 7. Live-Check-In (`PUT /entities/:eventId/checkins` & `/events/:eventId/checkins`)
    const checkinMatch = /^\/(?:entities|events)\/([^/]+)\/checkins$/.exec(path);
    if (method === 'PUT' && checkinMatch) {
      if (!isStaffRole(role)) {
        return {
          status: 403,
          body: { fehler: 'Nur Staff oder Space Admins dürfen den Live-Check-In führen.' },
        };
      }
      const eventId = decodeURIComponent(checkinMatch[1]);
      const targetUserUuid = String(body.userUuid ?? '').trim();
      const actualStatus = String(body.actualStatus ?? '').toUpperCase() as CheckInStatus;
      const note = String(body.note ?? '').trim().slice(0, 300);

      if (!targetUserUuid || !VALID_CHECKIN_STATUSES.has(actualStatus)) {
        return {
          status: 400,
          body: { fehler: 'userUuid und gültiger actualStatus (PRESENT, INACTIVE, ABSENT) erforderlich.' },
        };
      }

      const evRes = await ctx.db.query<Record<string, unknown>>(
        `SELECT entity_uri FROM mod_attendance_event_links WHERE event_id = $1 AND space_id = $2`,
        [eventId, spaceId]
      );
      if (evRes.rows.length === 0) {
        return { status: 404, body: { fehler: 'Termin-Verknüpfung nicht gefunden.' } };
      }
      const entityUri = String(evRes.rows[0].entity_uri || buildCalendarEventUri(eventId));

      await ctx.db.query(
        `INSERT INTO mod_attendance_checkins (
           event_id, entity_uri, team_id, space_id, user_uuid, actual_status, note, checked_by, checked_at
         ) VALUES ($1, $2, $3, $3, $4, $5, $6, $7, NOW())
         ON CONFLICT (event_id, user_uuid) DO UPDATE SET
           entity_uri = EXCLUDED.entity_uri,
           space_id = EXCLUDED.space_id,
           actual_status = EXCLUDED.actual_status,
           note = EXCLUDED.note,
           checked_by = EXCLUDED.checked_by,
           checked_at = NOW()`,
        [eventId, entityUri, spaceId, targetUserUuid, actualStatus, note, userUuid]
      );

      await safeEmitMetric(ctx, 'attendance.checkin_recorded');

      return {
        status: 200,
        body: {
          checkin: {
            eventId,
            entityUri,
            spaceId,
            userUuid: targetUserUuid,
            actualStatus,
            note,
            checkedBy: userUuid,
            checkedAt: new Date().toISOString(),
          } satisfies AttendanceCheckIn,
        },
      };
    }

    // 8. Langzeitabwesenheiten
    if (method === 'GET' && path === '/absences') {
      const res = isStaffRole(role)
        ? await ctx.db.query<Record<string, unknown>>(
            `SELECT * FROM mod_attendance_absences WHERE space_id = $1 OR team_id = $1 ORDER BY starts_on DESC`,
            [spaceId]
          )
        : await ctx.db.query<Record<string, unknown>>(
            `SELECT * FROM mod_attendance_absences
             WHERE (space_id = $1 OR team_id = $1) AND user_uuid = $2
             ORDER BY starts_on DESC`,
            [spaceId, userUuid]
          );
      return { status: 200, body: { absences: res.rows.map(mapAbsenceRow) } };
    }

    if (method === 'POST' && path === '/absences') {
      const reasonType = String(body.reasonType ?? 'VACATION').toUpperCase() as AbsenceReasonType;
      const reasonText = String(body.reasonText ?? '').trim().slice(0, 300);
      const startsOn = String(body.startsOn ?? '').trim();
      const endsOn = String(body.endsOn ?? '').trim();
      const targetUserUuid =
        typeof body.targetUserUuid === 'string' && body.targetUserUuid.trim()
          ? body.targetUserUuid.trim()
          : userUuid;

      if (targetUserUuid !== userUuid && !isStaffRole(role)) {
        return {
          status: 403,
          body: { fehler: 'Nur Staff darf Abwesenheiten für andere Personen anlegen.' },
        };
      }
      if (!VALID_ABSENCE_TYPES.has(reasonType) || !isValidIsoDateOnly(startsOn) || !isValidIsoDateOnly(endsOn)) {
        return {
          status: 400,
          body: { fehler: 'Gültiger Grund und Zeitraum (YYYY-MM-DD) erforderlich.' },
        };
      }
      if (endsOn < startsOn) {
        return { status: 400, body: { fehler: 'Enddatum darf nicht vor Startdatum liegen.' } };
      }

      const id = `abs-${crypto.randomUUID()}`;
      const absence: LongTermAbsence = {
        id,
        spaceId,
        userUuid: targetUserUuid,
        reasonType,
        reasonText,
        startsOn,
        endsOn,
        createdAt: new Date().toISOString(),
      };

      await ctx.db.query(
        `INSERT INTO mod_attendance_absences (id, team_id, space_id, user_uuid, reason_type, reason_text, starts_on, ends_on)
         VALUES ($1, $2, $2, $3, $4, $5, $6, $7)`,
        [id, spaceId, targetUserUuid, reasonType, reasonText, startsOn, endsOn]
      );

      const autoUpdatedEvents = await syncSingleAbsenceToUpcomingEvents(ctx.db, spaceId, absence);
      await safeEmitMetric(ctx, 'attendance.absence_created');

      return { status: 201, body: { absence, autoUpdatedEvents } };
    }

    const absDeleteMatch = /^\/absences\/([^/]+)$/.exec(path);
    if (method === 'DELETE' && absDeleteMatch) {
      const absId = decodeURIComponent(absDeleteMatch[1]);
      const existingRes = await ctx.db.query<Record<string, unknown>>(
        `SELECT * FROM mod_attendance_absences WHERE id = $1 AND (space_id = $2 OR team_id = $2)`,
        [absId, spaceId]
      );
      if (existingRes.rows.length === 0) {
        return { status: 404, body: { fehler: 'Abwesenheit nicht gefunden.' } };
      }
      const existing = mapAbsenceRow(existingRes.rows[0]);
      if (existing.userUuid !== userUuid && !isStaffRole(role)) {
        return { status: 403, body: { fehler: 'Keine Berechtigung zum Löschen dieser Abwesenheit.' } };
      }

      await ctx.db.query(`DELETE FROM mod_attendance_absences WHERE id = $1`, [absId]);
      await ctx.db.query(
        `DELETE FROM mod_attendance_responses
         WHERE absence_id = $1 AND source = 'LONG_TERM_ABSENCE' AND manual_override = FALSE`,
        [absId]
      );
      return { status: 200, body: { ok: true } };
    }

    // 9. Gruppen & Saisons
    if (method === 'GET' && path === '/groups') {
      const groups = await getGroups(ctx.db, spaceId);
      return { status: 200, body: { groups } };
    }

    if (method === 'POST' && path === '/groups') {
      if (!isStaffRole(role)) {
        return { status: 403, body: { fehler: 'Nur Staff oder Space Admins dürfen Gruppen verwalten.' } };
      }
      const label = String(body.label ?? '').trim().slice(0, 64);
      const slug = sanitizeSlug(typeof body.slug === 'string' && body.slug.trim() ? body.slug : label);
      if (!label || !slug) {
        return { status: 400, body: { fehler: 'Gruppenname ist erforderlich.' } };
      }
      await ctx.db.query(
        `INSERT INTO mod_attendance_groups (team_id, space_id, slug, label)
         VALUES ($1, $1, $2, $3)
         ON CONFLICT (team_id, slug) DO UPDATE SET label = EXCLUDED.label, space_id = EXCLUDED.space_id`,
        [spaceId, slug, label]
      );
      return {
        status: 201,
        body: {
          group: { spaceId, slug, label, createdAt: new Date().toISOString() } satisfies AttendanceGroup,
        },
      };
    }

    const groupDeleteMatch = /^\/groups\/([^/]+)$/.exec(path);
    if (method === 'DELETE' && groupDeleteMatch) {
      if (!isStaffRole(role)) {
        return { status: 403, body: { fehler: 'Nur Staff oder Space Admins dürfen Gruppen löschen.' } };
      }
      const slug = decodeURIComponent(groupDeleteMatch[1]);
      await ctx.db.query(
        `DELETE FROM mod_attendance_groups WHERE (space_id = $1 OR team_id = $1) AND slug = $2`,
        [spaceId, slug]
      );
      return { status: 200, body: { ok: true } };
    }

    if (method === 'GET' && path === '/seasons') {
      const info = await ensureSpaceSeasons(ctx.db, spaceId, isReadOnly);
      return { status: 200, body: info };
    }

    if (method === 'POST' && path === '/seasons') {
      if (role !== 'SPACE_ADMIN') {
        return { status: 403, body: { fehler: 'Nur Space Admins dürfen Saisons anlegen.' } };
      }
      const rawLabel = String(body.label ?? body.seasonKey ?? '').trim().slice(0, 48);
      const seasonKey = sanitizeSlug(
        typeof body.seasonKey === 'string' && body.seasonKey.trim() ? body.seasonKey : rawLabel
      );
      if (!rawLabel || !seasonKey) {
        return { status: 400, body: { fehler: 'Saisonname ist erforderlich.' } };
      }
      const setActive = Boolean(body.setActive);
      if (setActive) {
        await ctx.db.query(
          `UPDATE mod_attendance_seasons SET is_active = FALSE WHERE space_id = $1 OR team_id = $1`,
          [spaceId]
        );
      }
      await ctx.db.query(
        `INSERT INTO mod_attendance_seasons (team_id, space_id, season_key, label, is_active)
         VALUES ($1, $1, $2, $3, $4)
         ON CONFLICT (team_id, season_key) DO UPDATE SET
           space_id = EXCLUDED.space_id,
           label = EXCLUDED.label,
           is_active = CASE WHEN EXCLUDED.is_active THEN TRUE ELSE mod_attendance_seasons.is_active END`,
        [spaceId, seasonKey, rawLabel, setActive]
      );
      const info = await ensureSpaceSeasons(ctx.db, spaceId, isReadOnly);
      return { status: 201, body: info };
    }

    const seasonActivateMatch = /^\/seasons\/([^/]+)\/activate$/.exec(path);
    if (method === 'PUT' && seasonActivateMatch) {
      if (role !== 'SPACE_ADMIN') {
        return { status: 403, body: { fehler: 'Nur Space Admins dürfen die aktive Saison wechseln.' } };
      }
      const seasonKey = decodeURIComponent(seasonActivateMatch[1]);
      const exists = await ctx.db.query<Record<string, unknown>>(
        `SELECT season_key FROM mod_attendance_seasons WHERE (space_id = $1 OR team_id = $1) AND season_key = $2`,
        [spaceId, seasonKey]
      );
      if (exists.rows.length === 0) {
        return { status: 404, body: { fehler: 'Saison nicht gefunden.' } };
      }
      await ctx.db.query(
        `UPDATE mod_attendance_seasons SET is_active = FALSE WHERE space_id = $1 OR team_id = $1`,
        [spaceId]
      );
      await ctx.db.query(
        `UPDATE mod_attendance_seasons SET is_active = TRUE WHERE (space_id = $1 OR team_id = $1) AND season_key = $2`,
        [spaceId, seasonKey]
      );
      const info = await ensureSpaceSeasons(ctx.db, spaceId, isReadOnly);
      return { status: 200, body: info };
    }

    // 10. Statistiken & CSV-Export
    if (method === 'GET' && (path === '/stats' || path === '/stats/export')) {
      const seasonsInfo = await ensureSpaceSeasons(ctx.db, spaceId, isReadOnly);
      const season =
        typeof req.query.season === 'string' && req.query.season.trim()
          ? req.query.season.trim()
          : seasonsInfo.activeSeason;
      const fromIso = typeof req.query.from === 'string' && req.query.from ? req.query.from : null;
      const toIso = typeof req.query.to === 'string' && req.query.to ? req.query.to : null;

      const [eventsRes, responsesRes, checkinsRes, roster] = await Promise.all([
        ctx.db.query<Record<string, unknown>>(
          `SELECT * FROM mod_attendance_event_links
           WHERE space_id = $1 AND ($2 = 'ALL' OR season = $2)
           ORDER BY starts_at ASC`,
          [spaceId, season]
        ),
        ctx.db.query<Record<string, unknown>>(
          `SELECT * FROM mod_attendance_responses WHERE space_id = $1 OR team_id = $1`,
          [spaceId]
        ),
        ctx.db.query<Record<string, unknown>>(
          `SELECT * FROM mod_attendance_checkins WHERE space_id = $1 OR team_id = $1`,
          [spaceId]
        ),
        getRoster(ctx.db, spaceId),
      ]);

      const report = calculateStatsReport({
        events: eventsRes.rows.map(mapEventLinkRow),
        responses: responsesRes.rows.map(mapResponseRow),
        checkins: checkinsRes.rows.map(mapCheckInRow),
        roster,
        fromIso,
        toIso,
      });

      if (!isStaffRole(role)) {
        const settings = await getSpaceSettings(ctx.db, spaceId);
        if (settings.responseVisibility === 'STAFF_ONLY') {
          report.players = report.players.filter((p) => p.userUuid === userUuid);
        }
      }

      if (path === '/stats/export') {
        if (!isStaffRole(role)) {
          return { status: 403, body: { fehler: 'Nur Staff oder Space Admins dürfen CSV exportieren.' } };
        }
        return {
          status: 200,
          body: {
            filename: `attendance-stats-${season}.csv`,
            csv: buildStatsCsv(report.players),
          },
        };
      }

      return { status: 200, body: report };
    }

    // 11. Space-Einstellungen speichern (SPACE_ADMIN)
    if (method === 'PUT' && path === '/settings') {
      if (role !== 'SPACE_ADMIN') {
        return {
          status: 403,
          body: { fehler: 'Nur Space Admins dürfen die Space-Einstellungen ändern.' },
        };
      }
      const nonInvitedVisibility: NonInvitedVisibility =
        body.nonInvitedVisibility === 'HIDDEN' ? 'HIDDEN' : 'TRANSPARENT';
      const responseVisibility: ResponseVisibility =
        body.responseVisibility === 'STAFF_ONLY' ? 'STAFF_ONLY' : 'SPACE';
      const defaultCutoffMinutes =
        typeof body.defaultCutoffMinutes === 'number' &&
        Number.isFinite(body.defaultCutoffMinutes) &&
        body.defaultCutoffMinutes >= 0
          ? Math.floor(body.defaultCutoffMinutes)
          : 240;
      const liveCheckinEnabled = Boolean(body.liveCheckinEnabled);
      const reminderHoursBefore =
        typeof body.reminderHoursBefore === 'number' &&
        Number.isFinite(body.reminderHoursBefore) &&
        body.reminderHoursBefore >= 1
          ? Math.floor(body.reminderHoursBefore)
          : 24;

      await ctx.db.query(
        `INSERT INTO mod_attendance_team_settings (
           team_id, space_id, non_invited_visibility, response_visibility,
           default_cutoff_minutes, live_checkin_enabled, reminder_hours_before, updated_at
         ) VALUES ($1, $1, $2, $3, $4, $5, $6, NOW())
         ON CONFLICT (team_id) DO UPDATE SET
           space_id = EXCLUDED.space_id,
           non_invited_visibility = EXCLUDED.non_invited_visibility,
           response_visibility = EXCLUDED.response_visibility,
           default_cutoff_minutes = EXCLUDED.default_cutoff_minutes,
           live_checkin_enabled = EXCLUDED.live_checkin_enabled,
           reminder_hours_before = EXCLUDED.reminder_hours_before,
           updated_at = NOW()`,
        [
          spaceId,
          nonInvitedVisibility,
          responseVisibility,
          defaultCutoffMinutes,
          liveCheckinEnabled,
          reminderHoursBefore,
        ]
      );

      return {
        status: 200,
        body: {
          settings: {
            spaceId,
            nonInvitedVisibility,
            responseVisibility,
            defaultCutoffMinutes,
            liveCheckinEnabled,
            reminderHoursBefore,
            updatedAt: new Date().toISOString(),
          } satisfies SpaceAttendanceSettings,
        },
      };
    }

    // 12. Fällige Erinnerungen anstoßen
    if (method === 'POST' && path === '/reminders/dispatch') {
      if (!isStaffRole(role)) {
        return {
          status: 403,
          body: { fehler: 'Nur Staff oder Space Admins dürfen Erinnerungen auslösen.' },
        };
      }
      const result = await dispatchDueReminders(ctx, new Date(), spaceId);
      return { status: 200, body: result };
    }

    return { status: 404, body: { fehler: `Route nicht gefunden: ${method} ${path}` } };
  },
};

export default backendPlugin;
