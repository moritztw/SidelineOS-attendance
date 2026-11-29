import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Minimize2, PanelTop, Plus, Trash2, X } from 'lucide-react';
import type { TeamRolle } from '@sidelineos/plugin-sdk';
import type { SaveEventPayload } from '../api/attendanceApi.ts';
import {
  collectAvailableGroups,
  collectAvailablePositions,
  resolveInvitedUserUuids,
} from '../services/targeting.ts';
import type {
  AttendanceEvent,
  AttendanceGroup,
  EventCategory,
  RecurrenceKind,
  RosterMember,
} from '../types.ts';
import { formatRoleLabel } from './StatusControls.tsx';

function toLocalDateTimeInput(iso?: string): string {
  const date = iso ? new Date(iso) : new Date(Date.now() + 24 * 3600_000);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export interface EventFormDraft {
  editingEventId: string | null;
  title: string;
  description: string;
  category: EventCategory;
  location: string;
  startsAtLocal: string;
  endsAtLocal: string;
  useCutoffOverride: boolean;
  cutoffHours: string;
  targetAll: boolean;
  targetGroups: string[];
  targetPositions: string[];
  targetRoles: TeamRolle[];
  targetUserUuids: string[];
  recurrenceKind: RecurrenceKind;
  untilDate: string;
  attachments: Array<{ title: string; url: string }>;
}

export function createEventFormDraft(
  defaultCutoffMinutes: number,
  editingEvent?: AttendanceEvent | null
): EventFormDraft {
  const hasOverride =
    editingEvent?.cutoffMinutesOverride !== null &&
    editingEvent?.cutoffMinutesOverride !== undefined;

  return {
    editingEventId: editingEvent?.id ?? null,
    title: editingEvent?.title ?? '',
    description: editingEvent?.description ?? '',
    category: editingEvent?.category ?? 'TRAINING',
    location: editingEvent?.location ?? '',
    startsAtLocal: editingEvent
      ? toLocalDateTimeInput(editingEvent.startsAt)
      : toLocalDateTimeInput(),
    endsAtLocal: editingEvent
      ? toLocalDateTimeInput(editingEvent.endsAt)
      : toLocalDateTimeInput(new Date(Date.now() + 26 * 3600_000).toISOString()),
    useCutoffOverride: hasOverride,
    cutoffHours: hasOverride
      ? String(Math.round(((editingEvent?.cutoffMinutesOverride ?? 0) / 60) * 10) / 10)
      : String(Math.round((defaultCutoffMinutes / 60) * 10) / 10),
    targetAll: editingEvent ? editingEvent.targetAll : true,
    targetGroups: editingEvent?.targetGroups ?? [],
    targetPositions: editingEvent?.targetPositions ?? [],
    targetRoles: editingEvent?.targetRoles ?? [],
    targetUserUuids: editingEvent?.targetUserUuids ?? [],
    recurrenceKind: 'NONE',
    untilDate: '',
    attachments: [],
  };
}

function EventFormFields({
  draft,
  onDraftChange,
  roster,
  groups,
  userGroups,
  locale = 'de',
}: {
  draft: EventFormDraft;
  onDraftChange: (next: EventFormDraft) => void;
  roster: RosterMember[];
  groups: AttendanceGroup[];
  userGroups: string[];
  locale?: string;
}) {
  const isEn = locale.startsWith('en');
  const availableGroups = useMemo(
    () => collectAvailableGroups(roster, groups, userGroups),
    [roster, groups, userGroups]
  );
  const availablePositions = useMemo(() => collectAvailablePositions(roster), [roster]);
  const [customGroup, setCustomGroup] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [linkUrl, setLinkUrl] = useState('');

  const isEditing = draft.editingEventId !== null;

  const previewInvitedCount = useMemo(() => {
    return resolveInvitedUserUuids(roster, {
      targetAll: draft.targetAll,
      targetGroups: draft.targetGroups,
      targetPositions: draft.targetPositions,
      targetRoles: draft.targetRoles,
      targetUserUuids: draft.targetUserUuids,
    }).length;
  }, [
    roster,
    draft.targetAll,
    draft.targetGroups,
    draft.targetPositions,
    draft.targetRoles,
    draft.targetUserUuids,
  ]);

  function toggleArrayField<
    K extends 'targetGroups' | 'targetPositions' | 'targetRoles' | 'targetUserUuids',
  >(key: K, value: EventFormDraft[K][number]) {
    const current = draft[key] as Array<EventFormDraft[K][number]>;
    const updated = current.includes(value)
      ? current.filter((item) => item !== value)
      : [...current, value];
    onDraftChange({ ...draft, [key]: updated });
  }

  function handleAddCustomGroup() {
    const trimmed = customGroup.trim();
    if (!trimmed) return;
    if (!draft.targetGroups.includes(trimmed)) {
      onDraftChange({ ...draft, targetGroups: [...draft.targetGroups, trimmed] });
    }
    setCustomGroup('');
  }

  function handleAddInitialLink() {
    if (!linkTitle.trim() || !linkUrl.trim()) return;
    onDraftChange({
      ...draft,
      attachments: [...draft.attachments, { title: linkTitle.trim(), url: linkUrl.trim() }],
    });
    setLinkTitle('');
    setLinkUrl('');
  }

  const allDisplayedGroups = useMemo(() => {
    const seen = new Set(availableGroups.map((g) => g.label.toLowerCase()));
    const extra = draft.targetGroups
      .filter((g) => !seen.has(g.toLowerCase()))
      .map((g) => ({ key: g.toLowerCase(), label: g }));
    return [...availableGroups, ...extra];
  }, [availableGroups, draft.targetGroups]);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2 space-y-1">
          <label className="block text-xs text-sl-muted">{isEn ? 'Title' : 'Titel'}</label>
          <input
            type="text"
            required
            value={draft.title}
            onChange={(e) => onDraftChange({ ...draft, title: e.target.value })}
            placeholder={
              isEn ? 'e.g. Team Practice / Group Meeting' : 'z. B. Team-Training / Gruppen-Meeting'
            }
            className="w-full px-3 py-2 text-sm rounded-lg border border-sl-border bg-sl-canvas text-sl-heading placeholder:text-sl-subtle focus:outline-none focus:border-sl-accent"
          />
        </div>

        <div className="space-y-1">
          <label className="block text-xs text-sl-muted">
            {isEn ? 'Category' : 'Kategorie'}
          </label>
          <select
            value={draft.category}
            onChange={(e) =>
              onDraftChange({ ...draft, category: e.target.value as EventCategory })
            }
            className="w-full px-3 py-2 text-sm rounded-lg border border-sl-border bg-sl-canvas text-sl-heading focus:outline-none focus:border-sl-accent"
          >
            <option value="TRAINING">{isEn ? 'Practice' : 'Training'}</option>
            <option value="MEETING">Meeting</option>
            <option value="GAME">{isEn ? 'Game' : 'Spiel'}</option>
            <option value="OTHER">{isEn ? 'Other' : 'Sonstiges'}</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="block text-xs text-sl-muted">
            {isEn ? 'Location' : 'Ort / Platz'}
          </label>
          <input
            type="text"
            value={draft.location}
            onChange={(e) => onDraftChange({ ...draft, location: e.target.value })}
            placeholder={isEn ? 'Field A / Meeting Room' : 'Hauptplatz / Besprechungsraum'}
            className="w-full px-3 py-2 text-sm rounded-lg border border-sl-border bg-sl-canvas text-sl-heading placeholder:text-sl-subtle focus:outline-none focus:border-sl-accent"
          />
        </div>

        <div className="space-y-1">
          <label className="block text-xs text-sl-muted">{isEn ? 'Start' : 'Beginn'}</label>
          <input
            type="datetime-local"
            required
            value={draft.startsAtLocal}
            onChange={(e) => onDraftChange({ ...draft, startsAtLocal: e.target.value })}
            className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-sl-border bg-sl-canvas text-sl-heading focus:outline-none focus:border-sl-accent"
          />
        </div>

        <div className="space-y-1">
          <label className="block text-xs text-sl-muted">{isEn ? 'End' : 'Ende'}</label>
          <input
            type="datetime-local"
            required
            value={draft.endsAtLocal}
            onChange={(e) => onDraftChange({ ...draft, endsAtLocal: e.target.value })}
            className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-sl-border bg-sl-canvas text-sl-heading focus:outline-none focus:border-sl-accent"
          />
        </div>

        <div className="sm:col-span-2 space-y-1">
          <label className="block text-xs text-sl-muted">
            {isEn ? 'Description / Notes' : 'Beschreibung / Hinweise'}
          </label>
          <textarea
            rows={2}
            value={draft.description}
            onChange={(e) => onDraftChange({ ...draft, description: e.target.value })}
            placeholder={
              isEn ? 'Equipment, meeting point, agenda…' : 'Ausrüstung, Treffpunkt, Ablauf…'
            }
            className="w-full px-3 py-2 text-sm rounded-lg border border-sl-border bg-sl-canvas text-sl-heading placeholder:text-sl-subtle focus:outline-none focus:border-sl-accent"
          />
        </div>
      </div>

      {!isEditing && (
        <div className="pt-3 border-t border-sl-border space-y-2">
          <label className="block text-xs font-medium text-sl-primary">
            {isEn
              ? 'Series (creates individual events)'
              : 'Terminserie (erzeugt einzelne Pflicht-Termine)'}
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={draft.recurrenceKind}
              onChange={(e) =>
                onDraftChange({ ...draft, recurrenceKind: e.target.value as RecurrenceKind })
              }
              className="px-3 py-2 text-sm rounded-lg border border-sl-border bg-sl-canvas text-sl-heading"
            >
              <option value="NONE">{isEn ? 'Single event' : 'Einzeltermin'}</option>
              <option value="WEEKLY">{isEn ? 'Weekly' : 'Wöchentlich'}</option>
              <option value="BIWEEKLY">{isEn ? 'Bi-weekly' : 'Alle 2 Wochen'}</option>
            </select>
            {draft.recurrenceKind !== 'NONE' && (
              <input
                type="date"
                required
                value={draft.untilDate}
                onChange={(e) => onDraftChange({ ...draft, untilDate: e.target.value })}
                aria-label={isEn ? 'Series end date' : 'Serien-Enddatum'}
                className="px-3 py-2 text-sm font-mono rounded-lg border border-sl-border bg-sl-canvas text-sl-heading"
              />
            )}
          </div>
        </div>
      )}

      {/* Zielgruppen-Einladung über dynamische Gruppen, optionale Positionen, Rollen & Einzelnutzer */}
      <div className="pt-3 border-t border-sl-border space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-sl-primary">
            {isEn ? 'Target Audience' : 'Zielgruppe & Einladungen'}
          </span>
          <span className="text-xs font-mono tabular-nums text-sl-accent">
            {previewInvitedCount} {isEn ? 'members invited' : 'Personen eingeladen'}
          </span>
        </div>

        <label className="flex items-center gap-2 text-sm text-sl-heading cursor-pointer">
          <input
            type="checkbox"
            checked={draft.targetAll}
            onChange={(e) => onDraftChange({ ...draft, targetAll: e.target.checked })}
            className="rounded border-sl-border-strong bg-sl-canvas"
          />
          <span>
            {isEn ? 'Invite entire active team' : 'Gesamtes aktives Team einladen'}
          </span>
        </label>

        {!draft.targetAll && (
          <div className="space-y-3 rounded-lg border border-sl-border bg-sl-canvas p-3.5">
            <div className="space-y-1.5">
              <span className="text-xs text-sl-muted">{isEn ? 'Groups' : 'Gruppen'}</span>
              {allDisplayedGroups.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {allDisplayedGroups.map((group) => {
                    const active = draft.targetGroups.some(
                      (g) => g.toLowerCase() === group.label.toLowerCase()
                    );
                    return (
                      <button
                        key={group.key}
                        type="button"
                        onClick={() => toggleArrayField('targetGroups', group.label)}
                        className={`px-2.5 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap ${
                          active
                            ? 'bg-sl-accent border-sl-accent text-sl-accent-contrast'
                            : 'border-sl-border bg-sl-surface text-sl-primary hover:border-sl-border-strong'
                        }`}
                      >
                        {group.label}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={customGroup}
                  onChange={(e) => setCustomGroup(e.target.value)}
                  placeholder={
                    isEn ? 'Add custom group tag…' : 'Weitere Gruppe eingeben (z. B. Jugend, Torwart)…'
                  }
                  className="flex-1 px-2.5 py-1.5 text-xs rounded-md border border-sl-border bg-sl-surface text-sl-heading placeholder:text-sl-subtle"
                />
                <button
                  type="button"
                  onClick={handleAddCustomGroup}
                  className="px-2.5 py-1.5 rounded-md border border-sl-border bg-sl-elevated hover:border-sl-border-strong text-xs text-sl-heading whitespace-nowrap"
                >
                  {isEn ? 'Add' : 'Hinzufügen'}
                </button>
              </div>
            </div>

            {availablePositions.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-xs text-sl-muted">
                  {isEn ? 'Specific Positions' : 'Spezifische Positionen'}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {availablePositions.map((pos) => {
                    const active = draft.targetPositions.includes(pos);
                    return (
                      <button
                        key={pos}
                        type="button"
                        onClick={() => toggleArrayField('targetPositions', pos)}
                        className={`px-2 py-1 rounded-md border text-xs font-mono whitespace-nowrap ${
                          active
                            ? 'bg-sl-accent border-sl-accent text-sl-accent-contrast'
                            : 'border-sl-border bg-sl-surface text-sl-primary hover:border-sl-border-strong'
                        }`}
                      >
                        {pos}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <span className="text-xs text-sl-muted">{isEn ? 'Roles' : 'Team-Rollen'}</span>
              <div className="flex flex-wrap gap-1.5">
                {(['TEAM_ADMIN', 'STAFF', 'MEMBER'] as TeamRolle[]).map((r) => {
                  const active = draft.targetRoles.includes(r);
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => toggleArrayField('targetRoles', r)}
                      className={`px-2.5 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap ${
                        active
                          ? 'bg-sl-accent border-sl-accent text-sl-accent-contrast'
                          : 'border-sl-border bg-sl-surface text-sl-primary hover:border-sl-border-strong'
                      }`}
                    >
                      {formatRoleLabel(r, locale)}
                    </button>
                  );
                })}
              </div>
            </div>

            {roster.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-xs text-sl-muted">
                  {isEn
                    ? 'Individual Members (optional)'
                    : 'Einzelpersonen (optional)'}
                </span>
                <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
                  {roster
                    .filter((m) => m.status === 'ACTIVE')
                    .map((m) => (
                      <label
                        key={m.userUuid}
                        className="flex items-center gap-2 px-2 py-1 rounded border border-sl-border text-xs text-sl-primary cursor-pointer hover:bg-sl-elevated/50"
                      >
                        <input
                          type="checkbox"
                          checked={draft.targetUserUuids.includes(m.userUuid)}
                          onChange={() => toggleArrayField('targetUserUuids', m.userUuid)}
                        />
                        <span className="truncate">
                          {m.trikotNummer ? `#${m.trikotNummer} ` : ''}
                          {m.vollerName}
                        </span>
                        {m.position && (
                          <span className="ml-auto text-sl-subtle font-mono">{m.position}</span>
                        )}
                      </label>
                    ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Frist-Override */}
      <div className="pt-3 border-t border-sl-border space-y-2">
        <label className="flex items-center gap-2 text-xs text-sl-primary cursor-pointer">
          <input
            type="checkbox"
            checked={draft.useCutoffOverride}
            onChange={(e) =>
              onDraftChange({ ...draft, useCutoffOverride: e.target.checked })
            }
          />
          <span>
            {isEn
              ? 'Override team response deadline for this event'
              : 'Team-Standardfrist für diesen Termin überschreiben'}
          </span>
        </label>
        {draft.useCutoffOverride && (
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={0}
              step="0.5"
              value={draft.cutoffHours}
              onChange={(e) => onDraftChange({ ...draft, cutoffHours: e.target.value })}
              className="w-28 px-3 py-1.5 text-sm font-mono tabular-nums rounded-lg border border-sl-border bg-sl-canvas text-sl-heading"
            />
            <span className="text-xs text-sl-muted">
              {isEn ? 'hours before start' : 'Stunden vor Terminbeginn'}
            </span>
          </div>
        )}
      </div>

      {/* Initiale Link-Anhänge */}
      {!isEditing && (
        <div className="pt-3 border-t border-sl-border space-y-2">
          <span className="block text-xs font-medium text-sl-primary">
            {isEn ? 'Initial Web Links (optional)' : 'Links anhängen (optional)'}
          </span>
          {draft.attachments.length > 0 && (
            <ul className="space-y-1">
              {draft.attachments.map((att, idx) => (
                <li
                  key={`${att.url}-${idx}`}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 rounded bg-sl-canvas border border-sl-border text-xs text-sl-primary"
                >
                  <span className="truncate">
                    {att.title} · <span className="text-sl-muted">{att.url}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onDraftChange({
                        ...draft,
                        attachments: draft.attachments.filter((_, i) => i !== idx),
                      })
                    }
                    className="text-sl-muted hover:text-sl-danger-text"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_1.4fr_auto] gap-2">
            <input
              type="text"
              value={linkTitle}
              onChange={(e) => setLinkTitle(e.target.value)}
              placeholder={isEn ? 'Link title' : 'Link-Titel'}
              className="px-3 py-1.5 text-xs rounded-lg border border-sl-border bg-sl-canvas text-sl-heading placeholder:text-sl-subtle"
            />
            <input
              type="url"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://..."
              className="px-3 py-1.5 text-xs rounded-lg border border-sl-border bg-sl-canvas text-sl-heading placeholder:text-sl-subtle"
            />
            <button
              type="button"
              onClick={handleAddInitialLink}
              className="px-3 py-1.5 rounded-lg border border-sl-border bg-sl-elevated hover:border-sl-border-strong text-xs text-sl-heading inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isEn ? 'Add' : 'Hinzufügen'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function buildSavePayload(
  draft: EventFormDraft,
  season: string,
  isEn: boolean
): { payload?: SaveEventPayload; error?: string } {
  if (!draft.title.trim()) {
    return { error: isEn ? 'Title is required.' : 'Bitte einen Titel eingeben.' };
  }

  const startDate = new Date(draft.startsAtLocal);
  const endDate = new Date(draft.endsAtLocal);
  if (
    Number.isNaN(startDate.getTime()) ||
    Number.isNaN(endDate.getTime()) ||
    endDate <= startDate
  ) {
    return {
      error: isEn
        ? 'End time must be after start time.'
        : 'Endzeit muss nach der Startzeit liegen.',
    };
  }

  const parsedHours = Number.parseFloat(draft.cutoffHours.replace(',', '.'));
  const cutoffMinutesOverride = draft.useCutoffOverride
    ? Number.isFinite(parsedHours) && parsedHours >= 0
      ? Math.round(parsedHours * 60)
      : 0
    : null;

  const isEditing = draft.editingEventId !== null;
  return {
    payload: {
      title: draft.title.trim(),
      description: draft.description.trim(),
      category: draft.category,
      location: draft.location.trim(),
      season,
      startsAt: startDate.toISOString(),
      endsAt: endDate.toISOString(),
      cutoffMinutesOverride,
      targetAll: draft.targetAll,
      targetGroups: draft.targetGroups,
      targetPositions: draft.targetPositions,
      targetRoles: draft.targetRoles,
      targetUserUuids: draft.targetUserUuids,
      ...(isEditing
        ? {}
        : {
            recurrenceKind: draft.recurrenceKind,
            untilDate: draft.recurrenceKind === 'NONE' ? undefined : draft.untilDate,
          }),
      ...(isEditing ? {} : { attachments: draft.attachments }),
    },
  };
}

export function EventFormModal({
  season,
  draft,
  onDraftChange,
  roster,
  groups,
  userGroups,
  locale = 'de',
  onClose,
  onPopOutToTab,
  onSave,
}: {
  season: string;
  draft: EventFormDraft;
  onDraftChange: (next: EventFormDraft) => void;
  roster: RosterMember[];
  groups: AttendanceGroup[];
  userGroups: string[];
  locale?: string;
  onClose: () => void;
  onPopOutToTab: () => void;
  onSave: (payload: SaveEventPayload, eventId?: string) => Promise<void>;
}) {
  const isEn = locale.startsWith('en');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isEditing = draft.editingEventId !== null;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const built = buildSavePayload(draft, season, isEn);
    if (built.error || !built.payload) {
      setError(built.error ?? 'Ungültige Eingaben.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(built.payload, draft.editingEventId ?? undefined);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fehler beim Speichern.');
    } finally {
      setSaving(false);
    }
  }

  const content = (
    <div className="sl-attendance-scope">
      <div
        role="dialog"
        aria-modal="true"
        className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-3 sm:p-6"
      >
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-2xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)] flex flex-col rounded-xl border border-sl-border bg-sl-surface overflow-hidden shadow-2xl"
        >
          <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-4 border-b border-sl-border bg-sl-surface">
            <h2 className="text-base font-semibold text-sl-heading truncate">
              {isEditing
                ? isEn
                  ? 'Edit Event'
                  : 'Termin bearbeiten'
                : isEn
                  ? 'Create Event or Series'
                  : 'Neuen Termin oder Serie anlegen'}
            </h2>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onPopOutToTab}
                className="px-2.5 py-1.5 rounded-lg border border-sl-border-strong hover:bg-sl-elevated text-xs font-medium text-sl-primary hover:text-sl-heading inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <PanelTop className="w-3.5 h-3.5" />
                <span>{isEn ? 'Open in Tab' : 'In Tab öffnen'}</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label={isEn ? 'Close' : 'Schließen'}
                className="p-1.5 rounded-lg text-sl-muted hover:text-sl-heading hover:bg-sl-elevated"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 space-y-4">
            <EventFormFields
              draft={draft}
              onDraftChange={onDraftChange}
              roster={roster}
              groups={groups}
              userGroups={userGroups}
              locale={locale}
            />
            {error && <p className="text-xs text-sl-danger-text">{error}</p>}
          </div>

          <div className="shrink-0 flex items-center justify-end gap-2 px-5 py-3.5 border-t border-sl-border bg-sl-canvas">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-sl-border text-xs font-medium text-sl-primary hover:text-sl-heading hover:border-sl-border-strong"
            >
              {isEn ? 'Cancel' : 'Abbrechen'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-sl-accent hover:bg-sl-accent-hover text-xs font-medium text-sl-accent-contrast disabled:opacity-50"
            >
              {saving
                ? isEn
                  ? 'Saving…'
                  : 'Speichert…'
                : isEditing
                  ? isEn
                    ? 'Save changes'
                    : 'Änderungen speichern'
                  : isEn
                    ? 'Create Event'
                    : 'Termin anlegen'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
}

export function EventFormTabView({
  season,
  draft,
  onDraftChange,
  roster,
  groups,
  userGroups,
  isReadOnly = false,
  locale = 'de',
  onCancel,
  onPopInOverlay,
  onSave,
}: {
  season: string;
  draft: EventFormDraft;
  onDraftChange: (next: EventFormDraft) => void;
  roster: RosterMember[];
  groups: AttendanceGroup[];
  userGroups: string[];
  isReadOnly?: boolean;
  locale?: string;
  onCancel: () => void;
  onPopInOverlay: () => void;
  onSave: (payload: SaveEventPayload, eventId?: string) => Promise<void>;
}) {
  const isEn = locale.startsWith('en');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isEditing = draft.editingEventId !== null;

  if (isReadOnly) {
    return (
      <section className="rounded-xl border border-sl-border bg-sl-surface p-8 text-center space-y-2">
        <h2 className="text-base font-semibold text-sl-heading">
          {isEn ? 'Team is archived' : 'Team ist archiviert'}
        </h2>
        <p className="text-xs text-sl-muted">
          {isEn
            ? 'Creating or editing events is disabled in read-only mode.'
            : 'Das Anlegen oder Bearbeiten von Terminen ist im Nur-Lese-Modus deaktiviert.'}
        </p>
      </section>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const built = buildSavePayload(draft, season, isEn);
    if (built.error || !built.payload) {
      setError(built.error ?? 'Ungültige Eingaben.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(built.payload, draft.editingEventId ?? undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fehler beim Speichern.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl border border-sl-border bg-sl-surface p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sl-border pb-3">
        <h2 className="text-base font-semibold text-sl-heading">
          {isEditing
            ? isEn
              ? 'Edit Event'
              : 'Termin bearbeiten'
            : isEn
              ? 'Create Event or Series'
              : 'Neuen Termin oder Serie anlegen'}
        </h2>
        <button
          type="button"
          onClick={onPopInOverlay}
          className="px-3 py-1.5 rounded-lg border border-sl-border-strong hover:bg-sl-elevated text-xs font-medium text-sl-primary hover:text-sl-heading inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <Minimize2 className="w-3.5 h-3.5" />
          <span>{isEn ? 'Switch to Overlay' : 'Als Overlay öffnen'}</span>
        </button>
      </div>

      <EventFormFields
        draft={draft}
        onDraftChange={onDraftChange}
        roster={roster}
        groups={groups}
        userGroups={userGroups}
        locale={locale}
      />

      {error && <p className="text-xs text-sl-danger-text">{error}</p>}

      <div className="flex items-center justify-end gap-2 pt-3 border-t border-sl-border">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 rounded-lg border border-sl-border text-xs font-medium text-sl-primary hover:text-sl-heading hover:border-sl-border-strong"
        >
          {isEn ? 'Cancel' : 'Abbrechen'}
        </button>
        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 rounded-lg bg-sl-accent hover:bg-sl-accent-hover text-xs font-medium text-sl-accent-contrast disabled:opacity-50"
        >
          {saving
            ? isEn
              ? 'Saving…'
              : 'Speichert…'
            : isEditing
              ? isEn
                ? 'Save changes'
                : 'Änderungen speichern'
              : isEn
                ? 'Create Event'
                : 'Termin anlegen'}
        </button>
      </div>
    </form>
  );
}
