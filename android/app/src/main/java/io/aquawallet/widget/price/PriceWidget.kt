package io.aquawallet.widget.price

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.util.Log
import androidx.annotation.RequiresApi
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

@RequiresApi(Build.VERSION_CODES.O)
open class PriceWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(context: Context, manager: AppWidgetManager, appWidgetIds: IntArray) {
        renderCached(context, appWidgetIds)
        PriceRefreshJobService.schedulePeriodic(context)
        PriceRefreshJobService.refreshNow(context)
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        manager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle,
    ) {
        renderCached(context, intArrayOf(appWidgetId))
    }

    /** Called per provider: the jobs stay while another provider still has widgets. */
    override fun onDisabled(context: Context) {
        if (PriceWidgetUpdater.widgetIds(context).isEmpty()) PriceRefreshJobService.cancelAll(context)
    }

    private fun renderCached(context: Context, appWidgetIds: IntArray) {
        val appContext = context.applicationContext
        val pending = goAsync()
        PriceWidgetUpdater.draw {
            try {
                PriceWidgetUpdater.renderCached(appContext, appWidgetIds)
            } finally {
                pending.finish()
            }
        }
    }

    companion object {
        fun reload(context: Context): Boolean =
            PriceWidgetUpdater.widgetIds(context).isEmpty() || PriceRefreshJobService.refreshNow(context)

        /** Restores the job if the system dropped it (e.g. force-stop); onUpdate won't. */
        fun ensurePeriodicRefresh(context: Context) {
            if (PriceWidgetUpdater.widgetIds(context).isEmpty()) return
            PriceRefreshJobService.schedulePeriodic(context)
        }
    }
}

@RequiresApi(Build.VERSION_CODES.O)
class PriceLockScreenPriceProvider : PriceWidgetProvider()

@RequiresApi(Build.VERSION_CODES.O)
class PriceLockScreenChartProvider : PriceWidgetProvider()

@RequiresApi(Build.VERSION_CODES.O)
class PriceLockScreenCircleProvider : PriceWidgetProvider()

@RequiresApi(Build.VERSION_CODES.O)
class PriceRefreshJobService : JobService() {
    /**
     * Runs the system still counts as active; a stopped or replaced run must not call jobFinished.
     * onStopJob gets a new JobParameters instance, so it removes by id.
     */
    private val activeRuns = ConcurrentHashMap<Int, JobParameters>()

    override fun onStartJob(params: JobParameters): Boolean {
        activeRuns[params.jobId] = params
        PriceWidgetUpdater.refresh(
            applicationContext,
            isActive = { activeRuns[params.jobId] === params },
            onDone = { if (activeRuns.remove(params.jobId, params)) jobFinished(params, false) },
        )
        return true
    }

    // No reschedule: the next periodic run or sync fetches again.
    override fun onStopJob(params: JobParameters): Boolean {
        activeRuns.remove(params.jobId)
        return false
    }

    companion object {
        private const val PERIODIC_JOB_ID = 327_001
        private const val REFRESH_NOW_JOB_ID = 327_002
        /** JobScheduler's minimum, and the iOS widget's interval. */
        private val REFRESH_INTERVAL = TimeUnit.MINUTES.toMillis(15)

        /** Idempotent: rescheduling would restart the period. */
        fun schedulePeriodic(context: Context) {
            val scheduler = scheduler(context)
            if (scheduler.getPendingJob(PERIODIC_JOB_ID) != null) return
            val job = JobInfo.Builder(PERIODIC_JOB_ID, component(context))
                .setPeriodic(REFRESH_INTERVAL)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .build()
            scheduler.schedule(job)
        }

        /** No network constraint: offline, it still redraws from the cache. */
        fun refreshNow(context: Context): Boolean {
            val job = JobInfo.Builder(REFRESH_NOW_JOB_ID, component(context))
                .setOverrideDeadline(0)
                .build()
            return scheduler(context).schedule(job) == JobScheduler.RESULT_SUCCESS
        }

        fun cancelAll(context: Context) {
            val scheduler = scheduler(context)
            scheduler.cancel(PERIODIC_JOB_ID)
            scheduler.cancel(REFRESH_NOW_JOB_ID)
        }

        private fun scheduler(context: Context) =
            context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler

        private fun component(context: Context) = ComponentName(context, PriceRefreshJobService::class.java)
    }
}

/**
 * Fetching and drawing use separate threads so a broadcast's redraw never waits on the network
 * (ANR). Each thread keeps its order, so results are drawn in fetch order.
 */
@RequiresApi(Build.VERSION_CODES.O)
object PriceWidgetUpdater {
    private const val TAG = "PriceWidgetUpdater"
    private val network = Executors.newSingleThreadExecutor()
    private val drawing = Executors.newSingleThreadExecutor()

    fun draw(task: () -> Unit) = drawing.runLogged(task)

    /**
     * An uncaught exception would kill the wallet's process. Exception, not RuntimeException: Kotlin
     * doesn't force catching checked ones like JSONException.
     */
    private fun ExecutorService.runLogged(task: () -> Unit) {
        execute {
            try {
                task()
            } catch (error: Exception) {
                Log.e(TAG, "Price widget update failed", error)
            }
        }
    }

    /** Every provider's widgets: they share one config, cache and refresh. */
    fun widgetIds(context: Context): IntArray {
        val manager = AppWidgetManager.getInstance(context)
        val providers = listOf(PriceWidgetProvider::class.java) + LockScreenStyle.entries.map { it.provider }
        return providers.flatMap { manager.getAppWidgetIds(ComponentName(context, it)).asList() }.toIntArray()
    }

    /** [onDone] runs exactly once. */
    fun refresh(context: Context, isActive: () -> Boolean, onDone: () -> Unit) {
        network.runLogged {
            var handedOver = false
            try {
                val ids = widgetIds(context)
                if (!isActive() || ids.isEmpty()) return@runLogged
                val config = PriceWidgetConfig.load(context)
                val fetched = try {
                    AnkaraPriceClient.fetchLastDay(config)
                } catch (error: IOException) {
                    Log.w(TAG, "Could not fetch prices; showing the last ones", error)
                    null
                }
                draw {
                    try {
                        // Stopped, or the config (e.g. currency) changed during the fetch.
                        if (!isActive() || PriceWidgetConfig.load(context) != config) return@draw
                        val series = fetched?.also { PriceSeriesCache.save(context, it, config) }
                            ?: PriceSeriesCache.load(context, config)
                        render(context, ids, PriceEntry(config, series))
                    } finally {
                        onDone()
                    }
                }
                handedOver = true
            } finally {
                if (!handedOver) onDone()
            }
        }
    }

    /** Blocks; call it from [draw]. */
    fun renderCached(context: Context, ids: IntArray) {
        val config = PriceWidgetConfig.load(context)
        render(context, ids, PriceEntry(config, PriceSeriesCache.load(context, config)))
    }

    private fun render(context: Context, ids: IntArray, entry: PriceEntry) {
        val manager = AppWidgetManager.getInstance(context)
        for (id in ids) {
            val options = manager.getAppWidgetOptions(id)
            // Null info: the widget was deleted since its id was read.
            val provider = manager.getAppWidgetInfo(id)?.provider ?: continue
            val style = LockScreenStyle.of(provider)
            val views = if (style != null) {
                PriceLockScreenRenderer.views(context, options, entry, style)
            } else {
                PriceWidgetRenderer.views(context, options, entry)
            }
            manager.updateAppWidget(id, views)
        }
    }
}

data class PriceEntry(
    val config: PriceWidgetConfig,
    val series: PriceSeries?,
)
