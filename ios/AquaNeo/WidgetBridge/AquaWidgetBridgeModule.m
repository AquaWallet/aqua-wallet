#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(AquaWidgetBridge, NSObject)

RCT_EXTERN_METHOD(writeConfig:(NSString *)kind
                  json:(NSString *)json
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(reloadAllTimelines:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

@end
