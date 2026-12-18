import {
  buildCalendarEventUri,
  normalizeCalendarStatus,
  type CalendarEventSnapshot,
} from '../types.ts';

export interface CalendarFetchResult {
  available: boolean;
  events: CalendarEventSnapshot[];
}

function mapRawCalendarEvent(
  raw: Record<string, unknown>,
  fallbackSpaceId: string
): CalendarEventSnapshot | null {
  const id = String(raw.id ?? raw.eventId ?? '').trim();
  if (!id) return null;

  const ownerScopeType = String(raw.ownerScopeType ?? raw.owner_scope_type ?? 'space');
  const ownerScopeId = String(
    raw.spaceId ?? raw.ownerScopeId ?? raw.owner_scope_id ?? fallbackSpaceId
  ).trim();

  // Persönliche Kalender-Termine ohne Space gehören nicht zu Space-Anwesenheiten
  if (ownerScopeType === 'user' && !fallbackSpaceId) {
    return null;
  }

  return {
    eventId: id,
    entityUri: buildCalendarEventUri(id),
    spaceId: ownerScopeId || fallbackSpaceId,
    title: String(raw.title ?? 'Termin').trim() || 'Termin',
    description: typeof raw.description === 'string' ? raw.description : '',
    category: typeof raw.category === 'string' ? raw.category : 'TRAINING',
    location: typeof raw.location === 'string' ? raw.location : '',
    startsAt: String(raw.startsAt ?? raw.starts_at ?? new Date().toISOString()),
    endsAt: String(raw.endsAt ?? raw.ends_at ?? raw.startsAt ?? new Date().toISOString()),
    status: normalizeCalendarStatus(raw.status),
  };
}

/**
 * Lädt Termine lose gekoppelt aus `SidelineOS-calendar`.
 * Ist `calendar` nicht installiert oder nicht aktiviert (`404`/`403`), wird sauber `available: false` geliefert.
 */
export async function fetchCalendarEvents(params: {
  scopeType: 'user' | 'space';
  spaceId?: string | null;
  fromIso?: string;
  toIso?: string;
}): Promise<CalendarFetchResult> {
  const baseUrl =
    params.scopeType === 'user' || !params.spaceId
      ? '/api/v3/plugins/calendar/me/events'
      : `/api/v3/plugins/calendar/spaces/${encodeURIComponent(params.spaceId)}/events`;

  const qs = new URLSearchParams();
  if (params.fromIso) qs.set('from', params.fromIso);
  if (params.toIso) qs.set('to', params.toIso);
  const url = qs.toString() ? `${baseUrl}?${qs.toString()}` : baseUrl;

  try {
    const res = await fetch(url, {
      credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    });
    if (res.status === 404 || res.status === 403) {
      return { available: false, events: [] };
    }
    if (!res.ok) {
      return { available: true, events: [] };
    }
    const payload = (await res.json()) as { events?: unknown[] } | unknown[];
    const list = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.events)
        ? payload.events
        : [];

    const events: CalendarEventSnapshot[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const mapped = mapRawCalendarEvent(
        item as Record<string, unknown>,
        params.spaceId ?? ''
      );
      if (mapped && mapped.spaceId) {
        events.push(mapped);
      }
    }
    return { available: true, events };
  } catch {
    return { available: false, events: [] };
  }
}
