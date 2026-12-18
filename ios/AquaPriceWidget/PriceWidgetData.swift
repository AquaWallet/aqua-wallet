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

  struct Strings: Codable, Equatable {
    let title: String
  }

  let ankaraBaseUrl: String
  let currency: String
  let format: Format
  let strings: Strings

  /// Used until the app has run once with the widget installed, e.g. right after an update.
  static let fallback = PriceWidgetConfig(
    ankaraBaseUrl: "https://ankara.aquabtc.com",
    currency: "USD",
    format: Format(symbol: "$", isSymbolLeading: true, thousandsSeparator: ",",
                   decimalSeparator: ".", decimalPlaces: 2),
    strings: Strings(title: "Bitcoin Price")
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
    let points = (0..<144).map { i -> Double in
      let x = Double(i)
      return 100_000 + 2_000 * sin(x / 9) + 1_200 * sin(x / 3.7) + 25 * x
    }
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
