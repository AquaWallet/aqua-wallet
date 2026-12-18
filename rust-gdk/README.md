# Patched GDK

Both platforms ship Blockstream GDK `GDK_TAG` (see `build-android.sh` and `build-ios.sh`) with the
same patch, so the app reconnects in seconds instead of minutes after the Electrum sockets drop
(#1181):

- `0002`: `electrum_client::Client` retries any failed call once on a new connection, which drops
  every subscription without GDK noticing, so GDK never rebuilds the client and re-subscribes one
  script at a time. iOS hits this after it closes the sockets of a suspended app; an Android app
  in front hits it too, for example after a server reset. The syncer remembers which scripts it
  subscribed; when one of them subscribes again instead of returning `AlreadySubscribed`, it
  rebuilds the client without a `disconnected` notification, and GDK re-subscribes in batches as
  it does after every rebuild.

`0001`, the batch re-subscription after a rebuild, is part of GDK since 0.78.1
([c9b0e0db](https://github.com/Blockstream/gdk/commit/c9b0e0db2f)).

Both build scripts apply every numbered patch in this directory, in name order: a new patch is a
new `NNNN-*.patch` file here and reaches both platforms.

## Build

`bash rust-gdk/build-android.sh <abi>` clones the tag, checks that it still points at `GDK_COMMIT`,
applies the patches and runs the GDK CI build command in Blockstream's builder image (`BUILDER_IMAGE`),
so the host needs only docker and git. It writes `out/jniLibs/<abi>/libgreen_gdk_java.so` and fails
if the generated `GDK.java` differs from the committed one. The **Publish Native Libs** workflow
runs it for the four ABIs and uploads `gdk-android-<tag>.tar.gz`.

`bash rust-gdk/build-ios.sh` does the same on macOS, but there is no builder image: it builds the dependencies from source with the GDK CI commands, so it needs Xcode, rustup
and the Homebrew packages listed in `BREW_PACKAGES`. It fails before building if the tag's `gdk.h`
differs from `ios/AquaNeo/GdkBridge/include/gdk.h`, and writes `out/ios/libgreen_gdk_full.a` (arm64,
device only, like the Blockstream release). With `build_gdk_ios` ticked, the workflow uploads
`gdk-ios-<tag>.tar.gz`.

## Bump GDK

1. In both build scripts set `GDK_TAG` and `GDK_COMMIT` (what
   `git ls-remote https://github.com/Blockstream/gdk.git 'refs/tags/<tag>^{}'` prints); in
   `build-android.sh` also `BUILDER_IMAGE` (the `.android-image` in the tag's `gitlab/common.yml`).
   In `scripts/native-libs.manifest.json` set `gdk.version` and both `gdk.sha256` values from the
   release's `SHA256SUMS.asc`. A test fails while these disagree.
2. Check that the patches apply in order, from the repo root:
   ```sh
   git -c core.autocrlf=false clone --depth 1 --branch <tag> https://github.com/Blockstream/gdk.git /tmp/gdk
   for patch in rust-gdk/[0-9][0-9][0-9][0-9]-*.patch; do git -C /tmp/gdk apply "$PWD/$patch" || break; done
   ```
3. Build once per platform. If Android reports a different `GDK.java`, copy the `out/GDK.java` it
   saves over the committed one; if iOS reports a different `gdk.h`, copy `out/gdk.h` over the
   vendored one.
4. Run **Publish Native Libs** with `build_gdk_ios` ticked and paste the printed tag and sha256
   values into the `gdk-android` and `gdk-ios` entries.

## Drop the patches

When a Blockstream release has the fix, or the app moves off GDK: switch `gdk-android` and
`gdk-ios` back to `"source": "gdk-release"` (the old entries are in git history) and regenerate
`GDK.java`. Then delete `rust-gdk/`, the `gdk-android*` and `gdk-ios*` jobs and the
`build_gdk_ios` input in `.github/workflows/publish-native-libs.yml`, the `rust-gdk` line in
`.gitattributes`, `/out/` in `.gitignore`, `out/**` in `eslint.config.mts`, and the build-script
cases in `__tests__/scripts/native-libs.test.js`.
