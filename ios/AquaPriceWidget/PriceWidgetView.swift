import SwiftUI
import UIKit
import WidgetKit

struct PriceWidgetView: View {
  @Environment(\.widgetFamily) private var family
  let entry: PriceEntry
  var lockScreenRectangular = LockScreenRectangularStyle.price

  private var series: PriceSeries { entry.series ?? .sample }
  /// Empty without data: the sample only gives the redacted text its shape, never a fake chart.
  private var chartPoints: [Double] { entry.series?.points ?? [] }
  private var formatter: PriceFormatter { PriceFormatter(format: entry.config.format) }

  private var isLockScreen: Bool {
    guard #available(iOSApplicationExtension 16.0, *) else { return false }
    return [.accessoryCircular, .accessoryRectangular, .accessoryInline].contains(family)
  }

  var body: some View {
    layout
      .redacted(reason: entry.series == nil ? .placeholder : [])
      .widgetBackground(background)
  }

  @ViewBuilder
  private var layout: some View {
    if #available(iOSApplicationExtension 16.0, *), isLockScreen {
      LockScreenPriceView(series: series, chartPoints: chartPoints, formatter: formatter,
                          rectangular: lockScreenRectangular)
    } else {
      content
    }
  }

  @ViewBuilder
  private var content: some View {
    switch family {
    case .systemSmall:
      VStack(alignment: .leading, spacing: 0) {
        VStack(alignment: .leading, spacing: 2) {
          price(size: 18)
          change(size: 10)
        }
        .padding(.top, 16)
        .padding(.leading, 16)
        .padding(.trailing, 8)
        PriceChart(points: chartPoints)
          .padding(.top, 5)
      }
    case .systemLarge:
      VStack(alignment: .leading, spacing: 0) {
        VStack(alignment: .leading, spacing: 2) {
          Text(entry.config.strings.title)
            .inter(16, lineHeight: 1.4)
            .foregroundColor(Color("TextSecondary"))
          price(size: 30)
          change(size: 16, lineHeight: 1.4)
        }
        .padding(.top, 24)
        .padding(.leading, 24)
        .padding(.trailing, 16)
        .padding(.bottom, 16)
        PriceChart(points: chartPoints)
      }
    default:
      VStack(alignment: .leading, spacing: 0) {
        HStack(alignment: .center, spacing: 2) {
          price(size: 20)
          change(size: 12)
        }
        .padding(16)
        PriceChart(points: chartPoints)
      }
    }
  }

  @ViewBuilder
  private var background: some View {
    if isLockScreen {
      Color.clear
    } else if family == .systemSmall {
      Color("SurfacePrimary")
    } else {
      LinearGradient(
        stops: [
          .init(color: Color("SurfacePrimary"), location: 0.369),
          .init(color: Color("SurfaceSecondary"), location: 1),
        ],
        startPoint: .top,
        // The design's gradient ends past the bottom edge, at 135.56% of the height.
        endPoint: UnitPoint(x: 0.5, y: 1.3556)
      )
    }
  }

  private func price(size: CGFloat) -> some View {
    let format = entry.config.format
    let symbol = Text(format.symbol).foregroundColor(Color("TextSecondary"))
    let number = Text(formatter.number(series.latest)).foregroundColor(Color("TextPrimary"))
    let text = format.isSymbolLeading ? symbol + number : number + Text(" ") + symbol
    return text
      .inter(size)
      .lineLimit(1)
      .minimumScaleFactor(0.6)
  }

  private func change(size: CGFloat, lineHeight: CGFloat? = nil) -> some View {
    Text(formatter.change(of: series))
      .inter(size, lineHeight: lineHeight)
      .foregroundColor(Color(series.change < 0 ? "AccentDanger" : "AccentSuccess"))
      .lineLimit(1)
      .minimumScaleFactor(0.6)
  }
}

struct PriceChart: View {
  let points: [Double]
  var lineStyle = AnyShapeStyle(Color("Chart"))
  var fillStyle = AnyShapeStyle(Color("Chart").opacity(0.3))

  private let lineWidth: CGFloat = 2
  /// The design keeps the lowest price above the bottom edge and lets the fill run under it.
  private let lowestPriceHeight: CGFloat = 0.776

  var body: some View {
    GeometryReader { proxy in
      let line = linePath(in: proxy.size)
      ZStack {
        areaPath(line, in: proxy.size)
          .fill(fillStyle)
        line
          .stroke(lineStyle, style: StrokeStyle(lineWidth: lineWidth, lineCap: .round, lineJoin: .round))
      }
    }
  }

  private func linePath(in size: CGSize) -> Path {
    var path = Path()
    guard let low = points.min(), let high = points.max() else { return path }
    let range = high - low
    let top = lineWidth / 2
    let bottom = size.height * lowestPriceHeight
    let step = points.count > 1 ? size.width / CGFloat(points.count - 1) : 0

    for (index, price) in points.enumerated() {
      let ratio = range > 0 ? CGFloat((price - low) / range) : 0.5
      let point = CGPoint(x: CGFloat(index) * step, y: bottom - ratio * (bottom - top))
      index == 0 ? path.move(to: point) : path.addLine(to: point)
    }
    return path
  }

  private func areaPath(_ line: Path, in size: CGSize) -> Path {
    var path = line
    guard let last = line.currentPoint else { return path }
    path.addLine(to: CGPoint(x: last.x, y: size.height))
    path.addLine(to: CGPoint(x: 0, y: size.height))
    path.closeSubpath()
    return path
  }
}

/// Follows `formatFiat`, `formatAbbreviated` and `formatTrendLabel` in src/services, using the
/// rules the app shares for the selected currency. Half-cent ties can round differently from JS
/// `toFixed`.
struct PriceFormatter {
  let format: PriceWidgetConfig.Format

  /// Unsigned and without the symbol, e.g. `109,493.32` or `1 820 560,20`.
  func number(_ value: Double, places: Int? = nil) -> String {
    string(value, places: places ?? format.decimalPlaces, grouping: true)
  }

  /// A K/M mantissa without grouping, e.g. `2166.4M` or `94,3K`.
  func abbreviated(_ value: Double) -> String {
    let value = abs(value)
    let (divisor, suffix): (Double, String) =
      value >= 1_000_000 ? (1_000_000, "M") : value >= 1_000 ? (1_000, "K") : (1, "")
    return string(value / divisor, places: 1, grouping: false) + suffix
  }

  /// With the symbol on the currency's side, e.g. `$109,493.32` or `1 820 560,20 ₽`.
  func price(_ value: Double, places: Int? = nil) -> String {
    let number = number(value, places: places)
    return format.isSymbolLeading ? format.symbol + number : number + " " + format.symbol
  }

  /// Signed amount with the unsigned percent, e.g. `+4,831.52 (10.46%)`.
  func change(of series: PriceSeries) -> String {
    "\(sign(of: series))\(number(series.change)) (\(unsignedPercent(of: series)))"
  }

  func percentChange(of series: PriceSeries) -> String {
    sign(of: series) + unsignedPercent(of: series)
  }

  func direction(of series: PriceSeries) -> String {
    series.change < 0 ? "▼" : "▲"
  }

  private func sign(of series: PriceSeries) -> String {
    series.change < 0 ? "-" : "+"
  }

  private func unsignedPercent(of series: PriceSeries) -> String {
    String(format: "%.2f", locale: Locale(identifier: "en_US_POSIX"), abs(series.changePercent)) + "%"
  }

  private func string(_ value: Double, places: Int, grouping: Bool) -> String {
    let places = max(0, places)
    let formatter = NumberFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.numberStyle = .decimal
    formatter.usesGroupingSeparator = grouping
    formatter.groupingSize = 3
    formatter.groupingSeparator = format.thousandsSeparator
    formatter.decimalSeparator = format.decimalSeparator
    formatter.minimumFractionDigits = places
    formatter.maximumFractionDigits = places
    formatter.roundingMode = .halfUp
    // From a Decimal, not the Double itself: the two round some half-cent ties differently.
    return formatter.string(from: NSDecimalNumber(decimal: Decimal(abs(value)))) ?? ""
  }
}

extension Text {
  /// Inter SemiBold with tabular figures and the design's -1% letter spacing, in its natural line
  /// box. The Lock Screen uses it as is: a rounded-down box makes `minimumScaleFactor` shrink text
  /// even when its width fits.
  func interFont(_ size: CGFloat) -> Text {
    font(Font.custom("Inter-SemiBold", fixedSize: size).monospacedDigit())
      .tracking(-size * 0.01)
  }
}

private extension Text {
  /// `interFont` in a line box of the font's natural height or a `lineHeight` multiple. Figma
  /// rounds line boxes to whole points (Inter 30 is 36, not 36.3), and the layout only adds up to
  /// the design if we do too.
  func inter(_ size: CGFloat, lineHeight: CGFloat? = nil) -> some View {
    let natural = UIFont(name: "Inter-SemiBold", size: size)?.lineHeight ?? size * 1.21
    return interFont(size)
      .frame(height: (lineHeight.map { size * $0 } ?? natural).rounded())
  }
}

private extension View {
  @ViewBuilder
  func widgetBackground<Background: View>(_ background: Background) -> some View {
    if #available(iOSApplicationExtension 17.0, *) {
      containerBackground(for: .widget) { background }
    } else {
      frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(background)
    }
  }
}
