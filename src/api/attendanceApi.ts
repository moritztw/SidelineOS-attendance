import type { MemberSpaceSummary, SpaceRolle } from '@sidelineos/plugin-sdk';
import type {
  AbsenceReasonType,
  AttendanceCheckIn,
  AttendanceGroup,
  AttendanceResponse,
  AttendanceSeason,
  AttendanceStatus,
  CalendarEventSnapshot,
  CheckInStatus,
  EntityBadgeSummary,
  EventDetailView,
  EventSummaryView,
  EventTargetCriteria,
  LongTermAbsence,
  NonInvitedVisibility,
  PersonalEventAttendanceItem,
  ResponseVisibility,
  RosterMember,
  SpaceAttendanceSettings,
  StatsReport,
  UserAttendanceSettings,
} from '../types.ts';

const PLUGIN_ID = 'attendance';

export type ApiFetchFn = (subPfad: string, init?: RequestInit) => Promise<Response>;

function buildRequestInit(init: RequestInit = {}): RequestInit {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (init.body !== undefined && !(typeof FormData !== 'undefined' && init.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  if (init.headers) {
    if (init.headers instanceof Headers) {
      init.headers.forEach((value, key) => {
        headers[key] = value;
      });
    } else if (Array.isArray(init.headers)) {
      for (const [key, value] of init.headers) {
        headers[key] = value;
      }
    } else {
      Object.assign(headers, init.headers);
    }
  }
  return { ...init, headers };
}

async function parseApiResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as {
      fehler?: string;
      code?: string;
      lockOwnerNode?: string;
    };
    const message =
      body.fehler ??
      (res.status === 423
        ? `Dieser Space ist vorübergehend gesperrt${body.lockOwnerNode ? ` (${body.lockOwnerNode})` : ''}.`
        : res.status === 409
          ? 'Dieser Space ist archiviert und schreibgeschützt.'
          : res.status === 403
            ? 'Fehlende Berechtigung für diese Aktion.'
            : `HTTP ${res.status}`);
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export async function spacePluginApi<T>(
  spaceId: string,
  pfad: string,
  init: RequestInit = {},
  customApiFetch?: ApiFetchFn
): Promise<T> {
  const cleanPath = pfad.startsWith('/') ? pfad : `/${pfad}`;
  const requestInit = buildRequestInit(init);
  const res = customApiFetch
    ? await customApiFetch(cleanPath, requestInit)
    : await fetch(
        `/api/v3/plugins/${PLUGIN_ID}/spaces/${encodeURIComponent(spaceId)}${cleanPath}`,
        {
          ...requestInit,
          credentials: 'include',
        }
      );
  return parseApiResponse<T>(res);
}

export async function userPluginApi<T>(
  pfad: string,
  init: RequestInit = {},
  customApiFetch?: ApiFetchFn
): Promise<T> {
  const cleanPath = pfad.startsWith('/') ? pfad : `/${pfad}`;
  const requestInit = buildRequestInit(init);
  const res = customApiFetch
    ? await customApiFetch(cleanPath, requestInit)
    : await fetch(`/api/v3/plugins/${PLUGIN_ID}/me${cleanPath}`, {
        ...requestInit,
        credentials: 'include',
      });
  return parseApiResponse<T>(res);
}

export interface BootstrapPayload {
  settings: SpaceAttendanceSettings;
  userSettings: UserAttendanceSettings;
  events: EventSummaryView[];
  absences: LongTermAbsence[];
  roster: RosterMember[];
  groups: AttendanceGroup[];
  seasons: AttendanceSeason[];
  activeSeason: string;
}

export interface PersonalOverviewPayload {
  events: PersonalEventAttendanceItem[];
  absences: LongTermAbsence[];
  spaces: MemberSpaceSummary[];
}

export function fetchBootstrap(
  spaceId: string,
  season?: string,
  apiFetch?: ApiFetchFn
): Promise<BootstrapPayload> {
  const qs = season ? `?season=${encodeURIComponent(season)}` : '';
  return spacePluginApi<BootstrapPayload>(spaceId, `/bootstrap${qs}`, {}, apiFetch);
}

export function fetchPersonalOverview(
  apiFetch?: ApiFetchFn
): Promise<PersonalOverviewPayload> {
  return userPluginApi<PersonalOverviewPayload>('/me/overview', {}, apiFetch);
}

export function syncCalendarSnapshotsInSpace(
  spaceId: string,
  events: CalendarEventSnapshot[],
  apiFetch?: ApiFetchFn
): Promise<{ synced: number; eventIds: string[] }> {
  if (events.length === 0) return Promise.resolve({ synced: 0, eventIds: [] });
  return spacePluginApi(
    spaceId,
    '/events/sync',
    { method: 'POST', body: JSON.stringify({ events }) },
    apiFetch
  );
}

export function syncCalendarSnapshotsInUserScope(
  events: CalendarEventSnapshot[],
  apiFetch?: ApiFetchFn
): Promise<{ synced: number }> {
  if (events.length === 0) return Promise.resolve({ synced: 0 });
  return userPluginApi(
    '/me/sync-events',
    { method: 'POST', body: JSON.stringify({ events }) },
    apiFetch
  );
}

export function ensureEntityDetail(
  spaceId: string,
  snapshot: CalendarEventSnapshot,
  apiFetch?: ApiFetchFn
): Promise<EventDetailView> {
  return spacePluginApi<EventDetailView>(
    spaceId,
    `/entities/${encodeURIComponent(snapshot.eventId)}/ensure`,
    {
      method: 'POST',
      body: JSON.stringify(snapshot),
    },
    apiFetch
  );
}

export function fetchEventDetail(
  spaceId: string,
  eventId: string,
  apiFetch?: ApiFetchFn
): Promise<EventDetailView> {
  return spacePluginApi<EventDetailView>(
    spaceId,
    `/entities/${encodeURIComponent(eventId)}`,
    {},
    apiFetch
  );
}

export function updateEntityRules(
  spaceId: string,
  eventId: string,
  payload: Partial<EventTargetCriteria> & { cutoffMinutesOverride?: number | null },
  apiFetch?: ApiFetchFn
): Promise<EventDetailView> {
  return spacePluginApi<EventDetailView>(
    spaceId,
    `/entities/${encodeURIComponent(eventId)}/rules`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    apiFetch
  );
}

export function submitRsvp(
  spaceId: string,
  eventId: string,
  payload: {
    status: AttendanceStatus;
    comment: string;
    targetUserUuid?: string;
    eventSnapshot?: CalendarEventSnapshot;
  },
  apiFetch?: ApiFetchFn
): Promise<{ ok: boolean; response: AttendanceResponse }> {
  return spacePluginApi(
    spaceId,
    `/entities/${encodeURIComponent(eventId)}/rsvp`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    apiFetch
  );
}

export function saveCheckIn(
  spaceId: string,
  eventId: string,
  payload: { userUuid: string; actualStatus: CheckInStatus; note?: string },
  apiFetch?: ApiFetchFn
): Promise<{ checkin: AttendanceCheckIn }> {
  return spacePluginApi(
    spaceId,
    `/entities/${encodeURIComponent(eventId)}/checkins`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    apiFetch
  );
}

export function createAbsence(
  spaceId: string,
  payload: {
    reasonType: AbsenceReasonType;
    reasonText: string;
    startsOn: string;
    endsOn: string;
    targetUserUuid?: string;
  },
  apiFetch?: ApiFetchFn
): Promise<{ absence: LongTermAbsence; autoUpdatedEvents: number }> {
  return spacePluginApi(
    spaceId,
    '/absences',
    { method: 'POST', body: JSON.stringify(payload) },
    apiFetch
  );
}

export function deleteAbsence(
  spaceId: string,
  absenceId: string,
  apiFetch?: ApiFetchFn
): Promise<{ ok: boolean }> {
  return spacePluginApi(
    spaceId,
    `/absences/${encodeURIComponent(absenceId)}`,
    { method: 'DELETE' },
    apiFetch
  );
}

export function fetchStatsReport(
  spaceId: string,
  params: { season: string; from?: string; to?: string },
  apiFetch?: ApiFetchFn
): Promise<StatsReport> {
  const qs = new URLSearchParams({ season: params.season });
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  return spacePluginApi<StatsReport>(spaceId, `/stats?${qs.toString()}`, {}, apiFetch);
}

export function fetchStatsCsvExport(
  spaceId: string,
  params: { season: string; from?: string; to?: string },
  apiFetch?: ApiFetchFn
): Promise<{ filename: string; csv: string }> {
  const qs = new URLSearchParams({ season: params.season });
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  return spacePluginApi(spaceId, `/stats/export?${qs.toString()}`, {}, apiFetch);
}

export function fetchAttendanceSettings(
  spaceId: string | null,
  apiFetch?: ApiFetchFn
): Promise<{
  settings: SpaceAttendanceSettings;
  userSettings: UserAttendanceSettings;
  groups: AttendanceGroup[];
  seasons: AttendanceSeason[];
  activeSeason: string;
}> {
  const qs = spaceId ? `?spaceId=${encodeURIComponent(spaceId)}` : '';
  return spaceId
    ? spacePluginApi(spaceId, `/settings${qs}`, {}, apiFetch)
    : userPluginApi(`/settings${qs}`, {}, apiFetch);
}

export function updateSpaceSettings(
  spaceId: string,
  payload: {
    nonInvitedVisibility: NonInvitedVisibility;
    responseVisibility: ResponseVisibility;
    defaultCutoffMinutes: number;
    liveCheckinEnabled: boolean;
    reminderHoursBefore: number;
  },
  apiFetch?: ApiFetchFn
): Promise<{ settings: SpaceAttendanceSettings }> {
  return spacePluginApi(
    spaceId,
    '/settings',
    { method: 'PUT', body: JSON.stringify({ ...payload, spaceId }) },
    apiFetch
  );
}

export function updateUserSettings(
  spaceId: string | null,
  payload: { notifyOnInvite: boolean; notifyBeforeCutoff: boolean },
  apiFetch?: ApiFetchFn
): Promise<{ userSettings: UserAttendanceSettings }> {
  const body = JSON.stringify({ ...payload, ...(spaceId ? { spaceId } : {}) });
  return spaceId
    ? spacePluginApi(spaceId, '/settings/user', { method: 'PUT', body }, apiFetch)
    : userPluginApi('/settings/user', { method: 'PUT', body }, apiFetch);
}

export function createGroup(
  spaceId: string,
  payload: { label: string; slug?: string },
  apiFetch?: ApiFetchFn
): Promise<{ group: AttendanceGroup }> {
  return spacePluginApi(
    spaceId,
    '/groups',
    { method: 'POST', body: JSON.stringify({ ...payload, spaceId }) },
    apiFetch
  );
}

export function deleteGroup(
  spaceId: string,
  slug: string,
  apiFetch?: ApiFetchFn
): Promise<{ ok: boolean }> {
  return spacePluginApi(
    spaceId,
    `/groups/${encodeURIComponent(slug)}?spaceId=${encodeURIComponent(spaceId)}`,
    { method: 'DELETE' },
    apiFetch
  );
}

export function createSeason(
  spaceId: string,
  payload: { label: string; seasonKey?: string; setActive?: boolean },
  apiFetch?: ApiFetchFn
): Promise<{ seasons: AttendanceSeason[]; activeSeason: string }> {
  return spacePluginApi(
    spaceId,
    '/seasons',
    { method: 'POST', body: JSON.stringify({ ...payload, spaceId }) },
    apiFetch
  );
}

export function activateSeason(
  spaceId: string,
  seasonKey: string,
  apiFetch?: ApiFetchFn
): Promise<{ seasons: AttendanceSeason[]; activeSeason: string }> {
  return spacePluginApi(
    spaceId,
    `/seasons/${encodeURIComponent(seasonKey)}/activate`,
    { method: 'PUT', body: JSON.stringify({ spaceId }) },
    apiFetch
  );
}

export function triggerDueReminders(
  spaceId: string,
  apiFetch?: ApiFetchFn
): Promise<{ batchesSent: number; recipientsNotified: number }> {
  return spacePluginApi(
    spaceId,
    '/reminders/dispatch',
    { method: 'POST', body: JSON.stringify({ spaceId }) },
    apiFetch
  );
}

export function emitPdfmeExportMetric(
  spaceId: string | null,
  apiFetch?: ApiFetchFn
): Promise<void> {
  const call = spaceId
    ? spacePluginApi(spaceId, '/metrics/pdfme-export', { method: 'POST', body: '{}' }, apiFetch)
    : userPluginApi('/metrics/pdfme-export', { method: 'POST', body: '{}' }, apiFetch);
  return call.then(() => undefined).catch(() => undefined);
}

export function syncRosterWithPlugin(
  spaceId: string,
  members: RosterMember[],
  apiFetch?: ApiFetchFn
): Promise<void> {
  if (members.length === 0) return Promise.resolve();
  return spacePluginApi(
    spaceId,
    '/roster-sync',
    { method: 'POST', body: JSON.stringify({ members }) },
    apiFetch
  ).then(() => undefined);
}

// ---------------------------------------------------------------------------
// Coalesced 25ms Batcher für `calendar.event.card.badges` (verhindert N+1-Requests)
// ---------------------------------------------------------------------------
interface PendingBadgeEntry {
  eventId: string;
  resolve: (summary: EntityBadgeSummary | null) => void;
}

const badgeBatchQueues = new Map<
  string,
  {
    timer: ReturnType<typeof setTimeout> | null;
    entries: PendingBadgeEntry[];
    apiFetch?: ApiFetchFn;
  }
>();

export function fetchEntityBadgeSummaryBatched(
  spaceId: string,
  eventId: string,
  apiFetch?: ApiFetchFn
): Promise<EntityBadgeSummary | null> {
  return new Promise((resolve) => {
    let bucket = badgeBatchQueues.get(spaceId);
    if (!bucket) {
      bucket = { timer: null, entries: [], apiFetch };
      badgeBatchQueues.set(spaceId, bucket);
    }
    bucket.apiFetch = apiFetch ?? bucket.apiFetch;
    bucket.entries.push({ eventId, resolve });

    if (!bucket.timer) {
      bucket.timer = setTimeout(async () => {
        const current = badgeBatchQueues.get(spaceId);
        badgeBatchQueues.delete(spaceId);
        if (!current || current.entries.length === 0) return;

        const uniqueIds = Array.from(new Set(current.entries.map((e) => e.eventId)));
        try {
          const res = await spacePluginApi<{ summaries: EntityBadgeSummary[] }>(
            spaceId,
            '/entities/summary',
            {
              method: 'POST',
              body: JSON.stringify({ eventIds: uniqueIds }),
            },
            current.apiFetch
          );
          const map = new Map(res.summaries.map((s) => [s.eventId, s]));
          for (const entry of current.entries) {
            entry.resolve(map.get(entry.eventId) ?? null);
          }
        } catch {
          for (const entry of current.entries) {
            entry.resolve(null);
          }
        }
      }, 25);
    }
  });
}

export type { SpaceRolle };
