#!/usr/bin/env node
/**
 * Canonical iOS CocoaPods install for this repo.
 * Cleans Pods/build, runs pod install, rewrites RN codegen paths (pnpm fix),
 * then verifies those paths resolve.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LOG_TAG = 'ios-pod-install';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const iosDir = path.join(repoRoot, 'ios');

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    cwd: options.cwd ?? repoRoot,
    env: process.env,
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

if (process.platform !== 'darwin') {
  console.error(`[${LOG_TAG}] CocoaPods install requires macOS (got ${process.platform}).`);
  process.exit(1);
}

console.log(`[${LOG_TAG}] Cleaning ios/Pods and ios/build...`);
for (const dir of ['Pods', 'build']) {
  fs.rmSync(path.join(iosDir, dir), { recursive: true, force: true });
}

console.log(`[${LOG_TAG}] Running pod install...`);
run('pod', ['install'], { cwd: iosDir });

console.log(`[${LOG_TAG}] Fixing ReactCodegen paths (pnpm + RN codegen)...`);
run('node', [path.join(repoRoot, 'scripts/fix-ios-codegen-paths.mjs')]);

console.log(`[${LOG_TAG}] Verifying ReactCodegen paths...`);
run('node', [path.join(repoRoot, 'scripts/verify-ios-codegen-paths.mjs')]);

console.log(`[${LOG_TAG}] Done.`);
