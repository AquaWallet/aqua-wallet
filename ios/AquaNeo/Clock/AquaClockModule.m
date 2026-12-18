#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(AquaClock, NSObject)

RCT_EXTERN__BLOCKING_SYNCHRONOUS_METHOD(elapsedSinceBootMs)

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

@end
