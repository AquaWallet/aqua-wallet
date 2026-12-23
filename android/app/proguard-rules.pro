# Keep rules for R8, which shrinks and renames the code of the release, qa and qaMigration builds.
# Libraries ship their own rules; this file covers only what they leave out.

# GDK: its JNI code finds these classes and their private members by name.
-keep class com.blockstream.** { *; }

# Boltz: UniFFI calls Rust through JNA, which reads classes, fields and methods by reflection.
# JNA ships no rules of its own.
-keep class com.sun.jna.** { *; }
-keep class uniffi.boltz_uniffi.** { *; }
# Desktop AWT, which JNA refers to and Android does not have.
-dontwarn java.awt.*

# ML Kit (the QR scanner) creates its registrars by reflection. The rule it ships keeps the classes
# without the constructor, which R8 then removes.
-keep class * implements com.google.firebase.components.ComponentRegistrar { <init>(); }
