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

const GUELTIGE_V2_PERMISSIONS = new Set([
  'db:plugin-schema',
  'storage:team-rw',
  'storage:club-rw',
  'notifications:send',
  'notifications:channel',
  'share:public-links',
  'theme:presets',
  'ui:account-panel',
  'ui:club-panel',
  'ui:system-panel',
  'storage:provider',
  'core:org-manage',
  'core:users-manage',
  'core:plugins-manage',
  'core:storage-quota-manage',
  'core:storage-nodes-manage',
  'dev:git-install',
]);

const GUELTIGE_V2_ICONS = new Set([
  'film',
  'book-open',
  'clipboard-check',
  'layers',
  'puzzle',
  'users',
  'hard-drive',
  'mail',
  'store',
  'git-branch',
  'shield',
]);

const GUELTIGE_TEAM_ROLLEN = new Set(['TEAM_ADMIN', 'STAFF', 'MEMBER']);

test('plugin.json erfüllt alle SDK v2.0 Validierungsregeln von SidelineOS-Core', async () => {
  const raw = await fs.readFile(path.join(ROOT_DIR, 'plugin.json'), 'utf8');
  const manifest = JSON.parse(raw);

  assert.match(manifest.id, /^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/);
  assert.equal(RESERVIERTE_PLUGIN_IDS.has(manifest.id), false);
  assert.ok(manifest.name.trim().length > 0);
  assert.match(manifest.version, /^\d+\.\d+\.\d+/);
  assert.equal(manifest.sdkVersion, '2.0');
  assert.match(manifest.minCoreVersion, /^0\.2\.0|^\d+\.\d+\.\d+/);
  assert.ok(GUELTIGE_V2_ICONS.has(manifest.icon));
  assert.equal(manifest.storagePrefix, 'attendance');

  // Keine veralteten SDK v1.0 Felder mehr
  assert.equal(manifest.dbPrefix, undefined);
  assert.equal(manifest.status, undefined);
  assert.equal(manifest.standardAktiviert, undefined);
  assert.equal(manifest.settingsAnker, undefined);

  assert.ok(Array.isArray(manifest.permissions));
  for (const perm of manifest.permissions) {
    assert.ok(GUELTIGE_V2_PERMISSIONS.has(perm), `Unbekannte v2-Permission: ${perm}`);
  }
  assert.ok(manifest.permissions.includes('db:plugin-schema'));
  assert.ok(manifest.permissions.includes('storage:team-rw'));
  assert.ok(manifest.permissions.includes('ui:account-panel'));
  assert.ok(manifest.permissions.includes('ui:club-panel'));

  // 4-Schichten-Navigationsmanifest
  assert.equal(manifest.navigation.surface, 'app');
  assert.deepEqual(manifest.navigation.scopes, ['team']);
  assert.ok(Array.isArray(manifest.navigation.sidebarGroups));
  assert.ok(manifest.navigation.sidebarGroups.length >= 2);
  for (const group of manifest.navigation.sidebarGroups) {
    for (const item of group.items) {
      for (const r of item.requiredTeamRoles ?? []) {
        assert.ok(GUELTIGE_TEAM_ROLLEN.has(r), `Ungültige Rolle in sidebarGroups: ${r}`);
      }
    }
  }
  assert.ok(Array.isArray(manifest.navigation.settingsPanels));
  assert.equal(manifest.navigation.settingsPanels.length, 2);

  assert.match(
    manifest.repositoryUrl,
    /^https:\/\/github\.com\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/
  );

  // Altes plugin.manifest.json darf nicht mehr existieren
  await assert.rejects(fs.access(path.join(ROOT_DIR, 'plugin.manifest.json')));
});

test('dist/client.js ist ein gültiges SDK v2.0 ESM-Bundle mit ImportMap-Externals und sl-Tokens', async () => {
  const bundleCode = await fs.readFile(path.join(ROOT_DIR, 'dist/client.js'), 'utf8');
  assert.match(bundleCode, /from\s+["']@sidelineos\/plugin-sdk["']/);
  assert.match(bundleCode, /definierePlugin/);
  assert.match(bundleCode, /HauptAnsicht/);
  assert.match(bundleCode, /SettingsPanel/);
  assert.match(bundleCode, /from\s+["']react\/jsx-runtime["']/);
  assert.match(bundleCode, /\/api\/v2\/plugins\//);

  // Keine entfernten SDK v1.0 Symbole / APIs
  assert.doesNotMatch(bundleCode, /uebersetzeSchluessel/);
  assert.doesNotMatch(bundleCode, /\/api\/v1\/plugins\//);
  assert.doesNotMatch(bundleCode, /\/api\/v1\/teams\//);
  assert.doesNotMatch(bundleCode, /aktiveTeamAnsicht/);
  assert.doesNotMatch(bundleCode, /gewaehlteSaison/);
  assert.doesNotMatch(bundleCode, /onTabWechseln/);
  assert.doesNotMatch(bundleCode, /dangerouslySetInnerHTML/);

  // Strikt semantische Core-Theme-Tokens
  assert.doesNotMatch(bundleCode, /\b(?:bg|text|border|divide)-slate-\d+/);
  assert.doesNotMatch(bundleCode, /\b(?:bg|text|border)-(?:sky|emerald|amber|red)-\d+/);
  assert.doesNotMatch(bundleCode, /bg-\[#(?:0b0e11|12171d)\]/i);
  assert.match(bundleCode, /\bbg-sl-surface\b/);
  assert.match(bundleCode, /\bbg-sl-canvas\b/);
  assert.match(bundleCode, /\bborder-sl-border\b/);
  assert.match(bundleCode, /\btext-sl-heading\b/);
  assert.match(bundleCode, /\btext-sl-primary\b/);
  assert.match(bundleCode, /\btext-sl-muted\b/);
  assert.match(bundleCode, /\bbg-sl-accent\b/);
  assert.match(bundleCode, /\btext-sl-accent-contrast\b/);
  assert.match(bundleCode, /export\s*\{[\s\S]*default[\s\S]*\}/);
});

test('src/sdk.d.ts bildet die vollständigen SDK v2.0 Typdefinitionen ab', async () => {
  const sdkTypes = await fs.readFile(path.join(ROOT_DIR, 'src/sdk.d.ts'), 'utf8');
  assert.match(sdkTypes, /SIDELINE_SDK_VERSION:\s*'2\.0'/);
  assert.match(sdkTypes, /type TeamRolle = 'TEAM_ADMIN' \| 'STAFF' \| 'MEMBER'/);
  assert.match(sdkTypes, /type ClubRolle = 'CLUB_ADMIN' \| 'CLUB_MEMBER'/);
  assert.match(sdkTypes, /type TeamStatus = 'ACTIVE' \| 'ARCHIVED'/);
  assert.match(sdkTypes, /interface PluginNavigationManifest/);
  assert.match(sdkTypes, /interface PluginSettingsPanelProps/);
  assert.match(sdkTypes, /effektiveTeamRolle:\s*TeamRolle \| null/);
  assert.match(sdkTypes, /isReadOnly:\s*boolean/);
  assert.match(sdkTypes, /userGroups:\s*string\[\]/);
  assert.match(sdkTypes, /fileSizeBytes\?:\s*number/);
  assert.match(sdkTypes, /function definierePlugin/);
  assert.match(sdkTypes, /function definiereBackendPlugin/);
});

test('dist/client.css kapselt alle Layout-, Theme- und Scroll-Klassen strikt in .sl-attendance-scope mit Core-CSS-Variablen', async () => {
  const cssCode = await fs.readFile(path.join(ROOT_DIR, 'dist/client.css'), 'utf8');
  assert.doesNotMatch(cssCode, /:root\b/);
  assert.doesNotMatch(cssCode, /:host\b/);
  assert.match(cssCode, /\.sl-attendance-scope\s+\.overflow-y-auto/);
  assert.match(cssCode, /\.sl-attendance-scope\s+\.fixed/);
  assert.match(cssCode, /\.sl-attendance-scope\s+\.inset-0/);
  assert.match(cssCode, /var\(--sl-bg-surface/);
  assert.match(cssCode, /var\(--sl-bg-canvas/);
  assert.match(cssCode, /var\(--sl-accent/);
  assert.match(cssCode, /@layer utilities/);
});

test('dist/server.js ist ein gültiges SDK v2.0 ESM-Backend-Modul', async () => {
  const serverCode = await fs.readFile(path.join(ROOT_DIR, 'dist/server.js'), 'utf8');
  assert.match(serverCode, /mod_attendance_events/);
  assert.match(serverCode, /mod_attendance_groups/);
  assert.match(serverCode, /mod_attendance_seasons/);
  assert.match(serverCode, /TEAM_ARCHIVED_READ_ONLY/);
  assert.match(serverCode, /002_sdk_v2\.sql/);
  assert.match(serverCode, /export\s*\{[\s\S]*default[\s\S]*\}/);
});

test('Release-Packaging erzeugt valides USTAR .tar.gz inkl. plugin.json, client.css, server.js und beiden Migrationen', async () => {
  const { erzeugeTarGzBuffer } = await import(path.join(ROOT_DIR, 'scripts/pack.mjs'));
  const manifestBuf = await fs.readFile(path.join(ROOT_DIR, 'plugin.json'));
  const clientBuf = await fs.readFile(path.join(ROOT_DIR, 'dist/client.js'));
  const cssBuf = await fs.readFile(path.join(ROOT_DIR, 'dist/client.css'));
  const serverBuf = await fs.readFile(path.join(ROOT_DIR, 'dist/server.js'));
  const migration1Buf = await fs.readFile(path.join(ROOT_DIR, 'migrations/001_init.sql'));
  const migration2Buf = await fs.readFile(path.join(ROOT_DIR, 'migrations/002_sdk_v2.sql'));

  const gz = erzeugeTarGzBuffer({
    'plugin.json': manifestBuf,
    'dist/client.css': cssBuf,
    'dist/client.js': clientBuf,
    'dist/server.js': serverBuf,
    'migrations/001_init.sql': migration1Buf,
    'migrations/002_sdk_v2.sql': migration2Buf,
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
    const typeflag = String.fromCharCode(header[156]);
    assert.equal(typeflag, '0');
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
  ]);
});

test('Release-Workflow installiert ohne Lockfile-Zwang und veröffentlicht plugin.json + tar.gz', async () => {
  const workflow = await fs.readFile(
    path.join(ROOT_DIR, '.github/workflows/release.yml'),
    'utf8'
  );
  assert.doesNotMatch(workflow, /^\s*cache:\s*['"]?npm['"]?/m);
  assert.match(workflow, /npm ci --legacy-peer-deps/);
  assert.match(workflow, /npm install --legacy-peer-deps/);
  assert.match(workflow, /build-release\/plugin\.json/);
  assert.match(workflow, /build-release\/\*\.tar\.gz/);
});
