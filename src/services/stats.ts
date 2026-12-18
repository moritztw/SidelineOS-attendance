import type {
  AttendanceCheckIn,
  AttendanceEvent,
  AttendanceResponse,
  EventDetailView,
  GroupAttendanceStat,
  PlayerAttendanceStat,
  RosterMember,
  StatsReport,
} from '../types.ts';
import { normalizeGroupKey, normalizePositionTokens } from './targeting.ts';

function roundRate(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

export function calculateStatsReport(params: {
  events: AttendanceEvent[];
  responses: AttendanceResponse[];
  checkins: AttendanceCheckIn[];
  roster: RosterMember[];
  fromIso?: string | null;
  toIso?: string | null;
}): StatsReport {
  const fromMs = params.fromIso ? Date.parse(params.fromIso) : null;
  const toMs = params.toIso ? Date.parse(params.toIso) : null;

  const filteredEvents = params.events.filter((ev) => {
    if (ev.eventStatus === 'CANCELLED') return false;
    const startMs = Date.parse(ev.startsAt);
    if (!Number.isFinite(startMs)) return false;
    if (fromMs !== null && Number.isFinite(fromMs) && startMs < fromMs) return false;
    if (toMs !== null && Number.isFinite(toMs) && startMs > toMs) return false;
    return true;
  });

  const eventIds = new Set(filteredEvents.map((e) => e.id));
  const responseMap = new Map<string, AttendanceResponse>();
  for (const r of params.responses) {
    if (eventIds.has(r.eventId)) {
      responseMap.set(`${r.eventId}::${r.userUuid}`, r);
    }
  }

  const checkinMap = new Map<string, AttendanceCheckIn>();
  for (const c of params.checkins) {
    if (eventIds.has(c.eventId)) {
      checkinMap.set(`${c.eventId}::${c.userUuid}`, c);
    }
  }

  const activeRoster = params.roster.filter((m) => m.status === 'ACTIVE' && m.rolle !== 'GUEST');

  const players: PlayerAttendanceStat[] = activeRoster.map((member) => {
    let invitedCount = 0;
    let presentCount = 0;
    let inactiveCount = 0;
    let uncertainCount = 0;
    let absentCount = 0;
    let unansweredCount = 0;
    let checkinTotal = 0;
    let checkinPresentCount = 0;
    let checkinInactiveCount = 0;
    let checkinAbsentCount = 0;

    for (const ev of filteredEvents) {
      if (!ev.invitedUserUuids.includes(member.userUuid)) {
        continue;
      }
      invitedCount += 1;

      const resp = responseMap.get(`${ev.id}::${member.userUuid}`);
      if (!resp) {
        unansweredCount += 1;
      } else if (resp.status === 'PRESENT') {
        presentCount += 1;
      } else if (resp.status === 'INACTIVE') {
        inactiveCount += 1;
      } else if (resp.status === 'UNCERTAIN') {
        uncertainCount += 1;
      } else if (resp.status === 'ABSENT') {
        absentCount += 1;
      }

      const ci = checkinMap.get(`${ev.id}::${member.userUuid}`);
      if (ci) {
        checkinTotal += 1;
        if (ci.actualStatus === 'PRESENT') checkinPresentCount += 1;
        else if (ci.actualStatus === 'INACTIVE') checkinInactiveCount += 1;
        else if (ci.actualStatus === 'ABSENT') checkinAbsentCount += 1;
      }
    }

    return {
      userUuid: member.userUuid,
      vollerName: member.vollerName,
      trikotNummer: member.trikotNummer,
      position: member.position,
      tags: member.tags ?? [],
      rolle: member.rolle,
      invitedCount,
      presentCount,
      inactiveCount,
      uncertainCount,
      absentCount,
      unansweredCount,
      attendanceRatePercent: roundRate(presentCount, invitedCount),
      activeOrSidelineRatePercent: roundRate(presentCount + inactiveCount, invitedCount),
      checkinTotal,
      checkinPresentCount,
      checkinInactiveCount,
      checkinAbsentCount,
    };
  });

  players.sort(
    (a, b) =>
      b.attendanceRatePercent - a.attendanceRatePercent ||
      a.vollerName.localeCompare(b.vollerName, 'de')
  );

  const groupBuckets = new Map<string, { label: string; members: PlayerAttendanceStat[] }>();
  for (const player of players) {
    const uniqueTags = new Map<string, string>();
    for (const raw of player.tags) {
      const trimmed = raw.trim();
      const key = normalizeGroupKey(trimmed);
      if (key && !uniqueTags.has(key)) {
        uniqueTags.set(key, trimmed);
      }
    }
    for (const [key, label] of uniqueTags.entries()) {
      const existing = groupBuckets.get(key) ?? { label, members: [] };
      existing.members.push(player);
      groupBuckets.set(key, existing);
    }
  }

  const byGroup: GroupAttendanceStat[] = Array.from(groupBuckets.values())
    .map(({ label, members: groupPlayers }) => {
      const invitedSlots = groupPlayers.reduce((sum, p) => sum + p.invitedCount, 0);
      const presentSlots = groupPlayers.reduce((sum, p) => sum + p.presentCount, 0);
      const inactiveSlots = groupPlayers.reduce((sum, p) => sum + p.inactiveCount, 0);
      const absentSlots = groupPlayers.reduce((sum, p) => sum + p.absentCount, 0);
      return {
        groupKey: label,
        groupType: 'GROUP' as const,
        memberCount: groupPlayers.length,
        invitedSlots,
        presentSlots,
        inactiveSlots,
        absentSlots,
        attendanceRatePercent: roundRate(presentSlots, invitedSlots),
      };
    })
    .sort(
      (a, b) =>
        b.attendanceRatePercent - a.attendanceRatePercent ||
        a.groupKey.localeCompare(b.groupKey, 'de')
    );

  const positionBuckets = new Map<string, PlayerAttendanceStat[]>();
  for (const player of players) {
    const tokens = normalizePositionTokens(player.position);
    if (tokens.length === 0) continue;
    for (const pos of tokens) {
      const existing = positionBuckets.get(pos) ?? [];
      existing.push(player);
      positionBuckets.set(pos, existing);
    }
  }

  const byPosition: GroupAttendanceStat[] = Array.from(positionBuckets.entries())
    .map(([posKey, groupPlayers]) => {
      const invitedSlots = groupPlayers.reduce((sum, p) => sum + p.invitedCount, 0);
      const presentSlots = groupPlayers.reduce((sum, p) => sum + p.presentCount, 0);
      const inactiveSlots = groupPlayers.reduce((sum, p) => sum + p.inactiveCount, 0);
      const absentSlots = groupPlayers.reduce((sum, p) => sum + p.absentCount, 0);
      return {
        groupKey: posKey,
        groupType: 'POSITION' as const,
        memberCount: groupPlayers.length,
        invitedSlots,
        presentSlots,
        inactiveSlots,
        absentSlots,
        attendanceRatePercent: roundRate(presentSlots, invitedSlots),
      };
    })
    .sort(
      (a, b) =>
        b.attendanceRatePercent - a.attendanceRatePercent ||
        a.groupKey.localeCompare(b.groupKey, 'de')
    );

  return {
    fromIso: params.fromIso ?? null,
    toIso: params.toIso ?? null,
    totalEventsEvaluated: filteredEvents.length,
    players,
    byGroup,
    byPosition,
  };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildStatsCsv(players: PlayerAttendanceStat[]): string {
  const header = [
    'Name',
    'Nummer',
    'Position',
    'Tags',
    'Rolle',
    'Eingeladen',
    'Anwesend',
    'Inaktiv',
    'Unsicher',
    'Abwesend',
    'Offen',
    'Quote_Prozent',
    'Praesenz_Inkl_Inaktiv_Prozent',
    'CheckIn_Erfasst',
    'CheckIn_Anwesend',
  ];

  const rows = players.map((p) =>
    [
      p.vollerName,
      p.trikotNummer,
      p.position,
      p.tags.join('|'),
      p.rolle,
      p.invitedCount,
      p.presentCount,
      p.inactiveCount,
      p.uncertainCount,
      p.absentCount,
      p.unansweredCount,
      p.attendanceRatePercent.toFixed(1),
      p.activeOrSidelineRatePercent.toFixed(1),
      p.checkinTotal,
      p.checkinPresentCount,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [header.join(','), ...rows].join('\n');
}

function formatStatusDe(status: string | null | undefined): string {
  switch (status) {
    case 'PRESENT':
      return 'Anwesend';
    case 'INACTIVE':
      return 'Inaktiv';
    case 'UNCERTAIN':
      return 'Unsicher';
    case 'ABSENT':
      return 'Abwesend';
    default:
      return 'Offen';
  }
}

/**
 * Erzeugt das standardisierte 1:1-Datenobjekt für `SidelineOS-pdfme` (Termin-/Check-In-Liste).
 */
export function buildEventPdfmeInputs(params: {
  detail: EventDetailView;
  spaceName: string;
  locale?: string;
}): Record<string, unknown>[] {
  const { detail, spaceName, locale = 'de' } = params;
  const loc = locale.startsWith('en') ? 'en-GB' : 'de-DE';
  const startDate = new Date(detail.event.startsAt);
  const endDate = new Date(detail.event.endsAt);

  const eventDate = Number.isNaN(startDate.getTime())
    ? detail.event.startsAt
    : startDate.toLocaleDateString(loc, {
        weekday: 'short',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });

  const eventTime = Number.isNaN(startDate.getTime())
    ? ''
    : `${startDate.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' })}${
        Number.isNaN(endDate.getTime())
          ? ''
          : ` – ${endDate.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' })}`
      }`;

  const checkedInCount = detail.participants.filter(
    (p) => p.checkin?.actualStatus === 'PRESENT'
  ).length;

  const attendeesTable: string[][] = detail.participants.map((entry) => [
    entry.member.trikotNummer ? `#${entry.member.trikotNummer} ${entry.member.vollerName}` : entry.member.vollerName,
    [entry.member.position, entry.member.tags.join(', ')].filter(Boolean).join(' · ') || entry.member.rolle,
    formatStatusDe(entry.response?.status),
    entry.response?.comment ?? '',
    entry.checkin ? formatStatusDe(entry.checkin.actualStatus) : '—',
  ]);

  return [
    {
      spaceName,
      eventTitle: detail.event.title,
      eventDate,
      eventTime,
      eventLocation: detail.event.location || '—',
      eventCategory: detail.event.category,
      invitedCount: String(detail.event.counts.invited),
      acceptedCount: String(detail.event.counts.present),
      inactiveCount: String(detail.event.counts.inactive),
      maybeCount: String(detail.event.counts.uncertain),
      declinedCount: String(detail.event.counts.absent),
      openCount: String(detail.event.counts.unanswered),
      checkedInCount: String(checkedInCount),
      generatedDate: new Date().toLocaleDateString(loc),
      attendeesTable,
    },
  ];
}

/**
 * Erzeugt das standardisierte 1:1-Datenobjekt für `SidelineOS-pdfme` (Saison-Statistikbericht).
 */
export function buildSeasonStatsPdfmeInputs(params: {
  report: StatsReport;
  spaceName: string;
  seasonLabel: string;
  locale?: string;
}): Record<string, unknown>[] {
  const { report, spaceName, seasonLabel, locale = 'de' } = params;
  const loc = locale.startsWith('en') ? 'en-GB' : 'de-DE';

  const totalInvited = report.players.reduce((sum, p) => sum + p.invitedCount, 0);
  const totalPresent = report.players.reduce((sum, p) => sum + p.presentCount, 0);
  const averageAttendanceRate = `${roundRate(totalPresent, totalInvited).toFixed(1)}%`;

  const memberStatsTable: string[][] = report.players.map((p) => [
    p.trikotNummer ? `#${p.trikotNummer} ${p.vollerName}` : p.vollerName,
    [p.position, p.tags.join(', ')].filter(Boolean).join(' · ') || '—',
    String(p.invitedCount),
    String(p.presentCount),
    String(p.inactiveCount),
    String(p.absentCount),
    `${p.attendanceRatePercent.toFixed(1)}%`,
    p.checkinTotal > 0 ? `${p.checkinPresentCount}/${p.checkinTotal}` : '—',
  ]);

  return [
    {
      spaceName,
      seasonLabel,
      generatedDate: new Date().toLocaleDateString(loc),
      totalEvents: String(report.totalEventsEvaluated),
      totalMembers: String(report.players.length),
      averageAttendanceRate,
      memberStatsTable,
    },
  ];
}
