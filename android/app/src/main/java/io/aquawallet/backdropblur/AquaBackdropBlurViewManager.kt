package io.aquawallet.backdropblur

import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.ViewManagerDelegate
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.viewmanagers.AquaBackdropBlurViewManagerDelegate
import com.facebook.react.viewmanagers.AquaBackdropBlurViewManagerInterface

@ReactModule(name = AquaBackdropBlurViewManager.REACT_CLASS)
class AquaBackdropBlurViewManager :
    SimpleViewManager<AquaBackdropBlurView>(),
    AquaBackdropBlurViewManagerInterface<AquaBackdropBlurView> {
    private val delegate = AquaBackdropBlurViewManagerDelegate(this)

    override fun getDelegate(): ViewManagerDelegate<AquaBackdropBlurView> = delegate

    override fun getName(): String = REACT_CLASS

    override fun createViewInstance(context: ThemedReactContext): AquaBackdropBlurView =
        AquaBackdropBlurView(context)

    @ReactProp(name = "blurRadius")
    override fun setBlurRadius(view: AquaBackdropBlurView, value: Float) {
        view.blurRadius = value
    }

    @ReactProp(name = "fadeStart")
    override fun setFadeStart(view: AquaBackdropBlurView, value: Float) {
        view.fadeStart = value
    }

    @ReactProp(name = "isDark")
    override fun setIsDark(view: AquaBackdropBlurView, value: Boolean) = Unit

    companion object {
        const val REACT_CLASS = "AquaBackdropBlurView"
    }
}
