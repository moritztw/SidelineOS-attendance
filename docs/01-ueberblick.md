---
title: "Überblick"
description: "Anwesenheitsverwaltung, 4-Status-Rückmeldungen, Fristen, Langzeitabwesenheiten, Live-Check-In und Auswertungen für SidelineOS Spaces."
section: ueberblick
order: 10
pluginId: "attendance"
category: "organisation"
audience:
  - user
  - admin
  - developer
---

# SidelineOS – Anwesenheit & Kader-Check-In (Überblick)

Das Modul **Anwesenheit & Kader-Check-In (`attendance`)** steuert Rückmeldungen, Antwortfristen, Langzeitabwesenheiten, den Soll-/Ist-Abgleich auf dem Platz (Live-Check-In) sowie faire Saison-Statistiken über beliebige Sportarten und Organisationsstrukturen hinweg.

## Abgrenzung zu anderen Modulen

Seit **SDK v3.0 (`v3.0.0`)** folgt das Plugin strikt dem **Single-Responsibility-Prinzip**:

- **Terminverwaltung & Kalender:** Liegen vollständig bei [`SidelineOS-calendar`](https://github.com/moritztw/SidelineOS-calendar). `attendance` dockt über **Entity-Slots** (`calendar.event.detail.sidebar` und `calendar.event.card.badges`) direkt an jeden Kalendereintrag (`sideline://calendar/event/<id>`) an und dupliziert keinen eigenen Kalender und kein eigenes Termin-CRUD.
- **PDF-Druck & Teilnehmerbögen:** Erfolgen lose gekoppelt über [`SidelineOS-pdfme`](https://github.com/moritztw/SidelineOS-pdfme) (Direkt-PDF oder 30-Minuten-Handoff). Ist `pdfme` nicht installiert, bleibt das Export-Menü automatisch ausgeblendet.
- **Benachrichtigungen:** Nutzen die Core-Notification-Pipeline (`notifications:send`), sodass individuelle Nutzer-Kanäle und Space-Regeln zentral greifen.

## Kernfunktionen

- **4-Status-Rückmeldung (RSVP):** *Anwesend*, *Inaktiv* (z. B. verletzt am Spielfeldrand), *Unsicher* und *Abwesend* inklusive optionaler Begründung.
- **Dynamisches Zielgruppen-Targeting:** Einladungen für den gesamten Space oder gefiltert nach Space-Tags/Gruppen, Positionen, Rollen und Einzelpersonen.
- **Verbindliche Antwortfristen (Cutoff):** Space-weiter Standard plus terminspezifisches Override; Staff und Space-Admins können auch nach Fristablauf korrigieren.
- **Langzeitabwesenheiten:** Urlaubs-, Verletzungs- oder Privatzeiträume setzen anstehende eingeladene Termine automatisch auf *Abwesend* (ohne manuelle Einzel-Overrides zu überschreiben).
- **Live-Check-In (Opt-In):** Touch-optimierter Soll-/Ist-Abgleich auf dem Platz inklusive Abweichungs-Hinweisen.
- **Statistiken & Exporte:** Quoten auf Basis tatsächlich eingeladener Termine, gruppiert nach Tags/Gruppen und Positionen, inklusive CSV- und optionalem `pdfme`-Export.
- **Persönliche Übersicht (`/me`) & Startseiten-Presets (`EntityEmbed`):** Aggregiert offene Rückmeldungen (`open-rsvps`, streng persönlich) sowie den aggregierten Rückmeldestand des nächsten Bereichstermins (`next-event-status`) direkt für *Mein Bereich*, *Space-Hub* und Mobile-Clients.

## Unterstützte Scopes

| Scope | Beschreibung |
|---|---|
| `user` (`/me`) | Persönliche, bereichsübergreifende Übersicht aller anstehenden Termine & offenen Rückmeldungen sowie das anheftbare Preset `open-rsvps` (`viewer`). |
| `space` | Bereichsbezogene Übersicht, Langzeitabwesenheiten, Live-Check-In, Saison-Statistiken, Event-Details, Space-Einstellungen sowie die Presets `open-rsvps` (`viewer`) und `next-event-status` (`space`). |

## Voraussetzungen

- **Pflicht:** `SidelineOS-core >= 0.3.0` (`@sidelineos/plugin-sdk` v3.0).
- **Empfohlen:** `SidelineOS-calendar >= 1.0.0` zum Anlegen, Bearbeiten und Synchronisieren von Terminen sowie für eingebettete RSVP-Slots.
- **Optional:** `SidelineOS-pdfme >= 1.0.0` für formatierte Teilnehmerlisten, Check-In-Bögen und Saisonberichte im PDF-Format.
