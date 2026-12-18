import Foundation

@objc(AquaClock)
class AquaClockModule: NSObject {

  // CLOCK_MONOTONIC_RAW is mach_continuous_time: it counts through sleep and ignores the
  // user-settable wall clock. Darwin's CLOCK_MONOTONIC is derived from the wall clock, and
  // CLOCK_UPTIME_RAW / systemUptime stop while the device sleeps.
  @objc
  func elapsedSinceBootMs() -> NSNumber {
    return NSNumber(value: Double(clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW)) / 1_000_000)
  }
}
