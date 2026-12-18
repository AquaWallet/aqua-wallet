#!/usr/bin/env node
// Runs after `npm version`: react-native-version is limited to Android because its iOS writer
// puts literal versions into Info.plist, which shadow the $(MARKETING_VERSION) reference the
// project relies on. This keeps MARKETING_VERSION in the Xcode project equal to package.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const pbxprojPath = resolve(root, 'ios', 'AquaNeo.xcodeproj', 'project.pbxproj');

const before = readFileSync(pbxprojPath, 'utf8');
const occurrences = before.match(/MARKETING_VERSION = [^;]+;/g) ?? [];
if (occurrences.length === 0) {
  console.error('[sync-ios-marketing-version] no MARKETING_VERSION in project.pbxproj');
  process.exit(1);
}

const after = before.replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`);
if (after === before) {
  console.log(`[sync-ios-marketing-version] MARKETING_VERSION already ${version}`);
} else {
  writeFileSync(pbxprojPath, after);
  console.log(
    `[sync-ios-marketing-version] MARKETING_VERSION = ${version} in ${occurrences.length} configurations`,
  );
}
