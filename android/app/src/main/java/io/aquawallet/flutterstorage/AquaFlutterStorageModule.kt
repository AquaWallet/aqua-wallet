package io.aquawallet.flutterstorage

import android.content.Context
import android.content.SharedPreferences
import android.util.Base64
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import io.aquawallet.BuildConfig
import org.json.JSONArray
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.io.InvalidClassException
import java.io.ObjectInputStream
import java.io.ObjectOutputStream
import java.io.ObjectStreamClass
import java.security.KeyStore
import java.util.Locale

/**
 * Read-only view of what flutter_secure_storage 9.2.2 and shared_preferences 2.3.2 left in this
 * sandbox. Values are handed to JS on request and never logged or cached here.
 */
class AquaFlutterStorageModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        const val NAME = "AquaFlutterStorage"
        private const val SECURE_PREFS_NAME = "FlutterSecureStorage"
        private const val PREFS_NAME = "FlutterSharedPreferences"
        // flutter_secure_storage's ELEMENT_PREFERENCES_KEY_PREFIX plus its "_" separator.
        private const val KEY_PREFIX = "VGhpcyBpcyB0aGUgcHJlZml4IGZvciBhIHNlY3VyZSBzdG9yYWdlCg_"
        private const val PREF_KEY_PREFIX = "flutter."
        // LegacySharedPreferencesPlugin's markers for the types SharedPreferences cannot hold.
        private const val LIST_PREFIX = "VGhpcyBpcyB0aGUgcHJlZml4IGZvciBhIGxpc3Qu"
        private const val BIG_INTEGER_PREFIX = "VGhpcyBpcyB0aGUgcHJlZml4IGZvciBCaWdJbnRlZ2Vy"
        private const val DOUBLE_PREFIX = "VGhpcyBpcyB0aGUgcHJlZml4IGZvciBEb3VibGUu"
        // A list written as JSON rather than Java serialization may carry this before the array.
        private const val JSON_LIST_MARKER = "!"
        private const val LEGACY_ALGORITHM_PREFIX = "FlutterSecureSAlgorithm"
        private const val KEYSTORE = "AndroidKeyStore"
        private const val E_DETECT = "E_FLUTTER_DETECT"
        private const val E_READ = "E_FLUTTER_SECURE_READ"
        private const val E_PREFS_READ = "E_FLUTTER_PREFS_READ"
        private const val E_SEED = "E_FLUTTER_SEED"
        private const val EXPORT_FILE = "aqua_db_export.json"
        // A real export is kilobytes. The whole file is read into one String, and near 64 MiB
        // that read ran a Galaxy A52 out of Java heap.
        private const val MAX_EXPORT_BYTES = 16L * 1024 * 1024
        private const val E_EXPORT_READ = "E_FLUTTER_EXPORT_READ"
        private const val E_EXPORT_TOO_LARGE = "E_FLUTTER_EXPORT_TOO_LARGE"
    }

    override fun getName(): String = NAME

    private fun sharedPrefsFile(name: String) = File(reactContext.dataDir, "shared_prefs/$name.xml")

    private fun appFlutterFile(name: String) = File(reactContext.dataDir, "app_flutter/$name")

    // Android renames the file to ".bak" before each write and only deletes the backup after a
    // successful write, so a write an app update interrupted can leave only the ".bak" behind.
    private fun prefsFileExists(name: String) =
        sharedPrefsFile(name).exists() || File(sharedPrefsFile(name).path + ".bak").exists()

    @ReactMethod
    fun detect(promise: Promise) {
        try {
            val secureStore = prefsFileExists(SECURE_PREFS_NAME)
            val preferences = prefsFileExists(PREFS_NAME)
            val databaseExport = appFlutterFile(EXPORT_FILE).exists()
            val isarDatabase = appFlutterFile("default.isar").exists()
            val result = Arguments.createMap().apply {
                putBoolean("secureStore", secureStore)
                putBoolean("preferences", preferences)
                putBoolean("databaseExport", databaseExport)
                putBoolean("isarDatabase", isarDatabase)
                putBoolean("legacyCipherMarkers", secureStore && hasLegacyCipherMarkers())
                // An Android uninstall removes the whole sandbox, so any Flutter file proves
                // the Flutter app ran on this install.
                putBoolean("flutterRanOnThisInstall", secureStore || preferences || databaseExport || isarDatabase)
                putBoolean("androidMasterKeyPresent", runCatching { masterKeyPresent() }.getOrDefault(false))
            }
            promise.resolve(result)
        } catch (error: Throwable) {
            promise.reject(E_DETECT, error.toString(), error)
        }
    }

    // Entries the pre-EncryptedSharedPreferences cipher wrote keep readable key names;
    // EncryptedSharedPreferences encrypts key names, so this never matches an encrypted entry.
    private fun hasLegacyCipherMarkers(): Boolean {
        val plain: SharedPreferences =
            reactContext.getSharedPreferences(SECURE_PREFS_NAME, Context.MODE_PRIVATE)
        return plain.all.keys.any {
            it.startsWith(LEGACY_ALGORITHM_PREFIX) || it.startsWith(KEY_PREFIX)
        }
    }

    private fun masterKeyPresent(): Boolean =
        KeyStore.getInstance(KEYSTORE).apply { load(null) }
            .containsAlias(MasterKey.DEFAULT_MASTER_KEY_ALIAS)

    @ReactMethod
    fun readSecureEntries(promise: Promise) {
        try {
            val entries = Arguments.createMap()
            // Opening the store would create the master key and the file; an absent store means
            // there is nothing to read, and the sandbox must stay as it was.
            if (!prefsFileExists(SECURE_PREFS_NAME)) {
                promise.resolve(entries)
                return
            }
            for ((storedKey, value) in openSecurePrefs().all) {
                if (value is String && storedKey.startsWith(KEY_PREFIX)) {
                    entries.putString(storedKey.removePrefix(KEY_PREFIX), value)
                }
            }
            promise.resolve(entries)
        } catch (error: Throwable) {
            promise.reject(E_READ, error.toString(), error)
        }
    }

    @ReactMethod
    fun readPreferences(promise: Promise) {
        try {
            val preferences = Arguments.createMap()
            if (!prefsFileExists(PREFS_NAME)) {
                promise.resolve(preferences)
                return
            }
            // Nothing is written here, except that loading may restore Android's own backup of
            // an interrupted write, exactly as Flutter's own next start would have.
            val stored = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).all
            for ((storedKey, value) in stored) {
                if (value == null || !storedKey.startsWith(PREF_KEY_PREFIX)) continue
                preferences.putMap(storedKey.removePrefix(PREF_KEY_PREFIX), typedPreference(value))
            }
            promise.resolve(preferences)
        } catch (error: Throwable) {
            promise.reject(E_PREFS_READ, error.toString(), error)
        }
    }

    @ReactMethod
    fun readPlatformLocale(promise: Promise) {
        promise.resolve(Locale.getDefault().toLanguageTag())
    }

    @ReactMethod
    fun readDatabaseExport(promise: Promise) {
        try {
            val file = appFlutterFile(EXPORT_FILE)
            if (!file.isFile) {
                promise.resolve(null)
                return
            }
            val size = file.length()
            if (size > MAX_EXPORT_BYTES) {
                promise.reject(E_EXPORT_TOO_LARGE, "Export is $size bytes, over the $MAX_EXPORT_BYTES cap")
                return
            }
            promise.resolve(file.readText(Charsets.UTF_8))
        } catch (error: Throwable) {
            promise.reject(E_EXPORT_READ, error.toString(), error)
        }
    }

    private fun typedPreference(value: Any): WritableMap {
        val entry = Arguments.createMap()
        when (value) {
            is Boolean -> {
                entry.putString("type", "bool")
                entry.putBoolean("value", value)
            }
            is Long, is Int -> {
                entry.putString("type", "int")
                entry.putDouble("value", (value as Number).toDouble())
            }
            is Float -> {
                entry.putString("type", "double")
                entry.putDouble("value", value.toDouble())
            }
            // A legacy string set. The plugin's own getAll() would also rewrite it as a list in
            // place, which is a write to Flutter's file; this reader never does.
            is Set<*> -> putTypedList(entry, value.toList().asStringListOrNull())
            is String -> putTypedString(entry, value)
            else -> entry.putString("type", "unreadable")
        }
        return entry
    }

    private fun putTypedString(entry: WritableMap, value: String) {
        when {
            value.startsWith(LIST_PREFIX) ->
                putTypedList(entry, decodeStringList(value.removePrefix(LIST_PREFIX)))
            value.startsWith(DOUBLE_PREFIX) -> {
                val number = value.removePrefix(DOUBLE_PREFIX).toDoubleOrNull()
                if (number == null) {
                    entry.putString("type", "unreadable")
                } else {
                    entry.putString("type", "double")
                    entry.putDouble("value", number)
                }
            }
            // Stored in radix 36; no AQUA preference is a BigInteger.
            value.startsWith(BIG_INTEGER_PREFIX) -> entry.putString("type", "unreadable")
            else -> {
                entry.putString("type", "string")
                entry.putString("value", value)
            }
        }
    }

    private fun putTypedList(entry: WritableMap, items: List<String>?) {
        if (items == null) {
            entry.putString("type", "unreadable")
            return
        }
        val array = Arguments.createArray()
        items.forEach { array.pushString(it) }
        entry.putString("type", "stringList")
        entry.putArray("value", array)
    }

    private fun decodeStringList(payload: String): List<String>? {
        if (payload.startsWith(JSON_LIST_MARKER)) return jsonList(payload.removePrefix(JSON_LIST_MARKER))
        return javaList(payload) ?: jsonList(payload)
    }

    // Verifies every element before any of it leaves the runCatching below, so a payload that
    // deserializes into something unexpected becomes null - and later "unreadable" - instead of
    // being touched (and possibly throwing) outside the catch.
    private fun List<*>.asStringListOrNull(): List<String>? {
        val strings = ArrayList<String>(size)
        for (item in this) {
            if (item !is String) return null
            strings.add(item)
        }
        return strings
    }

    private fun javaList(payload: String): List<String>? = runCatching {
        val decoded = StringListInputStream(ByteArrayInputStream(Base64.decode(payload, Base64.DEFAULT))).use {
            it.readObject() as? ArrayList<*>
        }
        decoded?.asStringListOrNull()
    }.getOrNull()

    private fun jsonList(payload: String): List<String>? = runCatching {
        val array = JSONArray(payload)
        List(array.length()) { index -> array.get(index) }.asStringListOrNull()
    }.getOrNull()

    // Refuses every class but the ArrayList the plugin serializes, and every dynamic proxy, so a
    // crafted payload cannot make deserialization instantiate anything else.
    private class StringListInputStream(input: InputStream) : ObjectInputStream(input) {
        override fun resolveClass(desc: ObjectStreamClass): Class<*> {
            if (desc.name != ArrayList::class.java.name) {
                throw InvalidClassException(desc.name, "not a string list")
            }
            return super.resolveClass(desc)
        }

        override fun resolveProxyClass(interfaces: Array<out String>?): Class<*> {
            throw InvalidClassException("java.lang.reflect.Proxy", "not a string list")
        }
    }

    @ReactMethod
    fun seedSecureEntriesForTesting(entries: ReadableMap, promise: Promise) {
        if (!BuildConfig.DEBUG) {
            promise.reject(E_SEED, "seedSecureEntriesForTesting is available in debug builds only")
            return
        }
        if (prefsFileExists(SECURE_PREFS_NAME)) {
            promise.reject(E_SEED, "A Flutter secure store already exists; clear app data first")
            return
        }
        try {
            val editor = openSecurePrefs().edit()
            val keys = entries.keySetIterator()
            while (keys.hasNextKey()) {
                val key = keys.nextKey()
                val value = entries.getString(key) ?: continue
                editor.putString(KEY_PREFIX + key, value)
            }
            check(editor.commit()) { "commit failed" }
            promise.resolve(true)
        } catch (error: Throwable) {
            promise.reject(E_SEED, error.toString(), error)
        }
    }

    @ReactMethod
    fun seedPreferencesForTesting(prefs: ReadableMap, promise: Promise) {
        if (!BuildConfig.DEBUG) {
            promise.reject(E_SEED, "seedPreferencesForTesting is available in debug builds only")
            return
        }
        if (prefsFileExists(PREFS_NAME)) {
            promise.reject(E_SEED, "A Flutter preferences file already exists; clear app data first")
            return
        }
        try {
            val editor = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
            val keys = prefs.keySetIterator()
            while (keys.hasNextKey()) {
                val key = keys.nextKey()
                val entry = prefs.getMap(key) ?: throw IllegalArgumentException("$key is not a typed value")
                val name = PREF_KEY_PREFIX + key
                when (entry.getString("type")) {
                    "bool" -> editor.putBoolean(name, entry.getBoolean("value"))
                    "int" -> editor.putLong(name, entry.getDouble("value").toLong())
                    "double" -> editor.putString(name, DOUBLE_PREFIX + entry.getDouble("value").toString())
                    "string" -> editor.putString(name, entry.getString("value"))
                    "stringList" -> editor.putString(name, LIST_PREFIX + encodeStringList(entry.getArray("value")))
                    else -> throw IllegalArgumentException("$key has an unsupported type")
                }
            }
            check(editor.commit()) { "commit failed" }
            promise.resolve(true)
        } catch (error: Throwable) {
            promise.reject(E_SEED, error.toString(), error)
        }
    }

    @ReactMethod
    fun seedDatabaseExportForTesting(json: String, promise: Promise) {
        if (!BuildConfig.DEBUG) {
            promise.reject(E_SEED, "seedDatabaseExportForTesting is available in debug builds only")
            return
        }
        val file = appFlutterFile(EXPORT_FILE)
        val temp = appFlutterFile("$EXPORT_FILE.tmp")
        // Flutter writes its export to a ".tmp" and renames it, so a leftover ".tmp" is Flutter's
        // too and must not be overwritten.
        if (file.exists() || temp.exists()) {
            promise.reject(E_SEED, "A Flutter database export or its .tmp already exists; clear app data first")
            return
        }
        try {
            val directory = file.parentFile ?: throw IllegalStateException("no app_flutter directory")
            check(directory.isDirectory || directory.mkdirs()) { "cannot create ${directory.name}" }
            temp.writeText(json, Charsets.UTF_8)
            check(temp.renameTo(file)) { "rename failed" }
            promise.resolve(true)
        } catch (error: Throwable) {
            temp.delete()
            promise.reject(E_SEED, error.toString(), error)
        }
    }

    // The plugin's own encoding, so a seeded list goes through the same decoder as a real one.
    private fun encodeStringList(array: ReadableArray?): String {
        val list = ArrayList<String>()
        if (array != null) {
            for (index in 0 until array.size()) list.add(array.getString(index) ?: "")
        }
        val bytes = ByteArrayOutputStream()
        ObjectOutputStream(bytes).use { it.writeObject(list) }
        return Base64.encodeToString(bytes.toByteArray(), Base64.DEFAULT)
    }

    // Same file, master-key spec and schemes as flutter_secure_storage 9.2.2 with
    // encryptedSharedPreferences: true. Opening the store creates the master key when it is
    // absent, which is why detect() never calls this and readSecureEntries() checks the file
    // first.
    @Suppress("DEPRECATION")
    private fun openSecurePrefs(): SharedPreferences =
        EncryptedSharedPreferences.create(
            reactContext,
            SECURE_PREFS_NAME,
            MasterKey.Builder(reactContext).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
}
