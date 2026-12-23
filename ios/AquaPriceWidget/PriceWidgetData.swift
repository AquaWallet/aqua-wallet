import Foundation

/// Keep in step with the TypeScript and Android `PriceWidgetConfig`.
struct PriceWidgetConfig: Codable, Equatable {
  struct Format: Codable, Equatable {
    let symbol: String
    let isSymbolLeading: Bool
    let thousandsSeparator: String
    let decimalSeparator: String
    let decimalPlaces: Int
  }

  let ankaraBaseUrl: String
  let currency: String
  let format: Format

  /// Used until the app has run once with the widget installed, e.g. right after an update.
  static let fallback = PriceWidgetConfig(
    ankaraBaseUrl: "https://ankara.aquabtc.com",
    currency: "USD",
    format: Format(symbol: "$", isSymbolLeading: true, thousandsSeparator: ",",
                   decimalSeparator: ".", decimalPlaces: 2)
  )

  static func load() -> PriceWidgetConfig {
    let key = WidgetAppGroup.configKey(forKind: AquaPriceWidget.kind)
    guard let json = WidgetAppGroup.defaults?.string(forKey: key),
          let config = try? JSONDecoder().decode(PriceWidgetConfig.self, from: Data(json.utf8))
    else { return .fallback }
    return config
  }
}

/// The last 24h of BTC prices in one currency, oldest first.
struct PriceSeries: Codable, Equatable {
  let currency: String
  let points: [Double]
  /// The price the 24h change is measured from.
  let start: Double

  var latest: Double { points.last ?? start }
  var change: Double { latest - start }
  var changePercent: Double { start > 0 ? change / start * 100 : 0 }

  /// Gallery preview data, and the shape of the redacted text while there is no data yet.
  static let sample: PriceSeries = {
    let rises: [Double] = [
      0, 735.14, 824.58, 761.15, 611.93, 717.34, 524.77, 520.21,
      437.62, 441.27, 675.82, 858.35, 658.93, 536.18, 1559.26, 1572.95,
      1652.35, 1703.01, 1579.34, 1490.81, 1227.51, 1352.55, 1300.53, 1518.65,
      1602.61, 1513.63, 1308.74, 1202.42, 1257.18, 1005.74, 1211.09, 1366.69,
      1571.13, 1572.5, 1761.87, 1923.41, 2150.66, 2162.07, 1891.01, 1787.43,
      1798.83, 2032.93, 2187.17, 2246.94, 2259.72, 1587.56, 1803.85, 2288.01,
      2323.15, 2566.83, 2805.49, 2950.14, 3107.57, 3350.34, 3371.33, 3303.34,
      3452.1, 3560.7, 3801.64, 3910.71, 3891.08, 3920.75, 4090.5, 4105.1,
      4104.19, 3960.45, 3934.89, 3662.47, 3400.99, 3582.61, 3339.84, 3276.41,
      3383.19, 3296.49, 3391.86, 3393.23, 3333.91, 3211.62, 3341.67, 3198.84,
      3354.9, 3304.25, 3508.68, 3422.89, 3580.33, 3813.05, 3766.05, 3771.07,
      3956.8, 4195.45, 4179.48, 4268.01, 4280.33, 4090.5, 4019.77, 4190.89,
    ]
    let points = rises.map { 100_000 + $0 }
    return PriceSeries(currency: "USD", points: points, start: points[0])
  }()
}

enum PriceSeriesError: Error {
  case badURL
  case httpStatus(Int)
  case empty
}

/// Ankara's `/last-day/` is the one price endpoint that honours `?currency=`; it answers an
/// unsupported code with 200 and an empty list, so emptiness is the error signal.
enum AnkaraPriceClient {
  private static let day: TimeInterval = 24 * 60 * 60
  private static let sampleInterval: TimeInterval = 10 * 60

  private struct Row: Decodable {
    let timestamp: String
    let price: String
  }

  private static let fractionalFormatter: ISO8601DateFormatter = {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter
  }()

  private static let wholeSecondFormatter = ISO8601DateFormatter()

  static func fetchLastDay(_ config: PriceWidgetConfig) async throws -> PriceSeries {
    guard var components = URLComponents(string: config.ankaraBaseUrl) else {
      throw PriceSeriesError.badURL
    }
    components.path += "/api/v1/prices/last-day/"
    components.queryItems = [URLQueryItem(name: "currency", value: config.currency)]
    guard let url = components.url else { throw PriceSeriesError.badURL }

    var request = URLRequest(url: url)
    request.timeoutInterval = 15
    let (data, response) = try await URLSession.shared.data(for: request)
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    guard status == 200 else { throw PriceSeriesError.httpStatus(status) }

    let rows = try JSONDecoder().decode([Row].self, from: data)
    return try series(from: rows, currency: config.currency)
  }

  private static func series(from rows: [Row], currency: String) throws -> PriceSeries {
    let prices = rows
      .compactMap { row -> (date: Date, price: Double)? in
        guard let date = parseDate(row.timestamp),
              let price = Double(row.price), price.isFinite, price > 0
        else { return nil }
        return (date, price)
      }
      .sorted { $0.date < $1.date }
    guard let newest = prices.last else { throw PriceSeriesError.empty }

    let startTarget = newest.date.addingTimeInterval(-day)
    let start = prices.first { $0.date >= startTarget } ?? prices[0]

    var sampled: [(date: Date, price: Double)] = []
    for point in prices where point.date >= start.date {
      if let last = sampled.last, point.date.timeIntervalSince(last.date) < sampleInterval {
        continue
      }
      sampled.append(point)
    }
    if sampled.last?.date != newest.date {
      sampled.append(newest)
    }

    return PriceSeries(currency: currency, points: sampled.map(\.price), start: start.price)
  }

  private static func parseDate(_ value: String) -> Date? {
    fractionalFormatter.date(from: value) ?? wholeSecondFormatter.date(from: value)
  }
}

enum PriceSeriesCache {
  private static let key = "priceWidget.lastSeries"

  private struct Entry: Codable {
    let ankaraBaseUrl: String
    let series: PriceSeries
  }

  static func load(for config: PriceWidgetConfig) -> PriceSeries? {
    guard let data = WidgetAppGroup.defaults?.data(forKey: key),
          let entry = try? JSONDecoder().decode(Entry.self, from: data),
          entry.ankaraBaseUrl == config.ankaraBaseUrl,
          entry.series.currency == config.currency
    else { return nil }
    return entry.series
  }

  static func save(_ series: PriceSeries, for config: PriceWidgetConfig) {
    let entry = Entry(ankaraBaseUrl: config.ankaraBaseUrl, series: series)
    guard let data = try? JSONEncoder().encode(entry) else { return }
    WidgetAppGroup.defaults?.set(data, forKey: key)
  }
}
