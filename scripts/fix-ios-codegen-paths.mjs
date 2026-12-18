#!/usr/bin/env node
/**
 * Rewrites React Native codegen script paths after `pod install`.
 *
 * RN's generateReactCodegenPodspec.js uses path.relative() against the real
 * (symlink-resolved) react-native location. With pnpm that becomes a deep
 * `.pnpm/...` path that breaks at build time (`with-environment.sh: No such
 * file or directory`).
 *
 * At shell runtime, `../node_modules/react-native` resolves correctly through
 * pnpm's symlink — so we rewrite the baked-in paths to that stable form.
 *
 * Idempotent. Safe to run after every `pod install`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LOG_TAG = 'fix-ios-codegen-paths';

/** Relative to ios/ (RCT_SCRIPT_POD_INSTALLATION_ROOT). */
const STABLE_RN_DIR = '../node_modules/react-native';
const STABLE_APP_PATH = '..';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const iosDir = path.join(repoRoot, 'ios');

const TARGETS = [
  path.join(iosDir, 'Pods/Local Podspecs/ReactCodegen.podspec.json'),
  path.join(iosDir, 'Pods/Pods.xcodeproj/project.pbxproj'),
  path.join(iosDir, 'build/generated/ios/ReactCodegen.podspec'),
];

function rewriteScript(script) {
  if (!script.includes('RCT_SCRIPT_RN_DIR')) {
    return { script, changed: false };
  }

  // Podspec JSON uses normal quotes; Pods.xcodeproj embeds \" escapes.
  let next = script;
  next = next.replace(
    /export RCT_SCRIPT_RN_DIR=\\?"\$RCT_SCRIPT_POD_INSTALLATION_ROOT\/[^"\\]+\\?"/,
    (match) => {
      const q = match.includes('\\"') ? '\\"' : '"';
      return `export RCT_SCRIPT_RN_DIR=${q}$RCT_SCRIPT_POD_INSTALLATION_ROOT/${STABLE_RN_DIR}${q}`;
    },
  );
  next = next.replace(
    /export RCT_SCRIPT_APP_PATH=\\?"\$RCT_SCRIPT_POD_INSTALLATION_ROOT\/[^"\\]+\\?"/,
    (match) => {
      const q = match.includes('\\"') ? '\\"' : '"';
      return `export RCT_SCRIPT_APP_PATH=${q}$RCT_SCRIPT_POD_INSTALLATION_ROOT/${STABLE_APP_PATH}${q}`;
    },
  );

  return { script: next, changed: next !== script };
}

function rewriteFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return false;
  }

  const original = fs.readFileSync(filePath, 'utf8');
  let updated = original;
  let changed = false;

  if (filePath.endsWith('.json')) {
    const podspec = JSON.parse(original);
    const script = podspec.script_phases?.script;
    if (typeof script !== 'string') {
      return false;
    }
    const result = rewriteScript(script);
    if (result.changed) {
      podspec.script_phases.script = result.script;
      updated = `${JSON.stringify(podspec, null, 2)}\n`;
      changed = true;
    }
  } else if (filePath.endsWith('.podspec')) {
    // Ruby heredoc form — rewrite export lines in place.
    const result = rewriteScript(original);
    if (result.changed) {
      updated = result.script;
      changed = true;
    }
  } else {
    // project.pbxproj embeds the script with \n escapes.
    const result = rewriteScript(original);
    if (result.changed) {
      updated = result.script;
      changed = true;
    }
  }

  if (changed) {
    fs.writeFileSync(filePath, updated);
    console.log(`[${LOG_TAG}] Rewrote ${path.relative(repoRoot, filePath)}`);
  }

  return changed;
}

let anyChanged = false;
for (const target of TARGETS) {
  if (rewriteFile(target)) {
    anyChanged = true;
  }
}

const withEnvironmentSh = path.join(iosDir, STABLE_RN_DIR, 'scripts/xcode/with-environment.sh');
if (!fs.existsSync(withEnvironmentSh)) {
  console.error(
    `[${LOG_TAG}] Expected ${withEnvironmentSh} to exist after rewrite. Is node_modules installed?`,
  );
  process.exit(1);
}

if (!anyChanged) {
  console.log(`[${LOG_TAG}] Paths already stable (or Pods not installed yet)`);
} else {
  console.log(`[${LOG_TAG}] Done — RCT_SCRIPT_* now use ${STABLE_RN_DIR}`);
}
