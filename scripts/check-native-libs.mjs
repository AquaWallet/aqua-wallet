#!/usr/bin/env node
// Pre-build guard: fail fast with a readable message when an installed native
// lib (jniLibs/*.a, *.so, xcframework) is out of date relative to
// scripts/native-libs.manifest.json, instead of letting the native build fail
// deep inside a linker error (undefined symbols, ABI mismatch, ...).
//
// Compares each artifact's pinned manifest sha256 against .native-libs.lock.json
// (written by fetch-native-libs.mjs on successful install) and checks its
// `verify` or `install` targets are present. GDK also records its release version.
// Archive checksums are verified during installation; installed files are not re-hashed.
//
// Usage:
//   node scripts/check-native-libs.mjs [--platform android|ios|all]

import {
  DOTENV_PATH,
  MANIFEST_PATH,
  loadDotenv,
  matchesLock,
  missingTargets,
  parsePlatform,
  readJson,
  readLock,
  resolveArtifact,
  selectArtifacts,
} from './native-libs-common.mjs';

const LOG = '[check-native-libs]';

function fail(problems, platforms) {
  console.error(`${LOG} native libs are out of date:\n`);
  for (const p of problems) console.error(`  - ${p}`);
  const args = platforms ? ` --platform ${platforms.size === 2 ? 'all' : [...platforms][0]}` : '';
  console.error(`\n${LOG} fix any manifest configuration errors, then run 'pnpm fetch:native${args}' and re-run your build.`);
  process.exit(1);
}

function main() {
  const platforms = parsePlatform();
  loadDotenv(DOTENV_PATH);
  const manifest = readJson(MANIFEST_PATH);
  const lock = readLock();

  const selected = selectArtifacts(manifest, platforms);
  const problems = [];

  for (const raw of selected) {
    const { resolved: artifact, missing, problems: configProblems } = resolveArtifact(raw, manifest);
    const missingFiles = missingTargets(raw);
    if (missingFiles.length) {
      problems.push(`${raw.name}: missing file(s):\n      ${missingFiles.join('\n      ')}`);
    }
    if (configProblems.length) {
      problems.push(...configProblems.map((problem) => `${raw.name}: ${problem}`));
      continue;
    }
    if (missing.length || !artifact.sha256) continue;

    const installed = lock[artifact.name];
    if (!matchesLock(artifact, installed)) {
      const installedSha = typeof installed === 'string' ? installed : installed?.sha256;
      problems.push(
        `${artifact.name}: manifest expects ${artifact.version ? `${artifact.version}, ` : ''}sha256 ${artifact.sha256.slice(0, 12)}…, ` +
          `installed is ${installed?.version ? `${installed.version}, ` : ''}${installedSha ? `${installedSha.slice(0, 12)}…` : 'not installed'}`,
      );
    }
  }

  if (problems.length) fail(problems, platforms);
  console.log(`${LOG} native libs OK (${[...platforms].join(', ')})`);
}

try {
  main();
} catch (err) {
  console.error(`${LOG} ${err.message}`);
  process.exit(1);
}
