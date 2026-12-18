import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CalendarDays,
  CheckSquare,
  ChevronRight,
  Clock,
  ExternalLink,
  Lock,
  MapPin,
  Search,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import {
  buildCalendarEventUrl,
  buildCalendarHomeUrl,
  buildEventDetailUrl,
  isModifiedLinkClick,
} from '../services/routing.ts';
import type { AttendanceStatus, EventCategory, EventSummaryView } from '../types.ts';
import { PendingResponsesCard } from './SidebarCards.tsx';
import {
  CategoryIconBadge,
  STATUS_META,
  StatusSegmentedPicker,
  formatCategoryLabel,
  formatDeadlineLabel,
  formatEventDateOnly,
  formatEventTimeRange,
  formatTargetSummary,
} from './StatusControls.tsx';

export function OverviewListView({
  spaceId,
  events,
  openInvitedEvents,
  nextSpaceEvent,
  liveCheckinEnabled,
  calendarAvailable,
  isStaff,
  isReadOnly = false,
  busyRsvp,
  locale = 'de',
  getEventHref,
  onSelectEvent,
  onQuickRsvp,
  onOpenCheckIn,
  navigateToUri,
}: {
  spaceId: string;
  events: EventSummaryView[];
  openInvitedEvents: EventSummaryView[];
  nextSpaceEvent: EventSummaryView | null;
  liveCheckinEnabled: boolean;
  calendarAvailable: boolean;
  isStaff: boolean;
  isReadOnly?: boolean;
  busyRsvp: boolean;
  locale?: string;
  getEventHref?: (eventId: string) => string;
  onSelectEvent: (eventId: string) => void;
  onQuickRsvp: (eventId: string, status: AttendanceStatus) => Promise<void>;
  onOpenCheckIn: (eventId: string) => void;
  navigateToUri?: (uriOrPath: string) => void;
}) {
  const isEn = locale.startsWith('en');
  const resolveHref =
    getEventHref ?? ((id: string) => buildEventDetailUrl(id, { spaceId, currentTab: 'overview' }));
  const [timeScope, setTimeScope] = useState<'UPCOMING' | 'ALL' | 'PAST'>('UPCOMING');
  const [searchQuery, setSearchQuery] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<EventCategory | 'ALL'>('ALL');
  const [onlyInvited, setOnlyInvited] = useState(false);

  const hasExtraFilters = categoryFilter !== 'ALL' || onlyInvited;

  const filtered = useMemo(() => {
    const nowMs = Date.now();
    const q = searchQuery.trim().toLowerCase();

    return events.filter((ev) => {
      const startMs = Date.parse(ev.startsAt);
      const endMs = Date.parse(ev.endsAt);
      const compareMs = Number.isFinite(endMs) ? endMs : startMs;

      if (timeScope === 'UPCOMING' && Number.isFinite(compareMs) && compareMs < nowMs - 1800_000) {
        return false;
      }
      if (timeScope === 'PAST' && Number.isFinite(startMs) && startMs >= nowMs) {
        return false;
      }
      if (categoryFilter !== 'ALL' && ev.category !== categoryFilter) {
        return false;
      }
      if (onlyInvited && !ev.isInvited) {
        return false;
      }
      if (q) {
        const haystack = [
          ev.title,
          ev.location ?? '',
          ev.description ?? '',
          formatCategoryLabel(ev.category, locale),
          formatTargetSummary(ev, locale),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [events, timeScope, categoryFilter, onlyInvited, searchQuery, locale]);

  const featuredEvent = filtered.length > 0 ? filtered[0] : null;
  const remainingEvents = filtered.length > 1 ? filtered.slice(1) : [];

  const staffRate = useMemo(() => {
    if (!nextSpaceEvent || nextSpaceEvent.counts.invited === 0) return null;
    const answered = nextSpaceEvent.counts.invited - nextSpaceEvent.counts.unanswered;
    return {
      answered,
      invited: nextSpaceEvent.counts.invited,
      percent: Math.round((answered / nextSpaceEvent.counts.invited) * 100),
    };
  }, [nextSpaceEvent]);

  function openCalendar(url: string) {
    if (navigateToUri) {
      navigateToUri(url);
    } else if (typeof window !== 'undefined') {
      window.location.assign(url);
    }
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] gap-5 items-start">
      <div className="min-w-0 space-y-4">
        {!calendarAvailable && (
          <div className="rounded-xl border border-sl-border bg-sl-surface px-4 py-3.5 flex items-start gap-3">
            <AlertCircle className="w-4 h-4 text-sl-warning-text shrink-0 mt-0.5" />
            <div className="space-y-0.5 text-xs">
              <div className="font-semibold text-sl-heading">
                {isEn ? 'SidelineOS-calendar is not active' : 'SidelineOS-calendar ist nicht aktiv'}
              </div>
              <p className="text-sl-muted">
                {isEn
                  ? 'Events are scheduled in the official Calendar plugin. Enable SidelineOS-calendar in Space settings to plan new events; historical statistics and absences remain available.'
                  : 'Termine werden im offiziellen Kalender-Plugin gepflegt. Aktiviere SidelineOS-calendar in den Space-Einstellungen für neue Termine — Statistiken und Abwesenheiten bleiben weiterhin abrufbar.'}
              </p>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-sl-heading whitespace-nowrap">
            {timeScope === 'PAST'
              ? isEn
                ? 'Past Events'
                : 'Vergangene Termine'
              : timeScope === 'ALL'
                ? isEn
                  ? 'All Events'
                  : 'Alle Termine'
                : isEn
                  ? 'Upcoming Events'
                  : 'Kommende Termine'}
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label={isEn ? 'Time range' : 'Zeitraum'}
              className="flex items-center gap-1 p-1 rounded-lg bg-sl-surface border border-sl-border"
            >
              {(['UPCOMING', 'ALL', 'PAST'] as const).map((scope) => (
                <button
                  key={scope}
                  type="button"
                  onClick={() => setTimeScope(scope)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    timeScope === scope
                      ? 'bg-sl-elevated text-sl-heading'
                      : 'text-sl-muted hover:text-sl-heading'
                  }`}
                >
                  {scope === 'UPCOMING'
                    ? isEn
                      ? 'Upcoming'
                      : 'Anstehend'
                    : scope === 'PAST'
                      ? isEn
                        ? 'Past'
                        : 'Vergangen'
                      : isEn
                        ? 'All'
                        : 'Alle'}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-sl-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isEn ? 'Search…' : 'Suchen…'}
                aria-label={isEn ? 'Search events' : 'Termine durchsuchen'}
                className="w-40 sm:w-48 pl-8 pr-3 py-2 text-xs rounded-lg border border-sl-border bg-sl-surface text-sl-heading placeholder:text-sl-subtle focus:outline-none focus:border-sl-accent"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowFilters((prev) => !prev)}
              aria-expanded={showFilters}
              aria-label={isEn ? 'Toggle filters' : 'Filter umschalten'}
              className={`min-h-[34px] px-2.5 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                showFilters || hasExtraFilters
                  ? 'border-sl-accent bg-sl-accent/15 text-sl-accent'
                  : 'border-sl-border bg-sl-surface text-sl-muted hover:text-sl-heading hover:border-sl-border-strong'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Filter</span>
            </button>

            {calendarAvailable && (
              <button
                type="button"
                onClick={() => openCalendar(buildCalendarHomeUrl(spaceId))}
                className="min-h-[34px] px-3 py-2 rounded-lg bg-sl-accent hover:bg-sl-accent-hover text-xs font-semibold text-sl-accent-contrast inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <CalendarDays className="w-3.5 h-3.5" />
                <span>{isEn ? 'Open Calendar' : 'Zum Kalender'}</span>
              </button>
            )}
          </div>
        </div>

        {showFilters && (
          <div className="rounded-xl border border-sl-border bg-sl-surface p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as EventCategory | 'ALL')}
                aria-label={isEn ? 'Category filter' : 'Kategorie-Filter'}
                className="px-3 py-1.5 text-xs rounded-lg border border-sl-border bg-sl-canvas text-sl-heading"
              >
                <option value="ALL">{isEn ? 'All Categories' : 'Alle Kategorien'}</option>
                <option value="TRAINING">{isEn ? 'Practice' : 'Training'}</option>
                <option value="GAME">{isEn ? 'Game' : 'Spiel'}</option>
                <option value="MEETING">Meeting</option>
                <option value="OTHER">{isEn ? 'Other' : 'Sonstiges'}</option>
              </select>

              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-sl-border bg-sl-canvas text-xs text-sl-primary cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={onlyInvited}
                  onChange={(e) => setOnlyInvited(e.target.checked)}
                />
                <span>{isEn ? 'Invited only' : 'Nur eigene Einladungen'}</span>
              </label>
            </div>

            {hasExtraFilters && (
              <button
                type="button"
                onClick={() => {
                  setCategoryFilter('ALL');
                  setOnlyInvited(false);
                }}
                className="text-xs text-sl-accent hover:underline whitespace-nowrap"
              >
                {isEn ? 'Reset filters' : 'Filter zurücksetzen'}
              </button>
            )}
          </div>
        )}

        {isStaff && nextSpaceEvent && staffRate && (
          <div className="rounded-xl border border-sl-border bg-sl-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs min-w-0">
              <span className="font-semibold text-sl-heading">
                {isEn ? 'Next Event Response Rate' : 'Rückmeldequote · Nächster Termin'}:
              </span>
              <span className="font-mono tabular-nums font-semibold text-sl-accent">
                {staffRate.percent}%
              </span>
              <span className="text-sl-muted font-mono tabular-nums">
                ({staffRate.answered}/{staffRate.invited} · {nextSpaceEvent.counts.present}{' '}
                {isEn ? 'Present' : 'Anwesend'})
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {liveCheckinEnabled && (
                <button
                  type="button"
                  onClick={() => onOpenCheckIn(nextSpaceEvent.id)}
                  className="px-2.5 py-1.5 rounded-lg border border-sl-border-strong bg-sl-elevated hover:text-sl-heading text-xs font-medium text-sl-primary inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Live Check-In' : 'Live-Check-In'}</span>
                </button>
              )}
              <a
                href={resolveHref(nextSpaceEvent.id)}
                onClick={(e) => {
                  if (isModifiedLinkClick(e)) return;
                  e.preventDefault();
                  onSelectEvent(nextSpaceEvent.id);
                }}
                className="px-2.5 py-1.5 rounded-lg border border-sl-border hover:border-sl-border-strong text-xs font-medium text-sl-primary hover:text-sl-heading inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span>{isEn ? 'Roster' : 'Kader prüfen'}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        )}

        {!featuredEvent ? (
          <section className="rounded-xl border border-sl-border bg-sl-surface p-10 text-center space-y-3">
            <CalendarDays className="w-9 h-9 text-sl-subtle mx-auto" />
            <p className="text-sm font-semibold text-sl-heading">
              {events.length === 0
                ? isEn
                  ? 'No linked events in this season yet'
                  : 'Noch keine verknüpften Termine in dieser Saison'
                : isEn
                  ? 'No events match your filters.'
                  : 'Keine Termine für diesen Filter gefunden.'}
            </p>
            <p className="text-xs text-sl-muted max-w-md mx-auto">
              {events.length === 0
                ? isEn
                  ? 'Schedule events in SidelineOS-calendar — attendance tracking and RSVP controls attach automatically.'
                  : 'Lege Termine in SidelineOS-calendar an — Rückmeldungen, Fristen und Check-In docken dort automatisch an.'
                : isEn
                  ? 'Try switching the time range or clearing your search.'
                  : 'Passe den Zeitraum oder die Suchfilter an, um weitere Termine zu sehen.'}
            </p>
            {calendarAvailable && events.length === 0 && (
              <button
                type="button"
                onClick={() => openCalendar(buildCalendarHomeUrl(spaceId))}
                className="px-4 py-2 rounded-lg bg-sl-accent hover:bg-sl-accent-hover text-xs font-semibold text-sl-accent-contrast inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{isEn ? 'Open Calendar' : 'Im Kalender öffnen'}</span>
              </button>
            )}
          </section>
        ) : (
          <div className="space-y-3">
            <FeaturedEventCard
              spaceId={spaceId}
              event={featuredEvent}
              busy={busyRsvp}
              isReadOnly={isReadOnly}
              calendarAvailable={calendarAvailable}
              locale={locale}
              href={resolveHref(featuredEvent.id)}
              onSelectEvent={onSelectEvent}
              onQuickRsvp={onQuickRsvp}
              onOpenCalendar={openCalendar}
            />

            {remainingEvents.map((ev) => (
              <CompactEventCard
                key={ev.id}
                event={ev}
                busy={busyRsvp}
                isReadOnly={isReadOnly}
                locale={locale}
                href={resolveHref(ev.id)}
                onSelectEvent={onSelectEvent}
                onQuickRsvp={onQuickRsvp}
              />
            ))}
          </div>
        )}
      </div>

      <aside className="xl:sticky xl:top-4">
        <PendingResponsesCard
          events={openInvitedEvents}
          locale={locale}
          getEventHref={resolveHref}
          onSelectEvent={onSelectEvent}
        />
      </aside>
    </div>
  );
}

function FeaturedEventCard({
  spaceId,
  event,
  busy,
  isReadOnly,
  calendarAvailable,
  locale,
  href,
  onSelectEvent,
  onQuickRsvp,
  onOpenCalendar,
}: {
  spaceId: string;
  event: EventSummaryView;
  busy: boolean;
  isReadOnly: boolean;
  calendarAvailable: boolean;
  locale: string;
  href: string;
  onSelectEvent: (eventId: string) => void;
  onQuickRsvp: (eventId: string, status: AttendanceStatus) => Promise<void>;
  onOpenCalendar: (url: string) => void;
}) {
  const isEn = locale.startsWith('en');
  const myStatus = event.myResponse?.status ?? null;
  const isOpen = event.isInvited && myStatus === null;

  const borderHighlight =
    myStatus === 'PRESENT'
      ? 'border-sl-success/50'
      : isOpen
        ? 'border-sl-accent/55'
        : 'border-sl-border-strong';

  function handleNavigate(e: React.MouseEvent<HTMLAnchorElement>) {
    if (isModifiedLinkClick(e)) return;
    e.preventDefault();
    onSelectEvent(event.id);
  }

  return (
    <article
      className={`rounded-xl border ${borderHighlight} bg-sl-surface p-5 transition-colors`}
    >
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] gap-5 items-center">
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-4 items-center min-w-0">
          <div className="flex items-start gap-4 min-w-0">
            <CategoryIconBadge category={event.category} size="lg" />
            <div className="min-w-0 space-y-1">
              <div className="text-xs text-sl-muted">
                {formatCategoryLabel(event.category, locale)}
              </div>
              <a
                href={href}
                onClick={handleNavigate}
                className="text-left text-2xl font-bold tracking-tight text-sl-heading hover:text-sl-accent transition-colors block truncate max-w-full"
              >
                {event.title}
              </a>
              <div className="flex items-center gap-1.5 text-xs text-sl-primary font-mono tabular-nums">
                <Calendar className="w-3.5 h-3.5 text-sl-muted shrink-0" />
                <span className="truncate">{formatEventDateOnly(event.startsAt, locale)}</span>
              </div>
              <div className="text-xs text-sl-muted font-mono tabular-nums pl-5">
                {formatEventTimeRange(event.startsAt, event.endsAt, locale)}
              </div>
            </div>
          </div>

          <div className="space-y-1.5 text-xs sm:border-l sm:border-sl-border sm:pl-4">
            <div className="flex items-center gap-1.5 text-sl-primary">
              <Users className="w-3.5 h-3.5 text-sl-muted shrink-0" />
              <span className="truncate">{formatTargetSummary(event, locale)}</span>
            </div>
            <div className="flex items-center gap-1.5 text-sl-warning-text font-mono tabular-nums">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {isEn ? 'Deadline' : 'Frist'}: {formatDeadlineLabel(event.cutoffDeadlineAt, locale)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sl-muted font-mono tabular-nums">
              <span>
                {event.counts.present}/{event.counts.invited}{' '}
                {isEn ? 'Present' : 'Anwesend'}
              </span>
              {event.location && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-sans truncate max-w-[160px]">
                    <MapPin className="w-3 h-3 shrink-0" />
                    <span className="truncate">{event.location}</span>
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-2.5 lg:border-l lg:border-sl-border lg:pl-5 lg:min-w-[330px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-sl-heading">
              {isEn ? 'Your response' : 'Deine Rückmeldung'}
            </span>
            <div className="flex items-center gap-1.5">
              {calendarAvailable && (
                <button
                  type="button"
                  onClick={() => onOpenCalendar(buildCalendarEventUrl(spaceId, event.id))}
                  className="px-2 py-1 rounded-md border border-sl-border bg-sl-canvas hover:border-sl-border-strong text-[11px] font-medium text-sl-muted hover:text-sl-heading inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>{isEn ? 'Calendar' : 'Kalender'}</span>
                </button>
              )}
              <a
                href={href}
                onClick={handleNavigate}
                className="px-2.5 py-1 rounded-md border border-sl-border bg-sl-canvas hover:border-sl-border-strong text-xs font-medium text-sl-primary hover:text-sl-heading inline-flex items-center gap-1 whitespace-nowrap transition-colors"
              >
                <span>Details</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {event.isInvited ? (
            <StatusSegmentedPicker
              value={myStatus}
              disabled={!event.canRespond || isReadOnly}
              busy={busy}
              size="sm"
              locale={locale}
              onSelect={(st) => void onQuickRsvp(event.id, st)}
            />
          ) : (
            <div className="rounded-lg border border-sl-border bg-sl-canvas px-3 py-3 text-xs text-sl-muted flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>{isEn ? 'Not invited · Read only' : 'Nicht eingeladen · Nur Ansicht'}</span>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

function CompactEventCard({
  event,
  busy,
  isReadOnly,
  locale,
  href,
  onSelectEvent,
  onQuickRsvp,
}: {
  event: EventSummaryView;
  busy: boolean;
  isReadOnly: boolean;
  locale: string;
  href: string;
  onSelectEvent: (eventId: string) => void;
  onQuickRsvp: (eventId: string, status: AttendanceStatus) => Promise<void>;
}) {
  const isEn = locale.startsWith('en');
  const myStatus = event.myResponse?.status ?? null;
  const statusMeta = myStatus ? STATUS_META[myStatus] : null;
  const muted = !event.isInvited;

  function handleNavigate(e: React.MouseEvent<HTMLAnchorElement>) {
    if (isModifiedLinkClick(e)) return;
    e.preventDefault();
    onSelectEvent(event.id);
  }

  return (
    <article
      className={`rounded-xl border border-sl-border bg-sl-surface px-4 py-3.5 transition-colors ${
        muted ? 'opacity-75' : 'hover:border-sl-border-strong'
      }`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          <CategoryIconBadge category={event.category} size="md" />
          <div className="min-w-0 space-y-0.5">
            <a
              href={href}
              onClick={handleNavigate}
              className="text-left text-base font-semibold text-sl-heading hover:text-sl-accent transition-colors block truncate max-w-full"
            >
              {event.title}
            </a>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-sl-muted font-mono tabular-nums">
              <span className="inline-flex items-center gap-1">
                <Calendar className="w-3 h-3 shrink-0" />
                {formatEventDateOnly(event.startsAt, locale)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{formatEventTimeRange(event.startsAt, event.endsAt, locale)}</span>
              {event.location && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-sans truncate max-w-[140px]">{event.location}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center lg:flex-col lg:items-start gap-2 lg:gap-1 text-xs shrink-0 lg:min-w-[120px]">
          {statusMeta ? (
            <span className={`inline-flex items-center gap-1 font-medium ${statusMeta.textClass}`}>
              <statusMeta.Icon className="w-3.5 h-3.5" />
              {isEn ? statusMeta.labelEn : statusMeta.labelDe}
            </span>
          ) : muted ? (
            <span className="inline-flex items-center gap-1 text-sl-muted">
              <Lock className="w-3 h-3" />
              {isEn ? 'Read only' : 'Nur Ansicht'}
            </span>
          ) : (
            <span className="text-sl-warning-text font-medium">
              {isEn ? 'Response open' : 'Antwort offen'}
            </span>
          )}
          <span className="text-sl-muted font-mono tabular-nums">
            {event.counts.present}/{event.counts.invited} {isEn ? 'Present' : 'Anwesend'}
          </span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0">
          {event.isInvited && (
            <div className="sm:w-[300px]">
              <StatusSegmentedPicker
                value={myStatus}
                disabled={!event.canRespond || isReadOnly}
                busy={busy}
                size="sm"
                locale={locale}
                onSelect={(st) => void onQuickRsvp(event.id, st)}
              />
            </div>
          )}

          <a
            href={href}
            onClick={handleNavigate}
            className="min-h-[40px] px-3 py-2 rounded-lg border border-sl-border bg-sl-canvas hover:border-sl-border-strong text-xs font-medium text-sl-primary hover:text-sl-heading inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-colors"
          >
            <span>Details</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    </article>
  );
}
