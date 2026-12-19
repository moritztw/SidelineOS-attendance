---
title: "Nutzer Dokumentation"
description: "Anleitung für Spieler, Mitglieder und Trainer: Rückmeldungen abgeben, Langzeitabwesenheiten pflegen, Live-Check-In und PDF-Exporte nutzen."
section: nutzer
order: 20
pluginId: "attendance"
category: "organisation"
audience:
  - user
---

# Nutzer Dokumentation – Anwesenheit & Kader-Check-In

Diese Anleitung richtet sich an Mitglieder, Spieler und Trainer (Staff) im täglichen Einsatz.

## 1. Schnell-Rückmeldung abgeben

Rückmeldungen kannst du an drei Stellen mit einem Klick abgeben:

1. **Startseiten-Presets (*Offene Rückmeldungen* & *Status nächster Termin*):** Direkt in **Mein Bereich** oder im **Space-Hub** siehst du deine nächsten unbeantworteten Termine (`open-rsvps`, streng persönlich) mit sofortiger 1-Klick-Antwort (✓ *Anwesend*, ? *Unsicher*, ✕ *Abwesend*) sowie optional den aggregierten Stand des nächsten Bereichstermins (`next-event-status`).
2. **Direkt im Kalender-Termin (`SidelineOS-calendar`):** In der Kalender-Kachel siehst du deinen aktuellen Status samt Zusagen-Zähler; in der Termin-Detailansicht erscheint der vollständige Bereich **Anwesenheit & Rückmeldung**.
3. **Im Modul *Anwesenheit* (`/me` oder im Space):** Unter **Übersicht** findest du anstehende, vergangene und offene Termine inklusive Filter und Kommentarfeld.

### Bedeutung der vier Status

| Status | Wann verwenden? |
|---|---|
| **Anwesend** | Du nimmst aktiv am Termin teil. |
| **Inaktiv** | Du bist vor Ort (z. B. leicht angeschlagen am Spielfeldrand), trainierst oder spielst aber nicht voll mit. |
| **Unsicher** | Deine Teilnahme steht noch nicht final fest — bitte vor Ablauf der Rückmeldefrist aktualisieren. |
| **Abwesend** | Du kannst am Termin nicht teilnehmen (optional mit kurzer Begründung). |

## 2. Rückmeldefristen (Cutoff)

Jeder Termin besitzt eine sichtbare **Antwortfrist** (Standard laut Space-Einstellung oder individuell pro Termin).

- **Vor Fristablauf:** Du kannst deinen Status und deinen Kommentar jederzeit ändern.
- **Nach Fristablauf:** Für Mitglieder (`MEMBER`) wird die Eingabe gesperrt. Bei kurzfristigen Ausfällen kann **Staff** oder ein **Space-Admin** deinen Status weiterhin aktualisieren.

## 3. Langzeitabwesenheiten eintragen

Für Urlaube, Verletzungen oder längere berufliche Ausfälle wählst du im Space-Menü **Abwesenheiten**:

1. Grund wählen (*Urlaub*, *Verletzung* oder *Privat / Beruf*).
2. Start- und Enddatum eintragen (optional mit kurzer Notiz).
3. Speichern: Alle anstehenden Termine in diesem Zeitraum, zu denen du eingeladen bist, werden automatisch auf **Abwesend** gesetzt.
4. Wenn du ausnahmsweise doch an einem einzelnen Termin innerhalb des Zeitraums teilnehmen kannst, überschreibst du diesen Termin einfach manuell — dein manueller Status bleibt erhalten.

## 4. Arbeitsabläufe für Trainer & Staff

### Zielgruppen & Frist pro Termin anpassen

Im Termin-Detail (sowohl im Modul *Anwesenheit* als auch direkt im Kalender-Slot) können Staff und Space-Admins über **Regeln** festlegen:
- Ob der gesamte Space oder bestimmte Tags/Gruppen eingeladen sind.
- Ob für diesen Termin eine abweichende Antwortfrist (in Minuten vor Beginn) gelten soll.

### Live-Check-In auf dem Platz

Ist **Live-Check-In** in den Space-Einstellungen aktiviert, erscheint der Menüpunkt **Live-Check-In** für Staff und Space-Admins:
- Termin auswählen und optional nach Gruppe/Tag oder Position filtern.
- Pro Teilnehmer mit einem Tipp den **Ist-Status** (*Anwesend*, *Inaktiv*, *Abwesend*) erfassen.
- Weicht der Ist-Status von der ursprünglichen Rückmeldung (Soll) ab, wird die Zeile deutlich markiert.

### Statistiken & Exporte

Unter **Statistiken** siehst du die Beteiligungsquote je Person, Gruppe/Tag und Position (berechnet ausschließlich auf Basis tatsächlich eingeladener Termine).
- **CSV Export:** Lädt die tabellarische Auswertung direkt herunter (für Staff/Admins).
- **PDF-Export (`SidelineOS-pdfme`):** Ist das `pdfme`-Modul aktiv und mindestens eine Vorlage für `attendance` freigegeben, erscheint der Button **PDF-Export** bzw. **Saisonbericht (PDF)**:
  - **Direkt-PDF:** Erzeugt die fertige PDF-Datei unmittelbar als Download.
  - **In pdfme öffnen:** Übergibt alle Daten für 30 Minuten in den pdfme-Editor zum optionalen Nachbearbeiten.

## 5. Persönliche Benachrichtigungen

Unter **Account-Einstellungen → Benachrichtigungen → Anwesenheit & Erinnerungen** kannst du individuell steuern, ob du bei neuen Termin-Einladungen und vor Ablauf offener Rückmeldefristen erinnert werden möchtest.

## 6. Häufige Fragen (FAQ)

- **Warum kann ich keinen neuen Termin anlegen?**  
  Termine werden zentral im Modul **Kalender (`SidelineOS-calendar`)** angelegt und bearbeitet. Neue Termine erscheinen automatisch in der Anwesenheitsübersicht.
- **Warum ist ein Space schreibgeschützt?**  
  Ist ein Space archiviert (`ARCHIVED`), temporär ausgecheckt/gesperrt (`LOCKED`) oder bist du als Gast (`GUEST`) angemeldet, sind Änderungen deaktiviert — Statistiken und bestehende Listen bleiben weiterhin lesbar.
