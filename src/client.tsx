import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  definierePlugin,
  type PluginLaufzeitKontext,
  type PluginManifest,
} from '@sidelineos/plugin-sdk';
import { Archive, Calendar } from 'lucide-react';
import manifest from '../plugin.json';
import {
  createAbsence,
  createEvent,
  createEventAttachmentAdapter,
  deleteAbsence,
  deleteEvent,
  fetchBootstrap,
  fetchEventDetail,
  saveCheckIn,
  submitRsvp,
  updateEvent,
  type BootstrapPayload,
  type SaveEventPayload,
} from './api/attendanceApi.ts';
import { AbsencesView } from './components/AbsencesView.tsx';
import { CalendarView } from './components/CalendarView.tsx';
import { EventDetailDrawer } from './components/EventDetailDrawer.tsx';
import {
  EventFormModal,
  EventFormTabView,
  createEventFormDraft,
  type EventFormDraft,
} from './components/EventFormModal.tsx';
import { LiveCheckInView } from './components/LiveCheckInView.tsx';
import { OverviewListView } from './components/OverviewListView.tsx';
import { AttendanceSettingsPanel } from './components/SettingsPanels.tsx';
import { StatsView } from './components/StatsView.tsx';
import { PlayerNextEventWidget, StaffResponseRateWidget } from './components/Widgets.tsx';
import { tAttendance } from './services/i18n.ts';
import {
  buildEventDetailUrl,
  buildTabBaseUrl,
  readEventIdFromUrl,
} from './services/routing.ts';
import {
  isStaffRole,
  type AttendanceEvent,
  type AttendanceStatus,
  type CheckInStatus,
  type EventDetailView,
} from './types.ts';

export { PlayerNextEventWidget, StaffResponseRateWidget };

function AttendanceMainView({ ctx }: { ctx: PluginLaufzeitKontext }) {
  const team = ctx.team;
  const teamId = team?.id ?? null;
  const activeView = ctx.activeView || 'overview';
  const role = ctx.effektiveTeamRolle ?? 'MEMBER';
  const isStaff = isStaffRole(role);
  const isReadOnly = Boolean(ctx.isReadOnly || team?.status === 'ARCHIVED');

  const [selectedSeason, setSelectedSeason] = useState<string>('');
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyRsvp, setBusyRsvp] = useState(false);

  const [detailEventId, setDetailEventId] = useState<string | null>(() => readEventIdFromUrl());
  const [checkinEventId, setCheckinEventId] = useState<string | null>(null);

  const [eventDetail, setEventDetail] = useState<EventDetailView | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const defaultCutoffMinutes = bootstrap?.settings.defaultCutoffMinutes ?? 240;
  const [showEventModal, setShowEventModal] = useState(false);
  const [eventDraft, setEventDraft] = useState<EventFormDraft>(() =>
    createEventFormDraft(240, null)
  );

  // Teamwechsel setzt ausgewählte Saison & lokalen Detailzustand zurück
  useEffect(() => {
    setSelectedSeason('');
    setBootstrap(null);
    setCheckinEventId(null);
    setShowEventModal(false);
  }, [teamId]);

  const effectiveSeason =
    selectedSeason || bootstrap?.activeSeason || String(new Date().getFullYear());

  const attachmentAdapter = useMemo(
    () =>
      createEventAttachmentAdapter(teamId ?? '', {
        isStorageAvailable: bootstrap?.storageAvailable ?? true,
        apiFetch: ctx.apiFetch,
      }),
    [teamId, bootstrap?.storageAvailable, ctx.apiFetch]
  );

  const getEventHref = useCallback(
    (eventId: string) => buildEventDetailUrl(eventId, { currentTab: activeView }),
    [activeView]
  );

  const backHref = useMemo(() => buildTabBaseUrl({ currentTab: activeView }), [activeView]);

  const openEventDetail = useCallback(
    (eventId: string) => {
      setDetailEventId(eventId);
      setDetailError(null);
      if (typeof window !== 'undefined') {
        const nextUrl = buildEventDetailUrl(eventId, { currentTab: activeView });
        const currentUrl = `${window.location.pathname}${window.location.search}`;
        if (currentUrl !== nextUrl) {
          try {
            window.history.pushState({ attendanceEventId: eventId }, '', nextUrl);
          } catch {
            // In restriktiven Sandbox-Umgebungen ignorieren
          }
        }
      }
    },
    [activeView]
  );

  const closeEventDetail = useCallback(
    (options: { replace?: boolean } = {}) => {
      setDetailEventId(null);
      setDetailError(null);
      if (typeof window !== 'undefined') {
        const nextUrl = buildTabBaseUrl({ currentTab: activeView });
        const currentUrl = `${window.location.pathname}${window.location.search}`;
        if (currentUrl !== nextUrl) {
          try {
            if (options.replace) {
              window.history.replaceState(null, '', nextUrl);
            } else {
              window.history.pushState(null, '', nextUrl);
            }
          } catch {
            // In restriktiven Sandbox-Umgebungen ignorieren
          }
        }
      }
    },
    [activeView]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      setDetailEventId(readEventIdFromUrl());
      setDetailError(null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    setDetailEventId(readEventIdFromUrl());
    setDetailError(null);
  }, [activeView]);

  const loadAll = useCallback(async () => {
    if (!teamId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchBootstrap(teamId, selectedSeason || undefined, ctx.apiFetch);
      setBootstrap(data);
      if (!selectedSeason && data.activeSeason) {
        setSelectedSeason(data.activeSeason);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Daten konnten nicht geladen werden.');
    } finally {
      setLoading(false);
    }
  }, [teamId, selectedSeason, ctx.apiFetch]);

  const loadDetail = useCallback(
    async (eventId: string) => {
      if (!teamId) return;
      setLoadingDetail(true);
      setDetailError(null);
      try {
        const detail = await fetchEventDetail(teamId, eventId, ctx.apiFetch);
        setEventDetail(detail);
      } catch (err) {
        setEventDetail(null);
        setDetailError(err instanceof Error ? err.message : 'Termindetails nicht verfügbar.');
      } finally {
        setLoadingDetail(false);
      }
    },
    [teamId, ctx.apiFetch]
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeLoadedEventId =
    activeView === 'checkin' && isStaff ? checkinEventId : detailEventId;

  useEffect(() => {
    if (activeLoadedEventId && teamId) {
      void loadDetail(activeLoadedEventId);
    } else {
      setEventDetail(null);
      setDetailError(null);
    }
  }, [activeLoadedEventId, teamId, loadDetail]);

  const openOverlayForEvent = useCallback(
    (event?: AttendanceEvent | null) => {
      if (isReadOnly) return;
      setEventDraft(createEventFormDraft(defaultCutoffMinutes, event ?? null));
      setShowEventModal(true);
    },
    [defaultCutoffMinutes, isReadOnly]
  );

  async function handleRsvp(
    eventId: string,
    status: AttendanceStatus,
    comment: string,
    targetUserUuid?: string
  ) {
    if (!teamId || isReadOnly) return;
    setBusyRsvp(true);
    try {
      await submitRsvp(teamId, eventId, { status, comment, targetUserUuid }, ctx.apiFetch);
      await loadAll();
      if (detailEventId === eventId) {
        await loadDetail(eventId);
      }
    } finally {
      setBusyRsvp(false);
    }
  }

  async function handleSaveEvent(payload: SaveEventPayload, eventId?: string) {
    if (!teamId || isReadOnly) return;
    if (eventId) {
      await updateEvent(teamId, eventId, payload, ctx.apiFetch);
    } else {
      await createEvent(teamId, payload, ctx.apiFetch);
    }
    setEventDraft(createEventFormDraft(defaultCutoffMinutes, null));
    setShowEventModal(false);
    if (activeView === 'editor') {
      ctx.navigateToView('calendar');
    }
    await loadAll();
    if (eventId && detailEventId === eventId) {
      await loadDetail(eventId);
    }
  }

  async function handleDeleteEvent(eventId: string, scope: 'single' | 'series') {
    if (!teamId || isReadOnly) return;
    await deleteEvent(teamId, eventId, scope, ctx.apiFetch);
    closeEventDetail({ replace: true });
    setEventDetail(null);
    await loadAll();
  }

  async function handleSaveCheckIn(eventId: string, userUuid: string, actualStatus: CheckInStatus) {
    if (!teamId || isReadOnly) return;
    await saveCheckIn(teamId, eventId, { userUuid, actualStatus }, ctx.apiFetch);
    await loadDetail(eventId);
  }

  const nextTeamEvent = useMemo(() => {
    const nowMs = Date.now();
    return (
      bootstrap?.events.find((ev) => Date.parse(ev.endsAt) >= nowMs - 1800_000) ?? null
    );
  }, [bootstrap]);

  const openInvitedEvents = useMemo(() => {
    const nowMs = Date.now();
    return (bootstrap?.events ?? []).filter(
      (ev) => ev.isInvited && ev.myResponse === null && Date.parse(ev.startsAt) >= nowMs
    );
  }, [bootstrap]);

  if (!teamId) {
    return (
      <div className="sl-attendance-scope">
        <section className="rounded-xl border border-sl-border bg-sl-surface p-8 text-center space-y-2">
          <Calendar className="w-8 h-8 text-sl-subtle mx-auto" />
          <p className="text-sm font-medium text-sl-heading">
            {tAttendance(ctx.locale, 'noTeamSelected')}
          </p>
        </section>
      </div>
    );
  }

  if (loading && !bootstrap && !detailEventId) {
    return (
      <div className="sl-attendance-scope">
        <div className="rounded-xl border border-sl-border bg-sl-surface p-8 text-center text-sm text-sl-muted">
          {tAttendance(ctx.locale, 'loadingText')}
        </div>
      </div>
    );
  }

  const showDetailView = Boolean(detailEventId) && activeView !== 'checkin';
  const seasons = bootstrap?.seasons ?? [];
  const groups = bootstrap?.groups ?? [];

  return (
    <div className="sl-attendance-scope">
      <div className="space-y-5">
        {isReadOnly && (
          <div className="rounded-xl border border-sl-warning-text/40 bg-sl-warning-text/10 px-4 py-3 text-xs text-sl-warning-text flex items-center gap-2.5">
            <Archive className="w-4 h-4 shrink-0" />
            <span>{tAttendance(ctx.locale, 'readOnlyBanner')}</span>
          </div>
        )}

        {seasons.length > 1 && !showDetailView && (
          <div className="flex items-center justify-end gap-2">
            <label className="text-xs text-sl-muted inline-flex items-center gap-2">
              <span>{ctx.locale === 'en' ? 'Season' : 'Saison'}</span>
              <select
                value={effectiveSeason}
                onChange={(e) => setSelectedSeason(e.target.value)}
                className="min-h-[34px] px-3 py-1 text-xs rounded-lg border border-sl-border bg-sl-surface text-sl-heading"
              >
                {seasons.map((s) => (
                  <option key={s.seasonKey} value={s.seasonKey}>
                    {s.label}
                    {s.isActive ? (ctx.locale === 'en' ? ' (Active)' : ' (Aktiv)') : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-sl-danger/50 bg-sl-danger/10 px-4 py-3 text-xs text-sl-danger-text">
            {error}
          </div>
        )}

        {showDetailView && detailEventId ? (
          <EventDetailDrawer
            detail={eventDetail}
            loading={loadingDetail}
            loadError={detailError}
            teamRolle={role}
            isReadOnly={isReadOnly}
            roster={bootstrap?.roster ?? []}
            groups={groups}
            userGroups={ctx.userGroups}
            attachmentAdapter={attachmentAdapter}
            backHref={backHref}
            locale={ctx.locale}
            onBack={() => closeEventDetail()}
            onSubmitRsvp={handleRsvp}
            onEditEvent={(detail) => openOverlayForEvent(detail.event)}
            onDeleteEvent={handleDeleteEvent}
            onReloadDetail={() => void loadDetail(detailEventId)}
          />
        ) : activeView === 'overview' ? (
          <OverviewListView
            events={bootstrap?.events ?? []}
            openInvitedEvents={openInvitedEvents}
            nextTeamEvent={nextTeamEvent}
            liveCheckinEnabled={bootstrap?.settings.liveCheckinEnabled ?? false}
            isStaff={isStaff}
            isReadOnly={isReadOnly}
            busyRsvp={busyRsvp}
            locale={ctx.locale}
            getEventHref={getEventHref}
            onSelectEvent={openEventDetail}
            onQuickRsvp={(id, st) => handleRsvp(id, st, '')}
            onCreateEvent={() => openOverlayForEvent(null)}
            onOpenCheckIn={(id) => {
              setCheckinEventId(id);
              ctx.navigateToView('checkin');
            }}
          />
        ) : activeView === 'calendar' ? (
          <CalendarView
            events={bootstrap?.events ?? []}
            isStaff={isStaff}
            isReadOnly={isReadOnly}
            locale={ctx.locale}
            getEventHref={getEventHref}
            onSelectEvent={openEventDetail}
            onCreateEvent={() => openOverlayForEvent(null)}
          />
        ) : activeView === 'absences' ? (
          <AbsencesView
            absences={bootstrap?.absences ?? []}
            roster={bootstrap?.roster ?? []}
            currentUserUuid={ctx.user.uuid}
            isStaff={isStaff}
            isReadOnly={isReadOnly}
            locale={ctx.locale}
            onCreateAbsence={async (payload) => {
              const res = await createAbsence(teamId, payload, ctx.apiFetch);
              await loadAll();
              return res;
            }}
            onDeleteAbsence={async (id) => {
              await deleteAbsence(teamId, id, ctx.apiFetch);
              await loadAll();
            }}
          />
        ) : activeView === 'checkin' && isStaff ? (
          <LiveCheckInView
            events={bootstrap?.events ?? []}
            selectedEventId={checkinEventId}
            detail={eventDetail}
            loadingDetail={loadingDetail}
            liveCheckinEnabled={bootstrap?.settings.liveCheckinEnabled ?? false}
            roster={bootstrap?.roster ?? []}
            groups={groups}
            userGroups={ctx.userGroups}
            isReadOnly={isReadOnly}
            locale={ctx.locale}
            onSelectEvent={(id) => setCheckinEventId(id)}
            onSaveCheckIn={handleSaveCheckIn}
          />
        ) : activeView === 'editor' && isStaff ? (
          <EventFormTabView
            season={effectiveSeason}
            draft={eventDraft}
            onDraftChange={setEventDraft}
            roster={bootstrap?.roster ?? []}
            groups={groups}
            userGroups={ctx.userGroups}
            isReadOnly={isReadOnly}
            locale={ctx.locale}
            onCancel={() => {
              setEventDraft(createEventFormDraft(defaultCutoffMinutes, null));
              ctx.navigateToView('calendar');
            }}
            onPopInOverlay={() => {
              ctx.navigateToView('calendar');
              setShowEventModal(true);
            }}
            onSave={handleSaveEvent}
          />
        ) : (
          <StatsView
            teamId={teamId}
            season={effectiveSeason}
            isStaff={isStaff}
            apiFetch={ctx.apiFetch}
            locale={ctx.locale}
          />
        )}

        {showEventModal && isStaff && !isReadOnly && (
          <EventFormModal
            season={effectiveSeason}
            draft={eventDraft}
            onDraftChange={setEventDraft}
            roster={bootstrap?.roster ?? []}
            groups={groups}
            userGroups={ctx.userGroups}
            locale={ctx.locale}
            onClose={() => setShowEventModal(false)}
            onPopOutToTab={() => {
              setShowEventModal(false);
              ctx.navigateToView('editor');
            }}
            onSave={handleSaveEvent}
          />
        )}
      </div>
    </div>
  );
}

export const plugin = definierePlugin({
  manifest: manifest as PluginManifest,
  HauptAnsicht: AttendanceMainView,
  SettingsPanel: AttendanceSettingsPanel,
});

export default plugin;
