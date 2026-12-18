// Shared helpers for scripts/fetch-native-libs.mjs and scripts/check-native-libs.mjs.
// Keeps manifest/lock parsing and env-var interpolation in one place.

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = dirname(SCRIPT_DIR);
export const MANIFEST_PATH = join(SCRIPT_DIR, 'native-libs.manifest.json');
export const DOTENV_PATH = join(REPO_ROOT, 'fastlane', '.env');
export const LOCK_PATH = join(REPO_ROOT, '.native-libs.lock.json');

// Manifest string fields that may contain ${ENV_VAR} references.
const INTERPOLATED_FIELDS = ['url', 'sha256', 'tag', 'asset'];

export function expandHome(p) {
  return p.startsWith('~') ? join(homedir(), p.slice(1)) : p;
}

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function readLock() {
  return existsSync(LOCK_PATH) ? readJson(LOCK_PATH) : {};
}

// Load KEY=VALUE pairs from fastlane/.env into process.env (without overriding
// values already set), so scripts see the same environment as fastlane.
export function loadDotenv(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    const [, key, rawVal] = m;
    if (process.env[key] != null) continue;
    const val =
      (rawVal.startsWith('"') && rawVal.endsWith('"')) || (rawVal.startsWith("'") && rawVal.endsWith("'"))
        ? rawVal.slice(1, -1)
        : rawVal;
    process.env[key] = val;
  }
}

// Expand ${ENV_VAR} references in an artifact's string fields. Returns the
// resolved artifact plus any env vars that were referenced but unset.
export function resolveArtifact(artifact, manifest) {
  if (artifact.source === 'gdk-release') {
    const { version, sha256 } = manifest.gdk ?? {};
    const problems = [];
    if (typeof version !== 'string' || !/^release_\d+\.\d+\.\d+$/.test(version)) {
      problems.push('gdk.version must be a release_X.Y.Z tag in scripts/native-libs.manifest.json');
    }
    for (const platform of ['android', 'ios']) {
      if (typeof sha256?.[platform] !== 'string' || !/^[a-f0-9]{64}$/.test(sha256[platform])) {
        problems.push(`gdk.sha256.${platform} must be a 64-character checksum in scripts/native-libs.manifest.json`);
      }
    }
    if (typeof artifact.url !== 'string' || !artifact.url.includes('{version}')) {
      problems.push('url must be a template containing {version} in scripts/native-libs.manifest.json');
    }
    return {
      resolved: {
        ...artifact,
        version,
        sha256: sha256?.[artifact.platform],
        url: artifact.url?.replaceAll('{version}', version),
      },
      missing: [],
      problems,
    };
  }
  const missing = new Set();
  const resolved = { ...artifact };
  for (const field of INTERPOLATED_FIELDS) {
    if (typeof artifact[field] !== 'string') continue;
    resolved[field] = artifact[field].replace(/\$\{(\w+)\}/g, (_, name) => {
      const value = process.env[name];
      if (value == null || value === '') {
        missing.add(name);
        return '';
      }
      return value;
    });
  }
  return { resolved, missing: [...missing], problems: [] };
}

export function lockEntry(artifact) {
  return artifact.source === 'gdk-release'
    ? { version: artifact.version, sha256: artifact.sha256 }
    : artifact.sha256;
}

export function matchesLock(artifact, installed) {
  const expected = lockEntry(artifact);
  return typeof expected === 'string'
    ? installed === expected
    : installed?.version === expected.version && installed?.sha256 === expected.sha256;
}

export function selectArtifacts(manifest, platforms, argv = process.argv) {
  const selected = manifest.artifacts.filter((a) => platforms.has(a.platform));
  const index = argv.indexOf('--artifact');
  if (index === -1) return selected;
  const name = argv[index + 1];
  const artifact = selected.find((a) => a.name === name);
  if (!artifact) throw new Error(`Unknown --artifact ${name ?? '(missing)'} for ${[...platforms].join(', ')}`);
  return [artifact];
}

export function allPresent(artifact) {
  const targets = artifact.verify ?? (artifact.install ?? []).map((i) => i.to);
  return targets.length > 0 && targets.every((rel) => existsSync(join(REPO_ROOT, rel)));
}

export function missingTargets(artifact) {
  const targets = artifact.verify ?? (artifact.install ?? []).map((i) => i.to);
  return targets.filter((rel) => !existsSync(join(REPO_ROOT, rel)));
}

export function parsePlatform(argv = process.argv) {
  const idx = argv.indexOf('--platform');
  const value = idx !== -1 ? argv[idx + 1] : undefined;
  if (value && !['android', 'ios', 'all'].includes(value)) {
    throw new Error(`Invalid --platform "${value}" (expected android | ios | all)`);
  }
  const isMac = process.platform === 'darwin';
  if (value === 'android') return new Set(['android']);
  if (value === 'ios') return new Set(['ios']);
  if (value === 'all') return new Set(['android', 'ios']);
  // Default: android everywhere; ios only on macOS.
  return new Set(isMac ? ['android', 'ios'] : ['android']);
}
