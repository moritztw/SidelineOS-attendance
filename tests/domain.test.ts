import assert from 'node:assert/strict';
import test from 'node:test';
import { doesEventOverlapAbsence, findMatchingAbsenceForEvent } from '../src/services/absences.ts';
import { canEditRsvp, getEffectiveCutoffMinutes } from '../src/services/cutoff.ts';
import { findDueReminders } from '../src/services/reminders.ts';
import {
  buildCalendarEventUrl,
  buildCalendarHomeUrl,
  buildEventDetailUrl,
  buildTabBaseUrl,
  readEventIdFromUrl,
} from '../src/services/routing.ts';
import {
  buildEventPdfmeInputs,
  buildSeasonStatsPdfmeInputs,
  buildStatsCsv,
  calculateStatsReport,
} from '../src/services/stats.ts';
import {
  collectAvailableGroups,
  collectAvailablePositions,
  evaluateMemberInvitation,
  filterParticipants,
  resolveInvitedUserUuids,
} from '../src/services/targeting.ts';
import {
  buildCalendarEventUri,
  extractEventIdFromUri,
  type AttendanceEvent,
  type AttendanceResponse,
  type EventDetailView,
  type LongTermAbsence,
  type RosterMember,
  type SpaceAttendanceSettings,
  type UserAttendanceSettings,
} from '../src/types.ts';

const ROSTER: RosterMember[] = [
  {
    userUuid: 'u-qb',
    vollerName: 'Max Mustermann',
    benutzername: 'mmustermann',
    rolle: 'MEMBER',
    tags: ['offense'],
    position: 'QB',
    trikotNummer: '12',
    status: 'ACTIVE',
  },
  {
    userUuid: 'u-lb',
    vollerName: 'Lukas Weber',
    benutzername: 'lweber',
    rolle: 'MEMBER',
    tags: ['defense', 'special-teams'],
    position: 'OLB',
    trikotNummer: '54',
    status: 'ACTIVE',
  },
  {
    userUuid: 'u-staff',
    vollerName: 'Coach Klein',
    benutzername: 'cklein',
    rolle: 'STAFF',
    tags: ['defense'],
    position: 'DC',
    trikotNummer: '',
    status: 'ACTIVE',
  },
  {
    userUuid: 'u-guest',
    vollerName: 'Gast Besucher',
    benutzername: 'gast',
    rolle: 'GUEST',
    tags: ['offense'],
    position: '',
    trikotNummer: '',
    status: 'ACTIVE',
  },
  {
    userUuid: 'u-pending',
    vollerName: 'Wartend',
    benutzername: 'wartend',
    rolle: 'MEMBER',
    tags: ['offense'],
    position: 'WR',
    trikotNummer: '88',
    status: 'PENDING',
  },
];

test('Calendar Entity-URI Helfer erstellen und parsen kanonische sideline:// URIs', () => {
  assert.equal(buildCalendarEventUri('evt-42'), 'sideline://calendar/event/evt-42');
  assert.equal(
    buildCalendarEventUri('sideline://calendar/event/evt-42'),
    'sideline://calendar/event/evt-42'
  );
  assert.equal(extractEventIdFromUri('sideline://calendar/event/evt-42'), 'evt-42');
  assert.equal(extractEventIdFromUri('sideline://calendar/event/evt-42?tab=rsvp'), 'evt-42');
});

test('Zielgruppen-Auflösung über Space-Tags, Positionen, Rollen (ohne GUEST/PENDING)', () => {
  const defenseCriteria = {
    targetAll: false,
    targetGroups: ['defense'],
    targetPositions: [],
    targetRoles: [],
    targetUserUuids: [],
  };
  assert.deepEqual(resolveInvitedUserUuids(ROSTER, defenseCriteria), ['u-lb', 'u-staff']);

  const qbCriteria = {
    targetAll: false,
    targetGroups: [],
    targetPositions: ['QB'],
    targetRoles: [],
    targetUserUuids: [],
  };
  assert.deepEqual(resolveInvitedUserUuids(ROSTER, qbCriteria), ['u-qb']);

  // Wartende (PENDING) und Gäste (GUEST) werden bei targetAll = true nicht eingeladen
  const allActive = resolveInvitedUserUuids(ROSTER, {
    targetAll: true,
    targetGroups: [],
    targetPositions: [],
    targetRoles: [],
    targetUserUuids: [],
  });
  assert.deepEqual(allActive, ['u-qb', 'u-lb', 'u-staff']);
  assert.equal(evaluateMemberInvitation(ROSTER[3], { ...qbCriteria, targetAll: true }), false);
  assert.equal(evaluateMemberInvitation(ROSTER[4], { ...qbCriteria, targetAll: true }), false);

  const positions = collectAvailablePositions(ROSTER);
  assert.deepEqual(positions, ['DC', 'OLB', 'QB', 'WR']);

  const groups = collectAvailableGroups(
    ROSTER,
    [{ spaceId: 'sp-1', slug: 'torwart', label: 'Torwart' }],
    ['u19']
  );
  const groupKeys = groups.map((g) => g.key);
  assert.ok(groupKeys.includes('defense'));
  assert.ok(groupKeys.includes('offense'));
  assert.ok(groupKeys.includes('torwart'));
  assert.ok(groupKeys.includes('u19'));
});

test('Teilnehmer-Filterung nach Tag/Gruppe, Position, Status und Suchtext', () => {
  const participants = [
    { member: ROSTER[0], response: null, checkin: null },
    {
      member: ROSTER[1],
      response: {
        eventId: 'e1',
        entityUri: 'sideline://calendar/event/e1',
        spaceId: 'sp-1',
        userUuid: 'u-lb',
        status: 'PRESENT' as const,
        comment: '',
        source: 'MANUAL' as const,
        absenceId: null,
        manualOverride: true,
        updatedBy: 'u-lb',
        updatedAt: '2026-06-01T10:00:00.000Z',
      },
      checkin: null,
    },
  ];

  assert.equal(filterParticipants(participants, { group: 'defense' }).length, 1);
  assert.equal(filterParticipants(participants, { position: 'QB' }).length, 1);
  assert.equal(filterParticipants(participants, { status: 'UNANSWERED' }).length, 1);
  assert.equal(filterParticipants(participants, { query: '#54' }).length, 1);
});

test('Cut-Off-Fristen sperren MEMBER nach Fristablauf, blockieren GUEST und respektieren Read-Only', () => {
  assert.equal(getEffectiveCutoffMinutes(null, 240), 240);
  assert.equal(getEffectiveCutoffMinutes(60, 240), 60);

  const startsAtIso = '2026-07-01T18:00:00.000Z';
  const beforeDeadline = new Date('2026-07-01T12:00:00.000Z');
  const afterDeadline = new Date('2026-07-01T15:00:00.000Z');

  assert.equal(
    canEditRsvp({
      startsAtIso,
      cutoffMinutes: 240,
      spaceRole: 'MEMBER',
      isInvited: true,
      now: beforeDeadline,
    }).allowed,
    true
  );

  const locked = canEditRsvp({
    startsAtIso,
    cutoffMinutes: 240,
    spaceRole: 'MEMBER',
    isInvited: true,
    now: afterDeadline,
  });
  assert.equal(locked.allowed, false);
  assert.equal(locked.reason, 'DEADLINE_PASSED');

  const staffOverride = canEditRsvp({
    startsAtIso,
    cutoffMinutes: 240,
    spaceRole: 'STAFF',
    isInvited: true,
    now: afterDeadline,
  });
  assert.equal(staffOverride.allowed, true);
  assert.equal(staffOverride.reason, 'STAFF_OVERRIDE');

  const guestBlocked = canEditRsvp({
    startsAtIso,
    cutoffMinutes: 240,
    spaceRole: 'GUEST',
    isInvited: true,
    now: beforeDeadline,
  });
  assert.equal(guestBlocked.allowed, false);
  assert.equal(guestBlocked.reason, 'GUEST');

  const archivedLocked = canEditRsvp({
    startsAtIso,
    cutoffMinutes: 240,
    spaceRole: 'SPACE_ADMIN',
    isInvited: true,
    isReadOnly: true,
    now: beforeDeadline,
  });
  assert.equal(archivedLocked.allowed, false);
  assert.equal(archivedLocked.reason, 'READ_ONLY');
});

test('Langzeitabwesenheiten gleichen Datumsgrenzen sauber ab', () => {
  const absence: LongTermAbsence = {
    id: 'abs-1',
    spaceId: 'sp-1',
    userUuid: 'u-qb',
    reasonType: 'VACATION',
    reasonText: 'Sommerurlaub',
    startsOn: '2026-08-01',
    endsOn: '2026-08-14',
    createdAt: '2026-07-01T00:00:00.000Z',
  };

  assert.equal(doesEventOverlapAbsence('2026-08-01T18:00:00.000Z', absence), true);
  assert.equal(doesEventOverlapAbsence('2026-08-14T18:00:00.000Z', absence), true);
  assert.equal(doesEventOverlapAbsence('2026-08-15T18:00:00.000Z', absence), false);
  assert.equal(findMatchingAbsenceForEvent('2026-08-05T18:00:00.000Z', [absence])?.id, 'abs-1');
});

test('Statistik-Berechnung, CSV-Export und pdfme 1:1-Feldmappings (Terminliste & Saisonbericht)', () => {
  const events: AttendanceEvent[] = [
    {
      id: 'e1',
      entityUri: 'sideline://calendar/event/e1',
      spaceId: 'sp-1',
      season: '2026',
      title: 'Team Training',
      description: '',
      category: 'TRAINING',
      location: 'Hauptplatz',
      startsAt: '2026-06-01T18:00:00.000Z',
      endsAt: '2026-06-01T20:00:00.000Z',
      eventStatus: 'SCHEDULED',
      cutoffMinutesOverride: null,
      targetAll: true,
      targetGroups: [],
      targetPositions: [],
      targetRoles: [],
      targetUserUuids: [],
      invitedUserUuids: ['u-qb', 'u-lb'],
      syncedAt: '',
      updatedAt: '',
    },
    {
      id: 'e2',
      entityUri: 'sideline://calendar/event/e2',
      spaceId: 'sp-1',
      season: '2026',
      title: 'Defense Meeting',
      description: '',
      category: 'MEETING',
      location: '',
      startsAt: '2026-06-03T18:00:00.000Z',
      endsAt: '2026-06-03T19:00:00.000Z',
      eventStatus: 'SCHEDULED',
      cutoffMinutesOverride: null,
      targetAll: false,
      targetGroups: ['defense'],
      targetPositions: [],
      targetRoles: [],
      targetUserUuids: [],
      invitedUserUuids: ['u-lb'],
      syncedAt: '',
      updatedAt: '',
    },
    {
      id: 'e-cancelled',
      entityUri: 'sideline://calendar/event/e-cancelled',
      spaceId: 'sp-1',
      season: '2026',
      title: 'Abgesagtes Training',
      description: '',
      category: 'TRAINING',
      location: '',
      startsAt: '2026-06-05T18:00:00.000Z',
      endsAt: '2026-06-05T20:00:00.000Z',
      eventStatus: 'CANCELLED',
      cutoffMinutesOverride: null,
      targetAll: true,
      targetGroups: [],
      targetPositions: [],
      targetRoles: [],
      targetUserUuids: [],
      invitedUserUuids: ['u-qb', 'u-lb'],
      syncedAt: '',
      updatedAt: '',
    },
  ];

  const responses: AttendanceResponse[] = [
    {
      eventId: 'e1',
      entityUri: 'sideline://calendar/event/e1',
      spaceId: 'sp-1',
      userUuid: 'u-qb',
      status: 'PRESENT',
      comment: '',
      source: 'MANUAL',
      absenceId: null,
      manualOverride: true,
      updatedBy: 'u-qb',
      updatedAt: '',
    },
    {
      eventId: 'e1',
      entityUri: 'sideline://calendar/event/e1',
      spaceId: 'sp-1',
      userUuid: 'u-lb',
      status: 'INACTIVE',
      comment: 'Knöchel',
      source: 'MANUAL',
      absenceId: null,
      manualOverride: true,
      updatedBy: 'u-lb',
      updatedAt: '',
    },
    {
      eventId: 'e2',
      entityUri: 'sideline://calendar/event/e2',
      spaceId: 'sp-1',
      userUuid: 'u-lb',
      status: 'PRESENT',
      comment: '',
      source: 'MANUAL',
      absenceId: null,
      manualOverride: true,
      updatedBy: 'u-lb',
      updatedAt: '',
    },
  ];

  const report = calculateStatsReport({
    events,
    responses,
    checkins: [],
    roster: ROSTER,
  });

  // Abgesagte Termine fließen nicht in die Bewertung ein
  assert.equal(report.totalEventsEvaluated, 2);

  const qbStat = report.players.find((p) => p.userUuid === 'u-qb')!;
  const lbStat = report.players.find((p) => p.userUuid === 'u-lb')!;
  assert.equal(qbStat.invitedCount, 1);
  assert.equal(qbStat.attendanceRatePercent, 100);
  assert.equal(lbStat.invitedCount, 2);
  assert.equal(lbStat.presentCount, 1);
  assert.equal(lbStat.inactiveCount, 1);
  assert.equal(lbStat.attendanceRatePercent, 50);
  assert.equal(lbStat.activeOrSidelineRatePercent, 100);

  const csv = buildStatsCsv(report.players);
  assert.match(csv, /Tags/);
  assert.match(csv, /Max Mustermann/);
  assert.match(csv, /100\.0/);

  // pdfme Saisonbericht-Inputs
  const seasonInputs = buildSeasonStatsPdfmeInputs({
    report,
    spaceName: 'Munich Eagles Seniors',
    seasonLabel: '2026',
  });
  assert.equal(seasonInputs.length, 1);
  assert.equal(seasonInputs[0].spaceName, 'Munich Eagles Seniors');
  assert.equal(seasonInputs[0].totalEvents, '2');
  assert.ok(Array.isArray(seasonInputs[0].memberStatsTable));

  // pdfme Termin-/Check-In-Liste Inputs
  const detail: EventDetailView = {
    event: {
      ...events[0],
      isInvited: true,
      canRespond: true,
      effectiveCutoffMinutes: 240,
      cutoffDeadlineAt: '2026-06-01T14:00:00.000Z',
      isCutoffLockedForPlayers: false,
      myResponse: responses[0],
      counts: { invited: 2, present: 1, inactive: 1, uncertain: 0, absent: 0, unanswered: 0 },
    },
    participants: [
      { member: ROSTER[0], response: responses[0], checkin: null },
      { member: ROSTER[1], response: responses[1], checkin: null },
    ],
    responsesHiddenForRole: false,
    liveCheckinEnabled: true,
  };
  const eventInputs = buildEventPdfmeInputs({ detail, spaceName: 'Munich Eagles Seniors' });
  assert.equal(eventInputs[0].eventTitle, 'Team Training');
  assert.equal(eventInputs[0].acceptedCount, '1');
  assert.equal((eventInputs[0].attendeesTable as string[][]).length, 2);
});

test('Erinnerungs-Logik findet fällige offene Einladungen ohne Doppelversand', () => {
  const settings: SpaceAttendanceSettings = {
    spaceId: 'sp-1',
    nonInvitedVisibility: 'TRANSPARENT',
    responseVisibility: 'SPACE',
    defaultCutoffMinutes: 240,
    liveCheckinEnabled: false,
    reminderHoursBefore: 24,
  };

  const event: AttendanceEvent = {
    id: 'e-rem',
    entityUri: 'sideline://calendar/event/e-rem',
    spaceId: 'sp-1',
    season: '2026',
    title: 'Freitags-Training',
    description: '',
    category: 'TRAINING',
    location: '',
    startsAt: '2026-07-10T18:00:00.000Z',
    endsAt: '2026-07-10T20:00:00.000Z',
    eventStatus: 'SCHEDULED',
    cutoffMinutesOverride: null,
    targetAll: true,
    targetGroups: [],
    targetPositions: [],
    targetRoles: [],
    targetUserUuids: [],
    invitedUserUuids: ['u-qb', 'u-lb'],
    syncedAt: '',
    updatedAt: '',
  };

  const now = new Date('2026-07-10T02:00:00.000Z');
  const userSettingsMap = new Map<string, UserAttendanceSettings>([
    [
      'u-lb',
      { spaceId: 'sp-1', userUuid: 'u-lb', notifyOnInvite: true, notifyBeforeCutoff: false },
    ],
  ]);

  const batches = findDueReminders({
    events: [event],
    responses: [],
    reminderLog: [],
    spaceSettings: settings,
    userSettingsMap,
    now,
  });

  assert.equal(batches.length, 1);
  assert.deepEqual(batches[0].recipientUserUuids, ['u-qb']);

  const afterLog = findDueReminders({
    events: [event],
    responses: [],
    reminderLog: [
      {
        eventId: 'e-rem',
        userUuid: 'u-qb',
        reminderKind: 'CUTOFF_REMINDER',
        sentAt: now.toISOString(),
      },
    ],
    spaceSettings: settings,
    userSettingsMap,
    now,
  });
  assert.equal(afterLog.length, 0);
});

test('Deep-Link-Routing für Space-Termindetails und SidelineOS-calendar URLs', () => {
  assert.equal(
    buildCalendarEventUrl('sp-1', 'evt-123'),
    '/spaces/sp-1/modules/calendar/event/evt-123'
  );
  assert.equal(buildCalendarHomeUrl('sp-1'), '/spaces/sp-1/modules/calendar');
  assert.equal(buildCalendarHomeUrl(), '/modules/calendar');

  const detailUrl = buildEventDetailUrl('evt-123', {
    spaceId: 'sp-1',
    currentTab: 'overview',
    currentPathname: '/spaces/sp-1/modules/attendance/overview',
    currentSearch: '',
  });
  assert.equal(detailUrl, '/spaces/sp-1/modules/attendance/overview?event=evt-123');
  assert.equal(readEventIdFromUrl({ search: '?event=evt-123' }), 'evt-123');
  assert.equal(readEventIdFromUrl({ search: '', hash: '#event=evt-456' }), 'evt-456');

  const backUrl = buildTabBaseUrl({
    spaceId: 'sp-1',
    currentTab: 'overview',
    currentPathname: '/spaces/sp-1/modules/attendance/overview',
    currentSearch: '?foo=bar&event=evt-123',
  });
  assert.equal(backUrl, '/spaces/sp-1/modules/attendance/overview?foo=bar');
});
