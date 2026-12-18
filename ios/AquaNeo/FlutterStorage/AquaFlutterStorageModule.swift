import Foundation
import React
import Security

/// Read-only view of what flutter_secure_storage 9.2.2 left in this app's keychain, of the
/// `flutter.` keys shared_preferences_foundation 2.5.2 left in UserDefaults, and of the files
/// Isar left in Documents. Values go to JS on request only.
@objc(AquaFlutterStorage)
class AquaFlutterStorageModule: NSObject {

  private static let service = "flutter_secure_storage_service"
  private static let firstRunKey = "flutter.isFirstRun"
  private static let prefsPrefix = "flutter."
  private static let errRead = "E_FLUTTER_SECURE_READ"
  private static let errSeed = "E_FLUTTER_SEED"
  private static let errDetect = "E_FLUTTER_DETECT"
  private static let exportFile = "aqua_db_export.json"
  private static let maxExportBytes = 16 * 1024 * 1024
  private static let errExportRead = "E_FLUTTER_EXPORT_READ"
  private static let errExportTooLarge = "E_FLUTTER_EXPORT_TOO_LARGE"

  private func documentsFile(_ name: String) -> URL? {
    return FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first?
      .appendingPathComponent(name)
  }

  private func documentsFileExists(_ name: String) -> Bool {
    guard let url = documentsFile(name) else { return false }
    return FileManager.default.fileExists(atPath: url.path)
  }

  private func baseQuery() -> [CFString: Any] {
    return [
      kSecClass: kSecClassGenericPassword,
      kSecAttrService: Self.service,
      kSecAttrSynchronizable: kSecAttrSynchronizableAny,
    ]
  }

  private func secureStoreStatus() -> OSStatus {
    var query = baseQuery()
    query[kSecMatchLimit] = kSecMatchLimitOne
    query[kSecReturnAttributes] = true
    var result: CFTypeRef?
    return SecItemCopyMatching(query as CFDictionary, &result)
  }

  private static func hasFlutterPreferences() -> Bool {
    return UserDefaults.standard.dictionaryRepresentation().keys.contains { $0.hasPrefix(prefsPrefix) }
  }

  @objc
  func detect(_ resolve: @escaping RCTPromiseResolveBlock,
              rejecter reject: @escaping RCTPromiseRejectBlock) {
    let storeStatus = secureStoreStatus()
    guard storeStatus == errSecSuccess || storeStatus == errSecItemNotFound else {
      reject(Self.errDetect, "SecItemCopyMatching failed with status \(storeStatus)", nil)
      return
    }
    let defaults = UserDefaults.standard
    // Keychain items outlive an uninstall, UserDefaults do not: without this flag the items
    // belong to a Flutter app that was deleted earlier, and Flutter itself would have wiped them.
    let ranOnThisInstall = (defaults.object(forKey: Self.firstRunKey) as? Bool) == false
    resolve([
      "secureStore": storeStatus == errSecSuccess,
      "preferences": Self.hasFlutterPreferences(),
      "databaseExport": documentsFileExists(Self.exportFile),
      "isarDatabase": documentsFileExists("default.isar"),
      "legacyCipherMarkers": false,
      "flutterRanOnThisInstall": ranOnThisInstall,
    ])
  }

  @objc
  func readSecureEntries(_ resolve: @escaping RCTPromiseResolveBlock,
                         rejecter reject: @escaping RCTPromiseRejectBlock) {
    var query = baseQuery()
    query[kSecMatchLimit] = kSecMatchLimitAll
    query[kSecReturnAttributes] = true
    query[kSecReturnData] = true
    var result: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &result)
    if status == errSecItemNotFound {
      resolve([String: String]())
      return
    }
    guard status == errSecSuccess, let items = result as? [[CFString: Any]] else {
      reject(Self.errRead, "SecItemCopyMatching failed with status \(status)", nil)
      return
    }
    var entries: [String: String] = [:]
    for item in items {
      guard let account = item[kSecAttrAccount] as? String,
            let data = item[kSecValueData] as? Data,
            let value = String(data: data, encoding: .utf8)
      else { continue }
      entries[account] = value
    }
    resolve(entries)
  }

  @objc
  func readPreferences(_ resolve: @escaping RCTPromiseResolveBlock,
                       rejecter reject: @escaping RCTPromiseRejectBlock) {
    var preferences: [String: [String: Any]] = [:]
    for (key, value) in UserDefaults.standard.dictionaryRepresentation() where key.hasPrefix(Self.prefsPrefix) {
      preferences[String(key.dropFirst(Self.prefsPrefix.count))] = Self.typedPreference(value)
    }
    resolve(preferences)
  }

  @objc
  func readPlatformLocale(_ resolve: @escaping RCTPromiseResolveBlock,
                          rejecter reject: @escaping RCTPromiseRejectBlock) {
    // The phone's language list, not Locale.current: that one reports the development language
    // when the bundle declares no localization for the user's.
    resolve(Locale.preferredLanguages.first ?? Locale.current.identifier)
  }

  @objc
  func readDatabaseExport(_ resolve: @escaping RCTPromiseResolveBlock,
                          rejecter reject: @escaping RCTPromiseRejectBlock) {
    var isDirectory: ObjCBool = false
    guard let url = documentsFile(Self.exportFile),
          FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory),
          !isDirectory.boolValue
    else {
      resolve(NSNull())
      return
    }
    do {
      let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
      let size = (attributes[.size] as? NSNumber)?.intValue ?? 0
      if size > Self.maxExportBytes {
        reject(Self.errExportTooLarge, "Export is \(size) bytes, over the \(Self.maxExportBytes) cap", nil)
        return
      }
      resolve(try String(contentsOf: url, encoding: .utf8))
    } catch {
      reject(Self.errExportRead, error.localizedDescription, error)
    }
  }

  // Bools, integers and doubles all arrive as NSNumber; CFBoolean and the float flag tell them apart.
  private static func typedPreference(_ value: Any) -> [String: Any] {
    if let number = value as? NSNumber {
      if CFGetTypeID(number) == CFBooleanGetTypeID() {
        return ["type": "bool", "value": number.boolValue]
      }
      if CFNumberIsFloatType(number as CFNumber) {
        return ["type": "double", "value": number.doubleValue]
      }
      return ["type": "int", "value": number.int64Value]
    }
    if let string = value as? String {
      return ["type": "string", "value": string]
    }
    if let strings = value as? [String] {
      return ["type": "stringList", "value": strings]
    }
    return ["type": "unreadable"]
  }

  @objc
  func seedSecureEntriesForTesting(_ entries: NSDictionary,
                                   resolver resolve: @escaping RCTPromiseResolveBlock,
                                   rejecter reject: @escaping RCTPromiseRejectBlock) {
    #if DEBUG
    // Seeded items count as this install's only when Flutter's own flag says it ran here (see
    // detect). Set before the existence check, so a device seeded without it can be fixed in place.
    let defaults = UserDefaults.standard
    if defaults.object(forKey: Self.firstRunKey) == nil {
      defaults.set(false, forKey: Self.firstRunKey)
    }
    let storeStatus = secureStoreStatus()
    if storeStatus == errSecSuccess {
      reject(Self.errSeed, "Flutter keychain items already exist, nothing was seeded. flutter.isFirstRun is set now, so a re-run migrates the items already there; to seed other entries, erase the device keychain (deleting the app keeps them)", nil)
      return
    }
    if storeStatus != errSecItemNotFound {
      reject(Self.errSeed, "SecItemCopyMatching failed with status \(storeStatus)", nil)
      return
    }
    for case let (key as String, value as String) in entries {
      var attributes = baseQuery()
      attributes[kSecAttrSynchronizable] = false
      attributes[kSecAttrAccount] = key
      attributes[kSecAttrAccessible] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
      attributes[kSecValueData] = value.data(using: .utf8)
      let status = SecItemAdd(attributes as CFDictionary, nil)
      if status != errSecSuccess {
        reject(Self.errSeed, "SecItemAdd failed for \(key) with status \(status)", nil)
        return
      }
    }
    resolve(true)
    #else
    reject(Self.errSeed, "seedSecureEntriesForTesting is available in debug builds only", nil)
    #endif
  }

  @objc
  func seedPreferencesForTesting(_ prefs: NSDictionary,
                                 resolver resolve: @escaping RCTPromiseResolveBlock,
                                 rejecter reject: @escaping RCTPromiseRejectBlock) {
    #if DEBUG
    if Self.hasFlutterPreferences() {
      reject(Self.errSeed, "Flutter preferences already exist; delete the app first", nil)
      return
    }
    var values: [String: Any] = [:]
    for case let (key as String, entry as NSDictionary) in prefs {
      guard let value = Self.seedValue(entry) else {
        reject(Self.errSeed, "\(key) has an unsupported type", nil)
        return
      }
      values[Self.prefsPrefix + key] = value
    }
    for (name, value) in values {
      UserDefaults.standard.set(value, forKey: name)
    }
    resolve(true)
    #else
    reject(Self.errSeed, "seedPreferencesForTesting is available in debug builds only", nil)
    #endif
  }

  @objc
  func seedDatabaseExportForTesting(_ json: String,
                                    resolver resolve: @escaping RCTPromiseResolveBlock,
                                    rejecter reject: @escaping RCTPromiseRejectBlock) {
    #if DEBUG
    guard let url = documentsFile(Self.exportFile) else {
      reject(Self.errSeed, "No Documents directory", nil)
      return
    }
    // A leftover .tmp is Flutter's own; seed only an install that has neither file.
    if documentsFileExists(Self.exportFile) || documentsFileExists(Self.exportFile + ".tmp") {
      reject(Self.errSeed, "A Flutter database export or its .tmp already exists; delete the app first", nil)
      return
    }
    do {
      try json.write(to: url, atomically: true, encoding: .utf8)
      resolve(true)
    } catch {
      reject(Self.errSeed, error.localizedDescription, error)
    }
    #else
    reject(Self.errSeed, "seedDatabaseExportForTesting is available in debug builds only", nil)
    #endif
  }

  private static func seedValue(_ entry: NSDictionary) -> Any? {
    switch entry["type"] as? String {
    case "bool": return entry["value"] as? Bool
    case "int": return (entry["value"] as? NSNumber)?.int64Value
    case "double": return (entry["value"] as? NSNumber)?.doubleValue
    case "string": return entry["value"] as? String
    case "stringList": return entry["value"] as? [String]
    default: return nil
    }
  }
}
