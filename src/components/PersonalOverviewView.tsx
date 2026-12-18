import { useMemo, useState } from 'react';
import type { MemberSpaceSummary } from '@sidelineos/plugin-sdk';
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ExternalLink,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import { buildCalendarEventUrl, buildCalendarHomeUrl } from '../services/routing.ts';
import type { AttendanceStatus, PersonalEventAttendanceItem } from '../types.ts';
import {
  CategoryIconBadge,
  STATUS_META,
  StatusSegmentedPicker,
  formatCategoryLabel,
  formatDeadlineLabel,
  formatEventDateOnly,
  formatEventTimeRange,
} from './StatusControls.tsx';

export function PersonalOverviewView({
  events,
  spaces,
  calendarAvailable,
  locale = 'de',
  busyEventId,
  onQuickRsvp,
  onRefresh,
  navigateToUri,
}: {
  events: PersonalEventAttendanceItem[];
  spaces: readonly MemberSpaceSummary[];
  calendarAvailable: boolean;
  locale?: string;
  busyEventId: string | null;
  onQuickRsvp: (item: PersonalEventAttendanceItem, status: AttendanceStatus) => Promise<void>;
  onRefresh: () => Promise<void>;
  navigateToUri?: (uriOrPath: string) => void;
}) {
  const isEn = locale.startsWith('en');
  const [selectedSpaceId, setSelectedSpaceId] = useState<string>('ALL');
  const [onlyOpen, setOnlyOpen] = useState(false);

  const visibleEvents = useMemo(() => {
    const now = Date.now() - 6 * 60 * 60 * 1000;
    return events
      .filter((ev) => Date.parse(ev.endsAt || ev.startsAt) >= now)
      .filter((ev) => (selectedSpaceId === 'ALL' ? true : ev.spaceId === selectedSpaceId))
      .filter((ev) => (onlyOpen ? ev.isInvited && !ev.myResponse : true))
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  }, [events, selectedSpaceId, onlyOpen]);

  const openCount = useMemo(
    () => events.filter((ev) => ev.isInvited && !ev.myResponse).length,
    [events]
  );

  function openPath(path: string) {
    if (navigateToUri) {
      navigateToUri(path);
    } else if (typeof window !== 'undefined') {
      window.location.assign(path);
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-sl-heading">
            {isEn ? 'My Attendance' : 'Meine Anwesenheiten'}
          </h1>
          <p className="text-xs text-sl-muted">
            {isEn
              ? `Aggregated across ${spaces.length} space(s) · ${openCount} open response(s)`
              : `Aggregiert über ${spaces.length} Space(s) · ${openCount} offene Rückmeldung(en)`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void onRefresh()}
            className="min-h-[36px] px-3 py-1.5 rounded-lg border border-sl-border bg-sl-surface hover:bg-sl-elevated text-xs font-medium text-sl-heading inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5 text-sl-muted" />
            <span>{isEn ? 'Refresh' : 'Aktualisieren'}</span>
          </button>

          {calendarAvailable && (
            <button
              type="button"
              onClick={() => openPath(buildCalendarHomeUrl())}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-sl-accent hover:bg-sl-accent-hover text-xs font-semibold text-sl-accent-contrast inline-flex items-center gap-1.5"
            >
              <CalendarDays className="w-3.5 h-3.5" />
              <span>{isEn ? 'Open Calendar' : 'Zum Kalender'}</span>
            </button>
          )}
        </div>
      </header>

      {!calendarAvailable && (
        <div className="rounded-xl border border-sl-border bg-sl-surface px-4 py-3.5 flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-sl-warning-text shrink-0 mt-0.5" />
          <div className="space-y-0.5 text-xs">
            <div className="font-semibold text-sl-heading">
              {isEn ? 'SidelineOS-calendar is not active' : 'SidelineOS-calendar ist nicht aktiv'}
            </div>
            <p className="text-sl-muted">
              {isEn
                ? 'Showing previously linked events. Enable SidelineOS-calendar in your spaces to sync new upcoming events.'
                : 'Es werden bereits verknüpfte Termine angezeigt. Aktiviere SidelineOS-calendar in deinen Spaces, um neue Termine automatisch zu synchronisieren.'}
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedSpaceId('ALL')}
            className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-medium border transition-colors ${
              selectedSpaceId === 'ALL'
                ? 'bg-sl-accent border-sl-accent text-sl-accent-contrast'
                : 'bg-sl-surface border-sl-border text-sl-muted hover:text-sl-heading'
            }`}
          >
            {isEn ? 'All Spaces' : 'Alle Spaces'}
          </button>
          {spaces.map((sp) => (
            <button
              key={sp.spaceId}
              type="button"
              onClick={() => setSelectedSpaceId(sp.spaceId)}
              className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 transition-colors ${
                selectedSpaceId === sp.spaceId
                  ? 'bg-sl-accent border-sl-accent text-sl-accent-contrast'
                  : 'bg-sl-surface border-sl-border text-sl-muted hover:text-sl-heading'
              }`}
            >
              <span>{sp.name}</span>
            </button>
          ))}
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-sl-primary cursor-pointer">
          <input
            type="checkbox"
            checked={onlyOpen}
            onChange={(e) => setOnlyOpen(e.target.checked)}
            className="accent-sl-accent"
          />
          <span>{isEn ? 'Open responses only' : 'Nur offene Rückmeldungen'}</span>
        </label>
      </div>

      {visibleEvents.length === 0 ? (
        <section className="rounded-xl border border-sl-border bg-sl-surface px-6 py-12 text-center space-y-2.5">
          <CheckCircle2 className="w-8 h-8 text-sl-success-text mx-auto" />
          <h2 className="text-base font-semibold text-sl-heading">
            {onlyOpen
              ? isEn
                ? 'All open responses answered'
                : 'Alle Rückmeldungen erledigt'
              : isEn
                ? 'No upcoming events'
                : 'Keine anstehenden Termine'}
          </h2>
          <p className="text-xs text-sl-muted max-w-md mx-auto">
            {isEn
              ? 'New appointments created in SidelineOS-calendar across your spaces appear here automatically.'
              : 'Neue Termine aus SidelineOS-calendar in deinen Spaces erscheinen hier automatisch zur schnellen Zu- oder Absage.'}
          </p>
        </section>
      ) : (
        <div className="space-y-3">
          {visibleEvents.map((ev) => {
            const readOnlySpace =
              ev.spaceStatus === 'ARCHIVED' ||
              ev.spaceStatus === 'LOCKED' ||
              ev.effectiveRole === 'GUEST';
            const canReply = !readOnlySpace && ev.canRespond;
            const statusMeta = ev.myResponse ? STATUS_META[ev.myResponse.status] : null;
            const calendarUrl = buildCalendarEventUrl(ev.spaceId, ev.id);

            return (
              <article
                key={`${ev.spaceId}:${ev.id}`}
                className="rounded-xl border border-sl-border bg-sl-surface p-4 sm:p-5 space-y-3.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <CategoryIconBadge category={ev.category} size="md" />
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-sl-muted">
                        <span className="font-semibold text-sl-accent">{ev.spaceName}</span>
                        <span aria-hidden="true" className="text-sl-subtle">·</span>
                        <span>{formatCategoryLabel(ev.category, locale)}</span>
                        {readOnlySpace && (
                          <>
                            <span aria-hidden="true" className="text-sl-subtle">·</span>
                            <span className="text-sl-warning-text">
                              {ev.spaceStatus === 'LOCKED'
                                ? isEn
                                  ? 'Locked'
                                  : 'Gesperrt'
                                : ev.spaceStatus === 'ARCHIVED'
                                  ? isEn
                                    ? 'Archived'
                                    : 'Archiviert'
                                  : isEn
                                    ? 'Guest'
                                    : 'Gast'}
                            </span>
                          </>
                        )}
                      </div>

                      <h2 className="text-base font-semibold text-sl-heading truncate">
                        {ev.title}
                      </h2>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-sl-muted">
                        <span className="font-mono tabular-nums text-sl-primary">
                          {formatEventDateOnly(ev.startsAt, locale)} ·{' '}
                          {formatEventTimeRange(ev.startsAt, ev.endsAt, locale)}
                        </span>
                        {ev.location && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-sl-subtle" />
                            <span>{ev.location}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <div className="text-xs font-mono tabular-nums font-semibold text-sl-heading">
                        {ev.counts.present}/{ev.counts.invited}
                      </div>
                      <div
                        className={`text-[11px] font-medium ${
                          statusMeta ? statusMeta.textClass : 'text-sl-warning-text'
                        }`}
                      >
                        {statusMeta
                          ? isEn
                            ? statusMeta.labelEn
                            : statusMeta.labelDe
                          : isEn
                            ? 'Open'
                            : 'Offen'}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => openPath(calendarUrl)}
                      className="min-h-[34px] px-2.5 py-1.5 rounded-lg border border-sl-border bg-sl-canvas hover:bg-sl-elevated text-xs font-medium text-sl-heading inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-sl-muted" />
                      <span className="hidden sm:inline">
                        {isEn ? 'Calendar' : 'Kalender'}
                      </span>
                    </button>
                  </div>
                </div>

                {ev.isInvited && (
                  <div className="pt-2 border-t border-sl-border/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <span className="text-[11px] font-mono tabular-nums text-sl-muted">
                      {isEn ? 'Deadline:' : 'Frist:'}{' '}
                      {formatDeadlineLabel(ev.cutoffDeadlineAt, locale)}
                    </span>
                    <div className="sm:w-80">
                      <StatusSegmentedPicker
                        value={ev.myResponse?.status ?? null}
                        disabled={!canReply}
                        busy={busyEventId === ev.id}
                        size="sm"
                        locale={locale}
                        onSelect={(status) => void onQuickRsvp(ev, status)}
                      />
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
