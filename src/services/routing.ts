export const EVENT_QUERY_PARAM = 'event';

/**
 * Erzeugt die kanonische URL für einen Termin in SidelineOS-calendar im Space-Kontext.
 */
export function buildCalendarEventUrl(spaceId: string, eventId: string): string {
  return `/spaces/${encodeURIComponent(spaceId)}/modules/calendar/event/${encodeURIComponent(eventId)}`;
}

/**
 * Erzeugt den Pfad zur Kalender-Startseite des aktuellen Spaces oder /me.
 */
export function buildCalendarHomeUrl(spaceId?: string | null): string {
  if (!spaceId) return '/modules/calendar';
  return `/spaces/${encodeURIComponent(spaceId)}/modules/calendar`;
}

/**
 * Erzeugt eine reload- und teilbare Deep-Link-URL für die Anwesenheits-Detailansicht eines Termins.
 */
export function buildEventDetailUrl(
  eventId: string,
  options: { spaceId?: string | null; currentTab?: string; currentPathname?: string; currentSearch?: string } = {}
): string {
  const defaultPath = options.spaceId
    ? `/spaces/${encodeURIComponent(options.spaceId)}/modules/attendance/${options.currentTab || 'overview'}`
    : `/modules/attendance/${options.currentTab || 'overview'}`;
  const pathname =
    options.currentPathname ??
    (typeof window !== 'undefined' ? window.location.pathname : defaultPath);
  const params = new URLSearchParams(
    options.currentSearch ?? (typeof window !== 'undefined' ? window.location.search : '')
  );
  params.set(EVENT_QUERY_PARAM, eventId);
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

/**
 * Entfernt den `event`-Parameter aus der aktuellen URL.
 */
export function buildTabBaseUrl(
  options: { spaceId?: string | null; currentTab?: string; currentPathname?: string; currentSearch?: string } = {}
): string {
  const defaultPath = options.spaceId
    ? `/spaces/${encodeURIComponent(options.spaceId)}/modules/attendance/${options.currentTab || 'overview'}`
    : `/modules/attendance/${options.currentTab || 'overview'}`;
  const pathname =
    options.currentPathname ??
    (typeof window !== 'undefined' ? window.location.pathname : defaultPath);
  const params = new URLSearchParams(
    options.currentSearch ?? (typeof window !== 'undefined' ? window.location.search : '')
  );
  params.delete(EVENT_QUERY_PARAM);
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

/**
 * Liest eine Termin-ID aus `window.location.search` (`?event=<id>`) oder Hash (`#event=<id>`).
 */
export function readEventIdFromUrl(locationLike?: { search: string; hash?: string }): string | null {
  const loc =
    locationLike ??
    (typeof window !== 'undefined'
      ? { search: window.location.search, hash: window.location.hash }
      : { search: '', hash: '' });

  const params = new URLSearchParams(loc.search || '');
  const fromQuery = params.get(EVENT_QUERY_PARAM)?.trim();
  if (fromQuery) {
    return fromQuery;
  }

  const hash = (loc.hash || '').replace(/^#/, '');
  if (hash.startsWith(`${EVENT_QUERY_PARAM}=`)) {
    try {
      const decoded = decodeURIComponent(hash.slice(EVENT_QUERY_PARAM.length + 1)).trim();
      if (decoded) return decoded;
    } catch {
      // Ungültiges Hash-Encoding ignorieren
    }
  }

  return null;
}

/**
 * Erkennt Modifikator-Klicks (Neuer Tab / Neues Fenster / Rechtsklick).
 */
export function isModifiedLinkClick(event: {
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  button?: number;
}): boolean {
  return Boolean(
    event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      (typeof event.button === 'number' && event.button !== 0)
  );
}
