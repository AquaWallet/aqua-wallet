import SwiftUI
import WidgetKit

@main
struct AquaPriceWidgets: WidgetBundle {
  var body: some Widget {
    // Bundle order is the Lock Screen gallery order. A bundle can only include a widget
    // conditionally from iOS 16.1, and a widget without families can hide every widget in the
    // bundle, so the chart variant starts at 16.1.
    if #available(iOSApplicationExtension 16.1, *) {
      AquaPriceChartWidget()
    }
    AquaPriceWidget()
  }
}

struct AquaPriceWidget: Widget {
  /// Also names the shared config; keep in step with `PRICE_WIDGET_KIND` in `PriceWidgetSyncService`.
  static let kind = "AquaPriceWidget"

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: Self.kind, provider: PriceTimelineProvider()) { entry in
      PriceWidgetView(entry: entry)
    }
    // The gallery shows these before the app has shared its language, so they stay English.
    .configurationDisplayName("Bitcoin Price")
    .description("The Bitcoin price over the last 24 hours.")
    .supportedFamilies(families)
    .contentMarginsDisabledIfAvailable()
  }

  private var families: [WidgetFamily] {
    let homeScreen: [WidgetFamily] = [.systemSmall, .systemMedium]
    if #available(iOSApplicationExtension 16.0, *) {
      return homeScreen + [.accessoryCircular, .accessoryRectangular, .accessoryInline]
    }
    return homeScreen
  }
}

/// The Lock Screen's second rectangular layout. A widget has one layout per family, so the
/// chart variant needs its own kind.
@available(iOSApplicationExtension 16.0, *)
struct AquaPriceChartWidget: Widget {
  static let kind = "AquaPriceChartWidget"

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: Self.kind, provider: PriceTimelineProvider()) { entry in
      PriceWidgetView(entry: entry, lockScreenRectangular: .chart)
    }
    .configurationDisplayName("Bitcoin Price Chart")
    .description("The Bitcoin price chart over the last 24 hours.")
    .supportedFamilies([.accessoryRectangular])
    .contentMarginsDisabledIfAvailable()
  }
}

private extension WidgetConfiguration {
  func contentMarginsDisabledIfAvailable() -> some WidgetConfiguration {
    if #available(iOSApplicationExtension 17.0, *) {
      return contentMarginsDisabled()
    }
    return self
  }
}

struct PriceEntry: TimelineEntry {
  let date: Date
  let config: PriceWidgetConfig
  /// nil when neither a fetch nor the cache has data; the view then redacts the text and draws no chart.
  let series: PriceSeries?
}

struct PriceTimelineProvider: TimelineProvider {
  /// Also after a failed fetch: retries draw on the same daily reload budget as refreshes.
  private static let refreshInterval: TimeInterval = 15 * 60

  func placeholder(in context: Context) -> PriceEntry {
    PriceEntry(date: Date(), config: .fallback, series: nil)
  }

  func getSnapshot(in context: Context, completion: @escaping (PriceEntry) -> Void) {
    let config = PriceWidgetConfig.load()
    if context.isPreview {
      completion(PriceEntry(date: Date(), config: config,
                            series: PriceSeriesCache.load(for: config) ?? .sample))
      return
    }
    Task {
      completion(await Self.loadEntry(config))
    }
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<PriceEntry>) -> Void) {
    Task {
      let entry = await Self.loadEntry(PriceWidgetConfig.load())
      let next = Date().addingTimeInterval(Self.refreshInterval)
      completion(Timeline(entries: [entry], policy: .after(next)))
    }
  }

  private static func loadEntry(_ config: PriceWidgetConfig) async -> PriceEntry {
    do {
      let series = try await AnkaraPriceClient.fetchLastDay(config)
      PriceSeriesCache.save(series, for: config)
      return PriceEntry(date: Date(), config: config, series: series)
    } catch {
      // The last good series stays until a successful fetch replaces it, however old it is.
      return PriceEntry(date: Date(), config: config, series: PriceSeriesCache.load(for: config))
    }
  }
}
