{
  description = "AQUA dev environment";

  inputs = {
    flake-utils.url = "github:numtide/flake-utils";
    nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";
  };

  outputs = { self, nixpkgs, flake-utils }:
  flake-utils.lib.eachSystem [ "x86_64-linux" "aarch64-linux" "aarch64-darwin" "x86_64-darwin" ] (system:
      let
        pkgs = import nixpkgs {
          inherit system;
          config.allowUnfree = true;
          android_sdk.accept_license = true;
        };
        androidEnv = pkgs.androidenv.override { licenseAccepted = true; };
        androidComposition = androidEnv.composeAndroidPackages {
          cmdLineToolsVersion = "8.0"; # emulator related: newer versions are not only compatible with avdmanager
          platformToolsVersion = "35.0.2";
          buildToolsVersions = [ "34.0.0" "35.0.0" "36.0.0" ];
          platformVersions = [ "34" "35" "36" ];
          abiVersions = [ "x86_64" ]; # emulator related: on an ARM machine, replace "x86_64" with
          # either "armeabi-v7a" or "arm64-v8a", depending on the architecture of your workstation.
          cmakeVersions = [ "3.22.1" ];
          includeNDK = true;
          ndkVersions = ["27.1.12297006"];
          includeSystemImages = false; # needed for the emulator.
          systemImageTypes = [ "google_apis" "google_apis_playstore" ];
          includeEmulator = false; # You can enable on Linux to get emulator support. Still not working on mac.
          useGoogleAPIs = false;
          extraLicenses = [
            "android-sdk-license"
          ];
        };
        androidSdk = androidComposition.androidsdk;
        isDarwin = pkgs.stdenv.isDarwin;
      in
      {
        devShells = {
          # Lightweight shell for CI: lint, typecheck, test.
          # No Android SDK or JDK — keeps the CI Docker image small.
          # Usage: nix develop .#ci
          ci = with pkgs; mkShellNoCC {
          buildInputs = [ nodejs_24 corepack zizmor semgrep shellcheck typos ];
          };
        };

        devShell = with pkgs; mkShellNoCC rec {
          ANDROID_HOME = "${androidSdk}/libexec/android-sdk";
          ANDROID_SDK_ROOT = "${androidSdk}/libexec/android-sdk";
          JAVA_HOME = jdk17.home;
          GRADLE_OPTS = "-Dorg.gradle.project.android.aapt2FromMavenOverride=${androidSdk}/libexec/android-sdk/build-tools/34.0.0/aapt2";
          buildInputs = [
            nodejs_24
            corepack
            androidSdk
            gradle
            jdk17
          ] ++ pkgs.lib.optionals isDarwin [
            ruby
            cocoapods
          ];
          # emulator related: vulkan-loader and libGL shared libs are necessary for hardware decoding
          LD_LIBRARY_PATH = "${pkgs.lib.makeLibraryPath [vulkan-loader libGL]}";
        };
      }
    );
}
