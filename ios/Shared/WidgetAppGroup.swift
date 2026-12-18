import Foundation

/// UserDefaults shared by the app and its widgets. Both targets name the App Group in their
/// Info.plist (`AquaAppGroup`), filled in from the `AQUA_APP_GROUP` build setting.
enum WidgetAppGroup {
  static let defaults: UserDefaults? = {
    guard let group = Bundle.main.object(forInfoDictionaryKey: "AquaAppGroup") as? String,
          // Without the entitlement, UserDefaults(suiteName:) still succeeds but stays private
          // to the process, so the container is the reliable check.
          FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) != nil
    else { return nil }
    return UserDefaults(suiteName: group)
  }()

  static func configKey(forKind kind: String) -> String {
    "\(kind).config"
  }
}
