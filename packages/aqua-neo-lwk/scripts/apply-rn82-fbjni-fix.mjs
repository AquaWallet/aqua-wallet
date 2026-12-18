// Post-generate fix for React Native 0.82 compatibility.
//
// uniffi-bindgen-react-native 0.28.x generates an Android `cpp-adapter.cpp` that reaches the
// JSI CallInvoker by reflecting into `CallInvokerHolder.mHybridData` — a field that no longer
// exists in RN 0.82 (CallInvokerHolderImpl now extends HybridClassBase). Left unfixed, the JNI
// install crashes. Upstream `lwk-rn` shipped this as a pnpm patch; because we own the generated
// file, we apply the same fbjni-based fix in place after every `--and-generate`.
//
// Idempotent: re-running is a no-op once the fix is present. Name-agnostic: works regardless of
// the ubrn-derived module/namespace names.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const pkgDir = dirname(dirname(fileURLToPath(import.meta.url)));
const adapter = join(pkgDir, 'android', 'cpp-adapter.cpp');

if (!existsSync(adapter)) {
  console.error(`[rn82-fbjni-fix] ${adapter} not found — run ubrn build android first.`);
  process.exit(1);
}

let src = readFileSync(adapter, 'utf8');

if (src.includes('wrap_alias')) {
  console.log('[rn82-fbjni-fix] already applied — skipping');
  process.exit(0);
}

// 1. Ensure the fbjni header is included (after <jsi/jsi.h>).
if (!src.includes('<fbjni/fbjni.h>')) {
  src = src.replace(
    /#include <jsi\/jsi\.h>\n/,
    '#include <jsi/jsi.h>\n#include <fbjni/fbjni.h>\n',
  );
}

// 2. Ensure the facebook::jni namespace alias exists (after the react alias).
if (!src.includes('namespace jni = facebook::jni;')) {
  src = src.replace(
    /namespace react = facebook::react;\n/,
    'namespace react = facebook::react;\nnamespace jni = facebook::jni;\n',
  );
}

// 3. Replace the brittle mHybridData reflection block with the fbjni cthis() accessor.
const replacement = `    // Use fbjni to properly access the CallInvokerHolder hybrid object.
    // In React Native 0.82+, CallInvokerHolderImpl extends HybridClassBase,
    // so we use fbjni's cthis() to get the C++ pointer instead of manually
    // accessing internal fields like mHybridData (which no longer exists).
    auto callInvokerHolder = jni::wrap_alias(
        static_cast<react::CallInvokerHolder::javaobject>(callInvokerHolderJavaObj)
    );
    auto jsCallInvoker = callInvokerHolder->cthis()->getCallInvoker();`;

// Match from the first reflection statement through the manual getCallInvoker() call,
// optionally including a preceding explanatory comment block.
const blockRe =
  /(?:[ \t]*\/\/[^\n]*\n)*[ \t]*auto callInvokerHolderClass = env->GetObjectClass\(callInvokerHolderJavaObj\);[\s\S]*?auto jsCallInvoker = nativePointer->getCallInvoker\(\);/;

if (!blockRe.test(src)) {
  console.error(
    '[rn82-fbjni-fix] could not locate the mHybridData reflection block — ubrn output may have ' +
      'changed. Inspect android/cpp-adapter.cpp and update this script.',
  );
  process.exit(1);
}

src = src.replace(blockRe, replacement);
writeFileSync(adapter, src);
console.log('[rn82-fbjni-fix] applied fbjni CallInvoker fix to android/cpp-adapter.cpp');
