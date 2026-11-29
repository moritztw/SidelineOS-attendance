export type AttendanceDictionary = {
  de: Record<string, string>;
  en: Record<string, string>;
};

export const ATTENDANCE_DICTIONARY: AttendanceDictionary = {
  de: {
    tabOverview: 'Übersicht',
    tabCalendar: 'Kalender',
    tabAbsences: 'Abwesenheiten',
    tabCheckIn: 'Live-Check-In',
    tabStats: 'Statistiken',
    tabEditor: 'Neuer Termin',
    ctaNewEvent: 'Neuer Termin',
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
    readOnlyBanner: 'Dieses Team ist archiviert (Nur-Lese-Modus). Änderungen sind deaktiviert, bestehende Daten und Downloads bleiben verfügbar.',
    noTeamSelected: 'Bitte wähle zuerst ein Team in der Seitenleiste aus.',
    loadingText: 'Daten werden geladen…',
    noEventsTitle: 'Noch keine Termine in dieser Saison',
    noEventsHint: 'Erstelle den ersten Trainings- oder Meeting-Termin für dein Team.',
  },
  en: {
    tabOverview: 'Overview',
    tabCalendar: 'Calendar',
    tabAbsences: 'Absences',
    tabCheckIn: 'Live Check-In',
    tabStats: 'Statistics',
    tabEditor: 'New Event',
    ctaNewEvent: 'New Event',
    statusPresent: 'Present',
    statusInactive: 'Inactive',
    statusUncertain: 'Uncertain',
    statusAbsent: 'Absent',
    statusUnanswered: 'Open',
    categoryTraining: 'Training',
    categoryMeeting: 'Meeting',
    categoryGame: 'Game',
    categoryOther: 'Other',
    notInvitedNotice: 'Not invited · Read only',
    cutoffLockedNotice: 'Response deadline passed',
    autoAbsenceBadge: 'Auto-set via absence',
    readOnlyBanner: 'This team is archived (read-only mode). Modifications are disabled, while existing records and downloads remain available.',
    noTeamSelected: 'Please select a team in the sidebar first.',
    loadingText: 'Loading attendance data…',
    noEventsTitle: 'No events scheduled for this season',
    noEventsHint: 'Create the first practice or meeting event for your team.',
  },
};

export function tAttendance(locale: string | undefined, key: string): string {
  const lang: 'de' | 'en' = locale === 'en' ? 'en' : 'de';
  return ATTENDANCE_DICTIONARY[lang][key] ?? ATTENDANCE_DICTIONARY.de[key] ?? key;
}
