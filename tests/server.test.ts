import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  EntityHookKontext,
  MemberSpaceSummary,
  NotificationPayload,
  PluginBackendKontext,
  PluginDbScope,
  PluginSearchContext,
  SpaceLockInfo,
  SpaceRolle,
  SpaceStatus,
} from '@sidelineos/plugin-sdk';
import backendPlugin, { dispatchDueReminders } from '../src/server.ts';

function createMockDb(): PluginDbScope {
  const tables = {
    settings: new Map<string, Record<string, unknown>>(),
    userSettings: new Map<string, Record<string, unknown>>(),
    roster: new Map<string, Record<string, unknown>>(),
    groups: new Map<string, Record<string, unknown>>(),
    seasons: new Map<string, Record<string, unknown>>(),
    eventLinks: new Map<string, Record<string, unknown>>(),
    responses: new Map<string, Record<string, unknown>>(),
    checkins: new Map<string, Record<string, unknown>>(),
    absences: new Map<string, Record<string, unknown>>(),
    reminderLog: new Map<string, Record<string, unknown>>(),
  };

  return {
    schemaName: 'plugin_attendance',
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
      const s = sql.replace(/\s+/g, ' ').trim();

      // Roster Cache
      if (s.startsWith('INSERT INTO mod_attendance_roster_cache')) {
        const key = `${params[0]}::${params[1]}`;
        const isCallerUpsert = params.length === 8;
        tables.roster.set(key, {
          team_id: params[0],
          space_id: params[0],
          user_uuid: params[1],
          voller_name: params[2],
          benutzername: params[3],
          rolle: params[4],
          units_json: JSON.parse(String(params[5])),
          position: params[6],
          trikot_nummer: params[7],
          status: isCallerUpsert ? 'ACTIVE' : params[8],
        });
        return { rows: [] as T[], rowCount: 1 };
      }
      if (s.startsWith('SELECT * FROM mod_attendance_roster_cache')) {
        const rows = Array.from(tables.roster.values()).filter(
          (r) => r.space_id === params[0] || r.team_id === params[0]
        );
        return { rows: rows as T[], rowCount: rows.length };
      }

      // Groups
      if (s.startsWith('SELECT * FROM mod_attendance_groups')) {
        const rows = Array.from(tables.groups.values()).filter(
          (r) => r.space_id === params[0] || r.team_id === params[0]
        );
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('INSERT INTO mod_attendance_groups')) {
        const key = `${params[0]}::${params[1]}`;
        tables.groups.set(key, {
          team_id: params[0],
          space_id: params[0],
          slug: params[1],
          label: params[2],
          created_at: new Date().toISOString(),
        });
        return { rows: [] as T[], rowCount: 1 };
      }
      if (s.startsWith('DELETE FROM mod_attendance_groups')) {
        const deleted = tables.groups.delete(`${params[0]}::${params[1]}`);
        return { rows: [] as T[], rowCount: deleted ? 1 : 0 };
      }

      // Seasons
      if (s.startsWith('SELECT * FROM mod_attendance_seasons')) {
        const rows = Array.from(tables.seasons.values()).filter(
          (r) => r.space_id === params[0] || r.team_id === params[0]
        );
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('SELECT season_key FROM mod_attendance_seasons')) {
        const row = tables.seasons.get(`${params[0]}::${params[1]}`);
        return { rows: (row ? [row] : []) as T[], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith('UPDATE mod_attendance_seasons SET is_active = FALSE')) {
        for (const row of tables.seasons.values()) {
          if (row.space_id === params[0] || row.team_id === params[0]) row.is_active = false;
        }
        return { rows: [] as T[], rowCount: 1 };
      }
      if (s.startsWith('UPDATE mod_attendance_seasons SET is_active = TRUE')) {
        const row = tables.seasons.get(`${params[0]}::${params[1]}`);
        if (row) row.is_active = true;
        return { rows: [] as T[], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO mod_attendance_seasons')) {
        const key = `${params[0]}::${params[1]}`;
        const existing = tables.seasons.get(key);
        const isActive = params.length >= 4 ? Boolean(params[3]) : true;
        tables.seasons.set(key, {
          team_id: params[0],
          space_id: params[0],
          season_key: params[1],
          label: params[2],
          is_active: existing ? isActive || Boolean(existing.is_active) : isActive,
          created_at: new Date().toISOString(),
        });
        return { rows: [] as T[], rowCount: 1 };
      }

      // Space Settings
      if (s.startsWith('SELECT * FROM mod_attendance_team_settings WHERE space_id = ANY($1)')) {
        const ids = params[0] as string[];
        const rows = Array.from(tables.settings.values()).filter((r) =>
          ids.includes(String(r.space_id))
        );
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('SELECT * FROM mod_attendance_team_settings')) {
        const row = tables.settings.get(String(params[0]));
        return { rows: (row ? [row] : []) as T[], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO mod_attendance_team_settings')) {
        tables.settings.set(String(params[0]), {
          team_id: params[0],
          space_id: params[0],
          non_invited_visibility: params[1],
          response_visibility: params[2],
          default_cutoff_minutes: params[3],
          live_checkin_enabled: params[4],
          reminder_hours_before: params[5],
          updated_at: new Date(),
        });
        return { rows: [] as T[], rowCount: 1 };
      }

      // User Settings
      if (s.startsWith('SELECT * FROM mod_attendance_user_settings') && params.length === 2) {
        const row = tables.userSettings.get(`${params[0]}::${params[1]}`);
        return { rows: (row ? [row] : []) as T[], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith('SELECT * FROM mod_attendance_user_settings')) {
        const rows = Array.from(tables.userSettings.values()).filter(
          (r) => r.space_id === params[0] || r.team_id === params[0]
        );
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('INSERT INTO mod_attendance_user_settings')) {
        tables.userSettings.set(`${params[0]}::${params[1]}`, {
          team_id: params[0],
          space_id: params[0],
          user_uuid: params[1],
          notify_on_invite: params[2],
          notify_before_cutoff: params[3],
        });
        return { rows: [] as T[], rowCount: 1 };
      }

      // Event Links (mod_attendance_event_links)
      if (s.startsWith('INSERT INTO mod_attendance_event_links')) {
        tables.eventLinks.set(String(params[0]), {
          event_id: params[0],
          entity_uri: params[1],
          space_id: params[2],
          season: params[3],
          title: params[4],
          description: params[5],
          category: params[6],
          location: params[7],
          starts_at: params[8],
          ends_at: params[9],
          event_status: params[10],
          cutoff_minutes_override: null,
          target_all: true,
          target_groups_json: [],
          target_positions_json: [],
          target_roles_json: [],
          target_user_uuids_json: [],
          invited_user_uuids_json: JSON.parse(String(params[11])),
          synced_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
        return { rows: [] as T[], rowCount: 1 };
      }
      if (s.startsWith('UPDATE mod_attendance_event_links SET title = $1')) {
        const row = tables.eventLinks.get(String(params[8]));
        if (row && row.space_id === params[9]) {
          row.title = params[0];
          row.description = params[1];
          row.category = params[2];
          row.location = params[3];
          row.starts_at = params[4];
          row.ends_at = params[5];
          row.event_status = params[6];
          row.invited_user_uuids_json = JSON.parse(String(params[7]));
        }
        return { rows: [] as T[], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith('UPDATE mod_attendance_event_links SET cutoff_minutes_override = $1')) {
        const row = tables.eventLinks.get(String(params[7]));
        if (row && row.space_id === params[8]) {
          row.cutoff_minutes_override = params[0];
          row.target_all = params[1];
          row.target_groups_json = JSON.parse(String(params[2]));
          row.target_positions_json = JSON.parse(String(params[3]));
          row.target_roles_json = JSON.parse(String(params[4]));
          row.target_user_uuids_json = JSON.parse(String(params[5]));
          row.invited_user_uuids_json = JSON.parse(String(params[6]));
        }
        return { rows: [] as T[], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith('UPDATE mod_attendance_event_links SET invited_user_uuids_json = $1')) {
        const row = tables.eventLinks.get(String(params[1]));
        if (row) row.invited_user_uuids_json = JSON.parse(String(params[0]));
        return { rows: [] as T[], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith('SELECT event_id, entity_uri, space_id, title, location, category, starts_at FROM mod_attendance_event_links')) {
        const allowedSpaces = params[0] as string[];
        const pattern = String(params[1]).replace(/%/g, '').toLowerCase();
        const rows = Array.from(tables.eventLinks.values()).filter(
          (r) =>
            allowedSpaces.includes(String(r.space_id)) &&
            (String(r.title ?? '').toLowerCase().includes(pattern) ||
              String(r.location ?? '').toLowerCase().includes(pattern) ||
              String(r.category ?? '').toLowerCase().includes(pattern))
        );
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (
        s.startsWith('SELECT * FROM mod_attendance_event_links WHERE event_id = $1 AND space_id = $2') ||
        s.startsWith('SELECT entity_uri FROM mod_attendance_event_links WHERE event_id = $1 AND space_id = $2')
      ) {
        const row = tables.eventLinks.get(String(params[0]));
        const matched = row && row.space_id === params[1] ? [row] : [];
        return { rows: matched as T[], rowCount: matched.length };
      }
      if (s.startsWith('SELECT event_id, space_id, title, starts_at, ends_at, event_status, target_all, invited_user_uuids_json, updated_at FROM mod_attendance_event_links')) {
        const allowedSpaces = params[0] as string[];
        const cutoffMs = Date.parse(String(params[1]));
        const rows = Array.from(tables.eventLinks.values())
          .filter(
            (r) =>
              allowedSpaces.includes(String(r.space_id)) &&
              Date.parse(String(r.ends_at)) >= cutoffMs &&
              String(r.event_status) !== 'CANCELLED'
          )
          .sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)));
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('SELECT event_id, space_id, title, location, starts_at, ends_at, event_status, invited_user_uuids_json, updated_at FROM mod_attendance_event_links')) {
        const cutoffMs = Date.parse(String(params[1]));
        const rows = Array.from(tables.eventLinks.values())
          .filter(
            (r) =>
              r.space_id === params[0] &&
              Date.parse(String(r.ends_at)) >= cutoffMs &&
              String(r.event_status) !== 'CANCELLED'
          )
          .sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)))
          .slice(0, 1);
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('SELECT event_id, space_id, status FROM mod_attendance_responses WHERE space_id = ANY($1)')) {
        const allowedSpaces = params[0] as string[];
        const rows = Array.from(tables.responses.values()).filter(
          (r) =>
            allowedSpaces.includes(String(r.space_id ?? r.team_id)) &&
            r.user_uuid === params[1]
        );
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('SELECT user_uuid, status FROM mod_attendance_responses WHERE space_id = $1 AND event_id = $2')) {
        const rows = Array.from(tables.responses.values()).filter(
          (r) => (r.space_id === params[0] || r.team_id === params[0]) && r.event_id === params[1]
        );
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('SELECT * FROM mod_attendance_event_links WHERE space_id = $1 AND event_id = ANY($2)')) {
        const ids = params[1] as string[];
        const rows = Array.from(tables.eventLinks.values()).filter(
          (r) => r.space_id === params[0] && ids.includes(String(r.event_id))
        );
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('SELECT * FROM mod_attendance_event_links WHERE space_id = ANY($1)')) {
        const spaceIds = params[0] as string[];
        const minIso = String(params[1]);
        const rows = Array.from(tables.eventLinks.values()).filter(
          (r) => spaceIds.includes(String(r.space_id)) && String(r.ends_at) >= minIso
        );
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('SELECT * FROM mod_attendance_event_links WHERE space_id = $1 AND starts_at')) {
        const rows = Array.from(tables.eventLinks.values()).filter(
          (r) => r.space_id === params[0] && String(r.starts_at) >= String(params[1])
        );
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('SELECT * FROM mod_attendance_event_links WHERE space_id = $1')) {
        const rows = Array.from(tables.eventLinks.values()).filter(
          (r) => r.space_id === params[0] && (!params[1] || params[1] === 'ALL' || r.season === params[1])
        );
        return { rows: rows as T[], rowCount: rows.length };
      }

      // Responses
      if (s.startsWith('SELECT manual_override FROM mod_attendance_responses')) {
        const row = tables.responses.get(`${params[0]}::${params[1]}`);
        return { rows: (row ? [row] : []) as T[], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO mod_attendance_responses')) {
        const key = `${params[0]}::${params[3]}`;
        const existing = tables.responses.get(key);
        if (s.includes('DO NOTHING') && existing) {
          return { rows: [] as T[], rowCount: 0 };
        }
        if (s.includes('manual_override = FALSE') && existing?.manual_override) {
          return { rows: [] as T[], rowCount: 0 };
        }
        const isManual = s.includes("'MANUAL'");
        tables.responses.set(key, {
          event_id: params[0],
          entity_uri: params[1],
          team_id: params[2],
          space_id: params[2],
          user_uuid: params[3],
          status: isManual ? params[4] : 'ABSENT',
          comment: isManual ? params[5] : params[4],
          source: isManual ? 'MANUAL' : 'LONG_TERM_ABSENCE',
          absence_id: isManual ? null : params[5],
          manual_override: isManual,
          updated_by: isManual ? params[6] : params[3],
          updated_at: new Date().toISOString(),
        });
        return { rows: [] as T[], rowCount: 1 };
      }
      if (s.startsWith('SELECT * FROM mod_attendance_responses WHERE (space_id = $1 OR team_id = $1) AND event_id = ANY($2)')) {
        const ids = params[1] as string[];
        const rows = Array.from(tables.responses.values()).filter(
          (r) => r.space_id === params[0] && ids.includes(String(r.event_id))
        );
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('SELECT * FROM mod_attendance_responses WHERE space_id = ANY($1)')) {
        const ids = params[0] as string[];
        const rows = Array.from(tables.responses.values()).filter((r) =>
          ids.includes(String(r.space_id))
        );
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('SELECT * FROM mod_attendance_responses WHERE event_id = $1')) {
        const rows = Array.from(tables.responses.values()).filter(
          (r) => r.event_id === params[0] && r.space_id === params[1]
        );
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('SELECT * FROM mod_attendance_responses WHERE space_id = $1')) {
        const rows = Array.from(tables.responses.values()).filter((r) => r.space_id === params[0]);
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('DELETE FROM mod_attendance_responses WHERE absence_id = $1')) {
        for (const [k, r] of tables.responses.entries()) {
          if (r.absence_id === params[0] && !r.manual_override) tables.responses.delete(k);
        }
        return { rows: [] as T[], rowCount: 1 };
      }

      // Checkins
      if (s.startsWith('INSERT INTO mod_attendance_checkins')) {
        tables.checkins.set(`${params[0]}::${params[3]}`, {
          event_id: params[0],
          entity_uri: params[1],
          team_id: params[2],
          space_id: params[2],
          user_uuid: params[3],
          actual_status: params[4],
          note: params[5],
          checked_by: params[6],
          checked_at: new Date().toISOString(),
        });
        return { rows: [] as T[], rowCount: 1 };
      }
      if (s.startsWith('SELECT * FROM mod_attendance_checkins')) {
        const rows = Array.from(tables.checkins.values()).filter(
          (r) => r.space_id === params[0] || r.event_id === params[0]
        );
        return { rows: rows as T[], rowCount: rows.length };
      }

      // Absences
      if (s.startsWith('INSERT INTO mod_attendance_absences')) {
        tables.absences.set(String(params[0]), {
          id: params[0],
          team_id: params[1],
          space_id: params[1],
          user_uuid: params[2],
          reason_type: params[3],
          reason_text: params[4],
          starts_on: params[5],
          ends_on: params[6],
          created_at: new Date().toISOString(),
        });
        return { rows: [] as T[], rowCount: 1 };
      }
      if (s.startsWith('SELECT id, space_id, reason_type, reason_text, starts_on, ends_on FROM mod_attendance_absences')) {
        const allowedSpaces = params[0] as string[];
        const pattern = String(params[2]).replace(/%/g, '').toLowerCase();
        const rows = Array.from(tables.absences.values()).filter(
          (r) =>
            allowedSpaces.includes(String(r.space_id)) &&
            r.user_uuid === params[1] &&
            (String(r.reason_text ?? '').toLowerCase().includes(pattern) ||
              String(r.reason_type ?? '').toLowerCase().includes(pattern))
        );
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('SELECT * FROM mod_attendance_absences WHERE (space_id = ANY($1)')) {
        const ids = params[0] as string[];
        const rows = Array.from(tables.absences.values()).filter(
          (r) => ids.includes(String(r.space_id)) && r.user_uuid === params[1]
        );
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('SELECT * FROM mod_attendance_absences WHERE id = $1')) {
        const row = tables.absences.get(String(params[0]));
        const matched = row && row.space_id === params[1] ? [row] : [];
        return { rows: matched as T[], rowCount: matched.length };
      }
      if (s.startsWith('SELECT * FROM mod_attendance_absences') && params.length === 2) {
        const rows = Array.from(tables.absences.values()).filter(
          (r) => r.space_id === params[0] && r.user_uuid === params[1]
        );
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('SELECT * FROM mod_attendance_absences')) {
        const rows = Array.from(tables.absences.values()).filter((r) => r.space_id === params[0]);
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('DELETE FROM mod_attendance_absences WHERE id = $1')) {
        tables.absences.delete(String(params[0]));
        return { rows: [] as T[], rowCount: 1 };
      }

      // Reminder Log
      if (s.startsWith('SELECT l.* FROM mod_attendance_reminder_log')) {
        const rows = Array.from(tables.reminderLog.values());
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (s.startsWith('INSERT INTO mod_attendance_reminder_log')) {
        tables.reminderLog.set(`${params[0]}::${params[1]}::${params[2]}`, {
          event_id: params[0],
          user_uuid: params[1],
          reminder_kind: params[2],
          sent_at: new Date().toISOString(),
        });
        return { rows: [] as T[], rowCount: 1 };
      }

      return { rows: [] as T[], rowCount: 0 };
    },
  };
}

function createCtx(
  db: PluginDbScope,
  role: SpaceRolle | null,
  userUuid: string,
  notificationsSent: NotificationPayload[],
  metricsEmitted: Array<{ key: string; amount: number }>,
  options: {
    spaceId?: string;
    spaceStatus?: SpaceStatus;
    isReadOnly?: boolean;
    omitSpace?: boolean;
    userTags?: string[];
    lockInfo?: SpaceLockInfo | null;
    memberSpaces?: MemberSpaceSummary[];
  } = {}
): PluginBackendKontext {
  const spaceId = options.spaceId ?? 'space-1';
  const spaceStatus = options.spaceStatus ?? 'ACTIVE';
  const isReadOnly =
    options.isReadOnly ?? (spaceStatus === 'ARCHIVED' || spaceStatus === 'LOCKED' || role === 'GUEST');
  return {
    pluginId: 'attendance',
    manifest: backendPlugin.manifest,
    db,
    user: {
      uuid: userUuid,
      benutzername: userUuid,
      vollerName: userUuid,
      email: `${userUuid}@example.com`,
      istSysadmin: false,
      preferredLocale: 'de',
      metadata: {},
      erstelltAm: '2026-01-01T00:00:00.000Z',
    },
    locale: 'de',
    activeScope: options.omitSpace ? { type: 'user' } : { type: 'space', spaceId },
    space: options.omitSpace
      ? null
      : {
          id: spaceId,
          parentSpaceId: null,
          rootSpaceId: spaceId,
          depth: 0,
          slug: 'seniors',
          name: 'Munich Eagles Seniors',
          kind: 'team',
          description: '',
          accentColor: '#38bdf8',
          visibility: 'org',
          joinPolicy: 'invite_only',
          memberListVisibility: 'members',
          status: spaceStatus,
          lockOwnerNode: options.lockInfo?.ownerNode ?? null,
          lockExpiresAt: options.lockInfo?.expiresAt ?? null,
          inheritParentAdmins: true,
          storageMode: 'own',
          storageNodeId: 'node-1',
          storageQuotaBytes: null,
          storageUsedBytes: 0,
          storageSoftLimitPercent: 80,
          metadata: {},
          createdAt: '2026-01-01T00:00:00.000Z',
        },
    spaceBreadcrumbs: [],
    effectiveRole: role,
    userTags: options.userTags ?? [],
    memberSpaces: options.memberSpaces ?? [
      {
        spaceId,
        parentSpaceId: null,
        rootSpaceId: spaceId,
        depth: 0,
        slug: 'seniors',
        name: 'Munich Eagles Seniors',
        kind: 'team',
        accentColor: '#38bdf8',
        status: spaceStatus,
        effectiveRole: role ?? 'MEMBER',
        tags: options.userTags ?? [],
      },
    ],
    isReadOnly,
    lockInfo: options.lockInfo ?? null,
    hasPermission: (p) => backendPlugin.manifest.permissions.includes(p),
    hasApprovedCapability: () => false,
    metrics: {
      async increment(key, amount = 1) {
        metricsEmitted.push({ key, amount });
      },
    },
    notifications: {
      async send(payload) {
        notificationsSent.push(payload);
        return {
          notificationIds: ['n1'],
          recipientCount: payload.recipientUserUuids?.length ?? 0,
          channelResults: [],
        };
      },
      async listChannels() {
        return [];
      },
    },
  };
}

test('SDK v3.0 Backend: Calendar-Sync, Entity-Ensure, Regeln, RSVP, Batched Badges, Check-In, Metriken & Reminder', async () => {
  const db = createMockDb();
  const sent: NotificationPayload[] = [];
  const metrics: Array<{ key: string; amount: number }> = [];

  const adminCtx = createCtx(db, 'SPACE_ADMIN', 'u-admin', sent, metrics);
  const qbCtx = createCtx(db, 'MEMBER', 'u-qb', sent, metrics, { userTags: ['offense'] });
  const lbCtx = createCtx(db, 'MEMBER', 'u-lb', sent, metrics, { userTags: ['defense'] });

  // 1. Roster synchronisieren
  const syncRoster = await backendPlugin.handleRequest!(
    {
      method: 'POST',
      path: '/roster-sync',
      scope: 'space',
      params: {},
      query: {},
      body: {
        members: [
          {
            userUuid: 'u-admin',
            vollerName: 'Admin',
            benutzername: 'admin',
            rolle: 'SPACE_ADMIN',
            tags: ['offense'],
            position: 'HC',
            trikotNummer: '',
            status: 'ACTIVE',
          },
          {
            userUuid: 'u-qb',
            vollerName: 'QB One',
            benutzername: 'qb1',
            rolle: 'MEMBER',
            tags: ['offense'],
            position: 'QB',
            trikotNummer: '12',
            status: 'ACTIVE',
          },
          {
            userUuid: 'u-lb',
            vollerName: 'LB Fifty',
            benutzername: 'lb50',
            rolle: 'MEMBER',
            tags: ['defense'],
            position: 'OLB',
            trikotNummer: '50',
            status: 'ACTIVE',
          },
        ],
      },
    },
    adminCtx
  );
  assert.equal(syncRoster.status, 200);

  // 2. Space-Settings: HIDDEN für Nicht-Eingeladene, STAFF_ONLY für Antworten, Live-Check-In aktiv
  const settingsRes = await backendPlugin.handleRequest!(
    {
      method: 'PUT',
      path: '/settings',
      scope: 'space',
      params: {},
      query: {},
      body: {
        nonInvitedVisibility: 'HIDDEN',
        responseVisibility: 'STAFF_ONLY',
        defaultCutoffMinutes: 120,
        liveCheckinEnabled: true,
        reminderHoursBefore: 24,
      },
    },
    adminCtx
  );
  assert.equal(settingsRes.status, 200);

  // 3. Entity-Slot Ensure (lazy Link-Anlage aus SidelineOS-calendar entityMeta)
  const startsAt = new Date(Date.now() + 8 * 3_600_000).toISOString();
  const endsAt = new Date(Date.now() + 10 * 3_600_000).toISOString();
  const ensureRes = await backendPlugin.handleRequest!(
    {
      method: 'POST',
      path: '/entities/cal-evt-1/ensure',
      scope: 'space',
      params: {},
      query: {},
      body: {
        eventId: 'cal-evt-1',
        entityUri: 'sideline://calendar/event/cal-evt-1',
        title: 'Defense Positional Meeting',
        category: 'MEETING',
        location: 'Film Room',
        startsAt,
        endsAt,
      },
    },
    adminCtx
  );
  assert.equal(ensureRes.status, 200);

  // 4. Regeln auf Defense-Tag einschränken (nur u-lb eingeladen, u-qb nicht)
  const rulesRes = await backendPlugin.handleRequest!(
    {
      method: 'PATCH',
      path: '/entities/cal-evt-1/rules',
      scope: 'space',
      params: {},
      query: {},
      body: {
        targetAll: false,
        targetGroups: ['defense'],
        cutoffMinutesOverride: 60,
      },
    },
    adminCtx
  );
  assert.equal(rulesRes.status, 200);

  // MEMBER darf Regeln nicht ändern
  const forbiddenRules = await backendPlugin.handleRequest!(
    {
      method: 'PATCH',
      path: '/entities/cal-evt-1/rules',
      scope: 'space',
      params: {},
      query: {},
      body: { targetAll: true },
    },
    qbCtx
  );
  assert.equal(forbiddenRules.status, 403);

  // u-qb sieht HIDDEN-Termin nicht
  const qbDetail = await backendPlugin.handleRequest!(
    { method: 'GET', path: '/entities/cal-evt-1', scope: 'space', params: {}, query: {}, body: {} },
    qbCtx
  );
  assert.equal(qbDetail.status, 403);

  // 5. u-lb antwortet INACTIVE -> Metrik attendance.rsvp_submitted wird gezählt
  const rsvpRes = await backendPlugin.handleRequest!(
    {
      method: 'PUT',
      path: '/entities/cal-evt-1/rsvp',
      scope: 'space',
      params: {},
      query: {},
      body: { status: 'INACTIVE', comment: 'Leichte Zerrung' },
    },
    lbCtx
  );
  assert.equal(rsvpRes.status, 200);
  assert.ok(metrics.some((m) => m.key === 'attendance.rsvp_submitted'));

  // 6. Batched Badge-Summary (`POST /entities/summary`) liefert myStatus und Zähler ohne N+1
  const badgeRes = await backendPlugin.handleRequest!(
    {
      method: 'POST',
      path: '/entities/summary',
      scope: 'space',
      params: {},
      query: {},
      body: { eventIds: ['cal-evt-1', 'unknown-evt'] },
    },
    lbCtx
  );
  assert.equal(badgeRes.status, 200);
  const summaries = (badgeRes.body as { summaries: Array<{ eventId: string; myStatus: string | null; counts: { inactive: number } }> }).summaries;
  assert.equal(summaries.length, 2);
  assert.equal(summaries[0].myStatus, 'INACTIVE');
  assert.equal(summaries[0].counts.inactive, 1);

  // 7. Live-Check-In durch Admin -> Metrik attendance.checkin_recorded
  const ciRes = await backendPlugin.handleRequest!(
    {
      method: 'PUT',
      path: '/entities/cal-evt-1/checkins',
      scope: 'space',
      params: {},
      query: {},
      body: { userUuid: 'u-lb', actualStatus: 'INACTIVE' },
    },
    adminCtx
  );
  assert.equal(ciRes.status, 200);
  assert.ok(metrics.some((m) => m.key === 'attendance.checkin_recorded'));

  // 8. Langzeitabwesenheit -> setzt anstehende Termine automatisch auf ABSENT + Metrik
  const sync2 = await backendPlugin.handleRequest!(
    {
      method: 'POST',
      path: '/events/sync',
      scope: 'space',
      params: {},
      query: {},
      body: {
        events: [
          {
            eventId: 'cal-evt-2',
            title: 'Team Walk-Through',
            category: 'TRAINING',
            startsAt: new Date(Date.now() + 8 * 3_600_000).toISOString(),
            endsAt: new Date(Date.now() + 9 * 3_600_000).toISOString(),
          },
        ],
      },
    },
    adminCtx
  );
  assert.equal(sync2.status, 200);

  const absDay = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
  const absRes = await backendPlugin.handleRequest!(
    {
      method: 'POST',
      path: '/absences',
      scope: 'space',
      params: {},
      query: {},
      body: { reasonType: 'VACATION', reasonText: 'Urlaub', startsOn: absDay, endsOn: absDay },
    },
    qbCtx
  );
  assert.equal(absRes.status, 201);
  assert.equal((absRes.body as { autoUpdatedEvents: number }).autoUpdatedEvents, 1);
  assert.ok(metrics.some((m) => m.key === 'attendance.absence_created'));

  // 9. Reminder-Dispatch benachrichtigt offene eingeladene Nutzer
  const remResult = await dispatchDueReminders(adminCtx);
  assert.equal(remResult.batchesSent, 1);
  assert.ok(remResult.recipientsNotified >= 1);
});

test('SDK v3.0 Read-Only-Schutz: 423 SPACE_LOCKED, 409 SPACE_ARCHIVED und 403 SPACE_GUEST_READ_ONLY', async () => {
  const db = createMockDb();
  const sent: NotificationPayload[] = [];
  const metrics: Array<{ key: string; amount: number }> = [];

  const lockedCtx = createCtx(db, 'SPACE_ADMIN', 'u-admin', sent, metrics, {
    spaceStatus: 'LOCKED',
    lockInfo: { ownerNode: 'edge-laptop-01', expiresAt: '2026-12-31T23:59:59.000Z' },
  });
  const lockedRes = await backendPlugin.handleRequest!(
    { method: 'POST', path: '/groups', scope: 'space', params: {}, query: {}, body: { label: 'Offense' } },
    lockedCtx
  );
  assert.equal(lockedRes.status, 423);
  assert.equal((lockedRes.body as { code: string; lockOwnerNode: string }).code, 'SPACE_LOCKED');
  assert.equal((lockedRes.body as { lockOwnerNode: string }).lockOwnerNode, 'edge-laptop-01');

  // Read-only POST /entities/summary bleibt auch auf LOCKED Space erlaubt
  const lockedBadges = await backendPlugin.handleRequest!(
    { method: 'POST', path: '/entities/summary', scope: 'space', params: {}, query: {}, body: { eventIds: ['e1'] } },
    lockedCtx
  );
  assert.equal(lockedBadges.status, 200);

  const archivedCtx = createCtx(db, 'SPACE_ADMIN', 'u-admin', sent, metrics, {
    spaceStatus: 'ARCHIVED',
  });
  const archivedRes = await backendPlugin.handleRequest!(
    { method: 'POST', path: '/groups', scope: 'space', params: {}, query: {}, body: { label: 'Offense' } },
    archivedCtx
  );
  assert.equal(archivedRes.status, 409);
  assert.equal((archivedRes.body as { code: string }).code, 'SPACE_ARCHIVED');

  const guestCtx = createCtx(db, 'GUEST', 'u-guest', sent, metrics);
  const guestRes = await backendPlugin.handleRequest!(
    { method: 'POST', path: '/absences', scope: 'space', params: {}, query: {}, body: { startsOn: '2026-08-01', endsOn: '2026-08-02' } },
    guestCtx
  );
  assert.equal(guestRes.status, 403);
  assert.equal((guestRes.body as { code: string }).code, 'SPACE_GUEST_READ_ONLY');
});

test('SDK v3.0 User-Scope (/me/overview) & Globale Suche (searchEntities)', async () => {
  const db = createMockDb();
  const sent: NotificationPayload[] = [];
  const metrics: Array<{ key: string; amount: number }> = [];

  const space1Ctx = createCtx(db, 'SPACE_ADMIN', 'u-me', sent, metrics, { spaceId: 'sp-1' });
  await backendPlugin.handleRequest!(
    {
      method: 'POST',
      path: '/events/sync',
      scope: 'space',
      params: {},
      query: {},
      body: {
        events: [
          {
            eventId: 'ev-search-1',
            title: 'Heimspiel vs. Munich Cowboys',
            category: 'GAME',
            location: 'Dantestadion',
            startsAt: new Date(Date.now() + 24 * 3_600_000).toISOString(),
            endsAt: new Date(Date.now() + 26 * 3_600_000).toISOString(),
          },
        ],
      },
    },
    space1Ctx
  );

  // User-Scope Aggregation über /me/overview
  const meCtx = createCtx(db, null, 'u-me', sent, metrics, {
    omitSpace: true,
    memberSpaces: [
      {
        spaceId: 'sp-1',
        parentSpaceId: null,
        rootSpaceId: 'sp-1',
        depth: 0,
        slug: 'seniors',
        name: 'Seniors',
        kind: 'team',
        accentColor: '#38bdf8',
        status: 'ACTIVE',
        effectiveRole: 'MEMBER',
        tags: [],
      },
    ],
  });
  const overviewRes = await backendPlugin.handleRequest!(
    { method: 'GET', path: '/me/overview', scope: 'user', params: {}, query: {}, body: {} },
    meCtx
  );
  assert.equal(overviewRes.status, 200);
  const events = (overviewRes.body as { events: Array<{ id: string; spaceName: string }> }).events;
  assert.equal(events.length, 1);
  assert.equal(events[0].id, 'ev-search-1');
  assert.equal(events[0].spaceName, 'Seniors');

  // Globale Suche `searchEntities` findet den Termin per Titel/Ort
  const searchCtx: PluginSearchContext = {
    pluginId: 'attendance',
    manifest: backendPlugin.manifest,
    db,
    user: meCtx.user,
    activeScope: { type: 'user' },
    space: null,
    memberSpaces: meCtx.memberSpaces,
  };
  const results = await backendPlugin.searchEntities!('Dantestadion', searchCtx);
  assert.equal(results.length, 1);
  assert.equal(results[0].uri, 'sideline://calendar/event/ev-search-1');
  assert.equal(results[0].spaceId, 'sp-1');

  // Metrik-Endpoint für pdfme-Export funktioniert auch im User-Scope
  const pdfMetricRes = await backendPlugin.handleRequest!(
    { method: 'POST', path: '/metrics/pdfme-export', scope: 'user', params: {}, query: {}, body: {} },
    meCtx
  );
  assert.equal(pdfMetricRes.status, 200);
  assert.ok(metrics.some((m) => m.key === 'attendance.pdfme_exported'));
});

test('SDK v3.0 Entity-/Preset-System: listPickableEntities & resolveEntities inkl. Datenschutz-Guards', async () => {
  const db = createMockDb();
  const sent: NotificationPayload[] = [];
  const metrics: Array<{ key: string; amount: number }> = [];

  const adminCtx = createCtx(db, 'SPACE_ADMIN', 'u-admin', sent, metrics, { spaceId: 'sp-1' });
  const playerCtx = createCtx(db, 'MEMBER', 'u-player-1', sent, metrics, { spaceId: 'sp-1' });

  // Roster & anstehenden Termin anlegen + 1 Rückmeldung von u-admin abgeben (u-player-1 bleibt offen)
  await backendPlugin.handleRequest!(
    {
      method: 'POST',
      path: '/roster-sync',
      scope: 'space',
      params: {},
      query: {},
      body: {
        members: [
          { userUuid: 'u-admin', vollerName: 'Coach Admin', benutzername: 'admin', rolle: 'SPACE_ADMIN', status: 'ACTIVE' },
          { userUuid: 'u-player-1', vollerName: 'Player Eins', benutzername: 'p1', rolle: 'MEMBER', status: 'ACTIVE' },
        ],
      },
    },
    adminCtx
  );

  await backendPlugin.handleRequest!(
    {
      method: 'POST',
      path: '/events/sync',
      scope: 'space',
      params: {},
      query: {},
      body: {
        events: [
          {
            eventId: 'ev-next-1',
            title: 'Abschlusstraining',
            category: 'TRAINING',
            location: 'Platz 2',
            startsAt: new Date(Date.now() + 18 * 3_600_000).toISOString(),
            endsAt: new Date(Date.now() + 20 * 3_600_000).toISOString(),
          },
        ],
      },
    },
    adminCtx
  );

  await backendPlugin.handleRequest!(
    {
      method: 'PUT',
      path: '/entities/ev-next-1/rsvp',
      scope: 'space',
      params: {},
      query: {},
      body: { status: 'PRESENT', comment: 'Bin da' },
    },
    adminCtx
  );

  const userEntityCtx: EntityHookKontext = {
    pluginId: 'attendance',
    manifest: backendPlugin.manifest,
    db,
    user: playerCtx.user,
    activeScope: { type: 'user' },
    space: null,
    effectiveRole: null,
    userTags: [],
    memberSpaces: [
      {
        spaceId: 'sp-1',
        parentSpaceId: null,
        rootSpaceId: 'sp-1',
        depth: 0,
        slug: 'seniors',
        name: 'Seniors',
        kind: 'team',
        accentColor: '#38bdf8',
        status: 'ACTIVE',
        effectiveRole: 'MEMBER',
        tags: [],
      },
    ],
  };

  const spaceEntityCtx: EntityHookKontext = {
    pluginId: 'attendance',
    manifest: backendPlugin.manifest,
    db,
    user: playerCtx.user,
    activeScope: { type: 'space', spaceId: 'sp-1' },
    space: playerCtx.space,
    effectiveRole: 'MEMBER',
    userTags: [],
    memberSpaces: userEntityCtx.memberSpaces,
  };

  // 1. listPickableEntities: im User-Scope nur open-rsvps, im Space-Scope beide Presets
  const userPickable = await backendPlugin.listPickableEntities!(
    { query: '', limit: 10 },
    userEntityCtx
  );
  assert.deepEqual(
    userPickable.map((p) => p.id),
    ['open-rsvps']
  );

  const spacePickable = await backendPlugin.listPickableEntities!(
    { query: '', limit: 10 },
    spaceEntityCtx
  );
  assert.deepEqual(
    spacePickable.map((p) => p.id),
    ['open-rsvps', 'next-event-status']
  );

  const filteredNonPreset = await backendPlugin.listPickableEntities!(
    { query: '', entityType: 'event', limit: 10 },
    spaceEntityCtx
  );
  assert.equal(filteredNonPreset.length, 0);

  // 2. resolveEntities: open-rsvps (viewer) liefert offenes Training für u-player-1
  const resolved = await backendPlugin.resolveEntities!(
    {
      requests: [
        {
          uri: 'sideline://attendance/preset/open-rsvps',
          entityType: 'preset',
          id: 'open-rsvps',
          subjectMode: 'viewer',
        },
        {
          uri: 'sideline://attendance/preset/open-rsvps',
          entityType: 'preset',
          id: 'open-rsvps',
          subjectMode: 'member',
          subjectUserUuid: 'u-admin',
        },
        {
          uri: 'sideline://attendance/preset/next-event-status',
          entityType: 'preset',
          id: 'next-event-status',
          subjectMode: 'space',
        },
        {
          uri: 'sideline://attendance/preset/unknown-preset',
          entityType: 'preset',
          id: 'unknown-preset',
        },
      ],
    },
    spaceEntityCtx
  );

  assert.equal(resolved.length, 4);

  // open-rsvps (viewer) -> 1 offen (Abschlusstraining)
  assert.equal(resolved[0].accessible, true);
  assert.equal(resolved[0].badge, '1 offen');
  assert.ok(resolved[0].summaryFields?.some((f) => f.value.includes('Abschlusstraining')));

  // open-rsvps mit fremdem subjectMode/User -> FORBIDDEN (kein Datenschutz-Leak)
  assert.equal(resolved[1].accessible, false);
  assert.equal(resolved[1].unavailableReason, 'FORBIDDEN');

  // next-event-status (space) -> aggregierte Zähler (1 dabei, 1 offen, 2 eingeladen)
  assert.equal(resolved[2].accessible, true);
  assert.equal(resolved[2].title, 'Abschlusstraining');
  assert.equal(resolved[2].badge, '1/2 dabei');
  assert.equal(resolved[2].summaryFields?.find((f) => f.label === 'Anwesend')?.value, '1');
  assert.equal(resolved[2].summaryFields?.find((f) => f.label === 'Offen')?.value, '1');
  assert.equal(resolved[2].summaryFields?.find((f) => f.label === 'Eingeladen')?.value, '2');

  // unbekanntes Preset -> NOT_FOUND
  assert.equal(resolved[3].accessible, false);
  assert.equal(resolved[3].unavailableReason, 'NOT_FOUND');

  // next-event-status im User-Scope (ohne Space) -> FORBIDDEN
  const nextInUserScope = await backendPlugin.resolveEntities!(
    {
      requests: [
        {
          uri: 'sideline://attendance/preset/next-event-status',
          entityType: 'preset',
          id: 'next-event-status',
          subjectMode: 'space',
        },
      ],
    },
    userEntityCtx
  );
  assert.equal(nextInUserScope[0].accessible, false);
  assert.equal(nextInUserScope[0].unavailableReason, 'FORBIDDEN');
});
