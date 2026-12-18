import { afterEach, beforeEach, expect, test } from '@jest/globals';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const repo = join(__dirname, '../..');
// Both GDK libraries ship from our own release (rust-gdk/); these are the Blockstream-release
// entries a roll-back to upstream restores, so the gdk-release path stays covered on both platforms.
const STOCK_GDK_ANDROID = {
  name: 'gdk-android',
  platform: 'android',
  source: 'gdk-release',
  url: 'https://github.com/Blockstream/gdk/releases/download/{version}/gdk-{version}.tar.gz',
  archive: 'tar.gz',
  install: ['arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64'].map((abi) => ({
    find: `${abi}/libgreen_gdk_java.so`,
    to: `android/app/src/main/jniLibs/${abi}/libgreen_gdk_java.so`,
  })),
};
const STOCK_GDK_IOS = {
  name: 'gdk-ios',
  platform: 'ios',
  source: 'gdk-release',
  url: 'https://github.com/Blockstream/gdk/releases/download/{version}/gdk-iphone.tar.gz',
  archive: 'tar.gz',
  install: [{ find: 'libgreen_gdk_full.a', to: 'ios/libgreen_gdk_full.a' }],
};
const GDK_BUILD_SCRIPTS = ['build-android.sh', 'build-ios.sh'];
let root;
let manifest;
let env;
let archive;

function write(relative, data) {
  const path = join(root, relative);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

function saveManifest() {
  write('scripts/native-libs.manifest.json', JSON.stringify(manifest));
}

function run(script, platform = 'all', extraArgs = []) {
  const result = spawnSync(process.execPath, [
    '--import', pathToFileURL(join(root, 'mock-download.mjs')).href,
    join(root, 'scripts', script), '--platform', platform, ...extraArgs,
  ], { env, encoding: 'utf8', timeout: 15000 });
  if (result.error) throw result.error;
  return { status: result.status, output: result.stdout + result.stderr };
}

function fetch(platform = 'all', extraArgs = []) {
  return run('fetch-native-libs.mjs', platform, extraArgs);
}

function check(platform = 'all') {
  return run('check-native-libs.mjs', platform);
}

function expectSuccess(result) {
  expect(result).toEqual({ status: 0, output: expect.any(String) });
}

function expectFailure(result, message) {
  expect(result.status).toBe(1);
  expect(result.output).toContain(message);
}

function requests() {
  const path = join(root, 'requests.log');
  return existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n') : [];
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'aqua-native-test-'));
  cpSync(join(repo, 'scripts'), join(root, 'scripts'), { recursive: true });
  manifest = JSON.parse(readFileSync(join(root, 'scripts/native-libs.manifest.json'), 'utf8'));
  manifest.artifacts = [structuredClone(STOCK_GDK_ANDROID), structuredClone(STOCK_GDK_IOS)];
  for (const artifact of manifest.artifacts) {
    for (const target of artifact.install) write(`payload/${target.find}`, `native fixture: ${target.find}`);
  }
  archive = join(root, 'gdk.tar.gz');
  execFileSync('tar', ['-czf', archive, '-C', join(root, 'payload'), '.']);
  const sha256 = createHash('sha256').update(readFileSync(archive)).digest('hex');
  manifest.gdk.sha256 = { android: sha256, ios: sha256 };
  saveManifest();
  write('mock-download.mjs', `
    import { appendFileSync, readFileSync } from 'node:fs';
    globalThis.fetch = async (url) => {
      appendFileSync(process.env.NATIVE_TEST_REQUESTS, url + '\\n');
      return new Response(readFileSync(process.env.NATIVE_TEST_ARCHIVE), {
        status: Number(process.env.NATIVE_TEST_HTTP_STATUS || 200),
      });
    };
    globalThis.setTimeout = (callback) => { callback(); return 0; };
  `);
  env = {
    ...process.env,
    AQUA_NATIVE_CACHE_DIR: join(root, 'cache'),
    NATIVE_TEST_ARCHIVE: archive,
    NATIVE_TEST_REQUESTS: join(root, 'requests.log'),
  };
  for (const key of ['GDK_VERSION', 'GDK_SHA256', 'GDK_ANDROID_SHA256', 'NATIVE_TEST_HTTP_STATUS']) delete env[key];
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test('a fresh fetch installs both platforms from the same committed release without GDK env vars', () => {
  expectSuccess(fetch());
  expectSuccess(check());
  expect(requests()).toEqual([
    `https://github.com/Blockstream/gdk/releases/download/${manifest.gdk.version}/gdk-${manifest.gdk.version}.tar.gz`,
    `https://github.com/Blockstream/gdk/releases/download/${manifest.gdk.version}/gdk-iphone.tar.gz`,
  ]);
  for (const artifact of manifest.artifacts) {
    for (const target of artifact.install) {
      expect(readFileSync(join(root, target.to), 'utf8')).toBe(`native fixture: ${target.find}`);
    }
  }
  expectSuccess(fetch());
  expect(requests()).toHaveLength(2);
});

test.each(['environment', 'dotenv'])('stale %s settings cannot override either platform', (source) => {
  const stale = { GDK_VERSION: 'release_0.76.3', GDK_SHA256: 'a'.repeat(64), GDK_ANDROID_SHA256: 'b'.repeat(64) };
  if (source === 'environment') Object.assign(env, stale);
  else write('fastlane/.env', Object.entries(stale).map(([key, value]) => `${key}=${value}`).join('\n'));
  expectSuccess(fetch());
  expectSuccess(check());
  expect(requests().every((url) => url.includes(`/${manifest.gdk.version}/`))).toBe(true);
});

test.each(['version', 'android', 'ios'])('missing GDK %s fails before any download, even with valid installed files', (field) => {
  expectSuccess(fetch());
  rmSync(join(root, 'requests.log'));
  if (field === 'version') delete manifest.gdk.version;
  else delete manifest.gdk.sha256[field];
  saveManifest();
  const message = field === 'version' ? 'gdk.version' : `gdk.sha256.${field}`;
  expectFailure(fetch(), message);
  expectFailure(check(), message);
  expect(requests()).toEqual([]);
});

test('missing files are reported alongside unresolved manifest configuration', () => {
  delete manifest.gdk.version;
  saveManifest();
  const result = check();
  expectFailure(result, 'gdk.version');
  expect(result.output).toContain('gdk-android: missing file(s)');
  expect(result.output).toContain('gdk-ios: missing file(s)');
});

test.each(['android', 'ios'])('a missing %s library fails the guard and is restored from a verified cache', (platform) => {
  expectSuccess(fetch());
  const artifact = manifest.artifacts.find((a) => a.platform === platform);
  rmSync(join(root, artifact.install[0].to));
  expectFailure(check(platform), 'missing file(s)');
  expectSuccess(fetch(platform));
  expectSuccess(check(platform));
  expect(requests()).toHaveLength(2);
});

test.each(['android', 'ios'])('a version-only bump cannot reuse installed %s files or an old cached archive', (platform) => {
  expectSuccess(fetch());
  manifest.gdk.version = 'release_0.77.7';
  saveManifest();
  writeFileSync(archive, 'new release with a different checksum');
  expectFailure(check(platform), 'manifest expects release_0.77.7');
  expectFailure(fetch(platform), 'sha256 mismatch');
  expect(requests()).toHaveLength(3);
  expect(requests()[2]).toContain('/release_0.77.7/');
  expectFailure(check(platform), 'manifest expects release_0.77.7');
});

test('a clean install also rejects an old cached archive after a version-only bump', () => {
  expectSuccess(fetch());
  rmSync(join(root, '.native-libs.lock.json'));
  for (const artifact of manifest.artifacts) {
    for (const target of artifact.install) rmSync(join(root, target.to));
  }
  manifest.gdk.version = 'release_0.77.7';
  saveManifest();
  writeFileSync(archive, 'new archive');
  expectFailure(fetch('android'), 'sha256 mismatch');
  expect(requests()[2]).toContain('/release_0.77.7/');
  expectFailure(check('android'), 'missing file(s)');
});

test('legacy checksum-only locks require a verified reinstall', () => {
  expectSuccess(fetch());
  write('.native-libs.lock.json', JSON.stringify({
    'gdk-android': manifest.gdk.sha256.android,
    'gdk-ios': manifest.gdk.sha256.ios,
  }));
  expectFailure(check(), 'manifest expects');
  expectSuccess(fetch());
  expectSuccess(check());
  expect(requests()).toHaveLength(2);
});

test('updating the committed release and both checksums installs the new libraries on both platforms', () => {
  expectSuccess(fetch());
  for (const artifact of manifest.artifacts) {
    for (const target of artifact.install) write(`payload/${target.find}`, 'upgraded native library');
  }
  execFileSync('tar', ['-czf', archive, '-C', join(root, 'payload'), '.']);
  const sha256 = createHash('sha256').update(readFileSync(archive)).digest('hex');
  manifest.gdk = { version: 'release_0.77.7', sha256: { android: sha256, ios: sha256 } };
  saveManifest();
  expectFailure(check(), 'manifest expects release_0.77.7');
  expectSuccess(fetch());
  expectSuccess(check());
  expect(requests()).toHaveLength(4);
  for (const artifact of manifest.artifacts) {
    for (const target of artifact.install) {
      expect(readFileSync(join(root, target.to), 'utf8')).toBe('upgraded native library');
    }
  }
});

test('malformed checksums fail before any download', () => {
  manifest.gdk.sha256.android = '${GDK_ANDROID_SHA256}';
  saveManifest();
  expectFailure(fetch('android'), 'gdk.sha256.android must be a 64-character checksum');
  expectFailure(check('android'), 'gdk.sha256.android must be a 64-character checksum');
  expect(requests()).toEqual([]);
});

test.each(['android', 'ios'])('a wrong %s download checksum fails without creating a successful lock', (platform) => {
  writeFileSync(archive, 'wrong bytes');
  expectFailure(fetch(platform), 'sha256 mismatch');
  expect(existsSync(join(root, '.native-libs.lock.json'))).toBe(false);
  expectFailure(check(platform), 'missing file(s)');
});

test('an unavailable archive fails the fetch', () => {
  env.NATIVE_TEST_HTTP_STATUS = '404';
  expectFailure(fetch('android'), 'HTTP 404');
  expect(existsSync(join(root, '.native-libs.lock.json'))).toBe(false);
});

test('a corrupt archive cache is downloaded again and verified', () => {
  expectSuccess(fetch('android'));
  const name = `gdk-android-${manifest.gdk.version}-${manifest.gdk.sha256.android.slice(0, 12)}.tar.gz`;
  write(`cache/${name}`, 'corrupt cache');
  rmSync(join(root, manifest.artifacts[0].install[0].to));
  expectSuccess(fetch('android'));
  expectSuccess(check('android'));
  expect(requests()).toHaveLength(2);
});

test('the iOS-only entry point fetches only GDK and propagates failures', () => {
  const runShell = () => spawnSync('bash', [join(root, 'scripts/fetch-gdk-ios.sh')], {
    env: { ...env, NODE_OPTIONS: `--import=${pathToFileURL(join(root, 'mock-download.mjs')).href}` },
    encoding: 'utf8', timeout: 15000,
  });
  expect(runShell().status).toBe(0);
  expectSuccess(check('ios'));
  expect(requests()).toHaveLength(1);
  expect(existsSync(join(root, manifest.artifacts[0].install[0].to))).toBe(false);
  delete manifest.gdk.version;
  saveManifest();
  expect(runShell().status).toBe(1);
});

test('unknown artifact selections fail instead of fetching nothing', () => {
  expectFailure(fetch('ios', ['--artifact', 'gdk-typo']), 'Unknown --artifact');
  expect(requests()).toEqual([]);
});

test('invalid guard arguments are reported as usage errors, not out-of-date libs', () => {
  const result = run('check-native-libs.mjs', 'ios', ['--artifact', 'gdk-typo']);
  expectFailure(result, 'Unknown --artifact');
  expect(result.output).not.toContain('out of date');
});

test.each(['android', 'ios'])('a %s GDK url without a {version} template fails before any download', (platform) => {
  manifest.artifacts.find((a) => a.platform === platform).url = 'https://example.com/gdk.tar.gz';
  saveManifest();
  expectFailure(fetch(platform), 'url must be a template containing {version}');
  expectFailure(check(platform), 'url must be a template containing {version}');
  expect(requests()).toEqual([]);
});

test('every pinned release in the committed manifest is filled in', () => {
  const committed = JSON.parse(readFileSync(join(repo, 'scripts/native-libs.manifest.json'), 'utf8'));
  const pinned = committed.artifacts.filter((a) => a.source === 'gh-release');
  expect(pinned.length).toBeGreaterThan(0);
  for (const { name, tag, asset, sha256 } of pinned) {
    expect({ name, sha256 }).toEqual({ name, sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect({ name, tag, asset }).toEqual({
      name,
      tag: expect.stringMatching(/^native-libs-(?!.*PLACEHOLDER)/),
      asset: expect.not.stringMatching(/PLACEHOLDER/),
    });
  }
});

function buildScriptPin(script, name) {
  return readFileSync(join(repo, 'rust-gdk', script), 'utf8').match(new RegExp(`^${name}="(.*)"\\r?$`, 'm'))?.[1];
}

// Runs the script's own PATCHES line in bash over `rust-gdk/` of the test root, the way the build
// expands it. A script file, not `bash -c`: WSL's bash.exe expands `$` in a -c string before bash.
function buildScriptPatches(script) {
  const line = readFileSync(join(repo, 'rust-gdk', script), 'utf8').match(/^(PATCHES=.*?)\r?$/m)?.[1];
  if (!line) return undefined;
  write('list-patches.sh', `SCRIPT_DIR=.\n${line}\nprintf '%s\\n' "\${PATCHES[@]##*/}"\n`);
  const listed = spawnSync('bash', ['../list-patches.sh'], {
    cwd: join(root, 'rust-gdk'), encoding: 'utf8', timeout: 15000,
  });
  if (listed.error) throw listed.error;
  return listed.stdout.trim().split('\n');
}

test.each(GDK_BUILD_SCRIPTS)('%s builds the release the manifest pins', (script) => {
  expect(buildScriptPin(script, 'GDK_TAG')).toBe(manifest.gdk.version);
});

test('both GDK builds start from the same commit', () => {
  const [android, ios] = GDK_BUILD_SCRIPTS.map((script) => buildScriptPin(script, 'GDK_COMMIT'));
  expect(android).toMatch(/^[0-9a-f]{40}$/);
  expect(ios).toBe(android);
});

test.each(GDK_BUILD_SCRIPTS)('%s picks up every numbered patch in rust-gdk, in name order', (script) => {
  for (const name of ['0010-c.patch', '0002-b.patch', '0001-a.patch', 'README.md', 'build-ios.sh']) {
    write(`rust-gdk/${name}`, '');
  }
  expect(buildScriptPatches(script)).toEqual(['0001-a.patch', '0002-b.patch', '0010-c.patch']);
});
