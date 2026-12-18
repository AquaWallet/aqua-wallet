//
//  AquaBoltzUniffiModule.swift
//  AquaNeo
//
//  React Native module for Boltz submarine and reverse swaps using UniFFI bindings
//  Provides high-level API for creating, restoring, claiming, refunding, and broadcasting swaps
//

import Foundation
import React

@objc(AquaBoltzUniffi)
class AquaBoltzUniffiModule: NSObject {

  // MARK: - State

  /// Active swap instances keyed by swap ID
  private var activeSwaps: [String: LbtcLnSwap] = [:]

  /// Thread-safe access to activeSwaps
  private let syncQueue = DispatchQueue(label: "com.aquaneo.boltzuniffi.sync")

  // MARK: - Helpers

  private func getSwap(_ swapId: String) throws -> LbtcLnSwap {
    return try syncQueue.sync {
      guard let swap = activeSwaps[swapId] else {
        throw NSError(domain: "AquaBoltzUniffi", code: 0,
                      userInfo: [NSLocalizedDescriptionKey: "Swap not found: \(swapId)"])
      }
      return swap
    }
  }

  private func storeSwap(_ swap: LbtcLnSwap, id: String) {
    syncQueue.sync {
      activeSwaps[id] = swap
    }
  }

  private func removeSwap(_ swapId: String) -> LbtcLnSwap? {
    return syncQueue.sync {
      return activeSwaps.removeValue(forKey: swapId)
    }
  }

  private func parseChain(_ network: String) throws -> Chain {
    switch network {
    case "Liquid":
      return .liquid
    case "LiquidTestnet":
      return .liquidTestnet
    default:
      throw NSError(domain: "AquaBoltzUniffi", code: 0,
                    userInfo: [NSLocalizedDescriptionKey: "Invalid network: \(network)"])
    }
  }

  private func parseSwapType(_ type: String) throws -> SwapType {
    switch type {
    case "Submarine":
      return .submarine
    case "Reverse":
      return .reverse
    default:
      throw NSError(domain: "AquaBoltzUniffi", code: 0,
                    userInfo: [NSLocalizedDescriptionKey: "Invalid swap type: \(type)"])
    }
  }

  private func swapTypeToString(_ type: SwapType) -> String {
    switch type {
    case .submarine:
      return "Submarine"
    case .reverse:
      return "Reverse"
    }
  }

  private func chainToString(_ chain: Chain) -> String {
    switch chain {
    case .liquid:
      return "Liquid"
    case .liquidTestnet:
      return "LiquidTestnet"
    }
  }

  // MARK: - 1. Initialize

  @objc
  func initialize(_ resolve: @escaping RCTPromiseResolveBlock,
                  rejecter reject: @escaping RCTPromiseRejectBlock) {
    // The generated bindings compare the lib's contract version and API checksums with their
    // own only in this call; without it a mismatched lib fails at its first use instead.
    uniffiEnsureBoltzUniffiInitialized()
    initLibrary()
    resolve(true)
  }

  // MARK: - 2. Generate Keypair

  @objc
  func generateKeypair(_ mnemonic: String,
                       passphrase: String?,
                       network: String,
                       index: Double,
                       swapType: String,
                       resolver resolve: @escaping RCTPromiseResolveBlock,
                       rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let chain = try parseChain(network)
      let type = try parseSwapType(swapType)
      let keyPair = try AquaNeo.generateKeypair(mnemonic: mnemonic,
                                        passphrase: passphrase,
                                        network: chain,
                                        index: UInt64(index),
                                        swapType: type)

      let result: [String: Any] = [
        "secretKey": keyPair.secretKey,
        "publicKey": keyPair.publicKey
      ]
      resolve(result)
    } catch let error as BoltzError {
      reject("BOLTZ_KEYPAIR_ERROR", "Failed to generate keypair: \(error.localizedDescription)", error)
    } catch {
      reject("BOLTZ_KEYPAIR_ERROR", "Failed to generate keypair: \(error.localizedDescription)", error)
    }
  }

  // MARK: - 3. Generate Preimage

  @objc
  func generatePreimage(_ resolve: @escaping RCTPromiseResolveBlock,
                        rejecter reject: @escaping RCTPromiseRejectBlock) {
    let preimage = AquaNeo.generatePreimage()

    let result: [String: Any] = [
      "value": preimage.value,
      "sha256": preimage.sha256,
      "hash160": preimage.hash160
    ]
    resolve(result)
  }

  // MARK: - 4. Create Submarine Swap

  @objc
  func createSubmarineSwap(_ mnemonic: String,
                           passphrase: String?,
                           index: Double,
                           invoice: String,
                           network: String,
                           electrumUrl: String,
                           boltzUrl: String,
                           referralId: String?,
                           resolver resolve: @escaping RCTPromiseResolveBlock,
                           rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let chain = try parseChain(network)

      let swap = try LbtcLnSwap.newSubmarine(mnemonic: mnemonic,
                                             passphrase: passphrase,
                                             index: UInt64(index),
                                             invoice: invoice,
                                             network: chain,
                                             electrumUrl: electrumUrl,
                                             boltzUrl: boltzUrl,
                                             referralId: referralId)

      let swapId = swap.getId()
      storeSwap(swap, id: swapId)

      let result: [String: Any] = [
        "id": swapId,
        "invoice": swap.getInvoice(),
        "outAmount": Double(swap.getOutAmount()),
        "scriptAddress": swap.getScriptAddress(),
        "blindingKey": swap.getBlindingKey(),
        "json": try swap.toJson()
      ]
      resolve(result)
    } catch let error as BoltzError {
      reject("BOLTZ_SUBMARINE_ERROR", "Failed to create submarine swap: \(error.localizedDescription)", error)
    } catch {
      reject("BOLTZ_SUBMARINE_ERROR", "Failed to create submarine swap: \(error.localizedDescription)", error)
    }
  }

  // MARK: - 5. Create Reverse Swap

  @objc
  func createReverseSwap(_ mnemonic: String,
                         passphrase: String?,
                         index: Double,
                         outAmount: Double,
                         outAddress: String?,
                         network: String,
                         electrumUrl: String,
                         boltzUrl: String,
                         description: String?,
                         referralId: String?,
                         resolver resolve: @escaping RCTPromiseResolveBlock,
                         rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let chain = try parseChain(network)

      let swap = try LbtcLnSwap.newReverse(mnemonic: mnemonic,
                                           passphrase: passphrase,
                                           index: UInt64(index),
                                           outAmount: UInt64(outAmount),
                                           outAddress: outAddress,
                                           network: chain,
                                           electrumUrl: electrumUrl,
                                           boltzUrl: boltzUrl,
                                           description: description,
                                           referralId: referralId)

      let swapId = swap.getId()
      storeSwap(swap, id: swapId)

      let preimage = swap.getPreimage()

      let result: [String: Any] = [
        "id": swapId,
        "invoice": swap.getInvoice(),
        "outAmount": Double(swap.getOutAmount()),
        "scriptAddress": swap.getScriptAddress(),
        "blindingKey": swap.getBlindingKey(),
        "json": try swap.toJson(),
        "preimage": [
          "value": preimage.value,
          "sha256": preimage.sha256,
          "hash160": preimage.hash160
        ] as [String: Any]
      ]
      resolve(result)
    } catch let error as BoltzError {
      reject("BOLTZ_REVERSE_ERROR", "Failed to create reverse swap: \(error.localizedDescription)", error)
    } catch {
      reject("BOLTZ_REVERSE_ERROR", "Failed to create reverse swap: \(error.localizedDescription)", error)
    }
  }

  // MARK: - 6. Restore Swap

  @objc
  func restoreSwap(_ jsonStr: String,
                   resolver resolve: @escaping RCTPromiseResolveBlock,
                   rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let swap = try LbtcLnSwap.fromJson(jsonStr: jsonStr)
      let swapId = swap.getId()
      storeSwap(swap, id: swapId)

      let result: [String: Any] = [
        "id": swapId,
        "kind": swapTypeToString(swap.getKind()),
        "invoice": swap.getInvoice(),
        "outAmount": Double(swap.getOutAmount()),
        "scriptAddress": swap.getScriptAddress()
      ]
      resolve(result)
    } catch let error as BoltzError {
      reject("BOLTZ_RESTORE_ERROR", "Failed to restore swap: \(error.localizedDescription)", error)
    } catch {
      reject("BOLTZ_RESTORE_ERROR", "Failed to restore swap: \(error.localizedDescription)", error)
    }
  }

  // MARK: - 7. Get Swap Info

  @objc
  func getSwapInfo(_ swapId: String,
                   resolver resolve: @escaping RCTPromiseResolveBlock,
                   rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let swap = try getSwap(swapId)

      let result: [String: Any] = [
        "id": swap.getId(),
        "kind": swapTypeToString(swap.getKind()),
        "network": chainToString(swap.getNetwork()),
        "invoice": swap.getInvoice(),
        "outAmount": Double(swap.getOutAmount()),
        "scriptAddress": swap.getScriptAddress(),
        "blindingKey": swap.getBlindingKey()
      ]
      resolve(result)
    } catch {
      reject("BOLTZ_INFO_ERROR", "Failed to get swap info: \(error.localizedDescription)", error)
    }
  }

  // MARK: - 8. Serialize Swap

  @objc
  func serializeSwap(_ swapId: String,
                     resolver resolve: @escaping RCTPromiseResolveBlock,
                     rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let swap = try getSwap(swapId)
      let json = try swap.toJson()
      resolve(json)
    } catch let error as BoltzError {
      reject("BOLTZ_SERIALIZE_ERROR", "Failed to serialize swap: \(error.localizedDescription)", error)
    } catch {
      reject("BOLTZ_SERIALIZE_ERROR", "Failed to serialize swap: \(error.localizedDescription)", error)
    }
  }

  // MARK: - 9. Claim

  private func claimErrorCode(_ error: BoltzError) -> String {
    switch error {
    case .General(kind: "LockupNotFound", msg: _): return "BOLTZ_LOCKUP_NOT_FOUND"
    case .General(kind: "LockupRejected", msg: _): return "BOLTZ_LOCKUP_REJECTED"
    default: return "BOLTZ_CLAIM_ERROR"
    }
  }

  @objc
  func claim(_ swapId: String,
             outAddress: String,
             minerFeeSats: Double,
             tryCooperate: Bool,
             resolver resolve: @escaping RCTPromiseResolveBlock,
             rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let swap = try getSwap(swapId)
      let txFee = TxFee.absolute(sats: UInt64(minerFeeSats))
      let signedTx = try swap.claim(outAddress: outAddress, minerFee: txFee, tryCooperate: tryCooperate)
      resolve(signedTx)
    } catch let error as BoltzError {
      reject(claimErrorCode(error), "Failed to claim swap: \(error.localizedDescription)", error)
    } catch {
      reject("BOLTZ_CLAIM_ERROR", "Failed to claim swap: \(error.localizedDescription)", error)
    }
  }

  // MARK: - 10. Refund

  @objc
  func refund(_ swapId: String,
              outAddress: String,
              minerFeeSats: Double,
              tryCooperate: Bool,
              resolver resolve: @escaping RCTPromiseResolveBlock,
              rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let swap = try getSwap(swapId)
      let txFee = TxFee.absolute(sats: UInt64(minerFeeSats))
      let signedTx = try swap.refund(outAddress: outAddress, minerFee: txFee, tryCooperate: tryCooperate)
      resolve(signedTx)
    } catch let error as BoltzError {
      reject("BOLTZ_REFUND_ERROR", "Failed to refund swap: \(error.localizedDescription)", error)
    } catch {
      reject("BOLTZ_REFUND_ERROR", "Failed to refund swap: \(error.localizedDescription)", error)
    }
  }

  // MARK: - 11. Coop Close Submarine

  @objc
  func coopCloseSubmarine(_ swapId: String,
                          resolver resolve: @escaping RCTPromiseResolveBlock,
                          rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let swap = try getSwap(swapId)
      try swap.coopCloseSubmarine()
      resolve(true)
    } catch let error as BoltzError {
      reject("BOLTZ_COOP_CLOSE_ERROR", "Failed to cooperative close: \(error.localizedDescription)", error)
    } catch {
      reject("BOLTZ_COOP_CLOSE_ERROR", "Failed to cooperative close: \(error.localizedDescription)", error)
    }
  }

  // MARK: - 12. Get Completed Submarine Preimage

  @objc
  func getCompletedSubmarinePreimage(_ swapId: String,
                                     resolver resolve: @escaping RCTPromiseResolveBlock,
                                     rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let swap = try getSwap(swapId)
      let preimage = try swap.getCompletedSubmarinePreimage()
      resolve(preimage)
    } catch let error as BoltzError {
      reject("BOLTZ_PREIMAGE_ERROR", "Failed to get preimage: \(error.localizedDescription)", error)
    } catch {
      reject("BOLTZ_PREIMAGE_ERROR", "Failed to get preimage: \(error.localizedDescription)", error)
    }
  }

  // MARK: - 13. Broadcast Local

  @objc
  func broadcastLocal(_ swapId: String,
                      signedHex: String,
                      resolver resolve: @escaping RCTPromiseResolveBlock,
                      rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let swap = try getSwap(swapId)
      let txid = try swap.broadcastLocal(signedHex: signedHex)
      resolve(txid)
    } catch let error as BoltzError {
      reject("BOLTZ_BROADCAST_ERROR", "Failed to broadcast: \(error.localizedDescription)", error)
    } catch {
      reject("BOLTZ_BROADCAST_ERROR", "Failed to broadcast: \(error.localizedDescription)", error)
    }
  }

  // MARK: - 14. Broadcast Boltz

  @objc
  func broadcastBoltz(_ swapId: String,
                      signedHex: String,
                      resolver resolve: @escaping RCTPromiseResolveBlock,
                      rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let swap = try getSwap(swapId)
      let txid = try swap.broadcastBoltz(signedHex: signedHex)
      resolve(txid)
    } catch let error as BoltzError {
      reject("BOLTZ_BROADCAST_ERROR", "Failed to broadcast: \(error.localizedDescription)", error)
    } catch {
      reject("BOLTZ_BROADCAST_ERROR", "Failed to broadcast: \(error.localizedDescription)", error)
    }
  }

  // MARK: - 15. Dispose Swap

  @objc
  func disposeSwap(_ swapId: String,
                   resolver resolve: @escaping RCTPromiseResolveBlock,
                   rejecter reject: @escaping RCTPromiseRejectBlock) {
    _ = removeSwap(swapId)
    resolve(true)
  }

  // MARK: - 16. Claim Tx Size

  @objc
  func claimTxSize(_ swapId: String,
                   isCooperative: Bool,
                   resolver resolve: @escaping RCTPromiseResolveBlock,
                   rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let swap = try getSwap(swapId)
      let size = swap.claimTxSize(isCooperative: isCooperative)
      resolve(Double(size))
    } catch {
      reject("BOLTZ_SIZE_ERROR", "Failed to get tx size: \(error.localizedDescription)", error)
    }
  }

  // MARK: - 17. Refund Tx Size

  @objc
  func refundTxSize(_ swapId: String,
                    isCooperative: Bool,
                    resolver resolve: @escaping RCTPromiseResolveBlock,
                    rejecter reject: @escaping RCTPromiseRejectBlock) {
    do {
      let swap = try getSwap(swapId)
      let size = swap.refundTxSize(isCooperative: isCooperative)
      resolve(Double(size))
    } catch {
      reject("BOLTZ_SIZE_ERROR", "Failed to get tx size: \(error.localizedDescription)", error)
    }
  }
}
