import Foundation
import React
import WidgetKit

@objc(AquaWidgetBridge)
class AquaWidgetBridgeModule: NSObject {
  private static let reloadPendingKey = "widgets.reloadPending"

  @objc
  func writeConfig(_ kind: String,
                   json: String,
                   resolver resolve: @escaping RCTPromiseResolveBlock,
                   rejecter reject: @escaping RCTPromiseRejectBlock) {
    guard !kind.isEmpty else {
      rejectEmptyKind(reject)
      return
    }
    guard let defaults = WidgetAppGroup.defaults else {
      reject("E_WIDGET_APP_GROUP", "The App Group is not available in this build", nil)
      return
    }
    let key = WidgetAppGroup.configKey(forKind: kind)
    guard defaults.string(forKey: key) != json
            || defaults.bool(forKey: Self.reloadPendingKey) else {
      resolve(false)
      return
    }
    // Persisted, so a skipped reload is retried at the next sync, even after a restart.
    defaults.set(json, forKey: key)
    defaults.set(true, forKey: Self.reloadPendingKey)
    resolve(true)
  }

  @objc
  func reloadAllTimelines(_ resolve: @escaping RCTPromiseResolveBlock,
                          rejecter reject: @escaping RCTPromiseRejectBlock) {
    // WidgetKit reports no failure.
    WidgetCenter.shared.reloadAllTimelines()
    WidgetAppGroup.defaults?.removeObject(forKey: Self.reloadPendingKey)
    resolve(nil)
  }

  private func rejectEmptyKind(_ reject: RCTPromiseRejectBlock) {
    reject("E_WIDGET_KIND", "A widget kind is required", nil)
  }
}
