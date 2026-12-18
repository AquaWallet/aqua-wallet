import UIKit
import React
import React_RCTAppDelegate
import ReactAppDependencyProvider
import RNBootSplash

// Reference GDK symbols to prevent linker dead-code stripping.
// This function is never called — its mere existence forces the linker to keep the symbols.
public func dummyMethodToEnforceBundling() {
  GA_init(nil)
  GA_create_session(nil)
  GA_destroy_session(nil)
  GA_connect(nil, nil)
  GA_reconnect_hint(nil, nil)
  GA_set_notification_handler(nil, nil, nil)
  GA_login_user(nil, nil, nil, nil)
  GA_get_subaccounts(nil, nil, nil)
  GA_get_subaccount(nil, 0, nil)
  GA_create_subaccount(nil, nil, nil)
  GA_get_balance(nil, nil, nil)
  GA_get_transactions(nil, nil, nil)
  GA_get_receive_address(nil, nil, nil)
  GA_get_unspent_outputs(nil, nil, nil)
  GA_create_transaction(nil, nil, nil)
  GA_blind_transaction(nil, nil, nil)
  GA_sign_transaction(nil, nil, nil)
  GA_send_transaction(nil, nil, nil)
  GA_psbt_sign(nil, nil, nil)
  GA_psbt_get_details(nil, nil, nil)
  GA_get_credentials(nil, nil, nil)
  GA_change_settings(nil, nil, nil)
  GA_get_settings(nil, nil)
  GA_get_assets(nil, nil, nil)
  GA_get_available_currencies(nil, nil)
  GA_convert_amount(nil, nil, nil)
  GA_validate(nil, nil, nil)
  GA_register_network(nil, nil)
  GA_generate_mnemonic_12(nil)
  GA_validate_mnemonic(nil, nil)
  GA_auth_handler_get_status(nil, nil)
  GA_auth_handler_call(nil)
  GA_destroy_auth_handler(nil)
  GA_convert_string_to_json(nil, nil)
  GA_convert_json_to_string(nil, nil)
  GA_destroy_json(nil)
  GA_destroy_string(nil)
}

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  var window: UIWindow?

  var reactNativeDelegate: ReactNativeDelegate?
  var reactNativeFactory: RCTReactNativeFactory?

  private var privacyCoverWindow: UIWindow?

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let delegate = ReactNativeDelegate()
    let factory = RCTReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory

    window = UIWindow(frame: UIScreen.main.bounds)

    factory.startReactNative(
      withModuleName: "AquaNeo",
      in: window,
      launchOptions: launchOptions
    )

    RNBootSplash.initWithStoryboard("BootSplash", rootView: window!.rootViewController!.view)

    return true
  }

  func application(
    _ app: UIApplication,
    open url: URL,
    options: [UIApplication.OpenURLOptionsKey: Any] = [:]
  ) -> Bool {
    RCTLinkingManager.application(app, open: url, options: options)
  }

  // The app-switcher snapshot is taken before a JS cover raised from AppState can be guaranteed to
  // draw, so the native cover goes up synchronously here, for every user, PIN or not. It hides on
  // becoming active; the JS auto-lock cover, raised meanwhile, then decides whether to lock.
  func applicationWillResignActive(_ application: UIApplication) {
    if privacyCoverWindow == nil {
      let cover = UIWindow(frame: UIScreen.main.bounds)
      // Above FullWindowOverlay and RN Modals, which live in the main window.
      cover.windowLevel = .alert + 1
      cover.rootViewController = UIStoryboard(name: "BootSplash", bundle: nil)
        .instantiateInitialViewController()
      privacyCoverWindow = cover
    }
    // Never key: the main window keeps keyboard focus and RN keeps presenting from it.
    privacyCoverWindow?.isHidden = false
  }

  func applicationDidBecomeActive(_ application: UIApplication) {
    privacyCoverWindow?.isHidden = true
  }
}

class ReactNativeDelegate: RCTDefaultReactNativeFactoryDelegate {
  override func sourceURL(for bridge: RCTBridge) -> URL? {
    self.bundleURL()
  }

  override func bundleURL() -> URL? {
#if DEBUG
    RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
#else
    Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
  }
}
