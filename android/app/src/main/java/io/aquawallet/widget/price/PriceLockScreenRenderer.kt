package io.aquawallet.widget.price

import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import android.os.Build
import android.os.Bundle
import android.text.format.DateUtils
import android.view.View
import android.widget.RemoteViews
import androidx.annotation.RequiresApi
import io.aquawallet.R
import kotlin.math.ceil
import kotlin.math.roundToInt

/** One provider per style, so each gets its own entry and preview in the widget picker. */
@RequiresApi(Build.VERSION_CODES.O)
enum class LockScreenStyle(val provider: Class<out PriceWidgetProvider>) {
    PRICE(PriceLockScreenPriceProvider::class.java),
    CHART(PriceLockScreenChartProvider::class.java),
    CIRCLE(PriceLockScreenCircleProvider::class.java);

    companion object {
        fun of(provider: ComponentName): LockScreenStyle? = entries.firstOrNull { it.provider.name == provider.className }
    }
}

/** The hub's one-, two- and three-row cells are 212, ~439 and ~665 dp tall; the cut-offs sit between them. */
private enum class LockScreenSize {
    S, M, L;

    companion object {
        fun forHeight(height: Float): LockScreenSize = when {
            height < 326f -> S
            height < 552f -> M
            else -> L
        }
    }
}

/**
 * Draws the same design on the Home Screen as on the lock screen. Lays each style out at the
 * widget's size in dp, with the design's sizes, shrinking text that doesn't fit. Each drawn block
 * is one ARGB image: the text needs the design's shadows.
 */
@RequiresApi(Build.VERSION_CODES.O)
object PriceLockScreenRenderer {
    fun views(context: Context, options: Bundle, entry: PriceEntry, style: LockScreenStyle): RemoteViews {
        val (landscape, portrait) = PriceWidgetHost.sizes(options)
        if (landscape == portrait) return views(context, landscape, entry, style)
        return RemoteViews(views(context, landscape, entry, style), views(context, portrait, entry, style))
    }

    private fun views(context: Context, size: SizeDp, entry: PriceEntry, style: LockScreenStyle): RemoteViews {
        val views = RemoteViews(context.packageName, R.layout.price_widget_lock_screen)
        views.setOnClickPendingIntent(android.R.id.background, PriceWidgetHost.openApp(context))
        val blocks = blocks(context, size, entry, style)
        // Cleared without data: the host applies an update onto the views it already shows.
        val description = entry.series?.let {
            val formatter = PriceFormatter(entry.config.format)
            "${formatter.price(it.latest)}, ${formatter.change(it)}"
        }
        for (id in BLOCK_IDS) {
            val bitmap = blocks[id]
            if (bitmap == null) {
                views.setViewVisibility(id, View.GONE)
                continue
            }
            views.setImageViewBitmap(id, bitmap)
            views.setViewVisibility(id, View.VISIBLE)
            views.setContentDescription(id, if (id == R.id.price_lock_screen_chart) null else description)
        }
        return views
    }

    /** Keyed by the layout's image view ids; a null block hides its view. */
    private fun blocks(context: Context, size: SizeDp, entry: PriceEntry, style: LockScreenStyle): Map<Int, Bitmap?> {
        val painter = Painter(context, entry, LockScreenSize.forHeight(size.height))
        return when (style) {
            LockScreenStyle.PRICE -> mapOf(R.id.price_lock_screen_center to painter.price(size))
            LockScreenStyle.CIRCLE -> mapOf(R.id.price_lock_screen_center to painter.circle(size))
            LockScreenStyle.CHART -> mapOf(
                R.id.price_lock_screen_header to painter.chartHeader(size),
                R.id.price_lock_screen_chart to painter.chart(size),
            )
        }
    }

    private class Painter(private val context: Context, entry: PriceEntry, private val size: LockScreenSize) {
        private val text = WidgetText(context)
        private val metaText = WidgetText(context, InterWeight.MEDIUM)
        /** The design leaves tabular figures off its 40pt prices only. */
        private val largePriceText = WidgetText(context, tabular = false)
        private val density = text.density
        private val placeholder = entry.series == null
        private val series = entry.series ?: PriceSeries.sample
        private val config = entry.config
        private val formatter = PriceFormatter(config.format)
        private val textColor = context.getColor(R.color.price_widget_lock_screen_text)

        /** The direction and price, then the change from M and the update time on L; centred. */
        fun price(widget: SizeDp): Bitmap {
            val available = widget.width - 2 * PADDING
            val direction = formatter.direction(series)
            val price = formatter.price(series.latest)
            val rowScale = text.fitScale(available, PRICE_ROW_MINIMUM_SCALE) { scale ->
                text.width(direction, PRICE_DIRECTION.size * scale) + ROW_GAP * scale +
                    largePriceText.width(price, PRICE.size * scale)
            }
            val directionStyle = PRICE_DIRECTION.shrunk(rowScale)
            val priceStyle = PRICE.shrunk(rowScale)
            val directionWidth = text.width(direction, directionStyle.size)
            val gap = ROW_GAP * rowScale
            val priceMax = rowWidths(directionWidth, gap, largePriceText.width(price, priceStyle.size), available).second
            val rowWidth = directionWidth + gap + priceMax

            val change = if (size != LockScreenSize.S) line(formatter.change(series), PRICE_CHANGE, available) else null
            val meta = if (size == LockScreenSize.L) updatedLine() else null
            val metaWidth = meta?.let { minOf(available, metaText.width(it, META.size)) } ?: 0f

            val width = maxOf(rowWidth, change?.width ?: 0f, metaWidth)
            val height = priceStyle.lineBox +
                (change?.let { STACK_GAP + it.style.lineBox } ?: 0f) +
                (meta?.let { STACK_GAP + META.lineBox } ?: 0f)
            return shadowed(width, height) { canvas ->
                val rowLeft = (width - rowWidth) / 2
                val directionTop = (priceStyle.lineBox - directionStyle.lineBox) / 2
                draw(canvas, direction, directionStyle, rowLeft, directionTop)
                draw(canvas, price, priceStyle, rowLeft + directionWidth + gap, 0f, maxWidth = priceMax, font = largePriceText)
                var top = priceStyle.lineBox + STACK_GAP
                if (change != null) {
                    draw(canvas, change, (width - change.width) / 2, top)
                    top += change.style.lineBox + STACK_GAP
                }
                if (meta != null) {
                    metaText.paint.color = textColor
                    metaText.paint.alpha = (META_ALPHA * 255).roundToInt()
                    metaText.draw(canvas, meta, META, (width - metaWidth) / 2, top, placeholder, maxWidth = metaWidth)
                }
            }
        }

        /** The price and percent on one line on S; the price above the full change from M. */
        fun chartHeader(widget: SizeDp): Bitmap {
            val available = widget.width - 2 * PADDING
            val price = formatter.price(series.latest)
            return if (size == LockScreenSize.S) {
                val percent = formatter.percentChange(series)
                val rowWidth = { value: String, s: Float ->
                    text.width(value, CHART_S_PRICE.size * s) + ROW_GAP * s + text.width(percent, CHART_S_PERCENT.size * s)
                }
                val headerPrice = if (rowWidth(price, WidgetText.MINIMUM_SCALE) <= available) {
                    price
                } else {
                    formatter.price(series.latest, places = 0)
                }
                val scale = text.fitScale(available) { s -> rowWidth(headerPrice, s) }
                val priceStyle = CHART_S_PRICE.shrunk(scale)
                val percentStyle = CHART_S_PERCENT.shrunk(scale)
                val gap = ROW_GAP * scale
                val (priceMax, percentMax) = rowWidths(
                    text.width(headerPrice, priceStyle.size), gap, text.width(percent, percentStyle.size), available,
                )
                val percentLeft = priceMax + gap
                shadowed(percentLeft + percentMax, priceStyle.lineBox) { canvas ->
                    draw(canvas, headerPrice, priceStyle, 0f, 0f, maxWidth = priceMax)
                    val percentTop = (priceStyle.lineBox - percentStyle.lineBox) / 2
                    draw(canvas, percent, percentStyle, percentLeft, percentTop, maxWidth = percentMax)
                }
            } else {
                val (priceBase, changeBase) = if (size == LockScreenSize.M) CHART_M else CHART_L
                val priceLine = line(price, priceBase, available, if (size == LockScreenSize.L) largePriceText else text)
                val change = line(formatter.change(series), changeBase, available)
                val height = priceLine.style.lineBox + HEADER_GAP + change.style.lineBox
                shadowed(maxOf(priceLine.width, change.width), height) { canvas ->
                    draw(canvas, priceLine, 0f, 0f)
                    draw(canvas, change, 0f, priceLine.style.lineBox + HEADER_GAP)
                }
            }
        }

        /** Fills the widget below the header, inside the padding; none without data. */
        fun chart(widget: SizeDp): Bitmap? {
            val points = series.points.takeUnless { placeholder } ?: return null
            val header = when (size) {
                LockScreenSize.S -> CHART_S_PRICE.lineBox
                LockScreenSize.M -> CHART_M.first.lineBox + HEADER_GAP + CHART_M.second.lineBox
                LockScreenSize.L -> CHART_L.first.lineBox + HEADER_GAP + CHART_L.second.lineBox
            }
            val width = (widget.width - 2 * PADDING) * density
            val height = (widget.height - 2 * PADDING - header - CHART_GAP) * density
            if (width < 1 || height < 1) return null
            val bitmap = bitmap(width, height)
            val lineWidth = PriceChart.LINE_WIDTH * density
            val (line, area) = PriceChart.paths(points, bitmap.width.toFloat(), bitmap.height.toFloat(), lineWidth)
                ?: return bitmap
            val canvas = Canvas(bitmap)
            val fill = context.getColor(R.color.price_widget_lock_screen_chart_fill)
            val paint = Paint(Paint.ANTI_ALIAS_FLAG)
            paint.shader = LinearGradient(
                0f, height * FILL_TOP, 0f, height * FILL_BOTTOM,
                fill, fill and 0x00FFFFFF, Shader.TileMode.CLAMP,
            )
            canvas.drawPath(area, paint)
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = lineWidth
            paint.strokeCap = Paint.Cap.ROUND
            paint.strokeJoin = Paint.Join.ROUND
            paint.shader = LinearGradient(
                0f, 0f, width, 0f,
                context.getColor(R.color.price_widget_lock_screen_chart_line_start),
                context.getColor(R.color.price_widget_lock_screen_chart_line_end),
                Shader.TileMode.CLAMP,
            )
            canvas.drawPath(line, paint)
            return bitmap
        }

        /** "BTC", the direction and the whole price on a grey disc, which keeps it readable without shadows. */
        fun circle(widget: SizeDp): Bitmap {
            val diameter = minOf(CIRCLE_DIAMETERS.getValue(size), widget.width, widget.height)
            val factor = diameter / CIRCLE_DIAMETERS.getValue(LockScreenSize.S)
            val bitmap = bitmap(diameter * density, diameter * density)
            val canvas = Canvas(bitmap)
            val radius = diameter / 2 * density
            val disc = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = context.getColor(R.color.price_widget_lock_screen_circle) }
            canvas.drawCircle(radius, radius, radius, disc)

            val tickerStyle = CIRCLE_TICKER.scaled(factor)
            val directionStyle = CIRCLE_DIRECTION.scaled(factor)
            val direction = formatter.direction(series)
            val tickerWidth = text.width(TICKER, tickerStyle.size)
            val gap = ROW_GAP * factor
            val rowWidth = tickerWidth + gap + text.width(direction, directionStyle.size)

            // iOS pads its circular price by 3 on each side.
            val available = diameter - 2 * CIRCLE_PADDING * factor
            val base = CIRCLE_PRICE.scaled(factor)
            val whole = formatter.number(series.latest, places = 0)
            val number = if (text.width(whole, base.size) <= available) whole else formatter.abbreviated(series.latest)
            val price = line(number, base, available)

            val top = (diameter - tickerStyle.lineBox - price.style.lineBox) / 2
            val rowLeft = (diameter - rowWidth) / 2
            draw(canvas, TICKER, tickerStyle, rowLeft, top)
            draw(canvas, direction, directionStyle, rowLeft + tickerWidth + gap, top + (tickerStyle.lineBox - directionStyle.lineBox) / 2)
            draw(canvas, price, (diameter - price.width) / 2, top + tickerStyle.lineBox)
            return bitmap
        }

        /**
         * `1D · Updated 11:22 AM`, with the date (`Nov 4, 11:22 AM`) once the latest point is from an
         * earlier day; in the device's locale, time zone and 12/24-hour format. Just the period
         * without a time.
         */
        private fun updatedLine(): String {
            val updatedAt = series.updatedAt
            val template = config.updated
            if (updatedAt == null) return template.substringBefore(UPDATED_TIME).trimEnd(' ', '·')
            var flags = DateUtils.FORMAT_SHOW_TIME
            if (!DateUtils.isToday(updatedAt)) flags = flags or DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_ABBREV_MONTH
            return template.replace(UPDATED_TIME, DateUtils.formatDateTime(context, updatedAt, flags))
        }

        private fun rowWidths(first: Float, gap: Float, second: Float, available: Float): Pair<Float, Float> {
            if (first + gap + second <= available) return first to second
            val firstMax = minOf(available, first)
            return firstMax to available - firstMax - gap
        }

        /** Shrunk to fit `available`, and cut off past it at the smallest scale. */
        private fun line(value: String, base: TextStyle, available: Float, font: WidgetText = text): Line {
            val style = base.shrunk(font.fitScale(available) { s -> font.width(value, base.size * s) })
            return Line(value, style, minOf(available, font.width(value, style.size)), font)
        }

        private fun draw(canvas: Canvas, line: Line, left: Float, top: Float) =
            draw(canvas, line.value, line.style, left, top, maxWidth = line.width, font = line.font)

        private fun draw(
            canvas: Canvas,
            value: String,
            style: TextStyle,
            left: Float,
            top: Float,
            maxWidth: Float = Float.MAX_VALUE,
            font: WidgetText = text,
        ) {
            font.paint.color = textColor
            font.draw(canvas, value, style, left, top, placeholder, maxWidth)
        }

        /**
         * Draws `width` x `height` dp of content inset by [SHADOW_INSET], then puts the design's
         * drop shadows under it the way CSS does: blurred copies of the content's alpha.
         */
        private fun shadowed(width: Float, height: Float, content: (Canvas) -> Unit): Bitmap {
            val inset = SHADOW_INSET * density
            val layer = bitmap(width * density + 2 * inset, height * density + 2 * inset)
            Canvas(layer).apply {
                translate(inset, inset)
                content(this)
            }
            if (placeholder) return layer

            val result = Bitmap.createBitmap(layer.width, layer.height, Bitmap.Config.ARGB_8888)
            result.density = layer.density
            val canvas = Canvas(result)
            for (shadow in SHADOWS) {
                val offset = IntArray(2)
                val blur = Paint().apply { maskFilter = BlurMaskFilter(shadow.radius(density), BlurMaskFilter.Blur.NORMAL) }
                val alpha = layer.extractAlpha(blur, offset)
                val tint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = shadow.color }
                canvas.drawBitmap(alpha, offset[0].toFloat(), offset[1] + shadow.offsetY * density, tint)
                alpha.recycle()
            }
            canvas.drawBitmap(layer, 0f, 0f, null)
            layer.recycle()
            return result
        }

        private fun bitmap(width: Float, height: Float): Bitmap =
            Bitmap.createBitmap(maxOf(1, ceil(width).toInt()), maxOf(1, ceil(height).toInt()), Bitmap.Config.ARGB_8888)
                .apply { density = context.resources.displayMetrics.densityDpi }
    }

    private data class Line(val value: String, val style: TextStyle, val width: Float, val font: WidgetText)

    /** A Figma drop shadow in dp; its blur is CSS's, twice the Gaussian sigma. */
    private data class Shadow(val offsetY: Float, val blur: Float, val color: Int) {
        /** The inverse of `BlurMaskFilter`'s radius-to-sigma conversion (0.57735 r + 0.5), in px. */
        fun radius(density: Float): Float = maxOf(MIN_BLUR_RADIUS, (blur * density / 2 - 0.5f) / 0.57735f)
    }

    private val BLOCK_IDS = intArrayOf(R.id.price_lock_screen_center, R.id.price_lock_screen_header, R.id.price_lock_screen_chart)

    private const val PADDING = 16f
    private const val ROW_GAP = 4f
    private const val STACK_GAP = 8f
    private const val HEADER_GAP = 4f
    private const val CHART_GAP = 8f
    /** Room around shadowed text for its blur; `price_widget_lock_screen_header_margin` is the padding less this. */
    private const val SHADOW_INSET = 5f
    private const val MIN_BLUR_RADIUS = 0.01f
    private const val META_ALPHA = 0.8f
    private const val CIRCLE_PADDING = 3f
    private const val PRICE_ROW_MINIMUM_SCALE = 0.3f
    private const val TICKER = "BTC"
    /** The design's fill runs from 9.7% to 104.4% of the chart's height. */
    private const val FILL_TOP = 0.097f
    private const val FILL_BOTTOM = 1.044f

    private val PRICE_DIRECTION = TextStyle(24f, 29f)
    private val PRICE = TextStyle(40f, 48f)
    private val PRICE_CHANGE = TextStyle(24f, 29f)
    private val META = TextStyle(14f, 16f)
    private val CHART_S_PRICE = TextStyle(20f, 24f)
    private val CHART_S_PERCENT = TextStyle(12f, 15f)
    private val CHART_M = TextStyle(30f, 36f) to TextStyle(18f, 22f)
    private val CHART_L = TextStyle(40f, 48f) to TextStyle(20f, 24f)
    /** Sized for the S disc; M and L scale all of it with the diameter. */
    private val CIRCLE_TICKER = TextStyle(18f, 22f)
    private val CIRCLE_DIRECTION = TextStyle(10f, 12f)
    private val CIRCLE_PRICE = TextStyle(20f, 24f)
    private val CIRCLE_DIAMETERS = mapOf(LockScreenSize.S to 105f, LockScreenSize.M to 181f, LockScreenSize.L to 253f)

    private val SHADOWS = listOf(
        Shadow(offsetY = 1f, blur = 1f, color = 0x59000000),
        Shadow(offsetY = 0f, blur = 3f, color = 0x73000000),
    )
}
