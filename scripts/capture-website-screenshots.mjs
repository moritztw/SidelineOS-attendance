#!/usr/bin/env node
/**
 * Erzeugt produktionsreife Website-Screenshots (1440x900, 2x Retina -> 1x Lanczos WebP Q84)
 * der echten gebauten Plugin-UI (`dist/client.js` + `dist/client.css`) im offiziellen
 * SidelineOS-Theme "Ashe Warm Paper (Hell)" (`ashe-warm`) mit realistischen deutschen
 * American-Football-Beispieldaten.
 *
 * Aufruf:
 *   node scripts/capture-website-screenshots.mjs
 *
 * Optional:
 *   SCREENSHOT_SLUG=attendance SCREENSHOT_PNG=0 node scripts/capture-website-screenshots.mjs
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import esbuild from 'esbuild';
import { chromium } from 'playwright';

const execFileAsync = promisify(execFile);
const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const OUTPUT_DIR = path.join(ROOT_DIR, 'screenshots-website');
const SLUG = (process.env.SCREENSHOT_SLUG || 'attendance').trim();
const KEEP_PNG = process.env.SCREENSHOT_PNG === '1';

const VIEWPORT = { width: 1440, height: 900 };
const SPACE_ID = 'space-falcons-gfl2';
const SPACE_NAME = 'Rheinland Falcons · Seniors GFL2';
const ACTIVE_SEASON = '2026';

// ---------------------------------------------------------------------------
// 1. Offizielles SidelineOS-Theme "Ashe Warm Paper (Hell)" (ashe-warm.json)
// ---------------------------------------------------------------------------
const ASHE_WARM_CSS = `
  :root {
    color-scheme: light;
    --sl-color-scheme: light;
    --sl-bg-canvas: #FAF7F2;
    --sl-bg-topbar: #F3EDE4;
    --sl-bg-surface: #FFFFFF;
    --sl-bg-elevated: #EFE8DC;
    --sl-bg-hover: #F5EFE6;
    --sl-bg-active: #EAE1D3;
    --sl-bg-overlay: #FFFDF9;
    --sl-border: #E2D9CB;
    --sl-border-strong: #C5B9A5;
    --sl-text-heading: #24201C;
    --sl-text-primary: #332E29;
    --sl-text-muted: #595046;
    --sl-text-subtle: #62584E;
    --sl-accent: #B45309;
    --sl-accent-hover: #92400E;
    --sl-accent-contrast: #FFFFFF;
    --sl-accent-soft: #B453091F;
    --sl-ring-focus: #B45309;
    --sl-danger: #DC2626;
    --sl-danger-text: #B91C1C;
    --sl-success: #16A34A;
    --sl-success-text: #15803D;
    --sl-warning: #D97706;
    --sl-warning-text: #92400E;
    --sl-info: #2563EB;
    --sl-info-text: #1D4ED8;
    --sl-radius-sm: 6px;
    --sl-radius-md: 10px;
    --sl-radius-lg: 14px;
    --sl-border-width: 1px;
    --sl-font-display: 'Fraunces', Georgia, serif;
    --sl-font-sans: 'DM Sans', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    --sl-font-mono: 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  }

  @layer base, theme, components, utilities;

  @layer base {
    *, *::before, *::after {
      box-sizing: border-box;
      border-width: 0;
      border-style: solid;
      border-color: var(--sl-border);
      scrollbar-width: none;
    }
    *::-webkit-scrollbar {
      display: none;
    }
    h1, h2, h3, h4, h5, h6, p, dl, dd, dt, ul, ol, li, figure {
      margin: 0;
    }
    ul, ol {
      list-style: none;
      padding: 0;
    }
    a {
      color: inherit;
      text-decoration: none;
    }
    button, input, select, textarea {
      font-family: inherit;
      font-size: 100%;
      color: inherit;
      margin: 0;
      padding: 0;
    }
    button {
      background-color: transparent;
      background-image: none;
      cursor: pointer;
    }
    table {
      border-collapse: collapse;
      text-indent: 0;
    }
  }

  html, body {
    margin: 0;
    padding: 0;
    width: 1440px;
    height: 900px;
    overflow: hidden;
    background-color: var(--sl-bg-canvas);
    background-image: radial-gradient(rgba(140, 123, 101, 0.13) 1px, transparent 1px);
    background-size: 28px 28px;
    color: var(--sl-text-primary);
    font-family: var(--sl-font-sans);
    letter-spacing: 0.005em;
    -webkit-font-smoothing: antialiased;
  }

  .sl-shell {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
  }

  .sl-topbar {
    height: 58px;
    flex-shrink: 0;
    background: rgba(243, 237, 228, 0.94);
    border-bottom: 1px solid var(--sl-border);
    padding: 0 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }

  .sl-topbar-left {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
  }

  .sl-brand {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    text-decoration: none;
    color: var(--sl-text-heading);
    font-family: var(--sl-font-display);
    font-weight: 600;
    font-size: 16px;
    letter-spacing: -0.02em;
  }

  .sl-brand img {
    width: 24px;
    height: 24px;
    display: block;
  }

  .sl-divider {
    width: 1px;
    height: 20px;
    background: var(--sl-border-strong);
  }

  .sl-breadcrumb {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--sl-text-muted);
  }

  .sl-space-chip {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 4px 10px;
    border-radius: 8px;
    background: var(--sl-bg-surface);
    border: 1px solid var(--sl-border);
    color: var(--sl-text-heading);
    font-weight: 600;
    font-size: 12.5px;
  }

  .sl-space-dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: var(--sl-accent);
  }

  .sl-topbar-right {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .sl-cmdk {
    display: inline-flex;
    align-items: center;
    gap: 24px;
    padding: 6px 12px;
    border-radius: 8px;
    background: var(--sl-bg-surface);
    border: 1px solid var(--sl-border);
    color: var(--sl-text-subtle);
    font-size: 12px;
  }

  .sl-kbd {
    font-family: var(--sl-font-mono);
    font-size: 10.5px;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--sl-bg-elevated);
    border: 1px solid var(--sl-border);
    color: var(--sl-text-muted);
  }

  .sl-user {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    padding: 4px 10px 4px 5px;
    border-radius: 10px;
    background: var(--sl-bg-surface);
    border: 1px solid var(--sl-border);
  }

  .sl-avatar {
    width: 26px;
    height: 26px;
    border-radius: 8px;
    background: var(--sl-accent);
    color: var(--sl-accent-contrast);
    font-size: 11px;
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .sl-user-meta {
    display: flex;
    flex-direction: column;
    line-height: 1.15;
  }

  .sl-user-name {
    font-size: 12px;
    font-weight: 600;
    color: var(--sl-text-heading);
  }

  .sl-user-role {
    font-size: 10.5px;
    color: var(--sl-text-muted);
  }

  .sl-body {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 212px minmax(0, 1fr);
    gap: 20px;
    padding: 20px 24px 20px 24px;
  }

  .sl-sidebar {
    background: var(--sl-bg-surface);
    border: 1px solid var(--sl-border);
    border-radius: 14px;
    padding: 16px 12px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    height: fit-content;
  }

  .sl-sidebar-header {
    padding: 2px 10px 12px 10px;
    margin-bottom: 10px;
    border-bottom: 1px solid var(--sl-border);
  }

  .sl-sidebar-title {
    margin: 0;
    font-family: var(--sl-font-display);
    font-size: 16px;
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--sl-text-heading);
  }

  .sl-sidebar-sub {
    margin: 3px 0 0 0;
    font-size: 11.5px;
    color: var(--sl-text-muted);
  }

  .sl-nav-group {
    margin-bottom: 14px;
  }

  .sl-nav-group:last-child {
    margin-bottom: 0;
  }

  .sl-nav-label {
    padding: 0 10px 6px 10px;
    font-size: 10.5px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--sl-text-subtle);
  }

  .sl-nav-item {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 10px;
    margin-bottom: 2px;
    border-radius: 9px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--sl-text-muted);
    font-size: 13px;
    font-weight: 500;
    text-align: left;
  }

  .sl-nav-item.active {
    background: var(--sl-bg-elevated);
    border-color: var(--sl-border);
    color: var(--sl-text-heading);
    font-weight: 600;
  }

  .sl-nav-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: var(--sl-accent);
  }

  .sl-sidebar-footer {
    margin-top: 16px;
    padding: 12px 10px 2px 10px;
    border-top: 1px solid var(--sl-border);
    font-size: 11px;
    color: var(--sl-text-subtle);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .sl-sidebar-footer strong {
    color: var(--sl-text-primary);
    font-weight: 600;
  }

  .sl-main {
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  .sl-attendance-scope h1,
  .sl-attendance-scope h2,
  .sl-attendance-scope h3 {
    font-family: var(--sl-font-display);
    letter-spacing: -0.02em;
  }

  .sl-attendance-scope .font-mono {
    font-family: var(--sl-font-mono);
  }
`;

// ---------------------------------------------------------------------------
// 2. Realistische deutschsprachige American-Football-Beispieldaten
// ---------------------------------------------------------------------------
function isoOffset({ days = 0, hour = 19, minute = 0 }) {
  const now = new Date();
  const target = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + days,
    hour,
    minute,
    0,
    0
  );
  return target.toISOString();
}

function createFixtureData() {
  const roster = [
    {
      userUuid: 'u-brenner',
      vollerName: 'Lukas Brenner',
      trikotNummer: '12',
      position: 'QB',
      tags: ['Offense', 'Captains'],
      spaceRolle: 'SPACE_ADMIN',
    },
    {
      userUuid: 'u-weber',
      vollerName: 'Jonas Weber',
      trikotNummer: '24',
      position: 'RB',
      tags: ['Offense'],
      spaceRolle: 'MEMBER',
    },
    {
      userUuid: 'u-seidel',
      vollerName: 'Yannick Seidel',
      trikotNummer: '91',
      position: 'DL',
      tags: ['Defense'],
      spaceRolle: 'MEMBER',
    },
    {
      userUuid: 'u-hartmann',
      vollerName: 'Timo Hartmann',
      trikotNummer: '81',
      position: 'WR',
      tags: ['Offense', 'Special Teams'],
      spaceRolle: 'MEMBER',
    },
    {
      userUuid: 'u-lehmann',
      vollerName: 'Felix Lehmann',
      trikotNummer: '68',
      position: 'OL',
      tags: ['Offense'],
      spaceRolle: 'MEMBER',
    },
    {
      userUuid: 'u-brandt',
      vollerName: 'Leon Brandt',
      trikotNummer: '18',
      position: 'WR',
      tags: ['Offense'],
      spaceRolle: 'MEMBER',
    },
    {
      userUuid: 'u-richter',
      vollerName: 'Tobias Richter',
      trikotNummer: '55',
      position: 'LB',
      tags: ['Defense', 'Captains'],
      spaceRolle: 'STAFF',
    },
    {
      userUuid: 'u-schaefer',
      vollerName: 'Moritz Schäfer',
      trikotNummer: '74',
      position: 'OL',
      tags: ['Offense', 'Captains'],
      spaceRolle: 'MEMBER',
    },
    {
      userUuid: 'u-krause',
      vollerName: 'Niklas Krause',
      trikotNummer: '88',
      position: 'TE',
      tags: ['Offense'],
      spaceRolle: 'MEMBER',
    },
    {
      userUuid: 'u-scholz',
      vollerName: 'Henrik Scholz',
      trikotNummer: '52',
      position: 'OL',
      tags: ['Offense'],
      spaceRolle: 'MEMBER',
    },
    {
      userUuid: 'u-vogel',
      vollerName: 'Maximilian Vogel',
      trikotNummer: '44',
      position: 'LB',
      tags: ['Defense', 'Special Teams'],
      spaceRolle: 'MEMBER',
    },
    {
      userUuid: 'u-albrecht',
      vollerName: 'Fabian Albrecht',
      trikotNummer: '95',
      position: 'DL',
      tags: ['Defense'],
      spaceRolle: 'MEMBER',
    },
    {
      userUuid: 'u-hoffmann',
      vollerName: 'Janek Hoffmann',
      trikotNummer: '21',
      position: 'CB',
      tags: ['Defense', 'Special Teams'],
      spaceRolle: 'MEMBER',
    },
    {
      userUuid: 'u-sommer',
      vollerName: 'Kevin Sommer',
      trikotNummer: '7',
      position: 'S',
      tags: ['Defense'],
      spaceRolle: 'MEMBER',
    },
    {
      userUuid: 'u-neumann',
      vollerName: 'Dennis Neumann',
      trikotNummer: '33',
      position: 'CB',
      tags: ['Defense'],
      spaceRolle: 'MEMBER',
    },
    {
      userUuid: 'u-keller',
      vollerName: 'Philipp Keller',
      trikotNummer: '4',
      position: 'K',
      tags: ['Special Teams'],
      spaceRolle: 'MEMBER',
    },
  ];

  const groups = [
    { slug: 'offense', label: 'Offense', createdAt: isoOffset({ days: -90, hour: 10 }) },
    { slug: 'defense', label: 'Defense', createdAt: isoOffset({ days: -90, hour: 10 }) },
    { slug: 'special-teams', label: 'Special Teams', createdAt: isoOffset({ days: -90, hour: 10 }) },
    { slug: 'captains', label: 'Captains', createdAt: isoOffset({ days: -90, hour: 10 }) },
  ];

  const seasons = [
    { seasonKey: '2026', label: 'Saison 2026', isActive: true, createdAt: isoOffset({ days: -90, hour: 10 }) },
    { seasonKey: '2025', label: 'Offseason 2025/26', isActive: false, createdAt: isoOffset({ days: -260, hour: 10 }) },
  ];

  const settings = {
    spaceId: SPACE_ID,
    nonInvitedVisibility: 'TRANSPARENT',
    responseVisibility: 'SPACE',
    defaultCutoffMinutes: 240,
    liveCheckinEnabled: true,
    reminderHoursBefore: 24,
    updatedAt: isoOffset({ days: -5, hour: 12 }),
  };

  const userSettings = {
    userUuid: 'u-brenner',
    notifyOnInvite: true,
    notifyBeforeCutoff: true,
    updatedAt: isoOffset({ days: -5, hour: 12 }),
  };

  const ev1Start = isoOffset({ days: 2, hour: 18, minute: 0 });
  const ev1End = isoOffset({ days: 2, hour: 20, minute: 0 });
  const ev1Cutoff = isoOffset({ days: 2, hour: 14, minute: 0 });

  const ev2Start = isoOffset({ days: 4, hour: 17, minute: 30 });
  const ev2End = isoOffset({ days: 4, hour: 19, minute: 0 });
  const ev2Cutoff = isoOffset({ days: 4, hour: 13, minute: 30 });

  const ev3Start = isoOffset({ days: 6, hour: 14, minute: 0 });
  const ev3End = isoOffset({ days: 6, hour: 17, minute: 0 });
  const ev3Cutoff = isoOffset({ days: 5, hour: 19, minute: 0 });

  const ev4Start = isoOffset({ days: 9, hour: 17, minute: 0 });
  const ev4End = isoOffset({ days: 9, hour: 18, minute: 30 });
  const ev4Cutoff = isoOffset({ days: 9, hour: 13, minute: 0 });

  const events = [
    {
      id: 'ev-fullpad-redzone',
      entityUri: 'sideline://calendar/event/ev-fullpad-redzone',
      spaceId: SPACE_ID,
      title: 'Pad-Training',
      description: 'Red-Zone-Install (Trips Right / Bunch), Goal-Line-Team-Period und 2-Minute-Drill.',
      category: 'TRAINING',
      location: 'Sportpark Nord · Platz 2',
      startsAt: ev1Start,
      endsAt: ev1End,
      season: ACTIVE_SEASON,
      calendarStatus: 'ACTIVE',
      targetAll: true,
      targetGroups: [],
      targetPositions: [],
      targetRoles: [],
      targetUserUuids: [],
      cutoffMinutesOverride: null,
      invitedUserUuids: roster.map((m) => m.userUuid),
      createdAt: isoOffset({ days: -14, hour: 10 }),
      updatedAt: isoOffset({ days: -1, hour: 18 }),
      cutoffDeadlineAt: ev1Cutoff,
      isCutoffPassed: false,
      isInvited: true,
      canRespond: true,
      myResponse: {
        spaceId: SPACE_ID,
        eventId: 'ev-fullpad-redzone',
        entityUri: 'sideline://calendar/event/ev-fullpad-redzone',
        userUuid: 'u-brenner',
        status: 'PRESENT',
        comment: 'Wristbands & Red-Zone Callsheet dabei.',
        source: 'MANUAL',
        manualOverride: false,
        updatedBy: 'u-brenner',
        updatedAt: isoOffset({ days: -1, hour: 16 }),
      },
      counts: {
        invited: 16,
        present: 12,
        inactive: 1,
        uncertain: 1,
        absent: 1,
        unanswered: 1,
      },
    },
    {
      id: 'ev-film-cover3',
      entityUri: 'sideline://calendar/event/ev-film-cover3',
      spaceId: SPACE_ID,
      title: 'Film Study: Cover 3 & RPO',
      description: 'Videoanalyse der letzten Saison-Snaps gegen Munich Monarchs und Playbook-Review.',
      category: 'MEETING',
      location: 'Vereinsheim · Raum A',
      startsAt: ev2Start,
      endsAt: ev2End,
      season: ACTIVE_SEASON,
      calendarStatus: 'ACTIVE',
      targetAll: false,
      targetGroups: ['Offense'],
      targetPositions: [],
      targetRoles: [],
      targetUserUuids: [],
      cutoffMinutesOverride: 180,
      invitedUserUuids: roster.filter((m) => m.tags.includes('Offense')).map((m) => m.userUuid),
      createdAt: isoOffset({ days: -12, hour: 10 }),
      updatedAt: isoOffset({ days: -1, hour: 14 }),
      cutoffDeadlineAt: ev2Cutoff,
      isCutoffPassed: false,
      isInvited: true,
      canRespond: true,
      myResponse: null,
      counts: {
        invited: 8,
        present: 6,
        inactive: 0,
        uncertain: 1,
        absent: 0,
        unanswered: 1,
      },
    },
    {
      id: 'ev-gameday-monarchs',
      entityUri: 'sideline://calendar/event/ev-gameday-monarchs',
      spaceId: SPACE_ID,
      title: 'Heimspiel vs. Monarchs',
      description: 'Treffpunkt 12:30 Uhr Kabine Süd · Pre-Game Warmup 14:00 Uhr · Kickoff 15:00 Uhr.',
      category: 'GAME',
      location: 'Stadion am Rhein',
      startsAt: ev3Start,
      endsAt: ev3End,
      season: ACTIVE_SEASON,
      calendarStatus: 'ACTIVE',
      targetAll: true,
      targetGroups: [],
      targetPositions: [],
      targetRoles: [],
      targetUserUuids: [],
      cutoffMinutesOverride: 1140,
      invitedUserUuids: roster.map((m) => m.userUuid),
      createdAt: isoOffset({ days: -21, hour: 10 }),
      updatedAt: isoOffset({ days: -1, hour: 11 }),
      cutoffDeadlineAt: ev3Cutoff,
      isCutoffPassed: false,
      isInvited: true,
      canRespond: true,
      myResponse: null,
      counts: {
        invited: 16,
        present: 13,
        inactive: 1,
        uncertain: 0,
        absent: 1,
        unanswered: 1,
      },
    },
    {
      id: 'ev-special-teams',
      entityUri: 'sideline://calendar/event/ev-special-teams',
      spaceId: SPACE_ID,
      title: 'Special Teams Drill',
      description: 'Shield-Punt-Finetuning, Kickoff-Coverage-Lanes und Field-Goal-Operation.',
      category: 'TRAINING',
      location: 'Sportpark Nord · Platz 1',
      startsAt: ev4Start,
      endsAt: ev4End,
      season: ACTIVE_SEASON,
      calendarStatus: 'ACTIVE',
      targetAll: false,
      targetGroups: ['Special Teams'],
      targetPositions: [],
      targetRoles: [],
      targetUserUuids: [],
      cutoffMinutesOverride: null,
      invitedUserUuids: roster.filter((m) => m.tags.includes('Special Teams')).map((m) => m.userUuid),
      createdAt: isoOffset({ days: -10, hour: 10 }),
      updatedAt: isoOffset({ days: -2, hour: 11 }),
      cutoffDeadlineAt: ev4Cutoff,
      isCutoffPassed: false,
      isInvited: true,
      canRespond: true,
      myResponse: {
        spaceId: SPACE_ID,
        eventId: 'ev-special-teams',
        entityUri: 'sideline://calendar/event/ev-special-teams',
        userUuid: 'u-brenner',
        status: 'PRESENT',
        comment: 'Holder-Reps mit Philipp.',
        source: 'MANUAL',
        manualOverride: false,
        updatedBy: 'u-brenner',
        updatedAt: isoOffset({ days: -2, hour: 12 }),
      },
      counts: {
        invited: 10,
        present: 8,
        inactive: 0,
        uncertain: 1,
        absent: 1,
        unanswered: 0,
      },
    },
  ];

  // Detail & Live-Check-In fuer Termin 1 (Full-Pad Practice: Red Zone & Trips Right)
  // Realistischer Soll-/Ist-Abgleich inkl. markierter Abweichungen!
  const checkInPlan = {
    'u-brenner': { soll: 'PRESENT', comment: 'Wristbands & Callsheet dabei.', ist: 'PRESENT' },
    'u-weber': { soll: 'PRESENT', comment: 'Tapeverband am Sprunggelenk.', ist: 'INACTIVE' }, // Abweichung!
    'u-hartmann': { soll: 'PRESENT', comment: '', ist: 'PRESENT' },
    'u-schaefer': { soll: 'PRESENT', comment: '', ist: 'PRESENT' },
    'u-richter': { soll: 'PRESENT', comment: 'Defense-Pads organisiert.', ist: 'PRESENT' },
    'u-seidel': { soll: 'UNCERTAIN', comment: 'Spätschicht, evtl. 10 Min später.', ist: 'PRESENT' }, // Abweichung!
    'u-krause': { soll: 'PRESENT', comment: '', ist: 'PRESENT' },
    'u-hoffmann': { soll: 'INACTIVE', comment: 'Oberschenkel-Zerrung, nur Sideline-Reps.', ist: 'INACTIVE' },
    'u-vogel': { soll: 'PRESENT', comment: '', ist: 'PRESENT' },
    'u-lehmann': { soll: 'ABSENT', comment: 'Dienstreise Hamburg.', ist: 'ABSENT' },
    'u-brandt': { soll: 'PRESENT', comment: '', ist: null },
    'u-albrecht': { soll: null, comment: '', ist: null },
    'u-sommer': { soll: 'PRESENT', comment: '', ist: 'PRESENT' },
    'u-neumann': { soll: 'PRESENT', comment: '', ist: 'ABSENT' }, // Abweichung!
    'u-scholz': { soll: 'PRESENT', comment: '', ist: 'PRESENT' },
    'u-keller': { soll: 'PRESENT', comment: '', ist: 'PRESENT' },
  };

  const ev1Participants = roster.map((member) => {
    const plan = checkInPlan[member.userUuid];
    const response = plan?.soll
      ? {
          spaceId: SPACE_ID,
          eventId: 'ev-fullpad-redzone',
          entityUri: 'sideline://calendar/event/ev-fullpad-redzone',
          userUuid: member.userUuid,
          status: plan.soll,
          comment: plan.comment || '',
          source: 'MANUAL',
          manualOverride: false,
          updatedBy: member.userUuid,
          updatedAt: isoOffset({ days: -1, hour: 17 }),
        }
      : null;

    const checkin = plan?.ist
      ? {
          spaceId: SPACE_ID,
          eventId: 'ev-fullpad-redzone',
          entityUri: 'sideline://calendar/event/ev-fullpad-redzone',
          userUuid: member.userUuid,
          actualStatus: plan.ist,
          checkedBy: 'u-brenner',
          checkedAt: isoOffset({ days: 0, hour: 19, minute: 5 }),
          note: '',
        }
      : null;

    return {
      member,
      response,
      checkin,
      activeAbsence: null,
    };
  });

  const eventDetails = {
    'ev-fullpad-redzone': {
      event: events[0],
      participants: ev1Participants,
      canViewIndividualResponses: true,
      canEditRules: true,
      canCheckIn: true,
    },
  };

  // Realistische Saison-Statistiken (18 ausgewertete Einheiten in Saison 2026)
  const statsPlayersRaw = [
    { userUuid: 'u-brenner', inv: 18, pre: 18, ina: 0, unc: 0, abs: 0, opn: 0, ciP: 16, ciT: 16 },
    { userUuid: 'u-schaefer', inv: 18, pre: 17, ina: 1, unc: 0, abs: 0, opn: 0, ciP: 15, ciT: 16 },
    { userUuid: 'u-richter', inv: 18, pre: 17, ina: 0, unc: 0, abs: 1, opn: 0, ciP: 15, ciT: 16 },
    { userUuid: 'u-hartmann', inv: 18, pre: 16, ina: 1, unc: 0, abs: 1, opn: 0, ciP: 14, ciT: 15 },
    { userUuid: 'u-krause', inv: 17, pre: 15, ina: 0, unc: 1, abs: 1, opn: 0, ciP: 13, ciT: 15 },
    { userUuid: 'u-vogel', inv: 18, pre: 15, ina: 1, unc: 0, abs: 2, opn: 0, ciP: 13, ciT: 15 },
    { userUuid: 'u-keller', inv: 15, pre: 13, ina: 0, unc: 0, abs: 2, opn: 0, ciP: 11, ciT: 13 },
    { userUuid: 'u-weber', inv: 17, pre: 14, ina: 2, unc: 0, abs: 1, opn: 0, ciP: 12, ciT: 15 },
    { userUuid: 'u-sommer', inv: 16, pre: 13, ina: 1, unc: 0, abs: 1, opn: 1, ciP: 11, ciT: 14 },
    { userUuid: 'u-scholz', inv: 17, pre: 14, ina: 0, unc: 1, abs: 2, opn: 0, ciP: 12, ciT: 14 },
    { userUuid: 'u-hoffmann', inv: 18, pre: 14, ina: 2, unc: 0, abs: 2, opn: 0, ciP: 11, ciT: 14 },
    { userUuid: 'u-brandt', inv: 16, pre: 12, ina: 1, unc: 1, abs: 1, opn: 1, ciP: 10, ciT: 13 },
    { userUuid: 'u-seidel', inv: 16, pre: 12, ina: 1, unc: 1, abs: 2, opn: 0, ciP: 10, ciT: 13 },
    { userUuid: 'u-lehmann', inv: 17, pre: 12, ina: 0, unc: 0, abs: 4, opn: 1, ciP: 10, ciT: 13 },
    { userUuid: 'u-neumann', inv: 16, pre: 11, ina: 1, unc: 0, abs: 3, opn: 1, ciP: 9, ciT: 13 },
    { userUuid: 'u-albrecht', inv: 15, pre: 10, ina: 1, unc: 1, abs: 2, opn: 1, ciP: 8, ciT: 12 },
  ];

  const rosterById = new Map(roster.map((m) => [m.userUuid, m]));
  const statsPlayers = statsPlayersRaw.map((row) => {
    const member = rosterById.get(row.userUuid);
    return {
      userUuid: member.userUuid,
      vollerName: member.vollerName,
      trikotNummer: member.trikotNummer,
      position: member.position,
      tags: member.tags,
      invitedCount: row.inv,
      presentCount: row.pre,
      inactiveCount: row.ina,
      uncertainCount: row.unc,
      absentCount: row.abs,
      unansweredCount: row.opn,
      attendanceRatePercent: Number(((row.pre / row.inv) * 100).toFixed(1)),
      checkinPresentCount: row.ciP,
      checkinTotal: row.ciT,
    };
  });

  const statsReport = {
    season: ACTIVE_SEASON,
    from: null,
    to: null,
    totalEventsEvaluated: 18,
    players: statsPlayers,
    byGroup: [
      { groupKey: 'Captains', memberCount: 3, invitedSlots: 54, presentSlots: 52, attendanceRatePercent: 96.3 },
      { groupKey: 'Offense', memberCount: 8, invitedSlots: 138, presentSlots: 118, attendanceRatePercent: 85.5 },
      { groupKey: 'Special Teams', memberCount: 4, invitedSlots: 69, presentSlots: 58, attendanceRatePercent: 84.1 },
      { groupKey: 'Defense', memberCount: 7, invitedSlots: 117, presentSlots: 92, attendanceRatePercent: 78.6 },
    ],
    byPosition: [
      { groupKey: 'QB', memberCount: 1, invitedSlots: 18, presentSlots: 18, attendanceRatePercent: 100.0 },
      { groupKey: 'LB', memberCount: 2, invitedSlots: 36, presentSlots: 32, attendanceRatePercent: 88.9 },
      { groupKey: 'TE', memberCount: 1, invitedSlots: 17, presentSlots: 15, attendanceRatePercent: 88.2 },
      { groupKey: 'OL', memberCount: 3, invitedSlots: 52, presentSlots: 43, attendanceRatePercent: 82.7 },
      { groupKey: 'WR', memberCount: 2, invitedSlots: 34, presentSlots: 28, attendanceRatePercent: 82.4 },
    ],
  };

  return {
    bootstrap: {
      settings,
      userSettings,
      events,
      absences: [],
      roster,
      groups,
      seasons,
      activeSeason: ACTIVE_SEASON,
    },
    eventDetails,
    statsReport,
    pdfmeTemplates: [
      {
        id: 'tpl-attendance-checkin',
        name: 'Teilnehmer- & Check-In-Bogen (A4)',
        targetModule: 'attendance',
      },
      {
        id: 'tpl-attendance-season',
        name: 'Saison-Anwesenheitsbericht (GFL2)',
        targetModule: 'attendance',
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// 3. In-Memory ESM Vendor Bundles (fuer ImportMap der 6 Core-Externals)
// ---------------------------------------------------------------------------
async function buildVendorBundles() {
  const bundles = new Map();

  async function bundleEntry(virtualName, contents) {
    const res = await esbuild.build({
      stdin: {
        contents,
        resolveDir: ROOT_DIR,
        loader: 'js',
      },
      bundle: true,
      format: 'esm',
      platform: 'browser',
      write: false,
      minify: true,
      define: { 'process.env.NODE_ENV': '"production"' },
    });
    bundles.set(virtualName, res.outputFiles[0].text);
  }

  // React + ReactDOM teilen sich ein gemeinsames Bundle fuer eine einzige React-Instanz
  const sharedReactRes = await esbuild.build({
    stdin: {
      contents: `
        import * as React from 'react';
        import * as ReactJSXRuntime from 'react/jsx-runtime';
        import * as ReactDOM from 'react-dom';
        import * as ReactDOMClient from 'react-dom/client';
        export { React, ReactJSXRuntime, ReactDOM, ReactDOMClient };
      `,
      resolveDir: ROOT_DIR,
      loader: 'js',
    },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    write: false,
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  bundles.set('/vendor/react-shared.js', sharedReactRes.outputFiles[0].text);

  bundles.set(
    '/vendor/react.js',
    `import { React } from '/vendor/react-shared.js';
export default React;
export const {
  Children, Component, Fragment, Profiler, PureComponent, StrictMode, Suspense,
  cloneElement, createContext, createElement, createRef, forwardRef, isValidElement,
  lazy, memo, startTransition, use, useActionState, useCallback, useContext,
  useDebugValue, useDeferredValue, useEffect, useId, useImperativeHandle,
  useInsertionEffect, useLayoutEffect, useMemo, useOptimistic, useReducer,
  useRef, useState, useSyncExternalStore, useTransition, version
} = React;`
  );

  bundles.set(
    '/vendor/react-jsx-runtime.js',
    `import { ReactJSXRuntime } from '/vendor/react-shared.js';
export default ReactJSXRuntime;
export const { Fragment, jsx, jsxs } = ReactJSXRuntime;`
  );

  bundles.set(
    '/vendor/react-dom.js',
    `import { ReactDOM } from '/vendor/react-shared.js';
export default ReactDOM;
export const { createPortal, flushSync, preconnect, prefetchDNS, preinit, preload } = ReactDOM;`
  );

  bundles.set(
    '/vendor/react-dom-client.js',
    `import { ReactDOMClient } from '/vendor/react-shared.js';
export default ReactDOMClient;
export const { createRoot, hydrateRoot } = ReactDOMClient;`
  );

  // lucide-react extern gegen unsere einzige React-Instanz
  const lucideRes = await esbuild.build({
    stdin: {
      contents: `export * from 'lucide-react';`,
      resolveDir: ROOT_DIR,
      loader: 'js',
    },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    external: ['react', 'react/jsx-runtime'],
    write: false,
    minify: true,
  });
  bundles.set('/vendor/lucide-react.js', lucideRes.outputFiles[0].text);

  bundles.set(
    '/vendor/sidelineos-plugin-sdk.js',
    `export function definierePlugin(def) { return def; }
export function definiereBackendPlugin(def) { return def; }`
  );

  // Cleanly bundle nothing external for the host wrapper
  void bundleEntry;
  return bundles;
}

// ---------------------------------------------------------------------------
// 4. HTML-Shell fuer die jeweilige Screenshot-Ansicht
// ---------------------------------------------------------------------------
function renderPreviewPage(viewName) {
  const navGroups = [
    {
      label: 'Anwesenheit',
      items: [
        { id: 'overview', label: 'Übersicht' },
        { id: 'absences', label: 'Abwesenheiten' },
      ],
    },
    {
      label: 'Auswertung',
      items: [{ id: 'stats', label: 'Statistiken' }],
    },
    {
      label: 'Leitung',
      items: [{ id: 'checkin', label: 'Live-Check-In' }],
    },
  ];

  const navHtml = navGroups
    .map(
      (grp) => `
      <div class="sl-nav-group">
        <div class="sl-nav-label">${grp.label}</div>
        ${grp.items
          .map(
            (item) => `
          <div class="sl-nav-item ${item.id === viewName ? 'active' : ''}">
            <span>${item.label}</span>
            ${item.id === viewName ? '<span class="sl-nav-dot"></span>' : ''}
          </div>`
          )
          .join('')}
      </div>`
    )
    .join('');

  return `<!doctype html>
<html lang="de" data-theme="ashe-warm">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=1440, initial-scale=1" />
    <title>SidelineOS · Anwesenheit (${viewName})</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Fraunces:opsz,wght@9..144,600;9..144,700&family=IBM+Plex+Mono:wght@400;500;600&display=swap"
      rel="stylesheet"
    />
    <style>${ASHE_WARM_CSS}</style>
    <link rel="stylesheet" href="/dist/client.css" />
    <script type="importmap">
      {
        "imports": {
          "react": "/vendor/react.js",
          "react/jsx-runtime": "/vendor/react-jsx-runtime.js",
          "react-dom": "/vendor/react-dom.js",
          "react-dom/client": "/vendor/react-dom-client.js",
          "lucide-react": "/vendor/lucide-react.js",
          "@sidelineos/plugin-sdk": "/vendor/sidelineos-plugin-sdk.js"
        }
      }
    </script>
  </head>
  <body>
    <div class="sl-shell">
      <header class="sl-topbar">
        <div class="sl-topbar-left">
          <div class="sl-brand">
            <img src="/logo.svg" alt="SidelineOS" />
            <span>SidelineOS</span>
          </div>
          <span class="sl-divider"></span>
          <div class="sl-breadcrumb">
            <span class="sl-space-chip">
              <span class="sl-space-dot"></span>
              <span>${SPACE_NAME}</span>
            </span>
            <span>/</span>
            <strong style="color: var(--sl-text-heading); font-weight: 600;">Anwesenheit</strong>
          </div>
        </div>
        <div class="sl-topbar-right">
          <div class="sl-cmdk">
            <span>Termine, Spieler oder Module suchen…</span>
            <span class="sl-kbd">⌘K</span>
          </div>
          <div class="sl-user">
            <span class="sl-avatar">LB</span>
            <span class="sl-user-meta">
              <span class="sl-user-name">Lukas Brenner</span>
              <span class="sl-user-role">Head Coach · #12 QB</span>
            </span>
          </div>
        </div>
      </header>

      <div class="sl-body">
        <aside class="sl-sidebar" aria-label="Modulnavigation">
          <div>
            <div class="sl-sidebar-header">
              <h1 class="sl-sidebar-title">Anwesenheit</h1>
              <p class="sl-sidebar-sub">Saison 2026 · 16 Aktive</p>
            </div>
            ${navHtml}
          </div>
          <div class="sl-sidebar-footer">
            <div>Verbunden mit <strong>Kalender</strong></div>
            <div>PDF-Vorlagen via <strong>pdfme</strong> aktiv</div>
          </div>
        </aside>

        <main class="sl-main">
          <div id="plugin-root"></div>
        </main>
      </div>
    </div>

    <script type="module">
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import plugin from '/dist/client.js';

      const activeView = ${JSON.stringify(viewName)};
      const spaceId = ${JSON.stringify(SPACE_ID)};
      const spaceName = ${JSON.stringify(SPACE_NAME)};

      const ctx = {
        pluginId: 'attendance',
        activeScope: { type: 'space', spaceId },
        activeView,
        user: {
          uuid: 'u-brenner',
          email: 'brenner@rheinland-falcons.example',
          vollerName: 'Lukas Brenner',
          trikotNummer: '12',
          position: 'QB',
        },
        space: {
          id: spaceId,
          name: spaceName,
          slug: 'rheinland-falcons-seniors',
          spaceType: 'TEAM',
          status: 'ACTIVE',
          accentColor: '#B45309',
        },
        memberSpaces: [
          {
            spaceId,
            name: spaceName,
            slug: 'rheinland-falcons-seniors',
            spaceType: 'TEAM',
            status: 'ACTIVE',
            effectiveRole: 'SPACE_ADMIN',
            userTags: ['Offense', 'Captains'],
          },
        ],
        effectiveRole: 'SPACE_ADMIN',
        userTags: ['Offense', 'Defense', 'Special Teams', 'Captains'],
        isReadOnly: false,
        locale: 'de',
        theme: 'light',
        apiFetch: (subPath, init) => {
          const clean = subPath.startsWith('/') ? subPath : '/' + subPath;
          return fetch('/api/v3/plugins/attendance/spaces/' + encodeURIComponent(spaceId) + clean, {
            ...(init || {}),
            credentials: 'include',
          });
        },
        navigateToView: () => {},
        navigateToUri: () => {},
      };

      const rootEl = document.getElementById('plugin-root');
      const root = createRoot(rootEl);
      root.render(React.createElement(plugin.HauptAnsicht, { ctx }));
    </script>
  </body>
</html>`;
}

// ---------------------------------------------------------------------------
// 5. Lokaler Preview-Server + Chromium-Aufnahme + ImageMagick WebP-Export
// ---------------------------------------------------------------------------
async function ensureBuilt() {
  try {
    await fs.access(path.join(ROOT_DIR, 'dist/client.js'));
    await fs.access(path.join(ROOT_DIR, 'dist/client.css'));
  } catch {
    await execFileAsync(process.execPath, [path.join(ROOT_DIR, 'scripts/build.mjs')], {
      cwd: ROOT_DIR,
    });
  }
}

async function resolveChromiumExecutable() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
    '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // nächsten Kandidaten prüfen
    }
  }
  return undefined;
}

async function startPreviewServer() {
  const fixtures = createFixtureData();
  const vendors = await buildVendorBundles();
  const [clientJs, clientCss, logoSvg] = await Promise.all([
    fs.readFile(path.join(ROOT_DIR, 'dist/client.js')),
    fs.readFile(path.join(ROOT_DIR, 'dist/client.css')),
    fs.readFile(path.join(ROOT_DIR, 'docs/assets/sidelineos-logo.svg')),
  ]);

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = reqUrl.pathname;

    if (vendors.has(pathname)) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(vendors.get(pathname));
      return;
    }

    if (pathname === '/dist/client.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(clientJs);
      return;
    }

    if (pathname === '/dist/client.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      res.end(clientCss);
      return;
    }

    if (pathname === '/logo.svg') {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
      res.end(logoSvg);
      return;
    }

    // Mock-Endpunkte fuer Calendar, Attendance und pdfme
    if (pathname === `/api/v3/plugins/calendar/spaces/${SPACE_ID}/events`) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ events: [] }));
      return;
    }

    if (pathname === `/api/v3/plugins/attendance/spaces/${SPACE_ID}/bootstrap`) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(fixtures.bootstrap));
      return;
    }

    if (pathname.startsWith(`/api/v3/plugins/attendance/spaces/${SPACE_ID}/entities/`)) {
      const eventId = decodeURIComponent(pathname.split('/').pop() || '');
      const detail = fixtures.eventDetails[eventId] || fixtures.eventDetails['ev-fullpad-redzone'];
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(detail));
      return;
    }

    if (pathname === `/api/v3/plugins/attendance/spaces/${SPACE_ID}/stats`) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(fixtures.statsReport));
      return;
    }

    if (pathname === `/api/v3/plugins/pdfme/spaces/${SPACE_ID}/export/templates`) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ templates: fixtures.pdfmeTemplates }));
      return;
    }

    if (pathname === '/preview') {
      const view = reqUrl.searchParams.get('view') || 'overview';
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderPreviewPage(view));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

async function main() {
  await ensureBuilt();
  await fs.mkdir(OUTPUT_DIR, { recursive: true });

  const { server, baseUrl } = await startPreviewServer();
  const executablePath = await resolveChromiumExecutable();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--font-render-hinting=none', '--lang=de-DE'],
    env: { ...process.env, LANG: 'de_DE.UTF-8', LC_ALL: 'de_DE.UTF-8' },
  });

  const shots = [
    {
      view: 'overview',
      file: `${SLUG}.webp`,
      waitSelector: 'text=Pad-Training',
      description: 'Space-Übersicht mit Rückmeldequote, Featured-Termin, 4-Stufen-RSVP und offenen Rückmeldungen',
    },
    {
      view: 'checkin',
      file: `${SLUG}-2.webp`,
      waitSelector: 'text=Abweichung zu Soll',
      description: 'Live-Check-In am Spielfeldrand mit Soll-/Ist-Abgleich, Abweichungs-Hinweisen und Check-In-PDF-Export',
    },
    {
      view: 'stats',
      file: `${SLUG}-3.webp`,
      waitSelector: 'text=Beteiligung pro Person',
      description: 'Saison-Statistiken mit Quoten nach Unit, Spielertabelle inkl. Check-In-Bilanz sowie CSV- & PDF-Export',
    },
  ];

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sl-attendance-shots-'));
  const results = [];

  try {
    const context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: 2,
      locale: 'de-DE',
      timezoneId: 'Europe/Berlin',
    });

    for (const shot of shots) {
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      await page.goto(`${baseUrl}/preview?view=${encodeURIComponent(shot.view)}`, {
        waitUntil: 'networkidle',
      });
      await page.waitForSelector(shot.waitSelector, { timeout: 15000 });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(250);

      if (pageErrors.length > 0) {
        throw new Error(`Seitenfehler in Ansicht "${shot.view}": ${pageErrors.join('; ')}`);
      }

      const rawPng = path.join(tmpDir, `${shot.view}-2x.png`);
      const webpOut = path.join(OUTPUT_DIR, shot.file);

      await page.screenshot({
        path: rawPng,
        type: 'png',
        fullPage: false,
      });

      // Sauberes 2x -> 1x Downscaling (1440x900) und WebP-Export (Qualitaet 84)
      await execFileAsync('convert', [
        rawPng,
        '-filter',
        'Lanczos',
        '-resize',
        `${VIEWPORT.width}x${VIEWPORT.height}!`,
        '-strip',
        '-quality',
        '84',
        '-define',
        'webp:method=6',
        webpOut,
      ]);

      if (KEEP_PNG) {
        const pngOut = webpOut.replace(/\.webp$/, '.png');
        await execFileAsync('convert', [
          rawPng,
          '-filter',
          'Lanczos',
          '-resize',
          `${VIEWPORT.width}x${VIEWPORT.height}!`,
          '-strip',
          pngOut,
        ]);
      }

      const stat = await fs.stat(webpOut);
      const { stdout: dims } = await execFileAsync('identify', ['-format', '%wx%h', webpOut]);
      results.push({
        file: path.relative(ROOT_DIR, webpOut),
        dimensions: dims.trim(),
        bytes: stat.size,
        kb: Number((stat.size / 1024).toFixed(1)),
        description: shot.description,
      });

      await page.close();
    }

    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  console.log(JSON.stringify({ slug: SLUG, theme: 'ashe-warm', screenshots: results }, null, 2));
}

main().catch((err) => {
  console.error('Screenshot-Erstellung fehlgeschlagen:', err);
  process.exit(1);
});
