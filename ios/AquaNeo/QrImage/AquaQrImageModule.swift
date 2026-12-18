import Foundation
import React
import Vision

@objc(AquaQrImage)
class AquaQrImageModule: NSObject {

  @objc(decode:resolver:rejecter:)
  func decode(
    _ uri: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let url = URL(string: uri) else {
      reject("invalid_uri", "Invalid image URI", nil)
      return
    }
    DispatchQueue.global(qos: .userInitiated).async {
      let request = VNDetectBarcodesRequest()
      request.symbologies = [.qr]
      do {
        try VNImageRequestHandler(url: url, options: [:]).perform([request])
      } catch {
        reject("decode_failed", "Could not read the image", error)
        return
      }
      let payload = request.results?.lazy.compactMap { $0.payloadStringValue }.first
      resolve(payload)
    }
  }
}
