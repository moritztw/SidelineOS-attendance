---
title: "Administration"
description: "Installation, Berechtigungen, Space-Konfiguration, Datenschutz, Backup und Upgrade-Hinweise von v2 auf v3 für SidelineOS-attendance."
section: administration
order: 30
pluginId: "attendance"
category: "organisation"
audience:
  - admin
---

# Administration – Anwesenheit & Kader-Check-In

## 1. Installation & Aktivierung

1. **Katalog-Installation:** Im SidelineOS-Core unter **System-Einstellungen → Plugins → Katalog** in der Kategorie **`organisation`** das Plugin **Anwesenheit & Kader-Check-In (`attendance`)** installieren.
2. **Aktivierung je Space:** In den gewünschten Spaces (z. B. Mannschaft, Abteilung oder Projekt) das Modul aktivieren.
3. **Empfohlene Kombinationen:**
   - **`SidelineOS-calendar`** im selben Space aktivieren, damit Termine synchronisiert werden und die Entity-Slots im Kalender erscheinen.
   - **`SidelineOS-pdfme`** optional aktivieren und Vorlagen mit Zielmodul `attendance` freigeben, wenn PDF-Teilnehmerlisten oder Saisonberichte benötigt werden.

## 2. Erforderliche Berechtigungen (Permissions)

Das Plugin nutzt ausschließlich **Standard-Permissions** und benötigt **keine** privilegierten System-Capabilities:

| Permission | Zweck |
|---|---|
| `db:plugin-schema` | Eigenes PostgreSQL-Schema `plugin_attendance` (strikt isoliert vom Core-Schema). |
| `notifications:send` | Versand von Termin-Erinnerungen über die Core-Notification-Pipeline. |
| `metrics:emit` | Datenschutzfreundliche Zähler (z. B. abgegebene Rückmeldungen, Check-Ins, Exporte). |
| `ui:home-widget` | Bereitstellung des Start-Hub-Widgets `open-rsvps`. |
| `ui:entity-slot` | Einbettung der Kalender-Slots (`calendar.event.detail.sidebar`, `calendar.event.card.badges`). |
| `ui:account-panel` | Persönliches Einstellungs-Panel für Erinnerungen. |
| `ui:space-panel` | Space-Konfigurationspanel für Fristen, Sichtbarkeit, Gruppen und Saisons. |

> **Hinweis:** Seit `v3.0.0` wird **keine** Storage-Berechtigung (`storage:team-rw` / `storage:space-rw`) mehr angefordert, da Terminanhänge vollständig bei `SidelineOS-calendar` liegen.

## 3. Space-Konfiguration

Space-Admins konfigurieren das Modul unter **Space-Einstellungen → Module → Anwesenheit, Fristen & Check-In**:

- **Sichtbarkeit für nicht-eingeladene Mitglieder:**
  - *Transparent (`TRANSPARENT`):* Termine werden ausgegraut mit Lese-Hinweis angezeigt.
  - *Exklusiv (`HIDDEN`):* Termine, zu denen eine Person nicht eingeladen ist, werden komplett verborgen.
- **Datenschutz (Sichtbarkeit von Rückmeldungen & Kommentaren):**
  - *Gesamter Space (`SPACE`):* Alle eingeladenen Space-Mitglieder sehen Status und Kommentare.
  - *Nur Staff & Space-Admins (`STAFF_ONLY`):* Einzelne Rückmeldungen und Abmeldegründe bleiben ausschließlich für Trainer und Admins sichtbar.
- **Standard-Rückmeldefrist:** Vorlaufzeit in Stunden vor Terminbeginn (Standard: `4` Stunden).
- **Erinnerungs-Vorlauf:** Zeitraum vor Fristablauf, in dem offene Rückmeldungen erinnert werden (Standard: `24` Stunden).
- **Live-Check-In (Opt-In):** Schaltet den Reiter *Live-Check-In* für Staff und Space-Admins frei.
- **Zielgruppen & Saisons:** Pflege sportart-agnostischer Gruppen (ergänzend zu Core-Space-Tags) und Verwaltung der aktiven Saison.

## 4. Read-Only-Verhalten & Rollenmodell (SDK v3.0)

Das Backend erzwingt serverseitig strikte Zugriffskontrollen:

| Zustand / Rolle | Verhalten | HTTP-Status bei Schreibversuch |
|---|---|---|
| `SPACE_ADMIN` / `STAFF` | Vollzugriff inkl. Regeln, Staff-Override, Live-Check-In, CSV-Export und Space-Einstellungen. | `200` / `201` |
| `MEMBER` | Eigene Rückmeldungen (vor Fristablauf), eigene Langzeitabwesenheiten, Ansicht nach Sichtbarkeitsregel. | `403` bei Staff-Aktionen / abgelaufener Frist |
| `GUEST` | Strikt schreibgeschützt. | `403 SPACE_GUEST_READ_ONLY` |
| Space `ARCHIVED` | Vollständiger Nur-Lese-Modus; historische Statistiken & Exporte bleiben erhalten. | `409 SPACE_ARCHIVED` |
| Space `LOCKED` | Temporärer Nur-Lese-Modus während eines Sync-/Checkout-Locks (inkl. Anzeige des Lock-Knotens). | `423 SPACE_LOCKED` |

## 5. Datenschutz, Metriken & Backup

- **Datensparsamkeit:** Gespeichert werden ausschließlich User-UUIDs, Anzeigenamen-Cache für den Space-Kader, Statuswerte, optionale Kommentare sowie Abwesenheitszeiträume im Schema `plugin_attendance`.
- **Anonyme Metriken:** Über `ctx.metrics.increment(...)` werden ausschließlich aggregierte Ereigniszähler ohne Personenbezug gemeldet (`attendance.rsvp_submitted`, `attendance.checkin_recorded`, `attendance.absence_created`, `attendance.pdfme_exported`).
- **Backup:** Ein regulärer PostgreSQL-Dump der SidelineOS-Datenbank sichert das Schema `plugin_attendance` automatisch mit.

## 6. Upgrade von v2.x auf v3.0.0

- Die Migration `migrations/003_sdk_v3_unified_spaces.sql` läuft beim Start von SidelineOS-Core `>= 0.3.0` automatisch und **verlustfrei**:
  - Bestehende `team_id`-Werte werden automatisch in `space_id` überführt.
  - Legacy-Rollen `TEAM_ADMIN` und `CLUB_ADMIN` werden auf `SPACE_ADMIN` normalisiert.
  - Bestehende Termine aus `mod_attendance_events` werden in `mod_attendance_event_links` samt `entity_uri` (`sideline://calendar/event/<id>`) migriert, sodass historische Rückmeldungen, Check-Ins und Statistiken vollständig erhalten bleiben.
- Alte Legacy-Tabellen werden nicht automatisch gedroppt, um ein sicheres Rollback bzw. Audit zu ermöglichen.
