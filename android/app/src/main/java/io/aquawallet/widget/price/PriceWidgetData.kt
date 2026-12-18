package io.aquawallet.widget.price

import android.content.Context
import android.os.Build
import androidx.annotation.RequiresApi
import io.aquawallet.widget.WidgetPreferences
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.Duration
import java.time.Instant
import java.time.OffsetDateTime
import java.time.format.DateTimeParseException
import kotlin.math.sin

/** Must match `PRICE_WIDGET_KIND` in `PriceWidgetSyncService`. */
const val PRICE_WIDGET_KIND = "AquaPriceWidget"

/** Must match `UPDATED_TIME` in `PriceWidgetSyncService`. */
const val UPDATED_TIME = "{time}"

/** Keep in step with the TypeScript and iOS `PriceWidgetConfig`. */
data class PriceWidgetConfig(
    val ankaraBaseUrl: String,
    val currency: String,
    val format: Format,
    val title: String,
    val updated: String,
) {
    data class Format(
        val symbol: String,
        val isSymbolLeading: Boolean,
        val thousandsSeparator: String,
        val decimalSeparator: String,
        val decimalPlaces: Int,
    )

    companion object {
        /** Until the app shares its config; checked by priceWidgetFallback.test.ts. */
        val fallback = PriceWidgetConfig(
            ankaraBaseUrl = "https://ankara.aquabtc.com",
            currency = "USD",
            format = Format(
                symbol = "$",
                isSymbolLeading = true,
                thousandsSeparator = ",",
                decimalSeparator = ".",
                decimalPlaces = 2,
            ),
            title = "Bitcoin Price",
            updated = "1D · Updated {time}",
        )

        fun load(context: Context): PriceWidgetConfig {
            val key = WidgetPreferences.configKey(PRICE_WIDGET_KIND)
            val json = WidgetPreferences.get(context).getString(key, null) ?: return fallback
            return try {
                fromJson(JSONObject(json))
            } catch (error: JSONException) {
                fallback
            }
        }

        private fun fromJson(json: JSONObject): PriceWidgetConfig {
            val format = json.getJSONObject("format")
            val strings = json.getJSONObject("strings")
            return PriceWidgetConfig(
                ankaraBaseUrl = json.getString("ankaraBaseUrl"),
                currency = json.getString("currency"),
                format = Format(
                    symbol = format.getString("symbol"),
                    isSymbolLeading = format.getBoolean("isSymbolLeading"),
                    thousandsSeparator = format.getString("thousandsSeparator"),
                    decimalSeparator = format.getString("decimalSeparator"),
                    decimalPlaces = format.getInt("decimalPlaces"),
                ),
                title = strings.getString("title"),
                // Optional: a config saved by an older app version stays until the app runs again.
                updated = strings.optString("updated", fallback.updated),
            )
        }
    }
}

/** `updatedAt`: the newest price's time in epoch milliseconds; null for the sample and older caches. */
data class PriceSeries(
    val currency: String,
    val points: List<Double>,
    val start: Double,
    val updatedAt: Long? = null,
) {
    val latest: Double get() = points.lastOrNull() ?: start
    val change: Double get() = latest - start
    val changePercent: Double get() = if (start > 0) change / start * 100 else 0.0

    companion object {
        val sample: PriceSeries = run {
            val points = (0 until 144).map { i ->
                val x = i.toDouble()
                100_000 + 2_000 * sin(x / 9) + 1_200 * sin(x / 3.7) + 25 * x
            }
            PriceSeries(currency = "USD", points = points, start = points[0])
        }
    }
}

class PriceSeriesException(message: String) : IOException(message)

/** Only `/last-day/` honours `?currency=`; an unsupported code gets 200 with `[]`, so empty is an error. */
@RequiresApi(Build.VERSION_CODES.O)
object AnkaraPriceClient {
    private val day = Duration.ofHours(24)
    private val sampleInterval = Duration.ofMinutes(10)
    private const val TIMEOUT_MS = 15_000

    private data class Point(val date: Instant, val price: Double)

    fun fetchLastDay(config: PriceWidgetConfig): PriceSeries {
        val currency = URLEncoder.encode(config.currency, "UTF-8")
        val url = URL("${config.ankaraBaseUrl}/api/v1/prices/last-day/?currency=$currency")
        val connection = url.openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = TIMEOUT_MS
            connection.readTimeout = TIMEOUT_MS
            val status = connection.responseCode
            if (status != HttpURLConnection.HTTP_OK) throw PriceSeriesException("HTTP $status")
            val body = connection.inputStream.bufferedReader().use { it.readText() }
            return series(parseRows(body), config.currency)
        } finally {
            connection.disconnect()
        }
    }

    private fun parseRows(body: String): List<Pair<String, String>> = try {
        val rows = JSONArray(body)
        (0 until rows.length()).map { index ->
            val row = rows.getJSONObject(index)
            row.getString("timestamp") to row.getString("price")
        }
    } catch (error: JSONException) {
        throw PriceSeriesException("Unexpected Ankara response")
    }

    private fun series(rows: List<Pair<String, String>>, currency: String): PriceSeries {
        val prices = rows
            .mapNotNull { (timestamp, price) ->
                val date = parseDate(timestamp) ?: return@mapNotNull null
                val value = price.toDoubleOrNull()
                if (value == null || !value.isFinite() || value <= 0) null else Point(date, value)
            }
            .sortedBy { it.date }
        val newest = prices.lastOrNull() ?: throw PriceSeriesException("No prices")

        val startTarget = newest.date.minus(day)
        val start = prices.firstOrNull { it.date >= startTarget } ?: prices[0]

        val sampled = mutableListOf<Point>()
        for (point in prices) {
            if (point.date < start.date) continue
            val last = sampled.lastOrNull()
            if (last != null && Duration.between(last.date, point.date) < sampleInterval) continue
            sampled.add(point)
        }
        if (sampled.last().date != newest.date) sampled.add(newest)

        return PriceSeries(
            currency = currency,
            points = sampled.map { it.price },
            start = start.price,
            updatedAt = newest.date.toEpochMilli(),
        )
    }

    private fun parseDate(value: String): Instant? = try {
        OffsetDateTime.parse(value).toInstant()
    } catch (error: DateTimeParseException) {
        null
    }
}

object PriceSeriesCache {
    private const val KEY = "priceWidget.lastSeries"

    fun load(context: Context, config: PriceWidgetConfig): PriceSeries? {
        val json = WidgetPreferences.get(context).getString(KEY, null) ?: return null
        return try {
            val entry = JSONObject(json)
            val series = entry.getJSONObject("series")
            val points = series.getJSONArray("points")
            val cached = PriceSeries(
                currency = series.getString("currency"),
                points = (0 until points.length()).map { points.getDouble(it) },
                start = series.getDouble("start"),
                updatedAt = if (series.has("updatedAt")) series.getLong("updatedAt") else null,
            )
            val matches = entry.getString("ankaraBaseUrl") == config.ankaraBaseUrl &&
                cached.currency == config.currency
            if (matches) cached else null
        } catch (error: JSONException) {
            null
        }
    }

    fun save(context: Context, series: PriceSeries, config: PriceWidgetConfig) {
        val entry = JSONObject()
            .put("ankaraBaseUrl", config.ankaraBaseUrl)
            .put(
                "series",
                JSONObject()
                    .put("currency", series.currency)
                    .put("points", JSONArray(series.points))
                    .put("start", series.start)
                    .put("updatedAt", series.updatedAt),
            )
        // commit, not apply: the process can be cached as soon as the job ends.
        WidgetPreferences.get(context).edit().putString(KEY, entry.toString()).commit()
    }
}
