<p align="center">
  <img src="docs/assets/sidelineos-logo.svg" alt="SidelineOS Logo" width="140" />
</p>

# SidelineOS – Anwesenheit & Kader-Check-In

> Teil des **[SidelineOS-Ökosystems](https://github.com/moritztw/SidelineOS)** · Kategorie: **`organisation`** · SDK: **`v3.0`**

Sportart-agnostisches Anwesenheitsmodul für SidelineOS Spaces. Ermöglicht verbindliche 4-Status-Rückmeldungen, automatische Antwortfristen, Langzeitabwesenheiten, Live-Check-In auf dem Platz sowie faire Saison-Statistiken — sauber angedockt an `SidelineOS-calendar` und optional erweiterbar durch `SidelineOS-pdfme`.

---

## Zielgruppen

- **Trainer & Spieler:** 1-Klick-Rückmeldungen im Start-Hub, unter `/me` und direkt im Kalender-Termin, Langzeitabwesenheiten ohne manuellen Pflegeaufwand sowie Touch-optimierter Soll-/Ist-Check-In am Spielfeldrand.
- **Space- & Vereins-Admins:** Transparente oder exklusive Sichtbarkeitsregeln, Datenschutz-Option (`STAFF_ONLY`), Standard-Fristen, Zielgruppen, Saisons sowie CSV- und PDF-Auswertungen.
- **System-Admins / Entwickler:** Vollständig isoliertes PostgreSQL-Schema (`plugin_attendance`), keine privilegierten Capabilities, lose gekoppelte Cross-Plugin-Integration via SDK v3.0 Entity-Slots und `pdfme` Export-API.

## Abhängigkeiten & Schnittstellen

### Abhängigkeiten
| Abhängigkeit | Version / Typ | Pflicht | Beschreibung |
|---|---|---|---|
| `SidelineOS-core` | `>= 0.3.0` | Ja | Basis-Laufzeit, Unified Space Model, Notification-Pipeline & ImportMap |
| `@sidelineos/plugin-sdk` | `^3.0.0` | Ja | SDK-Vertrag (Client-, Server- & Such-Hooks) |
| `SidelineOS-calendar` | `>= 1.0.0` | Empfohlen | Termin-Quelle (`sideline://calendar/event/<id>`) & Host für Entity-Slots |
| `SidelineOS-pdfme` | `>= 1.0.0` | Nein | Optionaler PDF-Export (Direkt-PDF & 30-Min.-Handoff) für Listen & Statistiken |

### Bereitgestellte Endpunkte & Erweiterungspunkte (Ausgehend)
| Typ | Pfad / Slot / URI | Beschreibung |
|---|---|---|
| API (`user`) | `/api/v3/plugins/attendance/me/*` | Space-übergreifende `/me`-Übersicht, Kalender-Sync & Nutzer-Einstellungen |
| API (`space`) | `/api/v3/plugins/attendance/spaces/:spaceId/*` | Bootstrap, Entity-Links, Batched Badges, RSVP, Regeln, Live-Check-In, Abwesenheiten, Statistiken |
| Widget | `open-rsvps` (`ui:home-widget`) | Start-Hub-Widget für offene Rückmeldungen in `user`- und `space`-Scopes |
| Entity-Slot | `calendar.event.detail.sidebar` (`ui:entity-slot`) | Vollständiges RSVP-, Regel-, Check-In- & PDF-Panel im Kalender-Termindetail |
| Entity-Slot | `calendar.event.card.badges` (`ui:entity-slot`) | Kompakter Status- & Zusagen-Indikator auf Kalender-Kacheln (25 ms Batching) |
| Settings-Panels | `attendance-user-prefs` / `attendance-space-config` | Account-Benachrichtigungen & Space-Konfiguration |
| Globale Suche | `searchEntities` (`⌘K`) | Durchsucht verknüpfte Termine im aktiven Space oder in `memberSpaces` |

### Genutzte Core- & Plugin-Schnittstellen (Eingehend)
| Capability / Hook | Pflicht | Zweck |
|---|---|---|
| `db:plugin-schema` | Ja | Isoliertes Schema `plugin_attendance` (`001`–`003`) |
| `notifications:send` | Ja | Termin-Einladungen & Erinnerungen vor Fristablauf |
| `metrics:emit` | Ja | Datenschutzfreundliche Ereigniszähler (`attendance.*`) |
| `ui:home-widget` | Ja | Einbettung im Core Start-Hub |
| `ui:entity-slot` | Ja | Andocken an `SidelineOS-calendar` (`calendar.event`) |
| `ui:account-panel` / `ui:space-panel` | Ja | Einstellungs-Panels in Account- und Space-Settings |
| `/api/v3/plugins/calendar/*` | Optional | Lose gekoppelter Terminabruf aus `SidelineOS-calendar` |
| `/api/v3/plugins/pdfme/*/export/*` | Optional | Direkt-PDF-Rendering & Handoff-Übergabe an `SidelineOS-pdfme` |

## Schnellstart

```bash
npm install
npm run lint
npm test
npm run build
```

## Dokumentation

Die vollständige Dokumentation liegt direkt in diesem Repository unter [`docs/`](docs/):

1. [01 – Überblick](docs/01-ueberblick.md)
2. [02 – Nutzer Dokumentation](docs/02-nutzer-dokumentation.md)
3. [03 – Administration](docs/03-administration.md)
4. [04 – Entwicklung](docs/04-entwicklung.md)

## Transparenzhinweis zur Entwicklung

Dieses Repository wurde maßgeblich mit Unterstützung von KI-Werkzeugen entworfen und entwickelt. Der Quellcode wurde bisher nicht vollständig manuell Zeile für Zeile durch Menschen auditiert. Bitte prüfe sicherheitskritische Konfigurationen vor dem produktiven Einsatz und melde Fehler oder Sicherheitslücken gerne als GitHub Issue.

## Lizenz

Veröffentlicht unter der **GNU Affero General Public License v3.0 (AGPL-3.0)** – siehe [`LICENSE`](LICENSE).
