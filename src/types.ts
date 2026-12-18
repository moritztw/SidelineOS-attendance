import type { MitgliedschaftStatus, SpaceRolle } from '@sidelineos/plugin-sdk';

export type AttendanceStatus = 'PRESENT' | 'INACTIVE' | 'UNCERTAIN' | 'ABSENT';
export type CheckInStatus = 'PRESENT' | 'INACTIVE' | 'ABSENT';
export type EventCategory = 'TRAINING' | 'MEETING' | 'GAME' | 'OTHER';
export type CalendarEventStatus = 'SCHEDULED' | 'CANCELLED' | 'TENTATIVE';
export type NonInvitedVisibility = 'TRANSPARENT' | 'HIDDEN';
export type ResponseVisibility = 'SPACE' | 'STAFF_ONLY';
export type ResponseSource = 'MANUAL' | 'LONG_TERM_ABSENCE';
export type AbsenceReasonType = 'VACATION' | 'INJURY' | 'PERSONAL';

export const CALENDAR_EVENT_URI_PREFIX = 'sideline://calendar/event/';

export function buildCalendarEventUri(eventId: string): string {
  const trimmed = eventId.trim();
  if (trimmed.startsWith(CALENDAR_EVENT_URI_PREFIX)) {
    return trimmed;
  }
  return `${CALENDAR_EVENT_URI_PREFIX}${trimmed}`;
}

export function extractEventIdFromUri(entityUri: string): string {
  const trimmed = entityUri.trim();
  if (trimmed.startsWith(CALENDAR_EVENT_URI_PREFIX)) {
    return trimmed.slice(CALENDAR_EVENT_URI_PREFIX.length).split(/[?#]/)[0] ?? '';
  }
  const segments = trimmed.split('/').filter(Boolean);
  return segments[segments.length - 1] ?? trimmed;
}

export function isStaffRole(role: SpaceRolle | null | undefined): boolean {
  return role === 'SPACE_ADMIN' || role === 'STAFF';
}

export function isGuestRole(role: SpaceRolle | null | undefined): boolean {
  return role === 'GUEST';
}

export function normalizeLegacyRole(raw: unknown): SpaceRolle {
  const val = String(raw ?? '').toUpperCase();
  if (val === 'SPACE_ADMIN' || val === 'TEAM_ADMIN' || val === 'CLUB_ADMIN') return 'SPACE_ADMIN';
  if (val === 'STAFF' || val === 'COACH') return 'STAFF';
  if (val === 'GUEST') return 'GUEST';
  return 'MEMBER';
}

export function normalizeLegacyStatus(raw: unknown): MitgliedschaftStatus {
  const val = String(raw ?? '').toUpperCase();
  if (val === 'SUSPENDED') return 'SUSPENDED';
  if (val === 'PENDING' || val === 'WARTET_AUF_FREIGABE') return 'PENDING';
  return 'ACTIVE';
}

export function normalizeEventCategory(raw: unknown): EventCategory {
  const val = String(raw ?? '').trim().toUpperCase();
  if (val === 'TRAINING' || val === 'PRACTICE') return 'TRAINING';
  if (val === 'GAME' || val === 'MATCH' || val === 'SPIEL') return 'GAME';
  if (val === 'MEETING' || val === 'BESPRECHUNG') return 'MEETING';
  return 'OTHER';
}

export function normalizeCalendarStatus(raw: unknown): CalendarEventStatus {
  const val = String(raw ?? '').trim().toUpperCase();
  if (val === 'CANCELLED') return 'CANCELLED';
  if (val === 'TENTATIVE') return 'TENTATIVE';
  return 'SCHEDULED';
}

export interface AttendanceGroup {
  spaceId: string;
  slug: string;
  label: string;
  createdAt?: string;
}

export interface AttendanceSeason {
  spaceId: string;
  seasonKey: string;
  label: string;
  isActive: boolean;
  createdAt?: string;
}

export interface RosterMember {
  userUuid: string;
  vollerName: string;
  benutzername: string;
  rolle: SpaceRolle;
  tags: string[];
  position: string;
  trikotNummer: string;
  status: MitgliedschaftStatus;
}

export interface SpaceAttendanceSettings {
  spaceId: string;
  nonInvitedVisibility: NonInvitedVisibility;
  responseVisibility: ResponseVisibility;
  defaultCutoffMinutes: number;
  liveCheckinEnabled: boolean;
  reminderHoursBefore: number;
  updatedAt?: string;
}

export interface UserAttendanceSettings {
  spaceId: string;
  userUuid: string;
  notifyOnInvite: boolean;
  notifyBeforeCutoff: boolean;
  updatedAt?: string;
}

export interface EventTargetCriteria {
  targetAll: boolean;
  targetGroups: string[];
  targetPositions: string[];
  targetRoles: SpaceRolle[];
  targetUserUuids: string[];
}

/**
 * Snapshot eines Termins aus SidelineOS-calendar (über EntitySlot `entityMeta` oder Calendar-API).
 */
export interface CalendarEventSnapshot {
  eventId: string;
  entityUri: string;
  spaceId: string;
  title: string;
  description?: string;
  category?: string;
  location?: string;
  startsAt: string;
  endsAt: string;
  status?: CalendarEventStatus;
}

/**
 * Verknüpfung eines SidelineOS-calendar Termins mit Anwesenheitsregeln im Schema `plugin_attendance`.
 */
export interface AttendanceEvent extends EventTargetCriteria {
  id: string;
  entityUri: string;
  spaceId: string;
  season: string;
  title: string;
  description: string;
  category: EventCategory;
  location: string;
  startsAt: string;
  endsAt: string;
  eventStatus: CalendarEventStatus;
  cutoffMinutesOverride: number | null;
  invitedUserUuids: string[];
  syncedAt: string;
  updatedAt: string;
}

export interface AttendanceResponse {
  eventId: string;
  entityUri: string;
  spaceId: string;
  userUuid: string;
  status: AttendanceStatus;
  comment: string;
  source: ResponseSource;
  absenceId: string | null;
  manualOverride: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface AttendanceCheckIn {
  eventId: string;
  entityUri: string;
  spaceId: string;
  userUuid: string;
  actualStatus: CheckInStatus;
  note: string;
  checkedBy: string;
  checkedAt: string;
}

export interface LongTermAbsence {
  id: string;
  spaceId: string;
  userUuid: string;
  reasonType: AbsenceReasonType;
  reasonText: string;
  startsOn: string;
  endsOn: string;
  createdAt: string;
}

export interface EventAttendanceCounts {
  invited: number;
  present: number;
  inactive: number;
  uncertain: number;
  absent: number;
  unanswered: number;
}

export interface EventSummaryView extends AttendanceEvent {
  isInvited: boolean;
  canRespond: boolean;
  effectiveCutoffMinutes: number;
  cutoffDeadlineAt: string;
  isCutoffLockedForPlayers: boolean;
  myResponse: AttendanceResponse | null;
  counts: EventAttendanceCounts;
}

export interface EventParticipantView {
  member: RosterMember;
  response: AttendanceResponse | null;
  checkin: AttendanceCheckIn | null;
}

export interface EventDetailView {
  event: EventSummaryView;
  participants: EventParticipantView[];
  responsesHiddenForRole: boolean;
  liveCheckinEnabled: boolean;
}

export interface EntityBadgeSummary {
  eventId: string;
  entityUri: string;
  myStatus: AttendanceStatus | null;
  isInvited: boolean;
  counts: EventAttendanceCounts;
}

export interface PersonalEventAttendanceItem extends EventSummaryView {
  spaceName: string;
  spaceAccentColor: string;
  spaceStatus: 'ACTIVE' | 'ARCHIVED' | 'LOCKED';
  effectiveRole: SpaceRolle;
}

export interface PlayerAttendanceStat {
  userUuid: string;
  vollerName: string;
  trikotNummer: string;
  position: string;
  tags: string[];
  rolle: SpaceRolle;
  invitedCount: number;
  presentCount: number;
  inactiveCount: number;
  uncertainCount: number;
  absentCount: number;
  unansweredCount: number;
  attendanceRatePercent: number;
  activeOrSidelineRatePercent: number;
  checkinTotal: number;
  checkinPresentCount: number;
  checkinInactiveCount: number;
  checkinAbsentCount: number;
}

export interface GroupAttendanceStat {
  groupKey: string;
  groupType: 'GROUP' | 'POSITION';
  memberCount: number;
  invitedSlots: number;
  presentSlots: number;
  inactiveSlots: number;
  absentSlots: number;
  attendanceRatePercent: number;
}

export interface StatsReport {
  fromIso: string | null;
  toIso: string | null;
  totalEventsEvaluated: number;
  players: PlayerAttendanceStat[];
  byGroup: GroupAttendanceStat[];
  byPosition: GroupAttendanceStat[];
}

export interface ReminderLogEntry {
  eventId: string;
  userUuid: string;
  reminderKind: string;
  sentAt: string;
}

export interface PdfmeTemplateFieldInfo {
  name: string;
  type: string;
  pageIndex?: number;
  readOnly?: boolean;
}

export interface PdfmeTemplateInfo {
  id: string;
  scopeType: 'user' | 'space';
  spaceId?: string | null;
  sharedViaGrant?: boolean;
  name: string;
  description?: string;
  category?: string;
  targetModules: string[];
  fields: PdfmeTemplateFieldInfo[];
  pageCount?: number;
  updatedAt?: string;
}
