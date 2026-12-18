package io.aquawallet.widget.price

import android.content.Context
import android.content.res.Resources
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.os.Build
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import androidx.annotation.DimenRes
import androidx.annotation.LayoutRes
import androidx.annotation.RequiresApi
import io.aquawallet.R
import java.math.BigDecimal
import java.math.RoundingMode
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.roundToInt

private enum class PriceWidgetLayout(
    @LayoutRes val layout: Int,
    @DimenRes val cornerRadius: Int,
    val price: TextStyle,
    val change: TextStyle,
    val title: TextStyle?,
) {
    SMALL(
        R.layout.price_widget_small, R.dimen.price_widget_corner_radius,
        price = TextStyle(18f, 22f), change = TextStyle(10f, 12f), title = null,
    ),
    MEDIUM(
        R.layout.price_widget_medium, R.dimen.price_widget_corner_radius,
        price = TextStyle(20f, 24f), change = TextStyle(12f, 15f), title = null,
    ),
    LARGE(
        R.layout.price_widget_large, R.dimen.price_widget_corner_radius_large,
        price = TextStyle(30f, 36f), change = TextStyle(16f, 22f), title = TextStyle(16f, 22f),
    );

    fun horizontalPadding(resources: Resources): Float {
        val padding = resources.dp(R.dimen.price_widget_padding)
        return when (this) {
            SMALL -> padding + resources.dp(R.dimen.price_widget_padding_small_end)
            MEDIUM -> 2 * padding
            LARGE -> resources.dp(R.dimen.price_widget_padding_large) + padding
        }
    }

    fun headerHeight(resources: Resources): Float {
        val padding = resources.dp(R.dimen.price_widget_padding)
        val gap = resources.dp(R.dimen.price_widget_text_gap)
        return when (this) {
            SMALL -> padding + price.lineBox + gap + change.lineBox +
                resources.dp(R.dimen.price_widget_chart_gap_small)
            MEDIUM -> 2 * padding + maxOf(price.lineBox, change.lineBox)
            LARGE -> resources.dp(R.dimen.price_widget_padding_large) + requireNotNull(title).lineBox +
                gap + price.lineBox + gap + change.lineBox + padding
        }
    }

    companion object {
        private const val WIDE = 250f
        private const val TALL = 250f

        fun forSize(size: SizeDp): PriceWidgetLayout = when {
            size.width >= WIDE && size.height >= TALL -> LARGE
            size.width >= WIDE -> MEDIUM
            else -> SMALL
        }
    }
}

private fun Resources.dp(@DimenRes id: Int): Float = getDimension(id) / displayMetrics.density

/**
 * Text is drawn as alpha-mask images: launchers can't load app fonts in widget layouts. The layout
 * tints them with colour resources, so night mode switches without a redraw.
 */
@RequiresApi(Build.VERSION_CODES.O)
object PriceWidgetRenderer {
    private const val CHANGE_MIN_SHARE = 1f / 3
    private const val FILL_ALPHA = 0.3f

    fun views(context: Context, options: Bundle, entry: PriceEntry): RemoteViews {
        val (landscape, portrait) = PriceWidgetHost.sizes(options)
        if (landscape == portrait) return views(context, landscape, entry)
        return RemoteViews(views(context, landscape, entry), views(context, portrait, entry))
    }

    private fun views(context: Context, size: SizeDp, entry: PriceEntry): RemoteViews {
        val layout = PriceWidgetLayout.forSize(size)
        val views = RemoteViews(context.packageName, layout.layout)
        views.setOnClickPendingIntent(android.R.id.background, PriceWidgetHost.openApp(context))
        val hasData = entry.series != null
        val text = TextPainter(context, placeholder = !hasData)
        // Cleared explicitly: the launcher applies updates onto the views it already shows.
        fun describe(id: Int, description: String) {
            views.setContentDescription(id, if (hasData) description else null)
        }

        val format = entry.config.format
        val series = entry.series ?: PriceSeries.sample
        val formatter = PriceFormatter(format)
        val number = formatter.number(series.latest)
        val symbol = if (format.isSymbolLeading) format.symbol else " ${format.symbol}"
        val change = formatter.change(series)

        val resources = context.resources
        val available = size.width - layout.horizontalPadding(resources)
        val gap = resources.dp(R.dimen.price_widget_text_gap)
        fun priceWidthAt(scale: Float): Float {
            val textSize = layout.price.size * scale
            return text.width(symbol, textSize) + text.width(number, textSize)
        }
        fun changeWidthAt(scale: Float): Float = text.width(change, layout.change.size * scale)
        val (priceScale, changeScale) = if (layout == PriceWidgetLayout.MEDIUM) {
            val scale = text.fitScale(available) { priceWidthAt(it) + gap + changeWidthAt(it) }
            scale to scale
        } else {
            text.fitScale(available, ::priceWidthAt) to text.fitScale(available, ::changeWidthAt)
        }
        val price = layout.price.shrunk(priceScale)
        val changeStyle = layout.change.shrunk(changeScale)
        val symbolWidth = text.width(symbol, price.size)
        val numberWidth = text.width(number, price.size)
        val priceWidth = symbolWidth + numberWidth
        val changeWidth = text.width(change, changeStyle.size)

        val (priceMax, changeMax) = when {
            layout != PriceWidgetLayout.MEDIUM -> available to available
            priceWidth + gap + changeWidth <= available -> priceWidth to changeWidth
            else -> {
                val row = available - gap
                val changeRoom = maxOf(row - priceWidth, minOf(changeWidth, row * CHANGE_MIN_SHARE))
                row - changeRoom to changeRoom
            }
        }
        val numberMax = if (priceWidth <= priceMax) numberWidth else priceMax - symbolWidth

        val symbolId = if (format.isSymbolLeading) R.id.price_symbol_leading else R.id.price_symbol_trailing
        val unusedSymbolId = if (format.isSymbolLeading) R.id.price_symbol_trailing else R.id.price_symbol_leading
        views.setImageViewBitmap(symbolId, text.draw(symbol, price))
        views.setViewVisibility(symbolId, View.VISIBLE)
        views.setViewVisibility(unusedSymbolId, View.GONE)
        views.setImageViewBitmap(R.id.price_number, text.draw(number, price, numberMax))
        describe(R.id.price_number, formatter.price(series.latest))

        val isDown = hasData && series.change < 0
        val changeId = if (isDown) R.id.price_change_down else R.id.price_change_up
        views.setViewVisibility(R.id.price_change_up, if (isDown) View.GONE else View.VISIBLE)
        views.setViewVisibility(R.id.price_change_down, if (isDown) View.VISIBLE else View.GONE)
        views.setImageViewBitmap(changeId, text.draw(change, changeStyle, changeMax))
        describe(changeId, change)

        layout.title?.let { style ->
            views.setImageViewBitmap(R.id.price_title, text.draw(entry.config.title, style, available))
            describe(R.id.price_title, entry.config.title)
        }

        if (hasData) {
            val radius = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                0f
            } else {
                context.resources.getDimension(layout.cornerRadius)
            }
            val chart = SizeDp(size.width, size.height - layout.headerHeight(resources))
            views.setImageViewBitmap(R.id.price_chart, chartBitmap(context, series.points, chart, radius))
            views.setViewVisibility(R.id.price_chart, View.VISIBLE)
        } else {
            views.setViewVisibility(R.id.price_chart, View.INVISIBLE)
        }
        return views
    }

    /** Before Android 12 the launcher doesn't clip, so the bottom corners are rounded here. */
    private fun chartBitmap(
        context: Context,
        points: List<Double>,
        size: SizeDp,
        cornerRadius: Float,
    ): Bitmap {
        val density = context.resources.displayMetrics.density
        val width = maxOf(1, (size.width * density).roundToInt())
        val height = maxOf(1, (size.height * density).roundToInt())
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ALPHA_8)
        val canvas = Canvas(bitmap)
        if (cornerRadius > 0) {
            val radii = floatArrayOf(0f, 0f, 0f, 0f, cornerRadius, cornerRadius, cornerRadius, cornerRadius)
            val bounds = RectF(0f, 0f, width.toFloat(), height.toFloat())
            canvas.clipPath(Path().apply { addRoundRect(bounds, radii, Path.Direction.CW) })
        }

        val lineWidth = PriceChart.LINE_WIDTH * density
        val (line, area) = PriceChart.paths(points, width.toFloat(), height.toFloat(), lineWidth) ?: return bitmap

        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        paint.style = Paint.Style.FILL
        paint.alpha = (FILL_ALPHA * 255).roundToInt()
        canvas.drawPath(area, paint)
        paint.style = Paint.Style.STROKE
        paint.alpha = 255
        paint.strokeWidth = lineWidth
        paint.strokeCap = Paint.Cap.ROUND
        paint.strokeJoin = Paint.Join.ROUND
        canvas.drawPath(line, paint)
        return bitmap
    }

    private class TextPainter(private val context: Context, private val placeholder: Boolean) {
        private val text = WidgetText(context)

        fun width(value: String, size: Float): Float = text.width(value, size)

        fun fitScale(available: Float, widthAt: (scale: Float) -> Float): Float = text.fitScale(available, widthAt = widthAt)

        fun draw(value: String, style: TextStyle, maxWidth: Float = Float.MAX_VALUE): Bitmap {
            val fitted = text.ellipsized(value, style.size, maxWidth)
            val density = text.density
            val width = maxOf(1, ceil(text.width(fitted, style.size) * density).toInt())
            val height = maxOf(1, (style.lineBox * density).roundToInt())
            val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ALPHA_8)
            bitmap.density = context.resources.displayMetrics.densityDpi
            text.draw(Canvas(bitmap), fitted, style, left = 0f, top = 0f, placeholder = placeholder)
            return bitmap
        }
    }
}

/**
 * Matches JS `formatFiat`/`formatTrendLabel`: `BigDecimal(Double)` with HALF_UP equals `toFixed`,
 * ties included.
 */
class PriceFormatter(private val format: PriceWidgetConfig.Format) {

    /** Unsigned, without the symbol. */
    fun number(value: Double, places: Int = format.decimalPlaces): String {
        val fixed = fixed(value, places)
        val integer = fixed.substringBefore('.')
        val grouped = buildString {
            integer.forEachIndexed { index, digit ->
                if (index > 0 && (integer.length - index) % 3 == 0) append(format.thousandsSeparator)
                append(digit)
            }
        }
        val fraction = fixed.substringAfter('.', missingDelimiterValue = "")
        return if (fraction.isEmpty()) grouped else grouped + format.decimalSeparator + fraction
    }

    /** With the symbol on the currency's side: `$109,493.32`, `1 820 560,20 ₽`. */
    fun price(value: Double, places: Int = format.decimalPlaces): String {
        val number = number(value, places)
        return if (format.isSymbolLeading) format.symbol + number else "$number ${format.symbol}"
    }

    /** A K/M mantissa without grouping: `2166.4M`, `94,3K`. */
    fun abbreviated(value: Double): String {
        val magnitude = abs(value)
        val (divisor, suffix) = when {
            magnitude >= 1_000_000 -> 1_000_000.0 to "M"
            magnitude >= 1_000 -> 1_000.0 to "K"
            else -> 1.0 to ""
        }
        return fixed(magnitude / divisor, 1).replace(".", format.decimalSeparator) + suffix
    }

    /** Signed amount, unsigned percent: `+4,831.52 (10.46%)`. */
    fun change(series: PriceSeries): String = "${sign(series)}${number(series.change)} (${percent(series)})"

    /** `+10.46%` */
    fun percentChange(series: PriceSeries): String = sign(series) + percent(series)

    fun direction(series: PriceSeries): String = if (series.change < 0) "\u25BC" else "\u25B2"

    private fun sign(series: PriceSeries): String = if (series.change < 0) "-" else "+"

    private fun percent(series: PriceSeries): String = "${fixed(series.changePercent, 2)}%"

    private fun fixed(value: Double, places: Int): String =
        BigDecimal(abs(value)).setScale(maxOf(0, places), RoundingMode.HALF_UP).toPlainString()
}
