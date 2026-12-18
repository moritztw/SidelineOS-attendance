import { useEffect, useState } from 'react';
import type { PluginSettingsPanelProps } from '@sidelineos/plugin-sdk';
import { Bell, Calendar, Check, Plus, Save, Trash2, Users } from 'lucide-react';
import {
  activateSeason,
  createGroup,
  createSeason,
  deleteGroup,
  fetchAttendanceSettings,
  triggerDueReminders,
  updateSpaceSettings,
  updateUserSettings,
} from '../api/attendanceApi.ts';
import type {
  AttendanceGroup,
  AttendanceSeason,
  NonInvitedVisibility,
  ResponseVisibility,
} from '../types.ts';

function SpaceSettingsPanelContent({
  space,
  isReadOnly: propReadOnly,
  lockInfo,
  locale,
  apiFetch,
  onContextRefresh,
}: PluginSettingsPanelProps) {
  const isEn = locale.startsWith('en');
  const isLocked = space?.status === 'LOCKED';
  const isArchived = space?.status === 'ARCHIVED';
  const isReadOnly = Boolean(propReadOnly || isArchived || isLocked);

  const [nonInvitedVisibility, setNonInvitedVisibility] =
    useState<NonInvitedVisibility>('TRANSPARENT');
  const [responseVisibility, setResponseVisibility] = useState<ResponseVisibility>('SPACE');
  const [cutoffHours, setCutoffHours] = useState('4');
  const [liveCheckinEnabled, setLiveCheckinEnabled] = useState(false);
  const [reminderHoursBefore, setReminderHoursBefore] = useState('24');
  const [groups, setGroups] = useState<AttendanceGroup[]>([]);
  const [seasons, setSeasons] = useState<AttendanceSeason[]>([]);
  const [newGroupLabel, setNewGroupLabel] = useState('');
  const [newSeasonLabel, setNewSeasonLabel] = useState('');
  const [newSeasonActive, setNewSeasonActive] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyAux, setBusyAux] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!space) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    fetchAttendanceSettings(space.id, apiFetch)
      .then((res) => {
        if (!active) return;
        setNonInvitedVisibility(res.settings.nonInvitedVisibility);
        setResponseVisibility(res.settings.responseVisibility);
        setCutoffHours(String(Math.round((res.settings.defaultCutoffMinutes / 60) * 10) / 10));
        setLiveCheckinEnabled(res.settings.liveCheckinEnabled);
        setReminderHoursBefore(String(res.settings.reminderHoursBefore));
        setGroups(res.groups ?? []);
        setSeasons(res.seasons ?? []);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Fehler beim Laden');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [space?.id, apiFetch]);

  if (!space) {
    return (
      <div className="sl-attendance-scope">
        <section
          id="modul-attendance-space-config"
          className="rounded-xl border border-sl-border bg-sl-surface p-6 space-y-2"
        >
          <h3 className="text-base font-semibold text-sl-heading">
            {isEn ? 'Attendance, Deadlines & Check-In' : 'Anwesenheit, Fristen & Check-In'}
          </h3>
          <p className="text-xs text-sl-muted">
            {isEn
              ? 'Please select a space first to manage attendance settings, target groups, and seasons.'
              : 'Bitte wähle zuerst einen Space aus, um Anwesenheits-Einstellungen, Zielgruppen und Saisons zu verwalten.'}
          </p>
        </section>
      </div>
    );
  }

  const spaceId = space.id;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const parsedCutoff = Number.parseFloat(cutoffHours.replace(',', '.'));
      const parsedReminder = Number.parseInt(reminderHoursBefore, 10);
      await updateSpaceSettings(
        spaceId,
        {
          nonInvitedVisibility,
          responseVisibility,
          defaultCutoffMinutes:
            Number.isFinite(parsedCutoff) && parsedCutoff >= 0
              ? Math.round(parsedCutoff * 60)
              : 240,
          liveCheckinEnabled,
          reminderHoursBefore:
            Number.isFinite(parsedReminder) && parsedReminder >= 1 ? parsedReminder : 24,
        },
        apiFetch
      );
      setMessage(isEn ? 'Space settings saved.' : 'Space-Einstellungen gespeichert.');
      await onContextRefresh().catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSaving(false);
    }
  }

  async function handleTestReminders() {
    if (isReadOnly) return;
    setMessage(null);
    setError(null);
    try {
      const res = await triggerDueReminders(spaceId, apiFetch);
      setMessage(
        isEn
          ? `Reminder check complete: ${res.recipientsNotified} recipient(s) notified across ${res.batchesSent} event(s).`
          : `Erinnerungsprüfung abgeschlossen: ${res.recipientsNotified} Empfänger für ${res.batchesSent} Termin(e) benachrichtigt.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erinnerungsversand fehlgeschlagen.');
    }
  }

  async function handleAddGroup(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly || !newGroupLabel.trim()) return;
    setBusyAux(true);
    setError(null);
    try {
      const res = await createGroup(spaceId, { label: newGroupLabel.trim() }, apiFetch);
      setGroups((prev) => {
        const filtered = prev.filter((g) => g.slug !== res.group.slug);
        return [...filtered, res.group].sort((a, b) => a.label.localeCompare(b.label, 'de'));
      });
      setNewGroupLabel('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gruppe konnte nicht angelegt werden.');
    } finally {
      setBusyAux(false);
    }
  }

  async function handleDeleteGroup(slug: string) {
    if (isReadOnly) return;
    setBusyAux(true);
    setError(null);
    try {
      await deleteGroup(spaceId, slug, apiFetch);
      setGroups((prev) => prev.filter((g) => g.slug !== slug));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gruppe konnte nicht gelöscht werden.');
    } finally {
      setBusyAux(false);
    }
  }

  async function handleAddSeason(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly || !newSeasonLabel.trim()) return;
    setBusyAux(true);
    setError(null);
    try {
      const res = await createSeason(
        spaceId,
        { label: newSeasonLabel.trim(), setActive: newSeasonActive },
        apiFetch
      );
      setSeasons(res.seasons);
      setNewSeasonLabel('');
      await onContextRefresh().catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Saison konnte nicht angelegt werden.');
    } finally {
      setBusyAux(false);
    }
  }

  async function handleActivateSeason(seasonKey: string) {
    if (isReadOnly) return;
    setBusyAux(true);
    setError(null);
    try {
      const res = await activateSeason(spaceId, seasonKey, apiFetch);
      setSeasons(res.seasons);
      await onContextRefresh().catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Saison konnte nicht aktiviert werden.');
    } finally {
      setBusyAux(false);
    }
  }

  return (
    <div className="sl-attendance-scope space-y-5">
      <section
        id="modul-attendance-space-config"
        className="rounded-xl border border-sl-border bg-sl-surface p-6 space-y-5"
      >
        <header className="space-y-1 border-b border-sl-border pb-3">
          <h3 className="text-base font-semibold text-sl-heading">
            {isEn ? 'Attendance, Deadlines & Check-In' : 'Anwesenheit, Fristen & Check-In'}
          </h3>
          <p className="text-xs text-sl-muted">
            {isEn
              ? `Space-wide visibility, response deadlines, and live check-in for ${space.name}.`
              : `Steuert Sichtbarkeit, Rückmeldefristen, Datenschutz und Live-Check-In für ${space.name}.`}
          </p>
        </header>

        {isReadOnly && (
          <p className="text-xs text-sl-warning-text">
            {isLocked
              ? isEn
                ? `This space is currently locked${lockInfo?.ownerNode ? ` (${lockInfo.ownerNode})` : ''} and read-only.`
                : `Dieser Space ist aktuell gesperrt${lockInfo?.ownerNode ? ` (${lockInfo.ownerNode})` : ''} und schreibgeschützt.`
              : isEn
                ? 'This space is archived and read-only.'
                : 'Dieser Space ist archiviert und schreibgeschützt.'}
          </p>
        )}

        {loading ? (
          <p className="text-xs text-sl-muted">{isEn ? 'Loading…' : 'Wird geladen…'}</p>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-sl-primary">
                {isEn
                  ? 'Visibility of events for non-invited members'
                  : 'Sichtbarkeit von Terminen für nicht-eingeladene Mitglieder'}
              </label>
              <select
                disabled={isReadOnly}
                value={nonInvitedVisibility}
                onChange={(e) => setNonInvitedVisibility(e.target.value as NonInvitedVisibility)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-sl-border bg-sl-canvas text-sl-heading disabled:opacity-50"
              >
                <option value="TRANSPARENT">
                  {isEn
                    ? 'Option A: Transparent (greyed out, read-only)'
                    : 'Option A: Voll transparent (ausgegraut mit Hinweis, ohne Antwort)'}
                </option>
                <option value="HIDDEN">
                  {isEn
                    ? 'Option B: Exclusive (completely hidden)'
                    : 'Option B: Exklusiv (nicht-eingeladene Termine ausblenden)'}
                </option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-sl-primary">
                {isEn
                  ? 'Visibility of responses & cancellation reasons'
                  : 'Sichtbarkeit von Rückmeldungen & Abmeldegründen'}
              </label>
              <select
                disabled={isReadOnly}
                value={responseVisibility}
                onChange={(e) => setResponseVisibility(e.target.value as ResponseVisibility)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-sl-border bg-sl-canvas text-sl-heading disabled:opacity-50"
              >
                <option value="SPACE">
                  {isEn ? 'Visible to entire space' : 'Für den gesamten Space einsehbar'}
                </option>
                <option value="STAFF_ONLY">
                  {isEn ? 'Staff & Space Admins only' : 'Nur für Staff & Space-Admins einsehbar'}
                </option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-sl-primary">
                  {isEn
                    ? 'Default response deadline (hours before start)'
                    : 'Standard-Rückmeldefrist (Stunden vor Start)'}
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  disabled={isReadOnly}
                  value={cutoffHours}
                  onChange={(e) => setCutoffHours(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-sl-border bg-sl-canvas text-sl-heading disabled:opacity-50"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-sl-primary">
                  {isEn
                    ? 'Automatic reminder window (hours before deadline)'
                    : 'Erinnerungs-Vorlauf (Stunden vor Frist)'}
                </label>
                <input
                  type="number"
                  min={1}
                  step="1"
                  disabled={isReadOnly}
                  value={reminderHoursBefore}
                  onChange={(e) => setReminderHoursBefore(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-sl-border bg-sl-canvas text-sl-heading disabled:opacity-50"
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-xs text-sl-primary cursor-pointer pt-1">
              <input
                type="checkbox"
                disabled={isReadOnly}
                checked={liveCheckinEnabled}
                onChange={(e) => setLiveCheckinEnabled(e.target.checked)}
              />
              <span>
                {isEn
                  ? 'Enable Live Check-In tool for Staff on the field (Opt-In)'
                  : 'Live-Check-In-Werkzeug für Staff auf dem Platz aktivieren (Opt-In)'}
              </span>
            </label>

            {message && <p className="text-xs text-sl-success-text">{message}</p>}
            {error && <p className="text-xs text-sl-danger-text">{error}</p>}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-sl-border">
              <button
                type="button"
                disabled={isReadOnly}
                onClick={handleTestReminders}
                className="px-3 py-2 rounded-lg border border-sl-border-strong hover:bg-sl-elevated text-xs font-medium text-sl-primary hover:text-sl-heading inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>
                  {isEn ? 'Dispatch Due Reminders Now' : 'Fällige Erinnerungen jetzt prüfen'}
                </span>
              </button>

              <button
                type="submit"
                disabled={isReadOnly || saving}
                className="px-4 py-2 rounded-lg bg-sl-accent hover:bg-sl-accent-hover text-xs font-medium text-sl-accent-contrast inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {saving ? (isEn ? 'Saving…' : 'Speichert…') : isEn ? 'Save' : 'Speichern'}
                </span>
              </button>
            </div>
          </form>
        )}
      </section>

      {!loading && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="rounded-xl border border-sl-border bg-sl-surface p-5 space-y-4">
            <header className="flex items-center gap-2 border-b border-sl-border pb-3">
              <Users className="w-4 h-4 text-sl-accent" />
              <div>
                <h4 className="text-sm font-semibold text-sl-heading">
                  {isEn ? 'Target Groups' : 'Zielgruppen'}
                </h4>
                <p className="text-xs text-sl-muted">
                  {isEn
                    ? 'Sport-agnostic groups (e.g. Offense, Goalkeepers, U19) for event rules.'
                    : 'Sportart-agnostische Gruppen (z. B. Offense, Torwart, U19) für Termin-Regeln.'}
                </p>
              </div>
            </header>

            {groups.length === 0 ? (
              <p className="text-xs text-sl-muted">
                {isEn
                  ? 'No custom groups defined yet.'
                  : 'Noch keine eigenen Gruppen hinterlegt.'}
              </p>
            ) : (
              <ul className="divide-y divide-sl-border rounded-lg border border-sl-border bg-sl-canvas">
                {groups.map((grp) => (
                  <li
                    key={grp.slug}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-sl-heading">{grp.label}</span>
                      <span className="ml-2 font-mono text-sl-muted">{grp.slug}</span>
                    </div>
                    {!isReadOnly && (
                      <button
                        type="button"
                        disabled={busyAux}
                        onClick={() => void handleDeleteGroup(grp.slug)}
                        aria-label={isEn ? 'Delete group' : 'Gruppe löschen'}
                        className="p-1.5 rounded text-sl-muted hover:text-sl-danger-text hover:bg-sl-danger/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {!isReadOnly && (
              <form onSubmit={handleAddGroup} className="flex gap-2">
                <input
                  type="text"
                  value={newGroupLabel}
                  onChange={(e) => setNewGroupLabel(e.target.value)}
                  placeholder={isEn ? 'New group name…' : 'Neuer Gruppenname…'}
                  className="flex-1 px-3 py-2 text-xs rounded-lg border border-sl-border bg-sl-canvas text-sl-heading placeholder:text-sl-subtle focus:outline-none focus:border-sl-accent"
                />
                <button
                  type="submit"
                  disabled={busyAux || !newGroupLabel.trim()}
                  className="px-3 py-2 rounded-lg bg-sl-accent hover:bg-sl-accent-hover text-xs font-medium text-sl-accent-contrast inline-flex items-center gap-1 disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Add' : 'Anlegen'}</span>
                </button>
              </form>
            )}
          </section>

          <section className="rounded-xl border border-sl-border bg-sl-surface p-5 space-y-4">
            <header className="flex items-center gap-2 border-b border-sl-border pb-3">
              <Calendar className="w-4 h-4 text-sl-accent" />
              <div>
                <h4 className="text-sm font-semibold text-sl-heading">
                  {isEn ? 'Seasons' : 'Saisons'}
                </h4>
                <p className="text-xs text-sl-muted">
                  {isEn
                    ? 'Manage attendance seasons and select the active season.'
                    : 'Verwalte Anwesenheits-Saisons und lege die aktive Saison fest.'}
                </p>
              </div>
            </header>

            <ul className="divide-y divide-sl-border rounded-lg border border-sl-border bg-sl-canvas">
              {seasons.map((s) => (
                <li
                  key={s.seasonKey}
                  className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-sl-heading">{s.label}</span>
                    {s.isActive && (
                      <span className="ml-2 text-sl-success-text font-medium inline-flex items-center gap-0.5">
                        <Check className="w-3 h-3" />
                        {isEn ? 'Active' : 'Aktiv'}
                      </span>
                    )}
                  </div>
                  {!s.isActive && !isReadOnly && (
                    <button
                      type="button"
                      disabled={busyAux}
                      onClick={() => void handleActivateSeason(s.seasonKey)}
                      className="px-2.5 py-1 rounded border border-sl-border-strong hover:bg-sl-elevated text-xs text-sl-primary hover:text-sl-heading"
                    >
                      {isEn ? 'Set active' : 'Aktivieren'}
                    </button>
                  )}
                </li>
              ))}
            </ul>

            {!isReadOnly && (
              <form onSubmit={handleAddSeason} className="space-y-2">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newSeasonLabel}
                    onChange={(e) => setNewSeasonLabel(e.target.value)}
                    placeholder={isEn ? 'e.g. 2026/27' : 'z. B. 2026/27'}
                    className="flex-1 px-3 py-2 text-xs rounded-lg border border-sl-border bg-sl-canvas text-sl-heading placeholder:text-sl-subtle focus:outline-none focus:border-sl-accent"
                  />
                  <button
                    type="submit"
                    disabled={busyAux || !newSeasonLabel.trim()}
                    className="px-3 py-2 rounded-lg bg-sl-accent hover:bg-sl-accent-hover text-xs font-medium text-sl-accent-contrast inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Add' : 'Anlegen'}</span>
                  </button>
                </div>
                <label className="flex items-center gap-2 text-xs text-sl-muted cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newSeasonActive}
                    onChange={(e) => setNewSeasonActive(e.target.checked)}
                  />
                  <span>{isEn ? 'Set as active season' : 'Direkt als aktive Saison setzen'}</span>
                </label>
              </form>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function UserSettingsPanelContent({
  space,
  isReadOnly: propReadOnly,
  locale,
  apiFetch,
}: PluginSettingsPanelProps) {
  const isEn = locale.startsWith('en');
  const isReadOnly = Boolean(
    propReadOnly || space?.status === 'ARCHIVED' || space?.status === 'LOCKED'
  );
  const [notifyOnInvite, setNotifyOnInvite] = useState(true);
  const [notifyBeforeCutoff, setNotifyBeforeCutoff] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchAttendanceSettings(space?.id ?? null, apiFetch)
      .then((res) => {
        if (!active) return;
        setNotifyOnInvite(res.userSettings.notifyOnInvite);
        setNotifyBeforeCutoff(res.userSettings.notifyBeforeCutoff);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Fehler beim Laden');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [space?.id, apiFetch]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      await updateUserSettings(
        space?.id ?? null,
        { notifyOnInvite, notifyBeforeCutoff },
        apiFetch
      );
      setMessage(isEn ? 'Preferences saved.' : 'Einstellungen gespeichert.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="sl-attendance-scope">
      <section
        id="modul-attendance-user-prefs"
        className="rounded-xl border border-sl-border bg-sl-surface p-6 space-y-4"
      >
        <header className="space-y-1 border-b border-sl-border pb-3">
          <h3 className="text-base font-semibold text-sl-heading">
            {isEn ? 'Attendance & Reminders' : 'Anwesenheit & Erinnerungen'}
          </h3>
          <p className="text-xs text-sl-muted">
            {isEn
              ? 'Control which event notifications you receive via SidelineOS-Core.'
              : 'Lege fest, bei welchen Terminereignissen du über SidelineOS benachrichtigt wirst.'}
          </p>
        </header>

        {loading ? (
          <p className="text-xs text-sl-muted">{isEn ? 'Loading…' : 'Wird geladen…'}</p>
        ) : (
          <form onSubmit={handleSave} className="space-y-3">
            <label className="flex items-center gap-2.5 text-xs text-sl-primary cursor-pointer">
              <input
                type="checkbox"
                disabled={isReadOnly}
                checked={notifyOnInvite}
                onChange={(e) => setNotifyOnInvite(e.target.checked)}
              />
              <span>
                {isEn
                  ? 'Notify me when I am invited to a new event'
                  : 'Bei neuen Termin-Einladungen benachrichtigen'}
              </span>
            </label>

            <label className="flex items-center gap-2.5 text-xs text-sl-primary cursor-pointer">
              <input
                type="checkbox"
                disabled={isReadOnly}
                checked={notifyBeforeCutoff}
                onChange={(e) => setNotifyBeforeCutoff(e.target.checked)}
              />
              <span>
                {isEn
                  ? 'Remind me before response deadline if my response is open'
                  : 'Vor Fristablauf erinnern, wenn meine Rückmeldung noch offen ist'}
              </span>
            </label>

            {message && <p className="text-xs text-sl-success-text">{message}</p>}
            {error && <p className="text-xs text-sl-danger-text">{error}</p>}

            <div className="pt-2">
              <button
                type="submit"
                disabled={isReadOnly || saving}
                className="px-4 py-2 rounded-lg bg-sl-accent hover:bg-sl-accent-hover text-xs font-medium text-sl-accent-contrast inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {saving ? (isEn ? 'Saving…' : 'Speichert…') : isEn ? 'Save' : 'Speichern'}
                </span>
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

export function AttendanceSettingsPanel(props: PluginSettingsPanelProps) {
  if (props.panelId === 'attendance-user-prefs' || props.target === 'account') {
    return <UserSettingsPanelContent {...props} />;
  }
  return <SpaceSettingsPanelContent {...props} />;
}
