import { useCallback, useEffect, useState } from 'react';
import type { PluginHomeWidgetProps } from '@sidelineos/plugin-sdk';
import { Check, CheckCircle2, ChevronRight, HelpCircle, X } from 'lucide-react';
import {
  fetchBootstrap,
  fetchPersonalOverview,
  submitRsvp,
  syncCalendarSnapshotsInSpace,
  syncCalendarSnapshotsInUserScope,
} from '../api/attendanceApi.ts';
import { fetchCalendarEvents } from '../api/calendarApi.ts';
import { buildCalendarEventUrl } from '../services/routing.ts';
import type { AttendanceStatus } from '../types.ts';
import {
  CategoryIconBadge,
  formatEventDateOnly,
  formatEventTimeRange,
} from './StatusControls.tsx';

interface WidgetOpenEvent {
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
 * SDK v3.0 Start-Hub HomeWidget (`id: "open-rsvps"`, Scopes: `user` und `space`).
 * Zeigt offene Rückmeldungen mit 1-Klick-Zu-/Absage.
 */
export function AttendanceHomeWidget({ ctx }: PluginHomeWidgetProps) {
  const isEn = ctx.locale.startsWith('en');
  const isUserScope = ctx.activeScope.type === 'user' || !ctx.space;
  const [items, setItems] = useState<WidgetOpenEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadWidget = useCallback(async () => {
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
          .slice(0, 4)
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
          .slice(0, 4)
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
      setError(err instanceof Error ? err.message : 'Widget konnte nicht geladen werden.');
    } finally {
      setLoading(false);
    }
  }, [isUserScope, ctx.space, ctx.isReadOnly, ctx.effectiveRole, ctx.apiFetch]);

  useEffect(() => {
    void loadWidget();
  }, [loadWidget]);

  async function handleQuickVote(item: WidgetOpenEvent, status: AttendanceStatus) {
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

  function openEvent(item: WidgetOpenEvent) {
    const target = buildCalendarEventUrl(item.spaceId, item.eventId);
    if (ctx.navigateToUri) {
      ctx.navigateToUri(target);
    } else if (typeof window !== 'undefined') {
      window.location.assign(target);
    }
  }

  return (
    <div className="sl-attendance-scope">
      <section className="rounded-xl border border-sl-border bg-sl-surface p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-sl-heading">
              {isEn ? 'Open Attendance Responses' : 'Offene Rückmeldungen'}
            </h3>
            <p className="text-[11px] text-sl-muted">
              {isUserScope
                ? isEn
                  ? 'Across all your spaces'
                  : 'Über alle deine Spaces'
                : ctx.space?.name ?? ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => ctx.navigateToView('overview')}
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
                      className="w-7 h-7 rounded-md border border-sl-success/40 bg-sl-success/10 text-sl-success-text hover:bg-sl-success hover:text-white inline-flex items-center justify-center transition-colors disabled:opacity-40"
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
                      className="w-7 h-7 rounded-md border border-sl-danger/40 bg-sl-danger/10 text-sl-danger-text hover:bg-sl-danger hover:text-white inline-flex items-center justify-center transition-colors disabled:opacity-40"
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
