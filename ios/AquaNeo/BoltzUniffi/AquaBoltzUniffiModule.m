//
//  AquaBoltzUniffiModule.m
//  AquaNeo
//
//  React Native module for Boltz submarine swaps (UniFFI)
//

#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(AquaBoltzUniffi, NSObject)

RCT_EXTERN_METHOD(initialize:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(generateKeypair:(NSString *)mnemonic
                  passphrase:(NSString *)passphrase
                  network:(NSString *)network
                  index:(double)index
                  swapType:(NSString *)swapType
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(generatePreimage:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(createSubmarineSwap:(NSString *)mnemonic
                  passphrase:(NSString *)passphrase
                  index:(double)index
                  invoice:(NSString *)invoice
                  network:(NSString *)network
                  electrumUrl:(NSString *)electrumUrl
                  boltzUrl:(NSString *)boltzUrl
                  referralId:(NSString *)referralId
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(createReverseSwap:(NSString *)mnemonic
                  passphrase:(NSString *)passphrase
                  index:(double)index
                  outAmount:(double)outAmount
                  outAddress:(NSString *)outAddress
                  network:(NSString *)network
                  electrumUrl:(NSString *)electrumUrl
                  boltzUrl:(NSString *)boltzUrl
                  description:(NSString *)description
                  referralId:(NSString *)referralId
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(restoreSwap:(NSString *)jsonStr
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getSwapInfo:(NSString *)swapId
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(serializeSwap:(NSString *)swapId
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(claim:(NSString *)swapId
                  outAddress:(NSString *)outAddress
                  minerFeeSats:(double)minerFeeSats
                  tryCooperate:(BOOL)tryCooperate
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(refund:(NSString *)swapId
                  outAddress:(NSString *)outAddress
                  minerFeeSats:(double)minerFeeSats
                  tryCooperate:(BOOL)tryCooperate
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(coopCloseSubmarine:(NSString *)swapId
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getCompletedSubmarinePreimage:(NSString *)swapId
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(broadcastLocal:(NSString *)swapId
                  signedHex:(NSString *)signedHex
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(broadcastBoltz:(NSString *)swapId
                  signedHex:(NSString *)signedHex
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(disposeSwap:(NSString *)swapId
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(claimTxSize:(NSString *)swapId
                  isCooperative:(BOOL)isCooperative
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(refundTxSize:(NSString *)swapId
                  isCooperative:(BOOL)isCooperative
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

@end
