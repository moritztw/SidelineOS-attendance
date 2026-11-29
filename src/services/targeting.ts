import type {
  AttendanceGroup,
  AttendanceStatus,
  EventParticipantView,
  EventTargetCriteria,
  RosterMember,
} from '../types.ts';

export function normalizePositionTokens(rawPosition: string | undefined | null): string[] {
  if (!rawPosition) return [];
  return rawPosition
    .split(/[/,;]+/)
    .map((part) => part.trim().toUpperCase())
    .filter((part) => part.length > 0);
}

export function normalizeGroupKey(rawGroup: string | undefined | null): string {
  return String(rawGroup ?? '')
    .trim()
    .toLowerCase();
}

export function collectAvailableGroups(
  members: RosterMember[],
  configuredGroups: AttendanceGroup[] = [],
  userGroups: string[] = []
): Array<{ key: string; label: string }> {
  const map = new Map<string, string>();

  for (const group of configuredGroups) {
    const key = normalizeGroupKey(group.slug || group.label);
    if (key) {
      map.set(key, group.label.trim() || group.slug.trim());
    }
  }

  for (const raw of userGroups) {
    const trimmed = String(raw ?? '').trim();
    const key = normalizeGroupKey(trimmed);
    if (key && !map.has(key)) {
      map.set(key, trimmed);
    }
  }

  for (const member of members) {
    for (const raw of member.groups ?? []) {
      const trimmed = String(raw ?? '').trim();
      const key = normalizeGroupKey(trimmed);
      if (key && !map.has(key)) {
        map.set(key, trimmed);
      }
    }
  }

  return Array.from(map.entries())
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'de'));
}

export function collectAvailablePositions(members: RosterMember[]): string[] {
  const known = new Set<string>();
  for (const member of members) {
    for (const token of normalizePositionTokens(member.position)) {
      known.add(token);
    }
  }
  return Array.from(known).sort((a, b) => a.localeCompare(b, 'de'));
}

export function evaluateMemberInvitation(
  member: RosterMember,
  criteria: EventTargetCriteria
): boolean {
  if (member.status !== 'ACTIVE') {
    return false;
  }

  if (criteria.targetAll) {
    return true;
  }

  if (criteria.targetUserUuids.includes(member.userUuid)) {
    return true;
  }

  if (criteria.targetRoles.includes(member.rolle)) {
    return true;
  }

  if (criteria.targetGroups.length > 0) {
    const wantedGroups = new Set(criteria.targetGroups.map(normalizeGroupKey).filter(Boolean));
    const memberGroups = (member.groups ?? []).map(normalizeGroupKey).filter(Boolean);
    if (memberGroups.some((g) => wantedGroups.has(g))) {
      return true;
    }
  }

  if (criteria.targetPositions.length > 0) {
    const wanted = new Set(
      criteria.targetPositions.map((p) => p.trim().toUpperCase()).filter(Boolean)
    );
    const memberTokens = normalizePositionTokens(member.position);
    if (memberTokens.some((token) => wanted.has(token))) {
      return true;
    }
  }

  return false;
}

export function resolveInvitedUserUuids(
  members: RosterMember[],
  criteria: EventTargetCriteria
): string[] {
  const invited = new Set<string>();
  for (const member of members) {
    if (evaluateMemberInvitation(member, criteria)) {
      invited.add(member.userUuid);
    }
  }
  if (!criteria.targetAll) {
    const knownInactive = new Set(
      members.filter((m) => m.status !== 'ACTIVE').map((m) => m.userUuid)
    );
    for (const uuid of criteria.targetUserUuids) {
      if (uuid && !knownInactive.has(uuid)) {
        invited.add(uuid);
      }
    }
  }
  return Array.from(invited);
}

export interface ParticipantFilterOptions {
  group?: string | 'ALL';
  position?: string | 'ALL';
  status?: AttendanceStatus | 'UNANSWERED' | 'ALL';
  query?: string;
}

export function filterParticipants(
  participants: EventParticipantView[],
  filters: ParticipantFilterOptions
): EventParticipantView[] {
  const normalizedQuery = (filters.query ?? '').trim().toLowerCase();
  const normalizedGroup = filters.group && filters.group !== 'ALL' ? normalizeGroupKey(filters.group) : 'ALL';
  const normalizedPos = (filters.position ?? 'ALL').trim().toUpperCase();

  return participants.filter((entry) => {
    if (normalizedGroup !== 'ALL') {
      const memberGroups = (entry.member.groups ?? []).map(normalizeGroupKey);
      if (!memberGroups.includes(normalizedGroup)) {
        return false;
      }
    }

    if (normalizedPos && normalizedPos !== 'ALL') {
      const tokens = normalizePositionTokens(entry.member.position);
      if (!tokens.includes(normalizedPos)) {
        return false;
      }
    }

    if (filters.status && filters.status !== 'ALL') {
      if (filters.status === 'UNANSWERED') {
        if (entry.response !== null) return false;
      } else if (entry.response?.status !== filters.status) {
        return false;
      }
    }

    if (normalizedQuery) {
      const jerseyWithHash = entry.member.trikotNummer ? `#${entry.member.trikotNummer}` : '';
      const groupStr = (entry.member.groups ?? []).join(' ');
      const haystack = `${entry.member.vollerName} ${entry.member.benutzername} ${entry.member.position} ${groupStr} ${entry.member.trikotNummer} ${jerseyWithHash}`.toLowerCase();
      if (!haystack.includes(normalizedQuery)) {
        return false;
      }
    }

    return true;
  });
}
