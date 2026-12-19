import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

const RESERVIERTE_PLUGIN_IDS = new Set([
  'hub',
  'settings',
  'settings-hub',
  'team-settings',
  'sysadmin',
  'invite',
  'share',
  'auth',
  'login',
  'api',
  'plugins',
]);

const GUELTIGE_V3_PERMISSIONS = new Set([
  'db:plugin-schema',
  'storage:user-rw',
  'storage:space-rw',
  'notifications:send',
  'notifications:channel',
  'share:public-links',
  'grants:manage',
  'metrics:emit',
  'theme:presets',
  'ui:home-widget',
  'ui:profile-tab',
  'ui:entity-slot',
  'ui:entity-embed',
  'entities:data-export',
  'ui:account-panel',
  'ui:space-panel',
  'ui:system-panel',
]);

const GUELTIGE_V3_KATEGORIEN = new Set([
  'core',
  'dev',
  'tactics',
  'creation',
  'organisation',
  'community',
  'data',
]);

const GUELTIGE_SPACE_ROLLEN = new Set(['SPACE_ADMIN', 'STAFF', 'MEMBER', 'GUEST']);

test('plugin.json erfüllt alle SDK v3.0 Validierungsregeln von SidelineOS-Core', async () => {
  const raw = await fs.readFile(path.join(ROOT_DIR, 'plugin.json'), 'utf8');
  const manifest = JSON.parse(raw);

  assert.match(manifest.id, /^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/);
  assert.equal(RESERVIERTE_PLUGIN_IDS.has(manifest.id), false);
  assert.ok(manifest.name.trim().length > 0);
  assert.match(manifest.version, /^3\.\d+\.\d+/);
  assert.equal(manifest.sdkVersion, '3.0');
  assert.equal(manifest.minCoreVersion, '0.3.0');
  assert.equal(manifest.catalogCategory, 'organisation');
  assert.ok(GUELTIGE_V3_KATEGORIEN.has(manifest.catalogCategory));

  // Keine veralteten v1/v2 Felder
  assert.equal(manifest.storagePrefix, undefined);
  assert.equal(manifest.dbPrefix, undefined);

  assert.ok(Array.isArray(manifest.permissions));
  for (const perm of manifest.permissions) {
    assert.ok(GUELTIGE_V3_PERMISSIONS.has(perm), `Unbekannte v3-Permission: ${perm}`);
  }
  assert.ok(manifest.permissions.includes('db:plugin-schema'));
  assert.ok(manifest.permissions.includes('metrics:emit'));
  assert.ok(manifest.permissions.includes('ui:entity-embed'));
  assert.ok(manifest.permissions.includes('ui:entity-slot'));
  assert.ok(manifest.permissions.includes('ui:account-panel'));
  assert.ok(manifest.permissions.includes('ui:space-panel'));
  assert.equal(manifest.permissions.includes('ui:home-widget'), false);
  assert.equal(manifest.permissions.includes('storage:team-rw'), false);

  // Scopes & Navigation
  assert.equal(manifest.navigation.surface, 'app');
  assert.deepEqual(manifest.navigation.scopes, ['user', 'space']);
  assert.equal(manifest.navigation.section, 'organisation');
  for (const group of manifest.navigation.sidebarGroups) {
    for (const item of group.items) {
      assert.equal(item.requiredTeamRoles, undefined);
      for (const r of item.requiredRoles ?? []) {
        assert.ok(GUELTIGE_SPACE_ROLLEN.has(r), `Ungültige Space-Rolle: ${r}`);
      }
    }
  }
  assert.equal(manifest.navigation.settingsPanels.length, 2);
  assert.equal(manifest.navigation.settingsPanels[0].target, 'account');
  assert.equal(manifest.navigation.settingsPanels[1].target, 'space');

  // Säule 1: Dynamische Presets (keine Legacy-Widgets)
  assert.equal(manifest.widgets, undefined);
  assert.ok(Array.isArray(manifest.entities));
  const openRsvpsPreset = manifest.entities.find(
    (e) => e.kind === 'preset' && e.presetId === 'open-rsvps'
  );
  assert.ok(openRsvpsPreset);
  assert.deepEqual(openRsvpsPreset.allowedSubjectModes, ['viewer']);
  assert.equal(openRsvpsPreset.defaultSubjectMode, 'viewer');
  assert.deepEqual(openRsvpsPreset.scopes, ['user', 'space']);

  const nextEventPreset = manifest.entities.find(
    (e) => e.kind === 'preset' && e.presetId === 'next-event-status'
  );
  assert.ok(nextEventPreset);
  assert.deepEqual(nextEventPreset.allowedSubjectModes, ['space']);
  assert.equal(nextEventPreset.defaultSubjectMode, 'space');
  assert.deepEqual(nextEventPreset.scopes, ['space']);

  // Säule 2: Calendar Entity-Slots mit expliziter Region
  assert.ok(Array.isArray(manifest.entitySlots));
  const sidebarSlot = manifest.entitySlots.find((s) => s.id === 'calendar.event.detail.sidebar');
  const badgeSlot = manifest.entitySlots.find((s) => s.id === 'calendar.event.card.badges');
  assert.equal(sidebarSlot?.region, 'sidebar');
  assert.equal(badgeSlot?.region, 'badge');
});

test('dist/client.js ist ein gültiges SDK v3.0 ESM-Bundle mit ImportMap-Externals und sl-Tokens', async () => {
  const bundleCode = await fs.readFile(path.join(ROOT_DIR, 'dist/client.js'), 'utf8');
  assert.match(bundleCode, /from\s+["']@sidelineos\/plugin-sdk["']/);
  assert.match(bundleCode, /definierePlugin/);
  assert.match(bundleCode, /HauptAnsicht/);
  assert.match(bundleCode, /EntityEmbed/);
  assert.match(bundleCode, /EntitySlot/);
  assert.match(bundleCode, /SettingsPanel/);
  assert.match(bundleCode, /from\s+["']react\/jsx-runtime["']/);
  assert.match(bundleCode, /\/api\/v3\/plugins\//);
  assert.match(bundleCode, /\/api\/v3\/plugins\/pdfme\//);
  assert.match(bundleCode, /\/api\/v3\/plugins\/calendar\//);

  // Keine veralteten v1/v2 APIs oder unsafe DOM-APIs
  assert.doesNotMatch(bundleCode, /\/api\/v1\/plugins\//);
  assert.doesNotMatch(bundleCode, /\/api\/v2\/plugins\//);
  assert.doesNotMatch(bundleCode, /dangerouslySetInnerHTML/);
  assert.doesNotMatch(bundleCode, /window\.open\(/);

  // Strikt semantische Core-Theme-Tokens
  assert.doesNotMatch(bundleCode, /\b(?:bg|text|border|divide)-slate-\d+/);
  assert.doesNotMatch(bundleCode, /\b(?:bg|text|border)-(?:sky|emerald|amber|red)-\d+/);
  assert.match(bundleCode, /\bbg-sl-surface\b/);
  assert.match(bundleCode, /\bbg-sl-canvas\b/);
  assert.match(bundleCode, /\bborder-sl-border\b/);
  assert.match(bundleCode, /\btext-sl-heading\b/);
  assert.match(bundleCode, /\bbg-sl-accent\b/);
  assert.match(bundleCode, /export\s*\{[\s\S]*default[\s\S]*\}/);
});

test('src/sdk.d.ts bildet die vollständigen SDK v3.0 Typdefinitionen ab', async () => {
  const sdkTypes = await fs.readFile(path.join(ROOT_DIR, 'src/sdk.d.ts'), 'utf8');
  assert.match(sdkTypes, /SIDELINE_SDK_VERSION:\s*'3\.0'/);
  assert.match(sdkTypes, /type SpaceRolle = 'SPACE_ADMIN' \| 'STAFF' \| 'MEMBER' \| 'GUEST'/);
  assert.match(sdkTypes, /type SpaceStatus = 'ACTIVE' \| 'ARCHIVED' \| 'LOCKED'/);
  assert.match(sdkTypes, /interface PluginEntitySlotProps/);
  assert.match(sdkTypes, /interface PluginEntityEmbedProps/);
  assert.match(sdkTypes, /interface PluginEntityDef/);
  assert.match(sdkTypes, /interface ResolvedEntitySummary/);
  assert.match(sdkTypes, /interface PickableEntityItem/);
  assert.match(sdkTypes, /type PluginEntitySlotRegion/);
  assert.match(sdkTypes, /interface PluginMetricsScope/);
  assert.match(sdkTypes, /interface PluginSearchResultItem/);
  assert.match(sdkTypes, /searchEntities\?:/);
  assert.match(sdkTypes, /listPickableEntities\?:/);
  assert.match(sdkTypes, /resolveEntities\?:/);
});

test('dist/client.css kapselt alle Styles strikt in .sl-attendance-scope mit Core-CSS-Variablen', async () => {
  const cssCode = await fs.readFile(path.join(ROOT_DIR, 'dist/client.css'), 'utf8');
  assert.doesNotMatch(cssCode, /:root\b/);
  assert.doesNotMatch(cssCode, /:host\b/);
  assert.match(cssCode, /\.sl-attendance-scope\s+\.overflow-y-auto/);
  assert.match(cssCode, /var\(--sl-bg-surface/);
  assert.match(cssCode, /var\(--sl-bg-canvas/);
  assert.match(cssCode, /var\(--sl-accent/);
  assert.match(cssCode, /@layer utilities/);
});

test('dist/server.js ist ein gültiges SDK v3.0 ESM-Backend-Modul', async () => {
  const serverCode = await fs.readFile(path.join(ROOT_DIR, 'dist/server.js'), 'utf8');
  assert.match(serverCode, /mod_attendance_event_links/);
  assert.match(serverCode, /003_sdk_v3_unified_spaces\.sql/);
  assert.match(serverCode, /SPACE_LOCKED/);
  assert.match(serverCode, /SPACE_ARCHIVED/);
  assert.match(serverCode, /SPACE_GUEST_READ_ONLY/);
  assert.match(serverCode, /searchEntities/);
  assert.match(serverCode, /listPickableEntities/);
  assert.match(serverCode, /resolveEntities/);
  assert.match(serverCode, /export\s*\{[\s\S]*default[\s\S]*\}/);
});

test('Release-Packaging erzeugt valides USTAR .tar.gz inkl. aller 3 Migrationen', async () => {
  const { erzeugeTarGzBuffer } = await import(path.join(ROOT_DIR, 'scripts/pack.mjs'));
  const manifestBuf = await fs.readFile(path.join(ROOT_DIR, 'plugin.json'));
  const clientBuf = await fs.readFile(path.join(ROOT_DIR, 'dist/client.js'));
  const cssBuf = await fs.readFile(path.join(ROOT_DIR, 'dist/client.css'));
  const serverBuf = await fs.readFile(path.join(ROOT_DIR, 'dist/server.js'));
  const migration1Buf = await fs.readFile(path.join(ROOT_DIR, 'migrations/001_init.sql'));
  const migration2Buf = await fs.readFile(path.join(ROOT_DIR, 'migrations/002_sdk_v2.sql'));
  const migration3Buf = await fs.readFile(
    path.join(ROOT_DIR, 'migrations/003_sdk_v3_unified_spaces.sql')
  );

  const gz = erzeugeTarGzBuffer({
    'plugin.json': manifestBuf,
    'dist/client.css': cssBuf,
    'dist/client.js': clientBuf,
    'dist/server.js': serverBuf,
    'migrations/001_init.sql': migration1Buf,
    'migrations/002_sdk_v2.sql': migration2Buf,
    'migrations/003_sdk_v3_unified_spaces.sql': migration3Buf,
  });

  const sha = crypto.createHash('sha256').update(gz).digest('hex');
  assert.match(sha, /^[a-f0-9]{64}$/);

  const tar = zlib.gunzipSync(gz);
  const eintraege = [];
  let offset = 0;

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    offset += 512;
    if (header.every((b) => b === 0)) break;

    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const size = Number.parseInt(
      header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim(),
      8
    );
    assert.equal(String.fromCharCode(header[156]), '0');
    assert.equal(name.includes('..'), false);
    assert.equal(name.startsWith('/'), false);
    eintraege.push(name);
    offset += Math.ceil(size / 512) * 512;
  }

  assert.deepEqual(eintraege, [
    'plugin.json',
    'dist/client.css',
    'dist/client.js',
    'dist/server.js',
    'migrations/001_init.sql',
    'migrations/002_sdk_v2.sql',
    'migrations/003_sdk_v3_unified_spaces.sql',
  ]);
});

test('Docs-as-Code-Standard: docs/01-04 mit Pflicht-YAML-Frontmatter, Logo, README und sync-docs.yml', async () => {
  await fs.access(path.join(ROOT_DIR, 'docs/assets/sidelineos-logo.svg'));

  const expectedDocs = [
    { file: 'docs/01-ueberblick.md', section: 'ueberblick', order: '10' },
    { file: 'docs/02-nutzer-dokumentation.md', section: 'nutzer', order: '20' },
    { file: 'docs/03-administration.md', section: 'administration', order: '30' },
    { file: 'docs/04-entwicklung.md', section: 'entwicklung', order: '40' },
  ];

  for (const doc of expectedDocs) {
    const content = await fs.readFile(path.join(ROOT_DIR, doc.file), 'utf8');
    assert.match(content, /^---\n[\s\S]*?\n---/, `${doc.file} muss mit YAML-Frontmatter beginnen`);
    assert.match(content, new RegExp(`section:\\s*${doc.section}`));
    assert.match(content, new RegExp(`order:\\s*${doc.order}`));
    assert.match(content, /pluginId:\s*"attendance"/);
    assert.match(content, /category:\s*"organisation"/);
  }

  const readme = await fs.readFile(path.join(ROOT_DIR, 'README.md'), 'utf8');
  assert.match(readme, /docs\/assets\/sidelineos-logo\.svg/);
  assert.match(readme, /## Zielgruppen/);
  assert.match(readme, /## Abhängigkeiten & Schnittstellen/);
  assert.match(readme, /## Transparenzhinweis zur Entwicklung/);

  const syncWorkflow = await fs.readFile(
    path.join(ROOT_DIR, '.github/workflows/sync-docs.yml'),
    'utf8'
  );
  assert.match(syncWorkflow, /DOC_SLUG:\s*attendance/);
  assert.match(syncWorkflow, /\.github\/workflows\/sync-docs\.yml/);
  assert.match(syncWorkflow, /path:\s*source/);
  assert.match(syncWorkflow, /path:\s*target/);
  assert.match(syncWorkflow, /rsync -a --delete export\/ "target\/content\/\$\{DOC_SLUG\}\/"/);
  assert.match(syncWorkflow, /DOCS_SYNC_TOKEN/);
  assert.match(syncWorkflow, /git push origin HEAD:main/);
});
