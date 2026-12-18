#!/usr/bin/env node
// Fetch pre-built native libraries (boltz-uniffi, GDK Android) instead of
// committing them to git. Cross-platform: runs on macOS, Linux and Windows
// using only Node built-ins plus the system `tar` (bsdtar ships with Windows
// 10 1803+, macOS and every Linux distro).
//
// Driven by scripts/native-libs.manifest.json. Idempotent: an artifact is
// skipped when its recorded identity matches and every expected file is present.
//
// Usage:
//   node scripts/fetch-native-libs.mjs [--platform android|ios|all] [--artifact name]
//
// Default platform: `android` everywhere, plus `ios` when running on macOS
// (iOS binaries can only be consumed by an Xcode build on macOS).

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { cp, mkdtemp } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawnSync } from 'node:child_process';
import {
  DOTENV_PATH,
  LOCK_PATH,
  MANIFEST_PATH,
  REPO_ROOT,
  allPresent,
  expandHome,
  loadDotenv,
  lockEntry,
  matchesLock,
  parsePlatform,
  readJson,
  readLock,
  resolveArtifact,
  selectArtifacts,
} from './native-libs-common.mjs';

const LOG = '[fetch-native-libs]';
const DOWNLOAD_RETRIES = 3;

function fail(msg) {
  console.error(`${LOG} ERROR: ${msg}`);
  process.exit(1);
}

function writeLock(lock) {
  writeFileSync(LOCK_PATH, `${JSON.stringify(lock, null, 2)}\n`);
}

function sha256File(path) {
  return new Promise((res, rej) => {
    const hash = createHash('sha256');
    const stream = createReadStream(path);
    stream.on('error', rej);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => res(hash.digest('hex')));
  });
}

async function downloadUrl(url, dest) {
  for (let attempt = 1; attempt <= DOWNLOAD_RETRIES; attempt++) {
    try {
      console.log(`${LOG} Downloading ${url}${attempt > 1 ? ` (attempt ${attempt})` : ''}`);
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      const tmp = `${dest}.tmp`;
      await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
      rmSync(dest, { force: true });
      // Rename via copy+unlink to stay portable across filesystems.
      await cp(tmp, dest);
      rmSync(tmp, { force: true });
      return;
    } catch (err) {
      console.error(`${LOG} download failed: ${err.message}`);
      if (attempt === DOWNLOAD_RETRIES) throw err;
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

// Download a private aqua-neo release asset via the GitHub CLI, which uses the
// dev's `gh auth login` (locally) or GH_TOKEN/GITHUB_TOKEN (CI). Private repo
// release assets are not fetchable over plain HTTP, so this is required.
// gh takes the repository from this checkout's git remote, or from GH_REPO when that is set.
function downloadGhRelease(artifact, cacheDir) {
  const { name, tag, asset } = artifact;
  console.log(`${LOG} ${name}: downloading ${asset} from release ${tag} via gh`);
  const out = spawnSync(
    'gh',
    ['release', 'download', tag, '--pattern', asset, '--dir', cacheDir, '--clobber'],
    { cwd: REPO_ROOT, stdio: 'inherit' },
  );
  if (out.error) {
    if (out.error.code === 'ENOENT') {
      fail(
        `'gh' (GitHub CLI) not found. Private release assets need it — install gh and run ` +
          `'gh auth login' (or set GH_TOKEN). See the README "Native binaries" section.`,
      );
    }
    throw out.error;
  }
  if (out.status !== 0) {
    fail(
      `${name}: 'gh release download' failed (status ${out.status}). Check you have access to ` +
        `this checkout's repository and are authenticated ('gh auth status'). gh takes the ` +
        `repository from the git remote; set GH_REPO=<owner>/<repo> if it picks the wrong one.`,
    );
  }
}

// Resolve the artifact archive into the cache, reusing a matching cached copy.
// Returns { archivePath, verified } — verified=true when the cached copy's
// sha256 already matched (so the caller can skip re-hashing).
async function acquireArchive(artifact, cacheDir) {
  const ext = artifact.archive === 'tar.gz' ? 'tar.gz' : artifact.archive;
  const archivePath =
    artifact.source === 'gh-release'
      ? join(cacheDir, artifact.asset)
      : join(cacheDir, `${artifact.name}-${artifact.version ? `${artifact.version}-` : ''}${artifact.sha256.slice(0, 12)}.${ext}`);

  if (existsSync(archivePath) && (await sha256File(archivePath)) === artifact.sha256) {
    console.log(`${LOG} ${artifact.name}: using cached archive`);
    return { archivePath, verified: true };
  }

  if (artifact.source === 'gh-release') {
    downloadGhRelease(artifact, cacheDir);
  } else {
    await downloadUrl(artifact.url, archivePath);
  }
  return { archivePath, verified: false };
}

function extract(archivePath, type, destDir) {
  mkdirSync(destDir, { recursive: true });
  const run = (cmd, args) => {
    const out = spawnSync(cmd, args, { stdio: 'inherit' });
    if (out.error) throw out.error;
    if (out.status !== 0) throw new Error(`${cmd} exited with ${out.status}`);
  };
  switch (type) {
    case 'tar.gz':
    case 'tgz':
      return run('tar', ['-xzf', archivePath, '-C', destDir]);
    case 'tar.xz':
      return run('tar', ['-xJf', archivePath, '-C', destDir]);
    case 'tar':
      return run('tar', ['-xf', archivePath, '-C', destDir]);
    case 'zip':
      // bsdtar (macOS/Windows) reads zip; fall back to unzip on GNU-tar Linux.
      try {
        return run('tar', ['-xf', archivePath, '-C', destDir]);
      } catch {
        return run('unzip', ['-q', archivePath, '-d', destDir]);
      }
    default:
      throw new Error(`Unsupported archive type: ${type}`);
  }
}

function walkFiles(dir, base = dir, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, base, acc);
    else acc.push(full.slice(base.length + 1).split(sep).join('/'));
  }
  return acc;
}

async function processArtifact(artifact, cacheDir, lock) {
  const { name, sha256, archive } = artifact;

  if (!sha256) {
    console.warn(
      `${LOG} ⚠ ${name}: no sha256 configured in the manifest — skipping. ` +
        `Fill it from the publish-native-libs workflow output (see README).`,
    );
    return;
  }

  if (matchesLock(artifact, lock[name]) && allPresent(artifact)) {
    console.log(`${LOG} ${name}: up to date — skipping`);
    return;
  }

  const { archivePath, verified } = await acquireArchive(artifact, cacheDir);
  if (!verified) {
    const actual = await sha256File(archivePath);
    if (actual !== sha256) {
      rmSync(archivePath, { force: true });
      fail(`${name}: sha256 mismatch\n  expected: ${sha256}\n  actual:   ${actual}`);
    }
  }

  if (artifact.extractTo) {
    extract(archivePath, archive, join(REPO_ROOT, artifact.extractTo));
  } else if (artifact.install) {
    const tmp = await mkdtemp(join(tmpdir(), `aqua-native-${name}-`));
    try {
      extract(archivePath, archive, tmp);
      const members = walkFiles(tmp);
      for (const { find, to } of artifact.install) {
        const match = members.find((m) => m === find || m.endsWith(`/${find}`));
        if (!match) {
          fail(`${name}: could not find "${find}" in archive. Contents:\n  ${members.join('\n  ')}`);
        }
        const dest = join(REPO_ROOT, to);
        mkdirSync(dirname(dest), { recursive: true });
        await cp(join(tmp, match.split('/').join(sep)), dest);
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  } else {
    fail(`${name}: manifest entry must have "extractTo" or "install"`);
  }

  if (!allPresent(artifact)) {
    fail(`${name}: expected files missing after extraction`);
  }

  lock[name] = lockEntry(artifact);
  writeLock(lock);
  console.log(`${LOG} ${name}: installed`);
}

async function main() {
  const platforms = parsePlatform();
  loadDotenv(DOTENV_PATH);
  const manifest = readJson(MANIFEST_PATH);
  const cacheDir = expandHome(
    process.env[manifest.cacheDirEnv] || manifest.defaultCacheDir || join(homedir(), '.cache', 'aqua-native'),
  );
  mkdirSync(cacheDir, { recursive: true });

  console.log(`${LOG} platforms: ${[...platforms].join(', ')} | cache: ${cacheDir}`);

  const lock = readLock();
  const selected = selectArtifacts(manifest, platforms);
  const resolvedArtifacts = selected.map((raw) => ({ raw, ...resolveArtifact(raw, manifest) }));
  for (const { raw, problems } of resolvedArtifacts) {
    if (problems.length) fail(`${raw.name}: ${problems.join('; ')}`);
  }

  for (const { raw, resolved, missing } of resolvedArtifacts) {
    if (missing.length) {
      console.warn(
        `${LOG} ⚠ ${raw.name}: skipping — unset env var(s): ${missing.join(', ')} ` +
          `(set them in fastlane/.env or the environment)`,
      );
      continue;
    }
    await processArtifact(resolved, cacheDir, lock);
  }

  console.log(`${LOG} done`);
}

main().catch((err) => fail(err.stack || String(err)));
