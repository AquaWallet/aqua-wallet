#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(AquaQrImage, NSObject)

RCT_EXTERN_METHOD(decode:(NSString *)uri
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

@end
