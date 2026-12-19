---
title: "Entwicklung"
description: "Architektur, PostgreSQL-Schema, SDK-v3-API, Calendar-Entity-Slots, pdfme-Feldmapping, globale Suche, Metriken und Build-Vertrag."
section: entwicklung
order: 40
pluginId: "attendance"
category: "organisation"
audience:
  - developer
---

# Entwicklung – SidelineOS-attendance (SDK v3.0)

## 1. Lokales Setup & Skripte

```bash
npm install
npm run lint     # TypeScript Typprüfung (tsc --noEmit)
npm test         # Domain-, Server- und Bundle-Vertragstests
npm run build    # Erzeugt dist/client.js, dist/client.css und dist/server.js
npm run pack:plugin # Erzeugt build-release/attendance.tar.gz + .sha256
```

Für die lokale Vorschau der gebauten Bundle-Artefakte läuft der Dev-Server auf Port `3000`:

```bash
npm run dev
```

## 2. Architektur & Verzeichnisstruktur

```text
├── plugin.json                        # SDK v3.0 Manifest (scopes, entities-Presets, entitySlots mit region, settingsPanels)
├── migrations/
│   ├── 001_init.sql                   # Basis-Tabellen
│   ├── 002_sdk_v2.sql                 # Gruppen, Saisons, Roster-Cache
│   └── 003_sdk_v3_unified_spaces.sql  # Unified Spaces (space_id), entity_uri & mod_attendance_event_links
├── src/
│   ├── client.tsx                     # definierePlugin (HauptAnsicht, EntityEmbed, EntitySlot, SettingsPanel)
│   ├── server.ts                      # SidelineBackendPlugin (Migrations, handleRequest, searchEntities, listPickableEntities, resolveEntities)
│   ├── types.ts                       # Gemeinsame Domänentypen & URI-Helfer
│   ├── api/
│   │   ├── attendanceApi.ts           # SDK v3 API-Client inkl. 25ms-Coalescing-Batcher für Badges
│   │   ├── calendarApi.ts             # Lose gekoppelter Calendar-Adapter (/api/v3/plugins/calendar/...)
│   │   └── pdfmeApi.ts                # Lose gekoppelter pdfme-Adapter (Option A Direkt-PDF & Option C Handoff)
│   ├── components/                    # Isolierte React-UI (.sl-attendance-scope, ausschließlich sl-*-Tokens)
│   └── services/                      # Pure Domain-Logik (cutoff, targeting, stats, reminders, routing, i18n)
├── scripts/
│   ├── build.mjs                      # esbuild + Tailwind v4 Scoped-CSS-Build (6 Core-Externals)
│   ├── pack.mjs                       # USTAR .tar.gz + SHA-256 Release-Packer
│   └── dev.mjs                        # Status- & Artefakt-Dev-Server (Port 3000)
└── tests/                             # Automatisierte Domain-, Backend- und Build-Vertragstests
```

## 3. Datenbank-Schema (`plugin_attendance`)

Das Plugin greift niemals direkt auf `core.*` oder fremde Plugin-Schemas (wie `plugin_calendar.*`) zu.

Zentrale Tabellen nach Migration `003_sdk_v3_unified_spaces.sql`:

| Tabelle | Schlüssel / Zweck |
|---|---|
| `mod_attendance_event_links` | Primäre Verknüpfungstabelle je `(space_id, event_id)` mit `entity_uri = 'sideline://calendar/event/<id>'`, Termin-Metadaten-Snapshot, `season`, Zielgruppen-Kriterien (`target_*`), `cutoff_minutes_override` und `invited_user_uuids`. |
| `mod_attendance_responses` | Rückmeldungen je `(space_id, event_id, user_uuid)` inkl. `entity_uri`, `status`, `comment`, `source` (`MANUAL` / `LONG_TERM_ABSENCE`), `manual_override`. |
| `mod_attendance_checkins` | Soll-/Ist-Check-Ins je `(space_id, event_id, user_uuid)` inkl. `entity_uri`, `actual_status`, `checked_by`. |
| `mod_attendance_absences` | Langzeitabwesenheiten je `space_id` (`starts_on`, `ends_on`, `reason_type`). |
| `mod_attendance_team_settings` | Space-Einstellungen (`space_id`, `non_invited_visibility`, `response_visibility`, `default_cutoff_minutes`, `live_checkin_enabled`, `reminder_hours_before`). |
| `mod_attendance_user_settings` | Persönliche Benachrichtigungspräferenzen. |
| `mod_attendance_groups` / `mod_attendance_seasons` / `mod_attendance_roster_cache` | Zielgruppen, Saisons und lokaler Kader-Cache je `space_id`. |

## 4. API-Endpunkte (SDK v3.0)

### User-Scope (`/api/v3/plugins/attendance/me/*`)

| Methode | Pfad | Beschreibung |
|---|---|---|
| `GET` | `/me/overview` | Aggregiert anstehende Termine & Abwesenheiten über `ctx.memberSpaces`. |
| `POST` | `/me/sync-events` | Synchronisiert Calendar-Snapshots in die verknüpften Spaces des Nutzers. |
| `GET` / `PUT` | `/settings` / `/settings/user` | Liest/speichert persönliche Benachrichtigungseinstellungen. |
| `POST` | `/metrics/pdfme-export` | Meldet einen abgeschlossenen `pdfme`-Export an `ctx.metrics`. |

### Space-Scope (`/api/v3/plugins/attendance/spaces/:spaceId/*`)

| Methode | Pfad | Beschreibung |
|---|---|---|
| `GET` | `/bootstrap` | Lädt Settings, Events, Abwesenheiten, Roster, Gruppen und Saisons des Spaces. |
| `POST` | `/events/sync` | Synchronisiert Calendar-Snapshots (`CalendarEventSnapshot[]`) nach `mod_attendance_event_links`. |
| `POST` | `/entities/summary` | Read-only Batch-Endpunkt für `calendar.event.card.badges` (verhindert N+1-Queries). |
| `POST` | `/entities/:eventId/ensure` | Legt fehlenden Event-Link aus `entityMeta` idempotent an und liefert `EventDetailView`. |
| `GET` | `/entities/:eventId` | Liefert Detailansicht inkl. Teilnehmerstatus, Check-Ins und Berechtigungsprüfung. |
| `PATCH` | `/entities/:eventId/rules` | Aktualisiert Zielgruppen-Kriterien und `cutoffMinutesOverride` (nur `SPACE_ADMIN` / `STAFF`). |
| `PUT` | `/entities/:eventId/rsvp` | Speichert eigene Rückmeldung oder Staff-Override inkl. Fristprüfung. |
| `PUT` | `/entities/:eventId/checkins` | Speichert Live-Check-In-Status (nur `SPACE_ADMIN` / `STAFF`). |
| `POST` / `DELETE` | `/absences`, `/absences/:id` | Verwaltet Langzeitabwesenheiten inkl. automatischer Absage betroffener Termine. |
| `GET` | `/stats`, `/stats/export` | Berechnet Saison-Statistiken und CSV-Export. |
| `GET` / `PUT` | `/settings`, `/settings/user` | Liest/aktualisiert Space- und Nutzer-Einstellungen. |
| `POST` / `DELETE` | `/groups`, `/groups/:slug` | Verwaltet sportart-agnostische Zielgruppen. |
| `POST` / `PUT` | `/seasons`, `/seasons/:key/activate` | Verwaltet Saisons. |
| `POST` | `/roster-sync`, `/reminders/dispatch` | Aktualisiert Kader-Cache / versendet fällige Erinnerungen. |

## 5. Cross-Plugin-Schnittstellen & SDK-Hooks (2-Säulen-Entity-System)

### Säule 1: Dynamische Presets & Universal-Embeds (`ui:entity-embed`)

`plugin.json` deklariert zwei dynamische Presets unter `manifest.entities[]` (ohne Legacy-`widgets[]`, duplikatfrei für Mein Bereich, Space-Hub & Mobile):

- **`sideline://attendance/preset/open-rsvps`** (`scopes: ["user", "space"]`, `defaultPinned: true`, `allowedSubjectModes: ["viewer"]`): Persönliche offene Rückmeldungen mit 1-Klick-Zu-/Absage (`card` & `embed`). `resolveEntities` verweigert fremde Bezugskontexte strikt mit `FORBIDDEN`.
- **`sideline://attendance/preset/next-event-status`** (`scopes: ["space"]`, `defaultPinned: false`, `allowedSubjectModes: ["space"]`): Aggregierte Zusagen, Unsicherheiten, Absagen und offene Rückmeldungen des nächsten Bereichstermins (keine personenbezogenen Einzelstatus, sicher auch bei `responseVisibility: "STAFF_ONLY"`).

Backend-Hooks auf `SidelineBackendPlugin`:
- **`listPickableEntities(params, ctx)`:** Liefert die im aktiven Scope zulässigen Presets für den Core-Entity-Picker (`GET /api/v3/entities/pick`).
- **`resolveEntities(params, ctx)`:** Batch-Auflösung (max. 50 URIs) inkl. Mobile-ready `summaryFields` und strikten Bezugskontext-Prüfungen (`POST /api/v3/entities/resolve`).

### Säule 2: Calendar Entity-Slots (`SidelineOS-calendar`, `ui:entity-slot`)

- **`calendar.event.detail.sidebar`** (`region: "sidebar"`, `placement: "card"`): Dockt im Kalender-Termindetail an `sideline://calendar/event/:id` an und bietet 4-Status-RSVP, Kommentar, Teilnehmerliste, Staff-Regel-Editor, Live-Check-In und `pdfme`-Export.
- **`calendar.event.card.badges`** (`region: "badge"`, `placement: "card"`): Zeigt den kompakten Status-Indikator und Zusagen-Zähler horizontal in Kalender-Kacheln. Der Client bündelt parallele Badge-Aufrufe innerhalb eines **25-ms-Fensters** in genau einen `POST /entities/summary`-Request (kein N+1).

### pdfme Export-API (`SidelineOS-pdfme`)

`src/api/pdfmeApi.ts` ruft die offizielle Export-API `/api/v3/plugins/pdfme/spaces/:spaceId/export` auf:
- Vorlagen-Discovery: `GET .../templates?module=attendance` (bei `404`/`403` wird die Export-UI ausgeblendet).
- **Option A (Direkt-PDF):** `POST .../templates/:id/render`
- **Option C (Handoff):** `POST .../handoffs` mit `sourceModule: "attendance"` und Weiterleitung zu `/spaces/:spaceId/modules/pdfme?handoff=...`

Standardisierte **1:1-Feldnamen** in `inputs[0]`:

- **Termin-/Check-In-Liste (`buildEventPdfmeInputs`):** `spaceName`, `eventTitle`, `eventDate`, `eventTime`, `eventLocation`, `eventCategory`, `invitedCount`, `acceptedCount`, `inactiveCount`, `maybeCount`, `declinedCount`, `openCount`, `checkedInCount`, `generatedDate`, `attendeesTable` (`string[][]`: `[Name, Position/Tags, Rückmeldung, Kommentar, Check-In]`).
- **Saison-Statistikbericht (`buildSeasonStatsPdfmeInputs`):** `spaceName`, `seasonLabel`, `generatedDate`, `totalEvents`, `totalMembers`, `averageAttendanceRate`, `memberStatsTable` (`string[][]`: `[Name, Position/Tags, Eingeladen, Anwesend, Inaktiv, Abwesend, Quote, Check-In]`).

### Globale Suche (`searchEntities`) & Metriken (`ctx.metrics`)

- **`searchEntities(query, ctx)`:** Durchsucht verknüpfte Termine (`mod_attendance_event_links`) innerhalb des aktiven Spaces bzw. aller `ctx.memberSpaces` (max. 10 Treffer, URI `sideline://calendar/event/<id>`).
- **`ctx.metrics.increment(...)`:** Zählt `attendance.rsvp_submitted`, `attendance.checkin_recorded`, `attendance.absence_created` und `attendance.pdfme_exported`.

## 6. Build-Vertrag (6 Core-Externals & CSS-Isolation)

- **`scripts/build.mjs`** markiert exakt die 6 Core-ImportMap-Module als `external`:
  `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`, `lucide-react`, `@sidelineos/plugin-sdk`.
- Sämtliche Styles werden mit Tailwind v4 strikt unter `.sl-attendance-scope` gekapselt und verwenden ausschließlich semantische Core-Design-Tokens (`--sl-*` / `sl-*`).
