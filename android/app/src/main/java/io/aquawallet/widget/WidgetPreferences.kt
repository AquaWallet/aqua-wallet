package io.aquawallet.widget

import android.content.Context
import android.content.SharedPreferences

object WidgetPreferences {
    private const val NAME = "aqua_widgets"

    fun get(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(NAME, Context.MODE_PRIVATE)

    fun configKey(kind: String): String = "$kind.config"
}
