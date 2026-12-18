package io.aquawallet.widget

import android.os.Build
import android.util.Log
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import io.aquawallet.widget.price.PriceWidgetProvider

class AquaWidgetBridgeModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = NAME

    @ReactMethod
    fun writeConfig(kind: String, json: String, promise: Promise) {
        if (kind.isEmpty()) {
            rejectEmptyKind(promise)
            return
        }
        // Restores a dropped periodic job; must precede the unchanged-config return.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                PriceWidgetProvider.ensurePeriodicRefresh(reactContext)
            } catch (error: Exception) {
                Log.w(NAME, "Could not restore the periodic widget refresh", error)
            }
        }
        try {
            val preferences = WidgetPreferences.get(reactContext)
            val key = WidgetPreferences.configKey(kind)
            if (preferences.getString(key, null) == json && !preferences.getBoolean(RELOAD_PENDING, false)) {
                promise.resolve(false)
                return
            }
            // Persisted, so a skipped reload is retried at the next sync, even after a restart.
            val saved = preferences.edit().putString(key, json).putBoolean(RELOAD_PENDING, true).commit()
            if (saved) {
                promise.resolve(true)
            } else {
                promise.reject(E_WIDGET_CONFIG, "Could not save the widget config")
            }
        } catch (error: Throwable) {
            promise.reject(E_WIDGET_CONFIG, error.toString(), error)
        }
    }

    @ReactMethod
    fun reloadAllTimelines(promise: Promise) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !PriceWidgetProvider.reload(reactContext)) {
                promise.reject(E_WIDGET_RELOAD, "Could not schedule the widget refresh")
                return
            }
            WidgetPreferences.get(reactContext).edit().remove(RELOAD_PENDING).commit()
            promise.resolve(null)
        } catch (error: Throwable) {
            promise.reject(E_WIDGET_RELOAD, error.toString(), error)
        }
    }

    private fun rejectEmptyKind(promise: Promise) {
        promise.reject(E_WIDGET_KIND, "A widget kind is required")
    }

    companion object {
        const val NAME = "AquaWidgetBridge"
        private const val E_WIDGET_KIND = "E_WIDGET_KIND"
        private const val E_WIDGET_CONFIG = "E_WIDGET_CONFIG"
        private const val E_WIDGET_RELOAD = "E_WIDGET_RELOAD"
        private const val RELOAD_PENDING = "widgets.reloadPending"
    }
}
