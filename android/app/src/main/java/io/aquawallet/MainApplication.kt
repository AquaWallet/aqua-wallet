package io.aquawallet

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import io.aquawallet.gdk.AquaGdkPackage
import io.aquawallet.boltz.AquaBoltzPackage
import io.aquawallet.biometric.AquaBiometricPackage
import io.aquawallet.flutterstorage.AquaFlutterStoragePackage
import io.aquawallet.securescreen.AquaSecureScreenPackage
import io.aquawallet.clock.AquaClockPackage
import io.aquawallet.qrimage.AquaQrImagePackage
import io.aquawallet.widget.AquaWidgetBridgePackage
import io.aquawallet.backdropblur.AquaBackdropBlurPackage

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here, for example:
          // add(MyReactNativePackage())
          add(AquaGdkPackage())
          add(AquaBoltzPackage())
          add(AquaBiometricPackage())
          add(AquaFlutterStoragePackage())
          add(AquaSecureScreenPackage())
          add(AquaClockPackage())
          add(AquaQrImagePackage())
          add(AquaWidgetBridgePackage())
          add(AquaBackdropBlurPackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
  }
}
