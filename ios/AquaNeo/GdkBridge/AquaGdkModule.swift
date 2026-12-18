//
//  AquaGdkModule.swift
//  AquaNeo
//
//  React Native module for GDK (Green Development Kit).
//  Mirrors the Android AquaGdkModule.kt — 35 methods with identical semantics.
//  Also bridges GDK session notifications to JS as the "GdkNotification" RCTEventEmitter event.
//

import Foundation
import React

// Module-level weak ref so the global C notification callback can reach us.
private weak var sharedGdkModule: AquaGdkModule?

// Global C-compatible notification callback.
// GDK calls this from its internal thread whenever an event fires on a session.
private let gdkNotificationCallback: @convention(c) (
  UnsafeMutableRawPointer?,   // context — the raw session pointer
  OpaquePointer?              // GA_json* details
) -> Void = { context, details in
  guard let module = sharedGdkModule,
        let details = details else { return }

  // Convert GA_json → String
  var strPtr: UnsafeMutablePointer<CChar>?
  let rc = GA_convert_json_to_string(details, &strPtr)
  guard rc == GA_OK, let strPtr = strPtr else { return }
  var jsonString = String(cString: strPtr)
  GA_destroy_string(strPtr)

  // Look up sessionId from the raw session pointer passed as context.
  var sessionId: String?
  if let context = context {
    let sessionPtr = OpaquePointer(context)
    module.syncQueue.sync {
      sessionId = module.sessionToId[sessionPtr]
    }
  }

  // Inject sessionId into the JSON (matches Android behavior).
  if let sid = sessionId {
    // Fast string-level injection — avoids a full JSON round-trip.
    if jsonString.hasPrefix("{") {
      jsonString = "{\"sessionId\":\"\(sid)\",\(jsonString.dropFirst())"
    }
  }

  let payload = jsonString
  DispatchQueue.main.async {
    module.sendEvent(withName: "GdkNotification", body: payload)
  }
}

// MARK: - GdkError

private enum GdkError: Int32 {
  case ok            =  0
  case error         = -1
  case reconnect     = -2
  case sessionLost   = -3
  case timeout       = -4
  case notAuthorized = -5

  var description: String {
    switch self {
    case .ok:            return "OK"
    case .error:         return "GDK error"
    case .reconnect:     return "GDK reconnect required"
    case .sessionLost:   return "GDK session lost"
    case .timeout:       return "GDK timeout"
    case .notAuthorized: return "GDK not authorized"
    }
  }
}

// MARK: - AquaGdkModule

@objc(AquaGdk)
class AquaGdkModule: RCTEventEmitter {

  // Storage: UUID → native pointer
  private var sessions: [String: OpaquePointer] = [:]

  // Reverse lookup: native session pointer → UUID (for notifications)
  // Using ObjectIdentifier-style key: OpaquePointer is Hashable.
  fileprivate var sessionToId: [OpaquePointer: String] = [:]

  // Auth handler storage: UUID → native pointer
  private var authHandlers: [String: OpaquePointer] = [:]

  // Serial queue for thread-safe dictionary access
  fileprivate let syncQueue = DispatchQueue(label: "com.aquaneo.gdk.sync")

  // Track whether JS is listening for events
  private var hasListeners = false

  // MARK: - RCTEventEmitter overrides

  override init() {
    super.init()
    sharedGdkModule = self
  }

  @objc override static func requiresMainQueueSetup() -> Bool {
    return false
  }

  override func supportedEvents() -> [String] {
    return ["GdkNotification"]
  }

  override func startObserving() {
    hasListeners = true
  }

  override func stopObserving() {
    hasListeners = false
  }

  @objc
  override func addListener(_ eventName: String) {
    super.addListener(eventName)
  }

  @objc
  override func removeListeners(_ count: Double) {
    super.removeListeners(count)
  }

  // MARK: - JSON Helpers

  /// Convert a Swift String (JSON) to a GA_json* pointer.
  /// Caller is responsible for freeing via GA_destroy_json when appropriate.
  private func stringToGAJson(_ jsonString: String) throws -> OpaquePointer {
    var jsonPtr: OpaquePointer?
    let rc = GA_convert_string_to_json(jsonString, &jsonPtr)
    guard rc == GA_OK, let ptr = jsonPtr else {
      throw NSError(domain: "AquaGdk", code: Int(rc),
                    userInfo: [NSLocalizedDescriptionKey: "Failed to convert string to GA_json (rc=\(rc))"])
    }
    return ptr
  }

  /// Convert a GA_json* pointer to a Swift String (JSON).
  /// Does NOT free the input pointer.
  private func gaJsonToString(_ jsonPtr: OpaquePointer) throws -> String {
    var strPtr: UnsafeMutablePointer<CChar>?
    let rc = GA_convert_json_to_string(jsonPtr, &strPtr)
    guard rc == GA_OK, let ptr = strPtr else {
      throw NSError(domain: "AquaGdk", code: Int(rc),
                    userInfo: [NSLocalizedDescriptionKey: "Failed to convert GA_json to string (rc=\(rc))"])
    }
    let result = String(cString: ptr)
    GA_destroy_string(ptr)
    return result
  }

  /// Look up a stored session pointer by UUID.
  private func getSession(_ sessionId: String) throws -> OpaquePointer {
    var session: OpaquePointer?
    syncQueue.sync { session = sessions[sessionId] }
    guard let s = session else {
      throw NSError(domain: "AquaGdk", code: -1,
                    userInfo: [NSLocalizedDescriptionKey: "Session not found: \(sessionId)"])
    }
    return s
  }

  /// Look up a stored auth handler pointer by UUID.
  private func getAuthHandler(_ authHandlerId: String) throws -> OpaquePointer {
    var handler: OpaquePointer?
    syncQueue.sync { handler = authHandlers[authHandlerId] }
    guard let h = handler else {
      throw NSError(domain: "AquaGdk", code: -1,
                    userInfo: [NSLocalizedDescriptionKey: "Auth handler not found: \(authHandlerId)"])
    }
    return h
  }

  /// Check a GDK return code, throwing on error.
  private func checkRC(_ rc: Int32, _ operation: String) throws {
    guard rc == GA_OK else {
      let gdkErr = GdkError(rawValue: rc) ?? .error
      throw NSError(domain: "AquaGdk", code: Int(rc),
                    userInfo: [NSLocalizedDescriptionKey: "\(operation): \(gdkErr.description) (rc=\(rc))"])
    }
  }

  // MARK: - Direct methods

  @objc
  func getAppFilesDirectory(_ resolve: @escaping RCTPromiseResolveBlock,
                            rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      guard let filesDir = NSSearchPathForDirectoriesInDomains(.documentDirectory, .userDomainMask, true).first else {
        throw NSError(domain: "AquaGdk", code: -1,
                      userInfo: [NSLocalizedDescriptionKey: "Failed to get documents directory"])
      }
      resolve(filesDir)
    } catch {
      reject("DIRECTORY_ERROR", "Failed to get files directory: \(error.localizedDescription)", error)
    }
  }

  @objc
  func initGdk(_ config: String,
               resolver resolve: @escaping RCTPromiseResolveBlock,
               rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let configJson = try stringToGAJson(config)
      let rc = GA_init(configJson)
      // GA_init takes const GA_json*, so we must free it ourselves
      GA_destroy_json(configJson)
      try checkRC(rc, "GA_init")
      resolve(true)
    } catch {
      reject("GDK_INIT_ERROR", "Failed to initialize GDK: \(error.localizedDescription)", error)
    }
  }

  @objc
  func createSession(_ resolve: @escaping RCTPromiseResolveBlock,
                     rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      var sessionPtr: OpaquePointer?
      let rc = GA_create_session(&sessionPtr)
      try checkRC(rc, "GA_create_session")
      guard let session = sessionPtr else {
        throw NSError(domain: "AquaGdk", code: -1,
                      userInfo: [NSLocalizedDescriptionKey: "GA_create_session returned nil"])
      }

      // Set notification handler for this session
      let rawPtr = UnsafeMutableRawPointer(session)
      let nrc = GA_set_notification_handler(session, gdkNotificationCallback, rawPtr)
      try checkRC(nrc, "GA_set_notification_handler")

      let sessionId = UUID().uuidString
      syncQueue.sync {
        sessions[sessionId] = session
        sessionToId[session] = sessionId
      }

      resolve(sessionId)
    } catch {
      reject("GDK_SESSION_ERROR", "Failed to create session: \(error.localizedDescription)", error)
    }
  }

  @objc
  func connect(_ sessionId: String,
               params: String,
               resolver resolve: @escaping RCTPromiseResolveBlock,
               rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let session = try getSession(sessionId)
      let paramsJson = try stringToGAJson(params)
      // GA_connect takes const GA_json*, we free it
      let rc = GA_connect(session, paramsJson)
      GA_destroy_json(paramsJson)
      try checkRC(rc, "GA_connect")
      resolve(true)
    } catch {
      reject("GDK_CONNECT_ERROR", "Failed to connect: \(error.localizedDescription)", error)
    }
  }

  @objc
  func destroySession(_ sessionId: String,
                      resolver resolve: @escaping RCTPromiseResolveBlock,
                      rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let session = try getSession(sessionId)
      let rc = GA_destroy_session(session)
      try checkRC(rc, "GA_destroy_session")

      syncQueue.sync {
        sessions.removeValue(forKey: sessionId)
        sessionToId.removeValue(forKey: session)
      }

      resolve(true)
    } catch {
      reject("GDK_DESTROY_ERROR", "Failed to destroy session: \(error.localizedDescription)", error)
    }
  }

  /// Remove and delete the locally persisted cache for a singlesig session.
  /// Must be called BEFORE destroySession() — per GDK docs, the actual removal
  /// only takes effect after GA_destroy_session runs.
  @objc
  func removeAccount(_ sessionId: String,
                     resolver resolve: @escaping RCTPromiseResolveBlock,
                     rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let session = try getSession(sessionId)
      var authHandler: OpaquePointer?
      let rc = GA_remove_account(session, &authHandler)
      try checkRC(rc, "GA_remove_account")
      guard let handler = authHandler else {
        throw NSError(domain: "AquaGdk", code: -1,
                      userInfo: [NSLocalizedDescriptionKey: "GA_remove_account returned nil auth handler"])
      }

      let authHandlerId = UUID().uuidString
      syncQueue.sync { authHandlers[authHandlerId] = handler }
      resolve(authHandlerId)
    } catch {
      reject("GDK_REMOVE_ACCOUNT_ERROR", "Failed to remove account: \(error.localizedDescription)", error)
    }
  }

  @objc
  func reconnectHint(_ sessionId: String,
                     hint: String,
                     resolver resolve: @escaping RCTPromiseResolveBlock,
                     rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let session = try getSession(sessionId)
      let hintJson = try stringToGAJson("{\"hint\":\"\(hint)\"}")
      let rc = GA_reconnect_hint(session, hintJson)
      GA_destroy_json(hintJson)
      try checkRC(rc, "GA_reconnect_hint")
      resolve(true)
    } catch {
      reject("GDK_RECONNECT_HINT_ERROR", "Failed to send reconnect hint: \(error.localizedDescription)", error)
    }
  }

  @objc
  func getNetworks(_ resolve: @escaping RCTPromiseResolveBlock,
                   rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      var networksPtr: OpaquePointer?
      let rc = GA_get_networks(&networksPtr)
      try checkRC(rc, "GA_get_networks")
      guard let ptr = networksPtr else {
        throw NSError(domain: "AquaGdk", code: -1,
                      userInfo: [NSLocalizedDescriptionKey: "GA_get_networks returned nil"])
      }
      let json = try gaJsonToString(ptr)
      GA_destroy_json(ptr)
      resolve(json)
    } catch {
      reject("GDK_NETWORK_ERROR", "Failed to get networks: \(error.localizedDescription)", error)
    }
  }

  @objc
  func registerNetwork(_ name: String,
                       networkDetails: String,
                       resolver resolve: @escaping RCTPromiseResolveBlock,
                       rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let networkJson = try stringToGAJson(networkDetails)
      // GA_register_network takes const GA_json*, we free it
      let rc = GA_register_network(name, networkJson)
      GA_destroy_json(networkJson)
      try checkRC(rc, "GA_register_network")
      resolve(true)
    } catch {
      reject("GDK_NETWORK_ERROR", "Failed to register network: \(error.localizedDescription)", error)
    }
  }

  @objc
  func generateMnemonic12(_ resolve: @escaping RCTPromiseResolveBlock,
                          rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      var mnemonicPtr: UnsafeMutablePointer<CChar>?
      let rc = GA_generate_mnemonic_12(&mnemonicPtr)
      try checkRC(rc, "GA_generate_mnemonic_12")
      guard let ptr = mnemonicPtr else {
        throw NSError(domain: "AquaGdk", code: -1,
                      userInfo: [NSLocalizedDescriptionKey: "GA_generate_mnemonic_12 returned nil"])
      }
      let mnemonic = String(cString: ptr)
      GA_destroy_string(ptr)
      resolve(mnemonic)
    } catch {
      reject("GDK_MNEMONIC_ERROR", "Failed to generate mnemonic: \(error.localizedDescription)", error)
    }
  }

  @objc
  func validateMnemonic(_ mnemonic: String,
                        resolver resolve: @escaping RCTPromiseResolveBlock,
                        rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      var valid: UInt32 = 0
      let rc = GA_validate_mnemonic(mnemonic, &valid)
      try checkRC(rc, "GA_validate_mnemonic")
      resolve(valid == GA_TRUE)
    } catch {
      reject("GDK_VALIDATE_ERROR", "Failed to validate mnemonic: \(error.localizedDescription)", error)
    }
  }

  // MARK: - Auth handler methods

  @objc
  func loginUser(_ sessionId: String,
                 hwDevice: String,
                 credentials: String,
                 resolver resolve: @escaping RCTPromiseResolveBlock,
                 rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let session = try getSession(sessionId)
      let hwDeviceJson = try stringToGAJson(hwDevice)
      let credentialsJson = try stringToGAJson(credentials)

      var authHandler: OpaquePointer?
      // GA_login_user takes non-const GA_json* for both — GDK may consume them
      let rc = GA_login_user(session, hwDeviceJson, credentialsJson, &authHandler)
      // Don't destroy hwDeviceJson/credentialsJson — GDK owns them after call
      try checkRC(rc, "GA_login_user")

      guard let handler = authHandler else {
        throw NSError(domain: "AquaGdk", code: -1,
                      userInfo: [NSLocalizedDescriptionKey: "GA_login_user returned nil auth handler"])
      }

      let authHandlerId = UUID().uuidString
      syncQueue.sync { authHandlers[authHandlerId] = handler }
      resolve(authHandlerId)
    } catch {
      reject("GDK_LOGIN_ERROR", "Failed to login: \(error.localizedDescription)", error)
    }
  }

  @objc
  func authHandlerGetStatus(_ authHandlerId: String,
                            resolver resolve: @escaping RCTPromiseResolveBlock,
                            rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let handler = try getAuthHandler(authHandlerId)
      var outputJson: OpaquePointer?
      let rc = GA_auth_handler_get_status(handler, &outputJson)
      try checkRC(rc, "GA_auth_handler_get_status")

      guard let output = outputJson else {
        throw NSError(domain: "AquaGdk", code: -1,
                      userInfo: [NSLocalizedDescriptionKey: "GA_auth_handler_get_status returned nil"])
      }

      let result = try gaJsonToString(output)
      GA_destroy_json(output)
      resolve(result)
    } catch {
      reject("GDK_AUTH_STATUS_ERROR", "Failed to get auth status: \(error.localizedDescription)", error)
    }
  }

  @objc
  func authHandlerCall(_ authHandlerId: String,
                       resolver resolve: @escaping RCTPromiseResolveBlock,
                       rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let handler = try getAuthHandler(authHandlerId)
      let rc = GA_auth_handler_call(handler)
      try checkRC(rc, "GA_auth_handler_call")
      resolve(true)
    } catch {
      reject("GDK_AUTH_CALL_ERROR", "Failed to call auth handler: \(error.localizedDescription)", error)
    }
  }

  @objc
  func destroyAuthHandler(_ authHandlerId: String,
                          resolver resolve: @escaping RCTPromiseResolveBlock,
                          rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let handler = try getAuthHandler(authHandlerId)
      let rc = GA_destroy_auth_handler(handler)
      try checkRC(rc, "GA_destroy_auth_handler")

      syncQueue.sync { authHandlers.removeValue(forKey: authHandlerId) }
      resolve(true)
    } catch {
      reject("GDK_AUTH_DESTROY_ERROR", "Failed to destroy auth handler: \(error.localizedDescription)", error)
    }
  }

  /// Helper: session + JSON string → create auth handler → return UUID
  private func sessionAuthHandlerMethod(
    sessionId: String,
    details: String,
    operation: String,
    errorCode: String,
    gaCall: (OpaquePointer, OpaquePointer, UnsafeMutablePointer<OpaquePointer?>) -> Int32,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    do {
      let session = try getSession(sessionId)
      let detailsJson = try stringToGAJson(details)

      var authHandler: OpaquePointer?
      // Non-const GA_json* params: GDK may consume them — don't free
      let rc = gaCall(session, detailsJson, &authHandler)
      try checkRC(rc, operation)

      guard let handler = authHandler else {
        throw NSError(domain: "AquaGdk", code: -1,
                      userInfo: [NSLocalizedDescriptionKey: "\(operation) returned nil auth handler"])
      }

      let authHandlerId = UUID().uuidString
      syncQueue.sync { authHandlers[authHandlerId] = handler }
      resolve(authHandlerId)
    } catch {
      reject(errorCode, "Failed \(operation): \(error.localizedDescription)", error)
    }
  }

  @objc
  func getBalance(_ sessionId: String,
                  details: String,
                  resolver resolve: @escaping RCTPromiseResolveBlock,
                  rejecter reject: @escaping RCTPromiseRejectBlock) {
    sessionAuthHandlerMethod(
      sessionId: sessionId, details: details,
      operation: "GA_get_balance", errorCode: "GDK_BALANCE_ERROR",
      gaCall: { GA_get_balance($0, $1, $2) },
      resolve: resolve, reject: reject
    )
  }

  @objc
  func getSubaccounts(_ sessionId: String,
                      details: String,
                      resolver resolve: @escaping RCTPromiseResolveBlock,
                      rejecter reject: @escaping RCTPromiseRejectBlock) {
    sessionAuthHandlerMethod(
      sessionId: sessionId, details: details,
      operation: "GA_get_subaccounts", errorCode: "GDK_SUBACCOUNTS_ERROR",
      gaCall: { GA_get_subaccounts($0, $1, $2) },
      resolve: resolve, reject: reject
    )
  }

  @objc
  func getCredentials(_ sessionId: String,
                      details: String,
                      resolver resolve: @escaping RCTPromiseResolveBlock,
                      rejecter reject: @escaping RCTPromiseRejectBlock) {
    sessionAuthHandlerMethod(
      sessionId: sessionId, details: details,
      operation: "GA_get_credentials", errorCode: "GDK_CREDENTIALS_ERROR",
      gaCall: { GA_get_credentials($0, $1, $2) },
      resolve: resolve, reject: reject
    )
  }

  @objc
  func createSubaccount(_ sessionId: String,
                        details: String,
                        resolver resolve: @escaping RCTPromiseResolveBlock,
                        rejecter reject: @escaping RCTPromiseRejectBlock) {
    sessionAuthHandlerMethod(
      sessionId: sessionId, details: details,
      operation: "GA_create_subaccount", errorCode: "GDK_CREATE_SUBACCOUNT_ERROR",
      gaCall: { GA_create_subaccount($0, $1, $2) },
      resolve: resolve, reject: reject
    )
  }

  @objc
  func getTransactions(_ sessionId: String,
                       details: String,
                       resolver resolve: @escaping RCTPromiseResolveBlock,
                       rejecter reject: @escaping RCTPromiseRejectBlock) {
    sessionAuthHandlerMethod(
      sessionId: sessionId, details: details,
      operation: "GA_get_transactions", errorCode: "GDK_TRANSACTIONS_ERROR",
      gaCall: { GA_get_transactions($0, $1, $2) },
      resolve: resolve, reject: reject
    )
  }

  @objc
  func getPreviousAddresses(_ sessionId: String,
                            details: String,
                            resolver resolve: @escaping RCTPromiseResolveBlock,
                            rejecter reject: @escaping RCTPromiseRejectBlock) {
    sessionAuthHandlerMethod(
      sessionId: sessionId, details: details,
      operation: "GA_get_previous_addresses", errorCode: "GDK_PREVIOUS_ADDRESSES_ERROR",
      gaCall: { GA_get_previous_addresses($0, $1, $2) },
      resolve: resolve, reject: reject
    )
  }

  @objc
  func changeSettings(_ sessionId: String,
                      settings: String,
                      resolver resolve: @escaping RCTPromiseResolveBlock,
                      rejecter reject: @escaping RCTPromiseRejectBlock) {
    sessionAuthHandlerMethod(
      sessionId: sessionId, details: settings,
      operation: "GA_change_settings", errorCode: "GDK_CHANGE_SETTINGS_ERROR",
      gaCall: { GA_change_settings($0, $1, $2) },
      resolve: resolve, reject: reject
    )
  }

  @objc
  func getUnspentOutputs(_ sessionId: String,
                         details: String,
                         resolver resolve: @escaping RCTPromiseResolveBlock,
                         rejecter reject: @escaping RCTPromiseRejectBlock) {
    sessionAuthHandlerMethod(
      sessionId: sessionId, details: details,
      operation: "GA_get_unspent_outputs", errorCode: "GDK_UTXOS_ERROR",
      gaCall: { GA_get_unspent_outputs($0, $1, $2) },
      resolve: resolve, reject: reject
    )
  }

  @objc
  func createTransaction(_ sessionId: String,
                         details: String,
                         resolver resolve: @escaping RCTPromiseResolveBlock,
                         rejecter reject: @escaping RCTPromiseRejectBlock) {
    sessionAuthHandlerMethod(
      sessionId: sessionId, details: details,
      operation: "GA_create_transaction", errorCode: "GDK_CREATE_TX_ERROR",
      gaCall: { GA_create_transaction($0, $1, $2) },
      resolve: resolve, reject: reject
    )
  }

  @objc
  func blindTransaction(_ sessionId: String,
                        transactionHex: String,
                        resolver resolve: @escaping RCTPromiseResolveBlock,
                        rejecter reject: @escaping RCTPromiseRejectBlock) {
    sessionAuthHandlerMethod(
      sessionId: sessionId, details: transactionHex,
      operation: "GA_blind_transaction", errorCode: "GDK_BLIND_TX_ERROR",
      gaCall: { GA_blind_transaction($0, $1, $2) },
      resolve: resolve, reject: reject
    )
  }

  @objc
  func signTransaction(_ sessionId: String,
                       transactionHex: String,
                       resolver resolve: @escaping RCTPromiseResolveBlock,
                       rejecter reject: @escaping RCTPromiseRejectBlock) {
    sessionAuthHandlerMethod(
      sessionId: sessionId, details: transactionHex,
      operation: "GA_sign_transaction", errorCode: "GDK_SIGN_TX_ERROR",
      gaCall: { GA_sign_transaction($0, $1, $2) },
      resolve: resolve, reject: reject
    )
  }

  @objc
  func sendTransaction(_ sessionId: String,
                       transactionHex: String,
                       resolver resolve: @escaping RCTPromiseResolveBlock,
                       rejecter reject: @escaping RCTPromiseRejectBlock) {
    sessionAuthHandlerMethod(
      sessionId: sessionId, details: transactionHex,
      operation: "GA_send_transaction", errorCode: "GDK_SEND_TX_ERROR",
      gaCall: { GA_send_transaction($0, $1, $2) },
      resolve: resolve, reject: reject
    )
  }

  @objc
  func signPsbt(_ sessionId: String,
                details: String,
                resolver resolve: @escaping RCTPromiseResolveBlock,
                rejecter reject: @escaping RCTPromiseRejectBlock) {
    sessionAuthHandlerMethod(
      sessionId: sessionId, details: details,
      operation: "GA_psbt_sign", errorCode: "GDK_SIGN_PSBT_ERROR",
      gaCall: { GA_psbt_sign($0, $1, $2) },
      resolve: resolve, reject: reject
    )
  }

  @objc
  func getPsbtDetails(_ sessionId: String,
                      details: String,
                      resolver resolve: @escaping RCTPromiseResolveBlock,
                      rejecter reject: @escaping RCTPromiseRejectBlock) {
    sessionAuthHandlerMethod(
      sessionId: sessionId, details: details,
      operation: "GA_psbt_get_details", errorCode: "GDK_GET_PSBT_DETAILS_ERROR",
      gaCall: { GA_psbt_get_details($0, $1, $2) },
      resolve: resolve, reject: reject
    )
  }

  @objc
  func getReceiveAddress(_ sessionId: String,
                         details: String,
                         resolver resolve: @escaping RCTPromiseResolveBlock,
                         rejecter reject: @escaping RCTPromiseRejectBlock) {
    sessionAuthHandlerMethod(
      sessionId: sessionId, details: details,
      operation: "GA_get_receive_address", errorCode: "GDK_RECEIVE_ADDRESS_ERROR",
      gaCall: { GA_get_receive_address($0, $1, $2) },
      resolve: resolve, reject: reject
    )
  }

  // MARK: - Sync JSON methods (return JSON directly, no auth handler)

  @objc
  func getAssets(_ sessionId: String,
                 params: String,
                 resolver resolve: @escaping RCTPromiseResolveBlock,
                 rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let session = try getSession(sessionId)
      let paramsJson = try stringToGAJson(params)

      var outputJson: OpaquePointer?
      // GA_get_assets takes const GA_json* params, non-const GA_json** output
      let rc = GA_get_assets(session, paramsJson, &outputJson)
      GA_destroy_json(paramsJson)
      try checkRC(rc, "GA_get_assets")

      guard let output = outputJson else {
        throw NSError(domain: "AquaGdk", code: -1,
                      userInfo: [NSLocalizedDescriptionKey: "GA_get_assets returned nil"])
      }

      let result = try gaJsonToString(output)
      GA_destroy_json(output)
      resolve(result)
    } catch {
      reject("GDK_ASSETS_ERROR", "Failed to get assets: \(error.localizedDescription)", error)
    }
  }

  @objc
  func convertAmount(_ sessionId: String,
                     data: String,
                     resolver resolve: @escaping RCTPromiseResolveBlock,
                     rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let session = try getSession(sessionId)
      let dataJson = try stringToGAJson(data)

      var outputJson: OpaquePointer?
      // GA_convert_amount takes const GA_json*, we free input
      let rc = GA_convert_amount(session, dataJson, &outputJson)
      GA_destroy_json(dataJson)
      try checkRC(rc, "GA_convert_amount")

      guard let output = outputJson else {
        throw NSError(domain: "AquaGdk", code: -1,
                      userInfo: [NSLocalizedDescriptionKey: "GA_convert_amount returned nil"])
      }

      let result = try gaJsonToString(output)
      GA_destroy_json(output)
      resolve(result)
    } catch {
      reject("GDK_CONVERT_ERROR", "Failed to convert amount: \(error.localizedDescription)", error)
    }
  }

  @objc
  func getAvailableCurrencies(_ sessionId: String,
                              resolver resolve: @escaping RCTPromiseResolveBlock,
                              rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let session = try getSession(sessionId)

      var outputJson: OpaquePointer?
      let rc = GA_get_available_currencies(session, &outputJson)
      try checkRC(rc, "GA_get_available_currencies")

      guard let output = outputJson else {
        throw NSError(domain: "AquaGdk", code: -1,
                      userInfo: [NSLocalizedDescriptionKey: "GA_get_available_currencies returned nil"])
      }

      let result = try gaJsonToString(output)
      GA_destroy_json(output)
      resolve(result)
    } catch {
      reject("GDK_CURRENCIES_ERROR", "Failed to get available currencies: \(error.localizedDescription)", error)
    }
  }

  @objc
  func getSettings(_ sessionId: String,
                   resolver resolve: @escaping RCTPromiseResolveBlock,
                   rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let session = try getSession(sessionId)

      var outputJson: OpaquePointer?
      let rc = GA_get_settings(session, &outputJson)
      try checkRC(rc, "GA_get_settings")

      guard let output = outputJson else {
        throw NSError(domain: "AquaGdk", code: -1,
                      userInfo: [NSLocalizedDescriptionKey: "GA_get_settings returned nil"])
      }

      let result = try gaJsonToString(output)
      GA_destroy_json(output)
      resolve(result)
    } catch {
      reject("GDK_GET_SETTINGS_ERROR", "Failed to get settings: \(error.localizedDescription)", error)
    }
  }

  // MARK: - Special: validateAddress (polls auth handler internally)

  @objc
  func validateAddress(_ sessionId: String,
                       address: String,
                       resolver resolve: @escaping RCTPromiseResolveBlock,
                       rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let session = try getSession(sessionId)
      let addressJson = try stringToGAJson("{\"address\":\"\(address)\"}")

      // GA_validate returns an auth handler in C API (unlike Android SWIG which hides this).
      // We poll it internally to match the Android behavior of returning a direct result.
      var authHandler: OpaquePointer?
      let rc = GA_validate(session, addressJson, &authHandler)
      // addressJson is non-const, GDK may consume it
      try checkRC(rc, "GA_validate")

      guard let handler = authHandler else {
        throw NSError(domain: "AquaGdk", code: -1,
                      userInfo: [NSLocalizedDescriptionKey: "GA_validate returned nil auth handler"])
      }

      // Poll auth handler to completion
      let result = try pollAuthHandlerSync(handler)
      GA_destroy_auth_handler(handler)
      resolve(result)
    } catch {
      reject("GDK_VALIDATE_ADDRESS_ERROR", "Failed to validate address: \(error.localizedDescription)", error)
    }
  }

  /// Poll an auth handler to completion synchronously.
  /// Returns the full auth handler status JSON string as reported by
  /// GA_auth_handler_get_status once status is "done" — e.g. {"status":"done","result":{...}} —
  /// not just the extracted "result" payload.
  private func pollAuthHandlerSync(_ handler: OpaquePointer) throws -> String {
    while true {
      var statusJson: OpaquePointer?
      let rc = GA_auth_handler_get_status(handler, &statusJson)
      try checkRC(rc, "GA_auth_handler_get_status (poll)")

      guard let status = statusJson else {
        throw NSError(domain: "AquaGdk", code: -1,
                      userInfo: [NSLocalizedDescriptionKey: "Poll: GA_auth_handler_get_status returned nil"])
      }

      let statusStr = try gaJsonToString(status)
      GA_destroy_json(status)

      // Parse status to check the "status" field
      guard let data = statusStr.data(using: .utf8),
            let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
            let statusValue = json["status"] as? String else {
        throw NSError(domain: "AquaGdk", code: -1,
                      userInfo: [NSLocalizedDescriptionKey: "Poll: could not parse status JSON"])
      }

      switch statusValue {
      case "done":
        return statusStr
      case "error":
        let errorMsg = (json["error"] as? String) ?? "Unknown auth handler error"
        throw NSError(domain: "AquaGdk", code: -1,
                      userInfo: [NSLocalizedDescriptionKey: "Poll error: \(errorMsg)"])
      case "call":
        let callRc = GA_auth_handler_call(handler)
        try checkRC(callRc, "GA_auth_handler_call (poll)")
        Thread.sleep(forTimeInterval: 0.1)
      default:
        // request_code or resolve_code — shouldn't happen for validateAddress
        Thread.sleep(forTimeInterval: 0.1)
      }
    }
  }

  // MARK: - Cleanup

  deinit {
    // Destroy all auth handlers
    for (_, handler) in authHandlers {
      GA_destroy_auth_handler(handler)
    }
    authHandlers.removeAll()

    // Destroy all sessions
    for (_, session) in sessions {
      GA_destroy_session(session)
    }
    sessions.removeAll()
    sessionToId.removeAll()

    if sharedGdkModule === self {
      sharedGdkModule = nil
    }
  }
}
