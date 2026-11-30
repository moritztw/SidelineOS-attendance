import type { TeamRolle } from '@sidelineos/plugin-sdk';
import type {
  AbsenceReasonType,
  AttendanceCheckIn,
  AttendanceGroup,
  AttendanceResponse,
  AttendanceSeason,
  AttendanceStatus,
  CheckInStatus,
  CoreAttachmentBridgeAdapter,
  EventAttachment,
  EventCategory,
  EventDetailView,
  EventSummaryView,
  LongTermAbsence,
  NonInvitedVisibility,
  RecurrenceKind,
  ResponseVisibility,
  RosterMember,
  StatsReport,
  TeamAttendanceSettings,
  UserAttendanceSettings,
} from '../types.ts';

const PLUGIN_ID = 'attendance';

export type ApiFetchFn = (subPfad: string, init?: RequestInit) => Promise<Response>;

export async function pluginApi<T>(
  teamId: string,
  pfad: string,
  init: RequestInit = {},
  customApiFetch?: ApiFetchFn
): Promise<T> {
  const cleanPath = pfad.startsWith('/') ? pfad : `/${pfad}`;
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

  const requestInit: RequestInit = {
    ...init,
    headers,
  };

  const res = customApiFetch
    ? await customApiFetch(cleanPath, requestInit)
    : await fetch(
        `/api/v2/plugins/${PLUGIN_ID}/teams/${encodeURIComponent(teamId)}${cleanPath}`,
        {
          ...requestInit,
          credentials: 'include',
        }
      );

  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { fehler?: string; code?: string };
    const message =
      body.fehler ??
      (res.status === 413
        ? 'Speicherlimit des Vereins erreicht.'
        : res.status === 409
          ? 'Dieses Team ist archiviert und schreibgeschützt.'
          : `HTTP ${res.status}`);
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export async function syncRosterWithPlugin(
  teamId: string,
  members: RosterMember[],
  apiFetch?: ApiFetchFn
): Promise<void> {
  if (members.length === 0) return;
  await pluginApi(
    teamId,
    '/roster-sync',
    {
      method: 'POST',
      body: JSON.stringify({ members }),
    },
    apiFetch
  );
}

export interface BootstrapPayload {
  settings: TeamAttendanceSettings;
  userSettings: UserAttendanceSettings;
  events: EventSummaryView[];
  absences: LongTermAbsence[];
  roster: RosterMember[];
  groups: AttendanceGroup[];
  seasons: AttendanceSeason[];
  activeSeason: string;
  storageAvailable: boolean;
}

export function fetchBootstrap(
  teamId: string,
  season?: string,
  apiFetch?: ApiFetchFn
): Promise<BootstrapPayload> {
  const qs = season ? `?season=${encodeURIComponent(season)}` : '';
  return pluginApi<BootstrapPayload>(teamId, `/bootstrap${qs}`, {}, apiFetch);
}

export function fetchEventDetail(
  teamId: string,
  eventId: string,
  apiFetch?: ApiFetchFn
): Promise<EventDetailView> {
  return pluginApi<EventDetailView>(teamId, `/events/${encodeURIComponent(eventId)}`, {}, apiFetch);
}

export interface SaveEventPayload {
  title: string;
  description: string;
  category: EventCategory;
  location: string;
  season: string;
  startsAt: string;
  endsAt: string;
  cutoffMinutesOverride: number | null;
  targetAll: boolean;
  targetGroups: string[];
  targetPositions: string[];
  targetRoles: TeamRolle[];
  targetUserUuids: string[];
  recurrenceKind?: RecurrenceKind;
  untilDate?: string;
  attachments?: Array<{ title: string; url: string }>;
}

export function createEvent(
  teamId: string,
  payload: SaveEventPayload,
  apiFetch?: ApiFetchFn
): Promise<{ eventIds: string[]; seriesId: string | null; count: number }> {
  return pluginApi(
    teamId,
    '/events',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    apiFetch
  );
}

export function updateEvent(
  teamId: string,
  eventId: string,
  payload: Partial<SaveEventPayload>,
  apiFetch?: ApiFetchFn
): Promise<{ ok: boolean }> {
  return pluginApi(
    teamId,
    `/events/${encodeURIComponent(eventId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    apiFetch
  );
}

export function deleteEvent(
  teamId: string,
  eventId: string,
  scope: 'single' | 'series' = 'single',
  apiFetch?: ApiFetchFn
): Promise<{ ok: boolean }> {
  return pluginApi(
    teamId,
    `/events/${encodeURIComponent(eventId)}?scope=${encodeURIComponent(scope)}`,
    { method: 'DELETE' },
    apiFetch
  );
}

export function submitRsvp(
  teamId: string,
  eventId: string,
  payload: { status: AttendanceStatus; comment: string; targetUserUuid?: string },
  apiFetch?: ApiFetchFn
): Promise<{ ok: boolean; response: AttendanceResponse }> {
  return pluginApi(
    teamId,
    `/events/${encodeURIComponent(eventId)}/rsvp`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    apiFetch
  );
}

export function saveCheckIn(
  teamId: string,
  eventId: string,
  payload: { userUuid: string; actualStatus: CheckInStatus; note?: string },
  apiFetch?: ApiFetchFn
): Promise<{ checkin: AttendanceCheckIn }> {
  return pluginApi(
    teamId,
    `/events/${encodeURIComponent(eventId)}/checkins`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    apiFetch
  );
}

export function createAbsence(
  teamId: string,
  payload: {
    reasonType: AbsenceReasonType;
    reasonText: string;
    startsOn: string;
    endsOn: string;
    targetUserUuid?: string;
  },
  apiFetch?: ApiFetchFn
): Promise<{ absence: LongTermAbsence; autoUpdatedEvents: number }> {
  return pluginApi(
    teamId,
    '/absences',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    apiFetch
  );
}

export function deleteAbsence(
  teamId: string,
  absenceId: string,
  apiFetch?: ApiFetchFn
): Promise<{ ok: boolean }> {
  return pluginApi(
    teamId,
    `/absences/${encodeURIComponent(absenceId)}`,
    { method: 'DELETE' },
    apiFetch
  );
}

export function fetchStatsReport(
  teamId: string,
  params: { season: string; from?: string; to?: string },
  apiFetch?: ApiFetchFn
): Promise<StatsReport> {
  const qs = new URLSearchParams({ season: params.season });
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  return pluginApi<StatsReport>(teamId, `/stats?${qs.toString()}`, {}, apiFetch);
}

export function fetchStatsCsvExport(
  teamId: string,
  params: { season: string; from?: string; to?: string },
  apiFetch?: ApiFetchFn
): Promise<{ filename: string; csv: string }> {
  const qs = new URLSearchParams({ season: params.season });
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  return pluginApi(teamId, `/stats/export?${qs.toString()}`, {}, apiFetch);
}

export function fetchAttendanceSettings(
  teamId: string | null,
  apiFetch?: ApiFetchFn
): Promise<{
  settings: TeamAttendanceSettings;
  userSettings: UserAttendanceSettings;
  groups: AttendanceGroup[];
  seasons: AttendanceSeason[];
  activeSeason: string;
}> {
  const qs = teamId ? `?teamId=${encodeURIComponent(teamId)}` : '';
  return pluginApi(teamId ?? '__account__', `/settings${qs}`, {}, apiFetch);
}

export function updateTeamSettings(
  teamId: string,
  payload: {
    nonInvitedVisibility: NonInvitedVisibility;
    responseVisibility: ResponseVisibility;
    defaultCutoffMinutes: number;
    liveCheckinEnabled: boolean;
    reminderHoursBefore: number;
  },
  apiFetch?: ApiFetchFn
): Promise<{ settings: TeamAttendanceSettings }> {
  return pluginApi(
    teamId,
    '/settings',
    {
      method: 'PUT',
      body: JSON.stringify({ ...payload, teamId }),
    },
    apiFetch
  );
}

export function updateUserSettings(
  teamId: string | null,
  payload: { notifyOnInvite: boolean; notifyBeforeCutoff: boolean },
  apiFetch?: ApiFetchFn
): Promise<{ userSettings: UserAttendanceSettings }> {
  return pluginApi(
    teamId ?? '__account__',
    '/settings/user',
    {
      method: 'PUT',
      body: JSON.stringify({ ...payload, ...(teamId ? { teamId } : {}) }),
    },
    apiFetch
  );
}

export function createGroup(
  teamId: string,
  payload: { label: string; slug?: string },
  apiFetch?: ApiFetchFn
): Promise<{ group: AttendanceGroup }> {
  return pluginApi(
    teamId,
    '/groups',
    {
      method: 'POST',
      body: JSON.stringify({ ...payload, teamId }),
    },
    apiFetch
  );
}

export function deleteGroup(
  teamId: string,
  slug: string,
  apiFetch?: ApiFetchFn
): Promise<{ ok: boolean }> {
  return pluginApi(
    teamId,
    `/groups/${encodeURIComponent(slug)}?teamId=${encodeURIComponent(teamId)}`,
    { method: 'DELETE' },
    apiFetch
  );
}

export function createSeason(
  teamId: string,
  payload: { label: string; seasonKey?: string; setActive?: boolean },
  apiFetch?: ApiFetchFn
): Promise<{ seasons: AttendanceSeason[]; activeSeason: string }> {
  return pluginApi(
    teamId,
    '/seasons',
    {
      method: 'POST',
      body: JSON.stringify({ ...payload, teamId }),
    },
    apiFetch
  );
}

export function activateSeason(
  teamId: string,
  seasonKey: string,
  apiFetch?: ApiFetchFn
): Promise<{ seasons: AttendanceSeason[]; activeSeason: string }> {
  return pluginApi(
    teamId,
    `/seasons/${encodeURIComponent(seasonKey)}/activate`,
    {
      method: 'PUT',
      body: JSON.stringify({ teamId }),
    },
    apiFetch
  );
}

export function triggerDueReminders(
  teamId: string,
  apiFetch?: ApiFetchFn
): Promise<{ batchesSent: number; recipientsNotified: number }> {
  return pluginApi(
    teamId,
    '/reminders/dispatch',
    {
      method: 'POST',
      body: JSON.stringify({ teamId }),
    },
    apiFetch
  );
}

/**
 * Erzeugt die Attachment-Adapter-Instanz für ein Team (Web-Links & Core-Storage v2).
 */
export function createEventAttachmentAdapter(
  teamId: string,
  options: { isStorageAvailable?: boolean; apiFetch?: ApiFetchFn } = {}
): CoreAttachmentBridgeAdapter {
  const apiFetch = options.apiFetch;
  return {
    isStorageAvailable: options.isStorageAvailable ?? true,
    async listForEvent(eventId: string): Promise<EventAttachment[]> {
      const detail = await fetchEventDetail(teamId, eventId, apiFetch);
      return detail.attachments;
    },
    async addLink(eventId: string, input: { title: string; url: string }): Promise<EventAttachment> {
      const res = await pluginApi<{ attachment: EventAttachment }>(
        teamId,
        `/events/${encodeURIComponent(eventId)}/attachments`,
        {
          method: 'POST',
          body: JSON.stringify({ kind: 'LINK', title: input.title, url: input.url }),
        },
        apiFetch
      );
      return res.attachment;
    },
    async uploadFile(eventId: string, file: File, title?: string): Promise<EventAttachment> {
      const presign = await pluginApi<{
        uploadUrl: string;
        storageKey: string;
        expiresIn: number;
      }>(
        teamId,
        `/events/${encodeURIComponent(eventId)}/attachments/presign-upload`,
        {
          method: 'POST',
          body: JSON.stringify({
            fileName: file.name,
            contentType: file.type || 'application/octet-stream',
            fileSizeBytes: file.size,
          }),
        },
        apiFetch
      );

      const uploadRes = await fetch(presign.uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
        },
        body: file,
      });
      if (!uploadRes.ok) {
        throw new Error(`Datei-Upload fehlgeschlagen (HTTP ${uploadRes.status}).`);
      }

      const res = await pluginApi<{ attachment: EventAttachment }>(
        teamId,
        `/events/${encodeURIComponent(eventId)}/attachments`,
        {
          method: 'POST',
          body: JSON.stringify({
            kind: 'STORAGE_FILE',
            title: (title ?? file.name).trim() || file.name,
            storageKey: presign.storageKey,
            fileSizeBytes: file.size,
            mimeType: file.type || 'application/octet-stream',
          }),
        },
        apiFetch
      );
      return res.attachment;
    },
    async getDownloadUrl(
      eventId: string,
      attachmentId: string
    ): Promise<{ url: string; expiresIn: number }> {
      return pluginApi<{ url: string; expiresIn: number }>(
        teamId,
        `/events/${encodeURIComponent(eventId)}/attachments/${encodeURIComponent(attachmentId)}/download-url`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        },
        apiFetch
      );
    },
    async remove(eventId: string, attachmentId: string): Promise<void> {
      await pluginApi(
        teamId,
        `/events/${encodeURIComponent(eventId)}/attachments/${encodeURIComponent(attachmentId)}`,
        { method: 'DELETE' },
        apiFetch
      );
    },
  };
}
