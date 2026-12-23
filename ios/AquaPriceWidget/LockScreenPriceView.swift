import SwiftUI
import WidgetKit

enum LockScreenRectangularStyle {
  case price
  case chart
}

@available(iOSApplicationExtension 16.0, *)
struct LockScreenPriceView: View {
  @Environment(\.widgetFamily) private var family
  let series: PriceSeries
  let chartPoints: [Double]
  let formatter: PriceFormatter
  let rectangular: LockScreenRectangularStyle

  private static let rectangularPadding: CGFloat = 12

  var body: some View {
    switch family {
    case .accessoryInline:
      // The date shares the line, so the price without decimals is the fallback. iOS offers a little
      // more width than it shows, so a price just past the limit can still fade at its end.
      ViewThatFits {
        Text("\(formatter.direction(of: series)) \(formatter.price(series.latest))")
        Text("\(formatter.direction(of: series)) \(formatter.price(series.latest, places: 0))")
      }
    case .accessoryCircular:
      ZStack {
        AccessoryWidgetBackground()
        VStack(spacing: 1) {
          Text("BTC \(formatter.direction(of: series))").interFont(10)
          ViewThatFits(in: .horizontal) {
            Text(formatter.price(series.latest, places: 0)).interFont(12)
            Text(formatter.abbreviatedPrice(series.latest)).interFont(12)
              .lineLimit(1)
              .minimumScaleFactor(0.6)
          }
        }
        .padding(.horizontal, 3)
      }
    default:
      switch rectangular {
      case .price:
        VStack(alignment: .leading, spacing: 2) {
          Text(formatter.price(series.latest))
            .interFont(18)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
          Text(formatter.change(of: series))
            .interFont(12)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
        }
        .padding(.horizontal, Self.rectangularPadding)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      case .chart:
        VStack(alignment: .leading, spacing: 4) {
          // Scaled in steps so the price, the percent and the gap between them shrink together.
          ViewThatFits(in: .horizontal) {
            ForEach([1, 0.9, 0.8, 0.7, 0.6], id: \.self) { scale in
              chartHeader(scale: scale)
            }
          }
          PriceChart(points: chartPoints, lineColor: .white, lineWidth: 1.5,
                     fillColors: [.white.opacity(0.4), .white.opacity(0)])
        }
        .padding(.horizontal, Self.rectangularPadding)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      }
    }
  }

  private func chartHeader(scale: CGFloat) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 4 * scale) {
      Text(formatter.price(series.latest)).interFont(14 * scale)
      Text(formatter.percentChange(of: series)).interFont(10 * scale)
    }
    .lineLimit(1)
    .fixedSize()
    .frame(height: 16 * scale)
  }
}
