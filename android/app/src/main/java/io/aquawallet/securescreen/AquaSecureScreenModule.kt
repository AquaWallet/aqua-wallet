package io.aquawallet.securescreen

import android.view.WindowManager
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil

class AquaSecureScreenModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), LifecycleEventListener {

    init {
        reactContext.addLifecycleEventListener(this)
    }

    override fun getName(): String = NAME

    // A recreated activity starts with a fresh window, so the flag is reapplied on resume.
    @Volatile
    private var secure = false

    @ReactMethod
    fun setSecure(enabled: Boolean) {
        secure = enabled
        applyToCurrentWindow()
    }

    override fun onHostResume() {
        applyToCurrentWindow()
    }

    override fun onHostPause() {}

    override fun onHostDestroy() {}

    private fun applyToCurrentWindow() {
        UiThreadUtil.runOnUiThread {
            val window = reactContext.currentActivity?.window ?: return@runOnUiThread
            if (secure) {
                window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
            } else {
                window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
            }
        }
    }

    companion object {
        const val NAME = "AquaSecureScreen"
    }
}
