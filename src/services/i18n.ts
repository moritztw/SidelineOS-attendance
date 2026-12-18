export type AttendanceDictionary = {
  de: Record<string, string>;
  en: Record<string, string>;
};

export const ATTENDANCE_DICTIONARY: AttendanceDictionary = {
  de: {
    tabOverview: 'Übersicht',
    tabAbsences: 'Abwesenheiten',
    tabCheckIn: 'Live-Check-In',
    tabStats: 'Statistiken',
    statusPresent: 'Anwesend',
    statusInactive: 'Inaktiv',
    statusUncertain: 'Unsicher',
    statusAbsent: 'Abwesend',
    statusUnanswered: 'Offen',
    categoryTraining: 'Training',
    categoryMeeting: 'Meeting',
    categoryGame: 'Spiel',
    categoryOther: 'Sonstiges',
    notInvitedNotice: 'Nicht eingeladen · Nur Ansicht',
    cutoffLockedNotice: 'Rückmeldefrist abgelaufen',
    autoAbsenceBadge: 'Automatisch durch Abwesenheit',
    readOnlyArchivedBanner:
      'Dieser Space ist archiviert (Nur-Lese-Modus). Änderungen sind deaktiviert, bestehende Daten und Exporte bleiben verfügbar.',
    readOnlyLockedBanner:
      'Dieser Space ist vorübergehend gesperrt (Ausgecheckt). Änderungen sind aktuell nicht möglich.',
    readOnlyGuestBanner:
      'Du greifst als Gast auf diesen Space zu (Nur-Lese-Modus).',
    calendarMissingTitle: 'SidelineOS-calendar ist nicht aktiv',
    calendarMissingHint:
      'Termine werden über das offizielle Kalender-Plugin gepflegt. Aktiviere SidelineOS-calendar in den Space-Einstellungen, um neue Termine zu planen und direkt im Termin zu antworten. Historische Statistiken und Abwesenheiten bleiben weiterhin abrufbar.',
    openCalendarCta: 'Im Kalender öffnen',
    loadingText: 'Daten werden geladen…',
    noEventsTitle: 'Noch keine verknüpften Termine',
    noEventsHint:
      'Lege Termine im SidelineOS-Kalender an — Rückmeldungen und Check-In erscheinen dort direkt im Termindetail.',
  },
  en: {
    tabOverview: 'Overview',
    tabAbsences: 'Absences',
    tabCheckIn: 'Live Check-In',
    tabStats: 'Statistics',
    statusPresent: 'Present',
    statusInactive: 'Inactive',
    statusUncertain: 'Uncertain',
    statusAbsent: 'Absent',
    statusUnanswered: 'Open',
    categoryTraining: 'Practice',
    categoryMeeting: 'Meeting',
    categoryGame: 'Game',
    categoryOther: 'Other',
    notInvitedNotice: 'Not invited · Read only',
    cutoffLockedNotice: 'Response deadline passed',
    autoAbsenceBadge: 'Auto-set via absence',
    readOnlyArchivedBanner:
      'This space is archived (read-only mode). Modifications are disabled while existing records and exports remain available.',
    readOnlyLockedBanner:
      'This space is temporarily locked (checked out). Modifications are currently unavailable.',
    readOnlyGuestBanner:
      'You are viewing this space as a guest (read-only mode).',
    calendarMissingTitle: 'SidelineOS-calendar is not active',
    calendarMissingHint:
      'Events are managed by the official Calendar plugin. Enable SidelineOS-calendar in Space settings to schedule events and respond directly inside event details. Historical statistics and absences remain available.',
    openCalendarCta: 'Open in Calendar',
    loadingText: 'Loading attendance data…',
    noEventsTitle: 'No linked events yet',
    noEventsHint:
      'Create events in SidelineOS Calendar — RSVP and check-in appear directly inside each event detail view.',
  },
};

export function tAttendance(locale: string | undefined, key: string): string {
  const lang: 'de' | 'en' = locale === 'en' ? 'en' : 'de';
  return ATTENDANCE_DICTIONARY[lang][key] ?? ATTENDANCE_DICTIONARY.de[key] ?? key;
}
