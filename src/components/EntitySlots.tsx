import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PluginEntitySlotProps, SpaceRolle } from '@sidelineos/plugin-sdk';
import {
  AlertCircle,
  Check,
  Clock,
  Lock,
  Radio,
  Save,
  Settings2,
  Users,
  X,
} from 'lucide-react';
import {
  ensureEntityDetail,
  fetchEntityBadgeSummaryBatched,
  saveCheckIn,
  submitRsvp,
  updateEntityRules,
} from '../api/attendanceApi.ts';
import { buildEventPdfmeInputs } from '../services/stats.ts';
import {
  buildCalendarEventUri,
  extractEventIdFromUri,
  isStaffRole,
  normalizeCalendarStatus,
  type AttendanceStatus,
  type CalendarEventSnapshot,
  type CheckInStatus,
  type EntityBadgeSummary,
  type EventDetailView,
} from '../types.ts';
import { PdfmeExportMenu } from './PdfmeExportMenu.tsx';
import {
  STATUS_META,
  StatusSegmentedPicker,
  formatDeadlineLabel,
  formatTargetSummary,
} from './StatusControls.tsx';

function snapshotFromEntitySlot(props: PluginEntitySlotProps): CalendarEventSnapshot {
  const meta = props.entityMeta ?? {};
  const eventId = extractEventIdFromUri(props.entityUri);
  const spaceId = String(meta.spaceId ?? props.ctx.space?.id ?? '').trim();

  return {
    eventId,
    entityUri: buildCalendarEventUri(eventId),
    spaceId,
    title: String(meta.title ?? 'Termin').trim() || 'Termin',
    description: typeof meta.description === 'string' ? meta.description : '',
    category: typeof meta.category === 'string' ? meta.category : 'TRAINING',
    location: typeof meta.location === 'string' ? meta.location : '',
    startsAt: String(meta.startsAt ?? meta.starts_at ?? new Date().toISOString()),
    endsAt: String(meta.endsAt ?? meta.ends_at ?? meta.startsAt ?? new Date().toISOString()),
    status: normalizeCalendarStatus(meta.status),
  };
}

function CardBadgeSlot({
  spaceId,
  eventId,
  ctx,
}: {
  spaceId: string;
  eventId: string;
  ctx: PluginEntitySlotProps['ctx'];
}) {
  const [summary, setSummary] = useState<EntityBadgeSummary | null>(null);
  const isEn = ctx.locale.startsWith('en');

  useEffect(() => {
    let active = true;
    void fetchEntityBadgeSummaryBatched(spaceId, eventId, ctx.apiFetch).then((res) => {
      if (active) setSummary(res);
    });
    return () => {
      active = false;
    };
  }, [spaceId, eventId, ctx.apiFetch]);

  if (!summary) return null;

  const statusMeta = summary.myStatus ? STATUS_META[summary.myStatus] : null;
  const StatusIcon = statusMeta?.Icon ?? AlertCircle;

  return (
    <span className="sl-attendance-scope inline-flex items-center gap-2 text-[11px] font-medium">
      <span
        className={`inline-flex items-center gap-1 ${
          statusMeta
            ? statusMeta.textClass
            : summary.isInvited
              ? 'text-sl-warning-text'
              : 'text-sl-muted'
        }`}
      >
        <StatusIcon className="w-3 h-3 shrink-0" />
        <span>
          {statusMeta
            ? isEn
              ? statusMeta.labelEn
              : statusMeta.labelDe
            : summary.isInvited
              ? isEn
                ? 'Open'
                : 'Offen'
              : isEn
                ? 'Info'
                : 'Info'}
        </span>
      </span>
      {summary.counts.invited > 0 && (
        <span className="font-mono tabular-nums text-sl-muted">
          {summary.counts.present}/{summary.counts.invited}
        </span>
      )}
    </span>
  );
}

function DetailEntitySlot({ props }: { props: PluginEntitySlotProps }) {
  const { ctx } = props;
  const isEn = ctx.locale.startsWith('en');
  const snapshot = useMemo(() => snapshotFromEntitySlot(props), [props]);
  const spaceId = snapshot.spaceId || ctx.space?.id || '';
  const isStaff = isStaffRole(ctx.effectiveRole);
  const isReadOnly = Boolean(
    ctx.isReadOnly ||
      ctx.space?.status === 'ARCHIVED' ||
      ctx.space?.status === 'LOCKED' ||
      ctx.effectiveRole === 'GUEST'
  );

  const [detail, setDetail] = useState<EventDetailView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [rsvpBusy, setRsvpBusy] = useState(false);
  const [checkinBusyUser, setCheckinBusyUser] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | AttendanceStatus | 'UNANSWERED'>('ALL');
  const [showRules, setShowRules] = useState(false);
  const [rulesTargetAll, setRulesTargetAll] = useState(true);
  const [rulesCutoff, setRulesCutoff] = useState('');
  const [rulesBusy, setRulesBusy] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!spaceId || !snapshot.eventId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await ensureEntityDetail(spaceId, snapshot, ctx.apiFetch);
      setDetail(data);
      setComment(data.event.myResponse?.comment ?? '');
      setRulesTargetAll(data.event.targetAll);
      setRulesCutoff(
        data.event.cutoffMinutesOverride !== null
          ? String(data.event.cutoffMinutesOverride)
          : ''
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Anwesenheit konnte nicht geladen werden.');
    } finally {
      setLoading(false);
    }
  }, [spaceId, snapshot, ctx.apiFetch]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  if (!spaceId) {
    return null;
  }

  async function handleRsvp(status: AttendanceStatus) {
    if (!detail || isReadOnly) return;
    setRsvpBusy(true);
    setError(null);
    try {
      await submitRsvp(
        spaceId,
        detail.event.id,
        { status, comment: comment.trim(), eventSnapshot: snapshot },
        ctx.apiFetch
      );
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rückmeldung fehlgeschlagen.');
    } finally {
      setRsvpBusy(false);
    }
  }

  async function handleCheckIn(userUuid: string, actualStatus: CheckInStatus) {
    if (!detail || isReadOnly || !isStaff) return;
    setCheckinBusyUser(userUuid);
    setError(null);
    try {
      await saveCheckIn(spaceId, detail.event.id, { userUuid, actualStatus }, ctx.apiFetch);
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check-In fehlgeschlagen.');
    } finally {
      setCheckinBusyUser(null);
    }
  }

  async function handleSaveRules(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || isReadOnly || !isStaff) return;
    setRulesBusy(true);
    setError(null);
    try {
      const parsedCutoff = rulesCutoff.trim() === '' ? null : Math.max(0, Number(rulesCutoff));
      const updated = await updateEntityRules(
        spaceId,
        detail.event.id,
        {
          targetAll: rulesTargetAll,
          cutoffMinutesOverride: Number.isFinite(parsedCutoff as number) ? parsedCutoff : null,
        },
        ctx.apiFetch
      );
      setDetail(updated);
      setShowRules(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Regeln konnten nicht gespeichert werden.');
    } finally {
      setRulesBusy(false);
    }
  }

  if (loading && !detail) {
    return (
      <div className="sl-attendance-scope rounded-xl border border-sl-border bg-sl-surface p-4 text-xs text-sl-muted">
        {isEn ? 'Loading attendance…' : 'Anwesenheit wird geladen…'}
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="sl-attendance-scope rounded-xl border border-sl-border bg-sl-surface p-4 text-xs text-sl-danger-text">
        {error ?? (isEn ? 'Attendance unavailable.' : 'Anwesenheit nicht verfügbar.')}
      </div>
    );
  }

  const { event, participants, responsesHiddenForRole, liveCheckinEnabled } = detail;
  const canRespond = !isReadOnly && event.canRespond;

  const filteredParticipants = participants.filter((p) => {
    if (statusFilter === 'ALL') return true;
    if (statusFilter === 'UNANSWERED') return p.response === null;
    return p.response?.status === statusFilter;
  });

  const targetSummary = formatTargetSummary(event, ctx.locale);

  return (
    <div className="sl-attendance-scope space-y-4">
      <section className="rounded-xl border border-sl-border bg-sl-surface p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-sl-heading">
              {isEn ? 'Attendance & RSVP' : 'Anwesenheit & Rückmeldung'}
            </h3>
            <p className="text-[11px] text-sl-muted">
              {targetSummary} ·{' '}
              <span className="font-mono tabular-nums">
                {event.counts.present}/{event.counts.invited}{' '}
                {isEn ? 'attending' : 'zugesagt'}
              </span>
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            {isStaff && !isReadOnly && (
              <button
                type="button"
                onClick={() => setShowRules((prev) => !prev)}
                className="min-h-[32px] px-2.5 py-1 rounded-lg border border-sl-border bg-sl-canvas hover:bg-sl-elevated text-[11px] font-medium text-sl-heading inline-flex items-center gap-1"
              >
                <Settings2 className="w-3.5 h-3.5 text-sl-muted" />
                <span>{isEn ? 'Rules' : 'Regeln'}</span>
              </button>
            )}

            <PdfmeExportMenu
              activeScopeType="space"
              spaceId={spaceId}
              fileName={`anwesenheit-${event.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
              buildInputs={() =>
                buildEventPdfmeInputs({
                  detail,
                  spaceName: ctx.space?.name ?? 'Space',
                  locale: ctx.locale,
                })
              }
              locale={ctx.locale}
              apiFetch={ctx.apiFetch}
              navigateToUri={ctx.navigateToUri}
              compact
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-sl-muted">
          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
            <Clock className="w-3 h-3 text-sl-subtle" />
            {isEn ? 'Deadline:' : 'Frist:'}{' '}
            {formatDeadlineLabel(event.cutoffDeadlineAt, ctx.locale)}
          </span>
          {event.isCutoffLockedForPlayers && (
            <span className="inline-flex items-center gap-1 text-sl-warning-text font-medium">
              <Lock className="w-3 h-3" />
              {isEn ? 'Deadline passed' : 'Frist abgelaufen'}
            </span>
          )}
        </div>

        {showRules && isStaff && (
          <form
            onSubmit={handleSaveRules}
            className="rounded-lg border border-sl-border bg-sl-canvas/70 p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-sl-heading">
                {isEn ? 'Event Attendance Rules' : 'Terminregeln (Anwesenheit)'}
              </span>
              <button
                type="button"
                onClick={() => setShowRules(false)}
                className="text-sl-muted hover:text-sl-heading"
                aria-label={isEn ? 'Close' : 'Schließen'}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <label className="flex items-center gap-2 text-xs text-sl-primary cursor-pointer">
              <input
                type="checkbox"
                checked={rulesTargetAll}
                onChange={(e) => setRulesTargetAll(e.target.checked)}
                className="accent-sl-accent"
              />
              <span>{isEn ? 'Invite entire space' : 'Gesamten Space einladen'}</span>
            </label>

            <label className="block space-y-1 text-[11px] text-sl-muted">
              <span>
                {isEn
                  ? 'Cutoff override in minutes (empty = Space default)'
                  : 'Abweichende Rückmeldefrist in Minuten (leer = Space-Standard)'}
              </span>
              <input
                type="number"
                min={0}
                max={43200}
                value={rulesCutoff}
                onChange={(e) => setRulesCutoff(e.target.value)}
                placeholder={String(event.effectiveCutoffMinutes)}
                className="w-full min-h-[34px] px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-sl-border bg-sl-surface text-sl-heading"
              />
            </label>

            <button
              type="submit"
              disabled={rulesBusy}
              className="min-h-[32px] px-3 py-1 rounded-lg bg-sl-accent hover:bg-sl-accent-hover text-sl-accent-contrast text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isEn ? 'Save rules' : 'Regeln speichern'}</span>
            </button>
          </form>
        )}

        {event.isInvited ? (
          <div className="space-y-2.5">
            <StatusSegmentedPicker
              value={event.myResponse?.status ?? null}
              disabled={!canRespond}
              busy={rsvpBusy}
              size="sm"
              locale={ctx.locale}
              onSelect={handleRsvp}
            />
            <input
              type="text"
              value={comment}
              disabled={!canRespond}
              onChange={(e) => setComment(e.target.value)}
              placeholder={
                isEn ? 'Optional note (e.g. arriving late)…' : 'Optionaler Hinweis (z. B. komme später)…'
              }
              className="w-full min-h-[34px] px-3 py-1.5 text-xs rounded-lg border border-sl-border bg-sl-canvas text-sl-heading placeholder:text-sl-subtle disabled:opacity-50"
            />
          </div>
        ) : (
          <p className="text-xs text-sl-muted">
            {isEn
              ? 'You are not part of the invited target group for this event.'
              : 'Du bist für diesen Termin nicht als Zielgruppe eingeladen.'}
          </p>
        )}

        {error && <p className="text-xs text-sl-danger-text">{error}</p>}
      </section>

      <section className="rounded-xl border border-sl-border bg-sl-surface overflow-hidden">
        <div className="px-4 py-3 border-b border-sl-border flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-sl-heading">
            <Users className="w-3.5 h-3.5 text-sl-muted" />
            <span>{isEn ? 'Participants' : 'Teilnehmerstatus'}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
            <span className="text-sl-success-text">{event.counts.present} ✓</span>
            <span className="text-sl-primary">{event.counts.inactive} ⏸</span>
            <span className="text-sl-warning-text">{event.counts.uncertain} ?</span>
            <span className="text-sl-danger-text">{event.counts.absent} ✕</span>
            <span className="text-sl-muted">{event.counts.unanswered} ○</span>
          </div>
        </div>

        {responsesHiddenForRole ? (
          <div className="p-4 text-xs text-sl-muted">
            {isEn
              ? 'Individual responses are visible to Staff & Space-Admins only.'
              : 'Einzelne Rückmeldungen sind laut Space-Einstellung nur für Staff und Space-Admins sichtbar.'}
          </div>
        ) : (
          <>
            <div className="px-4 py-2 border-b border-sl-border bg-sl-canvas/50 flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'ALL', label: isEn ? 'All' : 'Alle' },
                  { id: 'PRESENT', label: isEn ? 'Present' : 'Anwesend' },
                  { id: 'INACTIVE', label: isEn ? 'Inactive' : 'Inaktiv' },
                  { id: 'UNCERTAIN', label: isEn ? 'Uncertain' : 'Unsicher' },
                  { id: 'ABSENT', label: isEn ? 'Absent' : 'Abwesend' },
                  { id: 'UNANSWERED', label: isEn ? 'Open' : 'Offen' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                    statusFilter === tab.id
                      ? 'bg-sl-accent text-sl-accent-contrast'
                      : 'text-sl-muted hover:text-sl-heading hover:bg-sl-elevated'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <ul className="divide-y divide-sl-border max-h-80 overflow-y-auto">
              {filteredParticipants.length === 0 ? (
                <li className="px-4 py-5 text-center text-xs text-sl-muted">
                  {isEn ? 'No participants in this filter.' : 'Keine Einträge für diesen Filter.'}
                </li>
              ) : (
                filteredParticipants.map((entry) => {
                  const meta = entry.response ? STATUS_META[entry.response.status] : null;
                  const canLiveCheckIn = isStaff && liveCheckinEnabled && !isReadOnly;
                  return (
                    <li
                      key={entry.member.userUuid}
                      className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-sl-heading truncate">
                          {entry.member.trikotNummer ? `#${entry.member.trikotNummer} ` : ''}
                          {entry.member.vollerName}
                        </div>
                        <div className="text-[11px] text-sl-muted truncate">
                          {entry.response?.comment
                            ? entry.response.comment
                            : [entry.member.position, entry.member.tags.join(', ')]
                                .filter(Boolean)
                                .join(' · ') || formatRoleShort(entry.member.rolle)}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-[11px] font-medium ${
                            meta ? meta.textClass : 'text-sl-muted'
                          }`}
                        >
                          {meta
                            ? isEn
                              ? meta.labelEn
                              : meta.labelDe
                            : isEn
                              ? 'Open'
                              : 'Offen'}
                        </span>

                        {canLiveCheckIn && (
                          <div
                            className="inline-flex items-center gap-0.5 border-l border-sl-border pl-2"
                            title={isEn ? 'Live Check-In' : 'Live-Check-In'}
                          >
                            <Radio className="w-3 h-3 text-sl-subtle mr-0.5" />
                            {(['PRESENT', 'ABSENT'] as CheckInStatus[]).map((ciStatus) => {
                              const active = entry.checkin?.actualStatus === ciStatus;
                              return (
                                <button
                                  key={ciStatus}
                                  type="button"
                                  disabled={checkinBusyUser === entry.member.userUuid}
                                  onClick={() => handleCheckIn(entry.member.userUuid, ciStatus)}
                                  className={`w-6 h-6 rounded border inline-flex items-center justify-center transition-colors ${
                                    active
                                      ? ciStatus === 'PRESENT'
                                        ? 'bg-sl-success border-sl-success text-white'
                                        : 'bg-sl-danger border-sl-danger text-white'
                                      : 'border-sl-border bg-sl-canvas text-sl-muted hover:text-sl-heading'
                                  }`}
                                  aria-label={
                                    ciStatus === 'PRESENT' ? 'Check-In Anwesend' : 'Check-In Abwesend'
                                  }
                                >
                                  {ciStatus === 'PRESENT' ? (
                                    <Check className="w-3 h-3" />
                                  ) : (
                                    <X className="w-3 h-3" />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })
              )}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

function formatRoleShort(role: SpaceRolle): string {
  if (role === 'SPACE_ADMIN') return 'Admin';
  if (role === 'STAFF') return 'Staff';
  if (role === 'GUEST') return 'Gast';
  return 'Mitglied';
}

export function AttendanceEntitySlot(props: PluginEntitySlotProps) {
  if (props.slotId === 'calendar.event.card.badges') {
    const spaceId = String(props.entityMeta?.spaceId ?? props.ctx.space?.id ?? '').trim();
    const eventId = extractEventIdFromUri(props.entityUri);
    if (!spaceId || !eventId) return null;
    return <CardBadgeSlot spaceId={spaceId} eventId={eventId} ctx={props.ctx} />;
  }

  return <DetailEntitySlot props={props} />;
}
