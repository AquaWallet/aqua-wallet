package io.aquawallet.clock

import android.os.SystemClock
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class AquaClockModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = NAME

    // Counts through deep sleep and ignores the user-settable wall clock.
    @ReactMethod(isBlockingSynchronousMethod = true)
    fun elapsedSinceBootMs(): Double = SystemClock.elapsedRealtime().toDouble()

    companion object {
        const val NAME = "AquaClock"
    }
}
