import { useCallback, useEffect, useState } from 'react';
import type { PluginEntityEmbedProps } from '@sidelineos/plugin-sdk';
import {
  Activity,
  Calendar,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  HelpCircle,
  MapPin,
  X,
} from 'lucide-react';
import {
  fetchBootstrap,
  fetchPersonalOverview,
  submitRsvp,
  syncCalendarSnapshotsInSpace,
  syncCalendarSnapshotsInUserScope,
} from '../api/attendanceApi.ts';
import { fetchCalendarEvents } from '../api/calendarApi.ts';
import { buildCalendarEventUrl } from '../services/routing.ts';
import type { AttendanceStatus, EventSummaryView } from '../types.ts';
import {
  CategoryIconBadge,
  STATUS_META,
  formatEventDateOnly,
  formatEventTimeRange,
} from './StatusControls.tsx';

interface OpenRsvpItem {
  eventId: string;
  spaceId: string;
  spaceName?: string;
  title: string;
  category: 'TRAINING' | 'MEETING' | 'GAME' | 'OTHER';
  startsAt: string;
  endsAt: string;
  canRespond: boolean;
  readOnly: boolean;
}

/**
 * Dynamisches Preset `sideline://attendance/preset/open-rsvps` (`allowedSubjectModes: ['viewer']`).
 * Zeigt persönliche offene Rückmeldungen im User- oder Space-Scope mit 1-Klick-Zu-/Absage.
 */
function OpenRsvpsPresetEmbed({
  mode,
  config,
  ctx,
  onOpenFull,
}: PluginEntityEmbedProps) {
  const isEn = ctx.locale.startsWith('en');
  const isUserScope = ctx.activeScope.type === 'user' || !ctx.space;
  const maxItems = mode === 'embed' ? 10 : 4;
  const [items, setItems] = useState<OpenRsvpItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadOpenRsvps = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const now = Date.now() - 3600_000;
      const fromIso = new Date(now).toISOString();
      const toIso = new Date(Date.now() + 60 * 86400_000).toISOString();

      if (isUserScope) {
        const cal = await fetchCalendarEvents({ scopeType: 'user', fromIso, toIso });
        if (cal.available && cal.events.length > 0) {
          await syncCalendarSnapshotsInUserScope(cal.events, ctx.apiFetch).catch(() => {});
        }
        const data = await fetchPersonalOverview(ctx.apiFetch);
        const open = data.events
          .filter((ev) => ev.isInvited && !ev.myResponse && Date.parse(ev.endsAt) >= now)
          .slice(0, maxItems)
          .map((ev) => ({
            eventId: ev.id,
            spaceId: ev.spaceId,
            spaceName: ev.spaceName,
            title: ev.title,
            category: ev.category,
            startsAt: ev.startsAt,
            endsAt: ev.endsAt,
            canRespond: ev.canRespond,
            readOnly:
              ev.spaceStatus === 'ARCHIVED' ||
              ev.spaceStatus === 'LOCKED' ||
              ev.effectiveRole === 'GUEST',
          }));
        setItems(open);
      } else if (ctx.space) {
        const cal = await fetchCalendarEvents({
          scopeType: 'space',
          spaceId: ctx.space.id,
          fromIso,
          toIso,
        });
        if (cal.available && cal.events.length > 0 && !ctx.isReadOnly) {
          await syncCalendarSnapshotsInSpace(ctx.space.id, cal.events, ctx.apiFetch).catch(
            () => {}
          );
        }
        const boot = await fetchBootstrap(ctx.space.id, undefined, ctx.apiFetch);
        const spaceReadOnly = Boolean(
          ctx.isReadOnly ||
            ctx.space.status === 'ARCHIVED' ||
            ctx.space.status === 'LOCKED' ||
            ctx.effectiveRole === 'GUEST'
        );
        const open = boot.events
          .filter((ev) => ev.isInvited && !ev.myResponse && Date.parse(ev.endsAt) >= now)
          .slice(0, maxItems)
          .map((ev) => ({
            eventId: ev.id,
            spaceId: ctx.space!.id,
            title: ev.title,
            category: ev.category,
            startsAt: ev.startsAt,
            endsAt: ev.endsAt,
            canRespond: ev.canRespond,
            readOnly: spaceReadOnly,
          }));
        setItems(open);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Offene Rückmeldungen konnten nicht geladen werden.');
    } finally {
      setLoading(false);
    }
  }, [isUserScope, maxItems, ctx.space, ctx.isReadOnly, ctx.effectiveRole, ctx.apiFetch]);

  useEffect(() => {
    void loadOpenRsvps();
  }, [loadOpenRsvps]);

  async function handleQuickVote(item: OpenRsvpItem, status: AttendanceStatus) {
    if (item.readOnly || !item.canRespond) return;
    setBusyId(item.eventId);
    setError(null);
    try {
      await submitRsvp(
        item.spaceId,
        item.eventId,
        { status, comment: '' },
        isUserScope ? undefined : ctx.apiFetch
      );
      setItems((prev) => prev.filter((e) => e.eventId !== item.eventId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rückmeldung fehlgeschlagen.');
    } finally {
      setBusyId(null);
    }
  }

  function openEvent(item: OpenRsvpItem) {
    const target = buildCalendarEventUrl(item.spaceId, item.eventId);
    if (ctx.navigateToUri) {
      ctx.navigateToUri(target);
    } else if (typeof window !== 'undefined') {
      window.location.assign(target);
    }
  }

  function handleOpenAll() {
    if (onOpenFull) {
      onOpenFull();
    } else {
      ctx.navigateToView('overview');
    }
  }

  const heading =
    config?.titleOverride?.trim() ||
    (isEn ? 'Open Attendance Responses' : 'Offene Rückmeldungen');

  return (
    <div className="sl-attendance-scope">
      <section className="rounded-xl border border-sl-border bg-sl-surface p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-sl-heading truncate">{heading}</h3>
            <p className="text-[11px] text-sl-muted truncate">
              {isUserScope
                ? isEn
                  ? 'Across all your spaces'
                  : 'Über alle deine Bereiche'
                : ctx.space?.name ?? ''}
            </p>
          </div>
          <button
            type="button"
            onClick={handleOpenAll}
            className="text-xs font-medium text-sl-accent hover:underline inline-flex items-center gap-0.5 whitespace-nowrap"
          >
            <span>{isEn ? 'All' : 'Alle'}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {loading ? (
          <p className="text-xs text-sl-muted py-4 text-center">
            {isEn ? 'Loading…' : 'Wird geladen…'}
          </p>
        ) : items.length === 0 ? (
          <div className="rounded-lg border border-sl-border bg-sl-canvas/60 px-3 py-5 text-center space-y-1.5">
            <CheckCircle2 className="w-5 h-5 text-sl-success-text mx-auto" />
            <p className="text-xs font-medium text-sl-heading">
              {isEn ? 'All caught up' : 'Alle Rückmeldungen erledigt'}
            </p>
            <p className="text-[11px] text-sl-muted">
              {isEn
                ? 'No open event invitations waiting for your reply.'
                : 'Aktuell sind keine Termine ohne Rückmeldung offen.'}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-sl-border">
            {items.map((item) => {
              const disabled = item.readOnly || !item.canRespond || busyId === item.eventId;
              return (
                <li
                  key={`${item.spaceId}:${item.eventId}`}
                  className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2.5"
                >
                  <button
                    type="button"
                    onClick={() => openEvent(item)}
                    className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-85 transition-opacity"
                  >
                    <CategoryIconBadge category={item.category} size="sm" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-sl-heading truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-sl-muted truncate font-mono tabular-nums">
                        {item.spaceName ? `${item.spaceName} · ` : ''}
                        {formatEventDateOnly(item.startsAt, ctx.locale)} ·{' '}
                        {formatEventTimeRange(item.startsAt, item.endsAt, ctx.locale)}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => void handleQuickVote(item, 'PRESENT')}
                      aria-label={isEn ? 'Attend' : 'Zusagen'}
                      title={isEn ? 'Present' : 'Anwesend'}
                      className="w-7 h-7 rounded-md border border-sl-success/40 bg-sl-success/10 text-sl-success-text hover:bg-sl-success hover:text-sl-accent-contrast inline-flex items-center justify-center transition-colors disabled:opacity-40"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => void handleQuickVote(item, 'UNCERTAIN')}
                      aria-label={isEn ? 'Uncertain' : 'Unsicher'}
                      title={isEn ? 'Uncertain' : 'Unsicher'}
                      className="w-7 h-7 rounded-md border border-sl-warning-text/40 bg-sl-warning-text/10 text-sl-warning-text hover:bg-sl-warning-text/25 inline-flex items-center justify-center transition-colors disabled:opacity-40"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => void handleQuickVote(item, 'ABSENT')}
                      aria-label={isEn ? 'Decline' : 'Absagen'}
                      title={isEn ? 'Absent' : 'Abwesend'}
                      className="w-7 h-7 rounded-md border border-sl-danger/40 bg-sl-danger/10 text-sl-danger-text hover:bg-sl-danger hover:text-sl-accent-contrast inline-flex items-center justify-center transition-colors disabled:opacity-40"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {error && <p className="text-[11px] text-sl-danger-text">{error}</p>}
      </section>
    </div>
  );
}

/**
 * Dynamisches Preset `sideline://attendance/preset/next-event-status` (`allowedSubjectModes: ['space']`).
 * Zeigt aggregierte Anwesenheitszähler für den nächsten anstehenden Termin im Space.
 */
function NextEventStatusPresetEmbed({
  mode,
  config,
  resolved,
  ctx,
  onOpenFull,
}: PluginEntityEmbedProps) {
  const isEn = ctx.locale.startsWith('en');
  const space = ctx.space;
  const [nextEvent, setNextEvent] = useState<EventSummaryView | null>(null);
  const [loading, setLoading] = useState(Boolean(space));
  const [busyRsvp, setBusyRsvp] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const spaceReadOnly = Boolean(
    ctx.isReadOnly ||
      !space ||
      space.status === 'ARCHIVED' ||
      space.status === 'LOCKED' ||
      ctx.effectiveRole === 'GUEST'
  );

  const loadNextEvent = useCallback(async () => {
    if (!space) {
      setNextEvent(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const now = Date.now() - 3600_000;
      const fromIso = new Date(now).toISOString();
      const toIso = new Date(Date.now() + 90 * 86400_000).toISOString();

      const cal = await fetchCalendarEvents({
        scopeType: 'space',
        spaceId: space.id,
        fromIso,
        toIso,
      });
      if (cal.available && cal.events.length > 0 && !spaceReadOnly) {
        await syncCalendarSnapshotsInSpace(space.id, cal.events, ctx.apiFetch).catch(() => {});
      }

      const boot = await fetchBootstrap(space.id, undefined, ctx.apiFetch);
      const upcoming = boot.events.find(
        (ev) => ev.eventStatus !== 'CANCELLED' && Date.parse(ev.endsAt) >= now
      );
      setNextEvent(upcoming ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status konnte nicht geladen werden.');
    } finally {
      setLoading(false);
    }
  }, [space, spaceReadOnly, ctx.apiFetch]);

  useEffect(() => {
    void loadNextEvent();
  }, [loadNextEvent]);

  async function handleQuickVote(status: AttendanceStatus) {
    if (!space || !nextEvent || spaceReadOnly || !nextEvent.canRespond) return;
    setBusyRsvp(true);
    setError(null);
    try {
      await submitRsvp(space.id, nextEvent.id, { status, comment: '' }, ctx.apiFetch);
      await loadNextEvent();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rückmeldung fehlgeschlagen.');
    } finally {
      setBusyRsvp(false);
    }
  }

  function openEvent() {
    if (!space || !nextEvent) {
      if (onOpenFull) onOpenFull();
      else ctx.navigateToView('overview');
      return;
    }
    const target = buildCalendarEventUrl(space.id, nextEvent.id);
    if (ctx.navigateToUri) {
      ctx.navigateToUri(target);
    } else if (typeof window !== 'undefined') {
      window.location.assign(target);
    }
  }

  const heading =
    config?.titleOverride?.trim() ||
    (isEn ? 'Next Event Attendance' : 'Status nächster Termin');

  if (!space) {
    return (
      <div className="sl-attendance-scope">
        <section className="rounded-xl border border-sl-border bg-sl-surface p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-sl-heading">
            <Activity className="w-4 h-4 text-sl-accent shrink-0" />
            <span>{heading}</span>
          </div>
          <p className="text-xs text-sl-muted">
            {isEn
              ? 'Available inside a space hub.'
              : 'Dieses Preset ist in einem Bereich (Space-Hub) verfügbar.'}
          </p>
        </section>
      </div>
    );
  }

  const counts = nextEvent?.counts;
  const total = counts
    ? Math.max(
        counts.invited,
        counts.present + counts.inactive + counts.uncertain + counts.absent
      )
    : 0;
  const attending = counts ? counts.present : 0;
  const attendingPct = total > 0 ? Math.round((attending / total) * 100) : 0;
  const uncertainPct = total > 0 && counts ? Math.round((counts.uncertain / total) * 100) : 0;
  const absentPct = total > 0 && counts ? Math.round((counts.absent / total) * 100) : 0;

  return (
    <div className="sl-attendance-scope">
      <section className="rounded-xl border border-sl-border bg-sl-surface p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-sl-heading truncate">{heading}</h3>
            <p className="text-[11px] text-sl-muted truncate">{space.name}</p>
          </div>
          <button
            type="button"
            onClick={openEvent}
            className="text-xs font-medium text-sl-accent hover:underline inline-flex items-center gap-0.5 whitespace-nowrap"
          >
            <span>{isEn ? 'Details' : 'Details'}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {loading && !nextEvent ? (
          resolved?.summaryFields && resolved.summaryFields.length > 0 ? (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-sl-heading truncate">{resolved.title}</div>
              {resolved.subtitle && (
                <div className="text-[11px] text-sl-muted truncate">{resolved.subtitle}</div>
              )}
              <div className="grid grid-cols-3 gap-2">
                {resolved.summaryFields.slice(0, 6).map((field) => (
                  <div
                    key={field.label}
                    className="rounded-lg border border-sl-border bg-sl-canvas/70 px-2.5 py-2 text-center"
                  >
                    <div className="text-sm font-semibold font-mono tabular-nums text-sl-heading">
                      {field.value}
                    </div>
                    <div className="text-[10px] text-sl-muted truncate">{field.label}</div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs text-sl-muted py-4 text-center">
              {isEn ? 'Loading…' : 'Wird geladen…'}
            </p>
          )
        ) : !nextEvent || !counts ? (
          <div className="rounded-lg border border-sl-border bg-sl-canvas/60 px-3 py-5 text-center space-y-1.5">
            <Calendar className="w-5 h-5 text-sl-muted mx-auto" />
            <p className="text-xs font-medium text-sl-heading">
              {isEn ? 'No upcoming event' : 'Kein anstehender Termin'}
            </p>
            <p className="text-[11px] text-sl-muted">
              {isEn
                ? 'Schedule an event in the calendar to track attendance.'
                : 'Lege einen Termin im Kalender an, um Rückmeldungen zu erfassen.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              onClick={openEvent}
              className="w-full flex items-start justify-between gap-2.5 text-left hover:opacity-90 transition-opacity"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <CategoryIconBadge category={nextEvent.category} size="sm" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-sl-heading truncate">
                    {nextEvent.title}
                  </div>
                  <div className="text-[11px] text-sl-muted flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                      <Clock className="w-3 h-3 shrink-0" />
                      {formatEventDateOnly(nextEvent.startsAt, ctx.locale)} ·{' '}
                      {formatEventTimeRange(nextEvent.startsAt, nextEvent.endsAt, ctx.locale)}
                    </span>
                    {nextEvent.location && (
                      <span className="inline-flex items-center gap-1 truncate">
                        <MapPin className="w-3 h-3 shrink-0" />
                        {nextEvent.location}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <span className="text-xs font-semibold font-mono tabular-nums text-sl-success-text shrink-0">
                {attending}/{total}
              </span>
            </button>

            <div
              className="h-2 w-full rounded-full overflow-hidden bg-sl-canvas border border-sl-border flex"
              role="img"
              aria-label={`${attending} anwesend, ${counts.uncertain} unsicher, ${counts.absent} abgesagt, ${counts.unanswered} offen`}
            >
              {attendingPct > 0 && (
                <div className="h-full bg-sl-success" style={{ width: `${attendingPct}%` }} />
              )}
              {uncertainPct > 0 && (
                <div className="h-full bg-sl-warning-text" style={{ width: `${uncertainPct}%` }} />
              )}
              {absentPct > 0 && (
                <div className="h-full bg-sl-danger" style={{ width: `${absentPct}%` }} />
              )}
            </div>

            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="rounded-lg border border-sl-border bg-sl-canvas/70 px-2 py-1.5">
                <div className="text-sm font-semibold font-mono tabular-nums text-sl-success-text">
                  {attending}
                </div>
                <div className="text-[10px] text-sl-muted">
                  {isEn ? 'Attending' : 'Dabei'}
                </div>
              </div>
              <div className="rounded-lg border border-sl-border bg-sl-canvas/70 px-2 py-1.5">
                <div className="text-sm font-semibold font-mono tabular-nums text-sl-warning-text">
                  {counts.uncertain}
                </div>
                <div className="text-[10px] text-sl-muted">
                  {isEn ? 'Uncertain' : 'Unsicher'}
                </div>
              </div>
              <div className="rounded-lg border border-sl-border bg-sl-canvas/70 px-2 py-1.5">
                <div className="text-sm font-semibold font-mono tabular-nums text-sl-danger-text">
                  {counts.absent}
                </div>
                <div className="text-[10px] text-sl-muted">
                  {isEn ? 'Absent' : 'Absage'}
                </div>
              </div>
              <div className="rounded-lg border border-sl-border bg-sl-canvas/70 px-2 py-1.5">
                <div className="text-sm font-semibold font-mono tabular-nums text-sl-heading">
                  {counts.unanswered}
                </div>
                <div className="text-[10px] text-sl-muted">
                  {isEn ? 'Open' : 'Offen'}
                </div>
              </div>
            </div>

            {mode === 'embed' && nextEvent.isInvited && (
              <div className="pt-2 border-t border-sl-border flex items-center justify-between gap-2">
                <span className="text-[11px] text-sl-muted">
                  {nextEvent.myResponse
                    ? `${isEn ? 'Your status:' : 'Dein Status:'} ${
                        isEn
                          ? STATUS_META[nextEvent.myResponse.status].labelEn
                          : STATUS_META[nextEvent.myResponse.status].labelDe
                      }`
                    : isEn
                      ? 'Your reply is still open'
                      : 'Deine Rückmeldung ist noch offen'}
                </span>
                {!spaceReadOnly && nextEvent.canRespond && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={busyRsvp}
                      onClick={() => void handleQuickVote('PRESENT')}
                      aria-label={isEn ? 'Attend' : 'Zusagen'}
                      className="w-7 h-7 rounded-md border border-sl-success/40 bg-sl-success/10 text-sl-success-text hover:bg-sl-success hover:text-sl-accent-contrast inline-flex items-center justify-center transition-colors disabled:opacity-40"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busyRsvp}
                      onClick={() => void handleQuickVote('UNCERTAIN')}
                      aria-label={isEn ? 'Uncertain' : 'Unsicher'}
                      className="w-7 h-7 rounded-md border border-sl-warning-text/40 bg-sl-warning-text/10 text-sl-warning-text hover:bg-sl-warning-text/25 inline-flex items-center justify-center transition-colors disabled:opacity-40"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busyRsvp}
                      onClick={() => void handleQuickVote('ABSENT')}
                      aria-label={isEn ? 'Decline' : 'Absagen'}
                      className="w-7 h-7 rounded-md border border-sl-danger/40 bg-sl-danger/10 text-sl-danger-text hover:bg-sl-danger hover:text-sl-accent-contrast inline-flex items-center justify-center transition-colors disabled:opacity-40"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {error && <p className="text-[11px] text-sl-danger-text">{error}</p>}
      </section>
    </div>
  );
}

/**
 * SDK v3.0 `EntityEmbed`-Komponente (`ui:entity-embed`, Säule 1).
 * Rendert die dynamischen Presets `open-rsvps` (`viewer`) und `next-event-status` (`space`).
 */
export function AttendanceEntityEmbed(props: PluginEntityEmbedProps) {
  if (props.entityType === 'preset' && props.entityId === 'open-rsvps') {
    return <OpenRsvpsPresetEmbed {...props} />;
  }
  if (props.entityType === 'preset' && props.entityId === 'next-event-status') {
    return <NextEventStatusPresetEmbed {...props} />;
  }

  return (
    <div className="sl-attendance-scope">
      <div className="rounded-xl border border-sl-border bg-sl-surface p-4 space-y-1">
        <div className="text-sm font-semibold text-sl-heading">
          {props.resolved?.title ?? props.config?.titleOverride ?? 'Anwesenheit'}
        </div>
        {props.resolved?.subtitle && (
          <div className="text-xs text-sl-muted">{props.resolved.subtitle}</div>
        )}
      </div>
    </div>
  );
}
