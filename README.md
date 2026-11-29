# SidelineOS-attendance

Anwesenheits-, Kalender- und Verfügbarkeits-Plugin für **[SidelineOS-Core](https://github.com/moritztw/SidelineOS-core)** (SDK `v2.0`, kompatibel ab Core `v0.2.0` inkl. 4-Schichten-Navigation, sportart-agnostischer Rollen & Gruppen, Team-Archivierung/Read-Only-Modus, Storage-API und Semantik-Tokens `sl-*`).

## Funktionsumfang

- **Eigenes Event- & Kalendermodul:** Einzeltermine und Serientermine (erzeugen eigenständige Einzeltermine gemäß Einzeltermin-Pflicht), eigenständige Plugin-Saisons (`mod_attendance_seasons`) sowie Deep-Links (`/modules/attendance/<ansicht>?event=<id>`).
- **Zielgruppen-Einladungen & Sichtbarkeit:** Adressierung über dynamische, sportart-agnostische Gruppen (`ctx.userGroups` & plugin-verwaltete Gruppen), optionale Positions-Metadaten, Team-Rollen (`TEAM_ADMIN`, `STAFF`, `MEMBER`) sowie Einzelpersonen. Team-Admins wählen zwischen transparenter Ansicht für Nicht-Eingeladene oder vollständigem Ausblenden.
- **4-Stufen-Statusmodell & Kommentar:** `PRESENT` (Anwesend), `INACTIVE` (Inaktiv vor Ort), `UNCERTAIN` (Unsicher), `ABSENT` (Abwesend) inkl. Freitext-Anmerkung.
- **Langzeitabwesenheiten:** Zeiträume (Urlaub, Verletzung, Privat) setzen zukünftige eingeladene Termine automatisch auf `ABSENT`, solange kein manueller Override am Einzeltermin gesetzt wird.
- **Fristen, Datenschutz & Read-Only-Modus:** Globale Standard-Rückmeldefrist mit Einzeltermin-Override, Sichtbarkeitsregeln für Abmeldegründe sowie vollständige Unterstützung archivierter Teams (`ctx.isReadOnly`).
- **Live-Check-In (Opt-In):** Touch-optimiertes Platzwerkzeug für `TEAM_ADMIN` & `STAFF` zum Soll-vs-Ist-Abgleich.
- **Statistiken & CSV-Export:** Beteiligungsquoten ausschließlich auf Basis eingeladener Termine, gruppiert nach Gruppen und optionalen Positionen.
- **Anhänge & Links (Core Storage v2):** Web-Links und direkte Datei-Anhänge über `ctx.storage` (`storage:team-rw`) inkl. Quota-Prüfung (`413`) und geschützter Verwaltung exklusiv für `TEAM_ADMIN` und `STAFF` (Downloads bleiben auch im archivierten Team nutzbar).
- **Theme- & Token-Unterstützung:** Alle Oberflächen, Overlays und Settings-Panels nutzen ausschließlich die semantischen Core-Design-Tokens (`sl-*` / `var(--sl-*)`) innerhalb von `.sl-attendance-scope`.

## Berechtigungen (`plugin.json`)

- `db:plugin-schema` (Schema `plugin_attendance`)
- `storage:team-rw` (`storagePrefix: "attendance"`)
- `notifications:send`
- `ui:account-panel`
- `ui:club-panel`

## Lokale Entwicklung & Prüfung

```bash
npm install --legacy-peer-deps
npm run lint        # TypeScript-Prüfung (tsc --noEmit)
npm test            # Build + Domain-, Server- & Contract-Tests
npm run pack:plugin # Erzeugt build-release/attendance.tar.gz + .sha256 + plugin.json
```

## Installation in SidelineOS-Core

1. **Dev-Modus (`DEV_ALLOW_GIT_INSTALL=true`):** Im Sysadmin-Plugin-Store unter *Dev: Git Clone & Build* das Repository angeben.
2. **Offline-Upload:** `npm run pack:plugin` ausführen und `build-release/attendance.tar.gz` (samt `.sha256`) hochladen.
3. **GitHub Release:** Tag pushen (`git tag v2.0.0 && git push origin v2.0.0`) — die GitHub Action veröffentlicht `attendance.tar.gz`, `attendance.tar.gz.sha256` und `plugin.json`.

## Lizenz

GNU Affero General Public License v3.0 (AGPLv3) — siehe `LICENSE`.
