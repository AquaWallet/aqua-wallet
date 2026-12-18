package io.aquawallet.biometric

import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Prompt-only biometric gate using BIOMETRIC_WEAK (Class 2+) with no CryptoObject or
 * DEVICE_CREDENTIAL. This intentionally supports both Android face and fingerprint.
 */
class AquaBiometricModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), LifecycleEventListener {

    init {
        reactContext.addLifecycleEventListener(this)
    }

    override fun getName(): String = NAME

    private val promptInFlight = AtomicBoolean(false)

    // Kept so fail-safe paths can cancel before settling.
    private var activePrompt: BiometricPrompt? = null

    private var settleActivePrompt: ((Boolean) -> Unit)? = null

    // Cancellation is best-effort; settlement must not depend on it succeeding.
    private fun cancelActivePrompt() {
        val prompt = activePrompt ?: return
        activePrompt = null
        try {
            prompt.cancelAuthentication()
        } catch (error: Throwable) {
            Log.w(NAME, "Could not cancel the active biometric prompt", error)
        }
    }

    // Cancel before settling so a retry cannot overlap the old prompt.
    private fun cancelAndSettleActivePrompt() {
        val settle = settleActivePrompt ?: return
        cancelActivePrompt()
        settle(false)
    }

    @ReactMethod
    fun canAuthenticate(promise: Promise) {
        try {
            val code =
                BiometricManager.from(reactContext)
                    .canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK)

            val capability = Arguments.createMap()
            capability.putString("status", statusOf(code))
            capability.putString("type", advertisedType())
            promise.resolve(capability)
        } catch (error: Throwable) {
            promise.reject(E_UNAVAILABLE, error)
        }
    }

    @ReactMethod
    fun authenticate(title: String, subtitle: String, cancelLabel: String, promise: Promise) {
        // Reject overlapping prompts; AndroidX can otherwise strand the first promise.
        if (!promptInFlight.compareAndSet(false, true)) {
            promise.reject(E_IN_PROGRESS, "Biometric prompt already in flight")
            return
        }

        val settled = AtomicBoolean(false)

        fun resolveOnce(authenticated: Boolean) {
            if (settled.compareAndSet(false, true)) {
                settleActivePrompt = null
                activePrompt = null
                promptInFlight.set(false)
                promise.resolve(authenticated)
            }
        }

        fun rejectOnce(code: String, message: String) {
            if (settled.compareAndSet(false, true)) {
                settleActivePrompt = null
                activePrompt = null
                promptInFlight.set(false)
                promise.reject(code, message)
            }
        }

        val callback =
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(
                    result: BiometricPrompt.AuthenticationResult
                ) {
                    resolveOnce(true)
                }

                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                    resolveOnce(false)
                }

                // The prompt stays up and keeps retrying, so settling here would abandon it.
                override fun onAuthenticationFailed() = Unit
            }

        val promptInfo =
            BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                .setSubtitle(subtitle)
                .setNegativeButtonText(cancelLabel)
                .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK)
                // Passive modalities would otherwise need a second tap to confirm.
                .setConfirmationRequired(false)
                .build()

        UiThreadUtil.runOnUiThread {
            // AndroidX returns without a callback when the host cannot take a fragment
            // transaction. Checked here, not on the calling thread, so nothing can change first.
            val activity = reactContext.currentActivity as? FragmentActivity
            if (activity == null || activity.isFinishing || activity.isDestroyed) {
                rejectOnce(E_NO_ACTIVITY, "No FragmentActivity able to host the prompt")
                return@runOnUiThread
            }

            val fragmentManager = activity.supportFragmentManager
            if (fragmentManager.isStateSaved || fragmentManager.isDestroyed) {
                rejectOnce(E_HOST_NOT_READY, "Host cannot take a fragment transaction")
                return@runOnUiThread
            }

            val prompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), callback)
            activePrompt = prompt
            settleActivePrompt = { authenticated -> resolveOnce(authenticated) }

            try {
                prompt.authenticate(promptInfo)
            } catch (error: Throwable) {
                cancelActivePrompt()
                rejectOnce(E_PROMPT_FAILED, error.message ?: error.toString())
                return@runOnUiThread
            }

            // AndroidX 1.1.0 can silently return when a reused BiometricFragment has no host.
            // Detect that state synchronously; if the private tag changes, this check becomes a no-op.
            val promptFragment = fragmentManager.findFragmentByTag(BIOMETRIC_FRAGMENT_TAG)
            if (promptFragment != null && promptFragment.activity == null) {
                cancelActivePrompt()
                rejectOnce(E_HOST_NOT_READY, "Prompt fragment was added without a host")
            }
        }
    }

    override fun onHostResume() = Unit

    // The biometric prompt itself can pause the host, so do not settle here.
    override fun onHostPause() = Unit

    // Activity destruction can strand the callback; cancel and settle the pending prompt.
    override fun onHostDestroy() {
        cancelAndSettleActivePrompt()
    }

    override fun invalidate() {
        reactContext.removeLifecycleEventListener(this)
        cancelAndSettleActivePrompt()
        super.invalidate()
    }

    private fun statusOf(code: Int): String =
        when (code) {
            BiometricManager.BIOMETRIC_SUCCESS -> STATUS_AVAILABLE
            BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> STATUS_NONE_ENROLLED
            BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE -> STATUS_NO_HARDWARE
            else -> STATUS_UNAVAILABLE
        }

    // Advertised hardware, not the modality that authenticated.
    private fun advertisedType(): String {
        val packageManager = reactContext.packageManager
        if (packageManager.hasSystemFeature(PackageManager.FEATURE_FINGERPRINT)) {
            return TYPE_FINGERPRINT
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            if (packageManager.hasSystemFeature(PackageManager.FEATURE_FACE)) return TYPE_FACE
            if (packageManager.hasSystemFeature(PackageManager.FEATURE_IRIS)) return TYPE_IRIS
        }
        return TYPE_FINGERPRINT
    }

    companion object {
        private const val NAME = "AquaBiometric"

        // Private AndroidX 1.1.0 tag; recheck on dependency bump.
        private const val BIOMETRIC_FRAGMENT_TAG = "androidx.biometric.BiometricFragment"

        private const val STATUS_AVAILABLE = "available"
        private const val STATUS_NONE_ENROLLED = "noneEnrolled"
        private const val STATUS_NO_HARDWARE = "noHardware"
        private const val STATUS_UNAVAILABLE = "unavailable"

        private const val TYPE_FINGERPRINT = "Fingerprint"
        private const val TYPE_FACE = "Face"
        private const val TYPE_IRIS = "Iris"

        private const val E_IN_PROGRESS = "E_AUTH_IN_PROGRESS"
        private const val E_NO_ACTIVITY = "E_NO_ACTIVITY"
        private const val E_HOST_NOT_READY = "E_HOST_NOT_READY"
        private const val E_PROMPT_FAILED = "E_PROMPT_FAILED"
        private const val E_UNAVAILABLE = "E_UNAVAILABLE"
    }
}
