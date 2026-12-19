import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  definierePlugin,
  type PluginLaufzeitKontext,
  type PluginManifest,
} from '@sidelineos/plugin-sdk';
import { Archive, Lock, ShieldAlert } from 'lucide-react';
import manifest from '../plugin.json';
import {
  createAbsence,
  deleteAbsence,
  fetchBootstrap,
  fetchEventDetail,
  fetchPersonalOverview,
  saveCheckIn,
  submitRsvp,
  syncCalendarSnapshotsInSpace,
  syncCalendarSnapshotsInUserScope,
  updateEntityRules,
  type BootstrapPayload,
  type PersonalOverviewPayload,
} from './api/attendanceApi.ts';
import { fetchCalendarEvents } from './api/calendarApi.ts';
import { AbsencesView } from './components/AbsencesView.tsx';
import { AttendanceEntitySlot } from './components/EntitySlots.tsx';
import { EventDetailDrawer } from './components/EventDetailDrawer.tsx';
import { LiveCheckInView } from './components/LiveCheckInView.tsx';
import { OverviewListView } from './components/OverviewListView.tsx';
import { PersonalOverviewView } from './components/PersonalOverviewView.tsx';
import { AttendanceSettingsPanel } from './components/SettingsPanels.tsx';
import { StatsView } from './components/StatsView.tsx';
import { AttendanceEntityEmbed } from './components/Widgets.tsx';
import { tAttendance } from './services/i18n.ts';
import {
  buildEventDetailUrl,
  buildTabBaseUrl,
  readEventIdFromUrl,
} from './services/routing.ts';
import {
  isGuestRole,
  isStaffRole,
  type AttendanceStatus,
  type CheckInStatus,
  type EventDetailView,
  type EventTargetCriteria,
  type PersonalEventAttendanceItem,
} from './types.ts';

export { AttendanceEntityEmbed, AttendanceEntitySlot, AttendanceSettingsPanel };

function PersonalScopeView({ ctx }: { ctx: PluginLaufzeitKontext }) {
  const [overview, setOverview] = useState<PersonalOverviewPayload | null>(null);
  const [calendarAvailable, setCalendarAvailable] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busyEventId, setBusyEventId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPersonal = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const fromIso = new Date(Date.now() - 30 * 86400_000).toISOString();
      const toIso = new Date(Date.now() + 180 * 86400_000).toISOString();
      const cal = await fetchCalendarEvents({ scopeType: 'user', fromIso, toIso });
      setCalendarAvailable(cal.available);
      if (cal.available && cal.events.length > 0) {
        await syncCalendarSnapshotsInUserScope(cal.events, ctx.apiFetch).catch(() => {});
      }
      const data = await fetchPersonalOverview(ctx.apiFetch);
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Daten konnten nicht geladen werden.');
    } finally {
      setLoading(false);
    }
  }, [ctx.apiFetch]);

  useEffect(() => {
    void loadPersonal();
  }, [loadPersonal]);

  async function handleQuickRsvp(item: PersonalEventAttendanceItem, status: AttendanceStatus) {
    setBusyEventId(item.id);
    setError(null);
    try {
      await submitRsvp(item.spaceId, item.id, { status, comment: '' });
      await loadPersonal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rückmeldung fehlgeschlagen.');
    } finally {
      setBusyEventId(null);
    }
  }

  return (
    <div className="sl-attendance-scope space-y-4">
      {error && (
        <div className="rounded-lg border border-sl-danger/50 bg-sl-danger/10 px-4 py-3 text-xs text-sl-danger-text">
          {error}
        </div>
      )}

      {loading && !overview ? (
        <div className="rounded-xl border border-sl-border bg-sl-surface p-8 text-center text-sm text-sl-muted">
          {tAttendance(ctx.locale, 'loadingText')}
        </div>
      ) : (
        <PersonalOverviewView
          events={overview?.events ?? []}
          spaces={overview?.spaces ?? ctx.memberSpaces}
          calendarAvailable={calendarAvailable}
          locale={ctx.locale}
          busyEventId={busyEventId}
          onQuickRsvp={handleQuickRsvp}
          onRefresh={loadPersonal}
          navigateToUri={ctx.navigateToUri}
        />
      )}
    </div>
  );
}

function SpaceScopeView({ ctx }: { ctx: PluginLaufzeitKontext }) {
  const space = ctx.space!;
  const spaceId = space.id;
  const activeView = ctx.activeView || 'overview';
  const role = ctx.effectiveRole ?? 'MEMBER';
  const isStaff = isStaffRole(role);
  const isGuest = isGuestRole(role);
  const isLocked = space.status === 'LOCKED';
  const isArchived = space.status === 'ARCHIVED';
  const isReadOnly = Boolean(ctx.isReadOnly || isArchived || isLocked || isGuest);

  const [selectedSeason, setSelectedSeason] = useState<string>('');
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);
  const [calendarAvailable, setCalendarAvailable] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyRsvp, setBusyRsvp] = useState(false);

  const [detailEventId, setDetailEventId] = useState<string | null>(() => readEventIdFromUrl());
  const [checkinEventId, setCheckinEventId] = useState<string | null>(null);

  const [eventDetail, setEventDetail] = useState<EventDetailView | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedSeason('');
    setBootstrap(null);
    setCheckinEventId(null);
  }, [spaceId]);

  const effectiveSeason =
    selectedSeason || bootstrap?.activeSeason || String(new Date().getFullYear());

  const getEventHref = useCallback(
    (eventId: string) => buildEventDetailUrl(eventId, { spaceId, currentTab: activeView }),
    [spaceId, activeView]
  );

  const backHref = useMemo(
    () => buildTabBaseUrl({ spaceId, currentTab: activeView }),
    [spaceId, activeView]
  );

  const openEventDetail = useCallback(
    (eventId: string) => {
      setDetailEventId(eventId);
      setDetailError(null);
      if (typeof window !== 'undefined') {
        const nextUrl = buildEventDetailUrl(eventId, { spaceId, currentTab: activeView });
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
    [spaceId, activeView]
  );

  const closeEventDetail = useCallback(
    (options: { replace?: boolean } = {}) => {
      setDetailEventId(null);
      setDetailError(null);
      if (typeof window !== 'undefined') {
        const nextUrl = buildTabBaseUrl({ spaceId, currentTab: activeView });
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
    [spaceId, activeView]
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
    setLoading(true);
    setError(null);
    try {
      const fromIso = new Date(Date.now() - 180 * 86400_000).toISOString();
      const toIso = new Date(Date.now() + 365 * 86400_000).toISOString();
      const cal = await fetchCalendarEvents({
        scopeType: 'space',
        spaceId,
        fromIso,
        toIso,
      });
      setCalendarAvailable(cal.available);
      if (cal.available && cal.events.length > 0 && !isReadOnly) {
        await syncCalendarSnapshotsInSpace(spaceId, cal.events, ctx.apiFetch).catch(() => {});
      }

      const data = await fetchBootstrap(spaceId, selectedSeason || undefined, ctx.apiFetch);
      setBootstrap(data);
      if (!selectedSeason && data.activeSeason) {
        setSelectedSeason(data.activeSeason);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Daten konnten nicht geladen werden.');
    } finally {
      setLoading(false);
    }
  }, [spaceId, selectedSeason, isReadOnly, ctx.apiFetch]);

  const loadDetail = useCallback(
    async (eventId: string) => {
      setLoadingDetail(true);
      setDetailError(null);
      try {
        const detail = await fetchEventDetail(spaceId, eventId, ctx.apiFetch);
        setEventDetail(detail);
      } catch (err) {
        setEventDetail(null);
        setDetailError(err instanceof Error ? err.message : 'Termindetails nicht verfügbar.');
      } finally {
        setLoadingDetail(false);
      }
    },
    [spaceId, ctx.apiFetch]
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeLoadedEventId =
    activeView === 'checkin' && isStaff ? checkinEventId : detailEventId;

  useEffect(() => {
    if (activeLoadedEventId) {
      void loadDetail(activeLoadedEventId);
    } else {
      setEventDetail(null);
      setDetailError(null);
    }
  }, [activeLoadedEventId, loadDetail]);

  async function handleRsvp(
    eventId: string,
    status: AttendanceStatus,
    comment: string,
    targetUserUuid?: string
  ) {
    if (isReadOnly) return;
    setBusyRsvp(true);
    try {
      await submitRsvp(spaceId, eventId, { status, comment, targetUserUuid }, ctx.apiFetch);
      await loadAll();
      if (detailEventId === eventId) {
        await loadDetail(eventId);
      }
    } finally {
      setBusyRsvp(false);
    }
  }

  async function handleUpdateRules(
    eventId: string,
    payload: Partial<EventTargetCriteria> & { cutoffMinutesOverride?: number | null }
  ) {
    if (isReadOnly || !isStaff) return;
    await updateEntityRules(spaceId, eventId, payload, ctx.apiFetch);
    await loadAll();
    if (detailEventId === eventId) {
      await loadDetail(eventId);
    }
  }

  async function handleSaveCheckIn(eventId: string, userUuid: string, actualStatus: CheckInStatus) {
    if (isReadOnly) return;
    await saveCheckIn(spaceId, eventId, { userUuid, actualStatus }, ctx.apiFetch);
    await loadDetail(eventId);
  }

  const nextSpaceEvent = useMemo(() => {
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
  const activeSeasonLabel =
    seasons.find((s) => s.seasonKey === effectiveSeason)?.label ?? effectiveSeason;

  const lockOwner = ctx.lockInfo?.ownerNode ?? space.lockOwnerNode;

  return (
    <div className="sl-attendance-scope">
      <div className="space-y-5">
        {isLocked ? (
          <div className="rounded-xl border border-sl-warning-text/40 bg-sl-warning-text/10 px-4 py-3 text-xs text-sl-warning-text flex items-center gap-2.5">
            <Lock className="w-4 h-4 shrink-0" />
            <span>
              {tAttendance(ctx.locale, 'readOnlyLockedBanner')}
              {lockOwner ? ` (${lockOwner})` : ''}
            </span>
          </div>
        ) : isArchived ? (
          <div className="rounded-xl border border-sl-warning-text/40 bg-sl-warning-text/10 px-4 py-3 text-xs text-sl-warning-text flex items-center gap-2.5">
            <Archive className="w-4 h-4 shrink-0" />
            <span>{tAttendance(ctx.locale, 'readOnlyArchivedBanner')}</span>
          </div>
        ) : isGuest ? (
          <div className="rounded-xl border border-sl-border bg-sl-surface px-4 py-3 text-xs text-sl-muted flex items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 shrink-0 text-sl-accent" />
            <span>{tAttendance(ctx.locale, 'readOnlyGuestBanner')}</span>
          </div>
        ) : null}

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
            spaceId={spaceId}
            spaceName={space.name}
            detail={eventDetail}
            loading={loadingDetail}
            loadError={detailError}
            spaceRolle={role}
            isReadOnly={isReadOnly}
            calendarAvailable={calendarAvailable}
            roster={bootstrap?.roster ?? []}
            groups={groups}
            userTags={ctx.userTags}
            backHref={backHref}
            locale={ctx.locale}
            apiFetch={ctx.apiFetch}
            navigateToUri={ctx.navigateToUri}
            onBack={() => closeEventDetail()}
            onSubmitRsvp={handleRsvp}
            onUpdateRules={handleUpdateRules}
            onReloadDetail={() => void loadDetail(detailEventId)}
          />
        ) : activeView === 'overview' ? (
          <OverviewListView
            spaceId={spaceId}
            events={bootstrap?.events ?? []}
            openInvitedEvents={openInvitedEvents}
            nextSpaceEvent={nextSpaceEvent}
            liveCheckinEnabled={bootstrap?.settings.liveCheckinEnabled ?? false}
            calendarAvailable={calendarAvailable}
            isStaff={isStaff}
            isReadOnly={isReadOnly}
            busyRsvp={busyRsvp}
            locale={ctx.locale}
            getEventHref={getEventHref}
            onSelectEvent={openEventDetail}
            onQuickRsvp={(id, st) => handleRsvp(id, st, '')}
            onOpenCheckIn={(id) => {
              setCheckinEventId(id);
              ctx.navigateToView('checkin');
            }}
            navigateToUri={ctx.navigateToUri}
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
              const res = await createAbsence(spaceId, payload, ctx.apiFetch);
              await loadAll();
              return res;
            }}
            onDeleteAbsence={async (id) => {
              await deleteAbsence(spaceId, id, ctx.apiFetch);
              await loadAll();
            }}
          />
        ) : activeView === 'checkin' && isStaff ? (
          <LiveCheckInView
            spaceId={spaceId}
            spaceName={space.name}
            events={bootstrap?.events ?? []}
            selectedEventId={checkinEventId}
            detail={eventDetail}
            loadingDetail={loadingDetail}
            liveCheckinEnabled={bootstrap?.settings.liveCheckinEnabled ?? false}
            roster={bootstrap?.roster ?? []}
            groups={groups}
            userTags={ctx.userTags}
            isReadOnly={isReadOnly}
            locale={ctx.locale}
            apiFetch={ctx.apiFetch}
            navigateToUri={ctx.navigateToUri}
            onSelectEvent={(id) => setCheckinEventId(id)}
            onSaveCheckIn={handleSaveCheckIn}
          />
        ) : (
          <StatsView
            spaceId={spaceId}
            spaceName={space.name}
            season={effectiveSeason}
            seasonLabel={activeSeasonLabel}
            isStaff={isStaff}
            apiFetch={ctx.apiFetch}
            navigateToUri={ctx.navigateToUri}
            locale={ctx.locale}
          />
        )}
      </div>
    </div>
  );
}

function AttendanceMainView({ ctx }: { ctx: PluginLaufzeitKontext }) {
  if (ctx.activeScope.type === 'user' || !ctx.space) {
    return <PersonalScopeView ctx={ctx} />;
  }
  return <SpaceScopeView ctx={ctx} />;
}

export const plugin = definierePlugin({
  manifest: manifest as PluginManifest,
  HauptAnsicht: AttendanceMainView,
  EntityEmbed: AttendanceEntityEmbed,
  EntitySlot: AttendanceEntitySlot,
  SettingsPanel: AttendanceSettingsPanel,
});

export default plugin;
