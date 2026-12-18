#!/usr/bin/env node
/**
 * Guard against the RN + pnpm codegen bug that writes broken relative paths into
 * ios/Pods/Local Podspecs/ReactCodegen.podspec.json (with-environment.sh not found).
 *
 * No-op when Pods are not installed (e.g. Linux CI before an iOS job).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LOG_TAG = 'verify-ios-codegen-paths';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const iosDir = path.join(repoRoot, 'ios');
const podspecPath = path.join(iosDir, 'Pods/Local Podspecs/ReactCodegen.podspec.json');

const warnOnly = process.argv.includes('--warn-only');

function fail(message) {
  console.error(`[${LOG_TAG}] ${message}`);
  if (warnOnly) {
    console.warn(`[${LOG_TAG}] Run "pnpm ios:pod-install" on macOS to fix iOS native deps.`);
    process.exit(0);
  }
  process.exit(1);
}

if (!fs.existsSync(podspecPath)) {
  console.log(`[${LOG_TAG}] ${podspecPath} not found — skipping (run pnpm ios:pod-install on macOS)`);
  process.exit(0);
}

let podspec;
try {
  podspec = JSON.parse(fs.readFileSync(podspecPath, 'utf8'));
} catch (error) {
  fail(`Failed to read ${podspecPath}: ${error}`);
}

const script = podspec.script_phases?.script;
if (typeof script !== 'string') {
  fail('ReactCodegen.podspec.json is missing script_phases.script');
}

const rnDirMatch = script.match(
  /export RCT_SCRIPT_RN_DIR="\$RCT_SCRIPT_POD_INSTALLATION_ROOT\/([^"]+)"/,
);
if (!rnDirMatch) {
  fail('Could not parse RCT_SCRIPT_RN_DIR from ReactCodegen podspec script');
}

const relativeRnDir = rnDirMatch[1];
const parentSegmentCount = (relativeRnDir.match(/\.\.\//g) ?? []).length;
const resolvedRnDir = path.resolve(iosDir, relativeRnDir);
const withEnvironmentSh = path.join(resolvedRnDir, 'scripts/xcode/with-environment.sh');

const MAX_PARENT_SEGMENTS = 6;

if (parentSegmentCount > MAX_PARENT_SEGMENTS) {
  fail(
    [
      'ReactCodegen podspec has an implausible react-native relative path (pnpm/RN codegen bug).',
      `  relative path: ${relativeRnDir}`,
      `  resolves to: ${resolvedRnDir}`,
      '  Fix: pnpm ios:pod-install',
    ].join('\n'),
  );
}

if (!fs.existsSync(withEnvironmentSh)) {
  fail(
    [
      'ReactCodegen podspec points to a react-native install that is missing with-environment.sh.',
      `  expected: ${withEnvironmentSh}`,
      '  Fix: pnpm ios:pod-install',
    ].join('\n'),
  );
}

console.log(`[${LOG_TAG}] OK — react-native at ${resolvedRnDir}`);
