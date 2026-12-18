package io.aquawallet.widget.price

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import androidx.annotation.RequiresApi
import io.aquawallet.MainActivity
import kotlin.math.ceil
import kotlin.math.roundToInt

internal data class SizeDp(val width: Float, val height: Float)

internal data class TextStyle(val size: Float, val lineBox: Float) {
    /** The whole style, for a design drawn larger. */
    fun scaled(scale: Float) = TextStyle(size * scale, lineBox * scale)

    /** Text shrunk to fit a width: the line box stays, as iOS `minimumScaleFactor` keeps its frame. */
    fun shrunk(scale: Float) = copy(size = size * scale)
}

@RequiresApi(Build.VERSION_CODES.O)
internal object PriceWidgetHost {
    private const val FALLBACK_SIZE = 110f

    /** Landscape (max width, min height) and portrait (min width, max height); unrounded from Android 12. */
    fun sizes(options: Bundle): Pair<SizeDp, SizeDp> {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            @Suppress("DEPRECATION") // The typed overload starts at Android 13.
            val sizes = options.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES)
                ?.filter { it.width > 0 && it.height > 0 }
            if (!sizes.isNullOrEmpty()) {
                val landscape = sizes.maxBy { it.width }
                val portrait = sizes.maxBy { it.height }
                return SizeDp(landscape.width, landscape.height) to SizeDp(portrait.width, portrait.height)
            }
        }
        fun option(key: String) = options.getInt(key).takeIf { it > 0 }?.toFloat() ?: FALLBACK_SIZE
        val minWidth = option(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)
        val maxWidth = option(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH)
        val minHeight = option(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT)
        val maxHeight = option(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)
        return SizeDp(maxWidth, minHeight) to SizeDp(minWidth, maxHeight)
    }

    fun openApp(context: Context): PendingIntent {
        val intent = Intent(context, MainActivity::class.java)
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        return PendingIntent.getActivity(
            context,
            0,
            intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }
}

internal object PriceChart {
    const val LINE_WIDTH = 2f
    /** The design keeps the lowest price above the bottom edge and lets the fill run under it. */
    private const val LOWEST_PRICE_HEIGHT = 0.776f

    /** The line and the area under it, in a `width` x `height` box in px; null without points. */
    fun paths(points: List<Double>, width: Float, height: Float, lineWidth: Float): Pair<Path, Path>? {
        val low = points.minOrNull() ?: return null
        val high = points.maxOrNull() ?: return null
        val range = high - low
        val top = lineWidth / 2
        val bottom = height * LOWEST_PRICE_HEIGHT
        val step = if (points.size > 1) width / (points.size - 1) else 0f

        val line = Path()
        points.forEachIndexed { index, price ->
            val ratio = if (range > 0) ((price - low) / range).toFloat() else 0.5f
            val x = index * step
            val y = bottom - ratio * (bottom - top)
            if (index == 0) line.moveTo(x, y) else line.lineTo(x, y)
        }
        val area = Path(line).apply {
            lineTo((points.size - 1) * step, height)
            lineTo(0f, height)
            close()
        }
        return line to area
    }
}

internal enum class InterWeight(val asset: String) {
    MEDIUM("fonts/Inter-Medium.ttf"),
    SEMI_BOLD("fonts/Inter-SemiBold.ttf"),
}

internal class WidgetText(
    private val context: Context,
    weight: InterWeight = InterWeight.SEMI_BOLD,
    tabular: Boolean = true,
) {
    val density = context.resources.displayMetrics.density
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = typeface(context, weight)
        letterSpacing = -0.01f
        fontFeatureSettings = if (tabular) "tnum" else null
    }

    fun width(text: String, size: Float): Float {
        paint.textSize = size * density
        return ceil(paint.measureText(text)) / density
    }

    /** iOS `minimumScaleFactor`. Steps down: the proportional guess can overshoot by a sub-pixel and cut text that fits. */
    fun fitScale(
        available: Float,
        minimumScale: Float = MINIMUM_SCALE,
        widthAt: (scale: Float) -> Float,
    ): Float {
        val full = widthAt(1f)
        if (full <= available) return 1f
        var scale = maxOf(minimumScale, available / full)
        while (scale > minimumScale && widthAt(scale) > available) {
            scale = maxOf(minimumScale, scale - SCALE_STEP)
        }
        return scale
    }

    fun ellipsized(text: String, size: Float, maxWidth: Float): String {
        if (width(text, size) <= maxWidth) return text
        var end = text.length
        while (end > 0 && width(text.substring(0, end) + ELLIPSIS, size) > maxWidth) end--
        return text.substring(0, end) + ELLIPSIS
    }

    /** Centred vertically in the style's line box, its top left at (`left`, `top`) dp; cut off past `maxWidth`. */
    fun draw(
        canvas: Canvas,
        text: String,
        style: TextStyle,
        left: Float,
        top: Float,
        placeholder: Boolean,
        maxWidth: Float = Float.MAX_VALUE,
    ) {
        val fitted = ellipsized(text, style.size, maxWidth)
        paint.textSize = style.size * density
        val x = left * density
        val boxTop = top * density
        val box = style.lineBox * density
        if (placeholder) {
            val bar = style.size * PLACEHOLDER_HEIGHT * density
            val barTop = boxTop + (box - bar) / 2
            val radius = PLACEHOLDER_RADIUS * density
            val alpha = paint.alpha
            paint.alpha = (alpha * PLACEHOLDER_ALPHA).roundToInt()
            canvas.drawRoundRect(x, barTop, x + paint.measureText(fitted), barTop + bar, radius, radius, paint)
            paint.alpha = alpha
            return
        }
        val metrics = paint.fontMetrics
        val baseline = boxTop + (box - (metrics.descent - metrics.ascent)) / 2 - metrics.ascent
        canvas.drawText(fitted, x, baseline, paint)
    }

    companion object {
        const val MINIMUM_SCALE = 0.6f
        private const val SCALE_STEP = 0.005f
        private const val ELLIPSIS = "…"
        private const val PLACEHOLDER_HEIGHT = 0.7f
        private const val PLACEHOLDER_ALPHA = 0.16f
        private const val PLACEHOLDER_RADIUS = 2.5f

        private val typefaces = mutableMapOf<InterWeight, Typeface>()

        @Synchronized
        private fun typeface(context: Context, weight: InterWeight): Typeface =
            typefaces.getOrPut(weight) { Typeface.createFromAsset(context.assets, weight.asset) }
    }
}
