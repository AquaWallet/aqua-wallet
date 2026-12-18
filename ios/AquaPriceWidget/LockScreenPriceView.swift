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

  // The Lock Screen tints everything by its luminance, so these greys from the design set how
  // bright the chart reads, not its hue.
  private static let chartLine = LinearGradient(
    colors: [Color(red: 0x99 / 255, green: 0xA6 / 255, blue: 0xAF / 255),
             Color(red: 0xB2 / 255, green: 0xBB / 255, blue: 0xC2 / 255)],
    startPoint: .leading, endPoint: .trailing
  )
  private static let chartFill = LinearGradient(
    colors: [Color(red: 0x89 / 255, green: 0x91 / 255, blue: 0x9B / 255),
             Color(red: 0x89 / 255, green: 0x91 / 255, blue: 0x9B / 255).opacity(0)],
    // The design's fill runs from 11pt to 118pt of the 113pt-high chart.
    startPoint: UnitPoint(x: 0.5, y: 0.097), endPoint: UnitPoint(x: 0.5, y: 1.044)
  )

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
          HStack(spacing: 2) {
            Text("BTC").interFont(10)
            Text(formatter.direction(of: series)).interFont(6)
          }
          ViewThatFits(in: .horizontal) {
            Text(formatter.number(series.latest, places: 0)).interFont(12)
            Text(formatter.abbreviated(series.latest)).interFont(12)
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
            .interFont(20)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
          Text(formatter.change(of: series))
            .interFont(10)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      case .chart:
        VStack(alignment: .leading, spacing: 4) {
          // Scaled in steps rather than with minimumScaleFactor, which leaves baselineOffset
          // unscaled and would lift the percent off centre on a shrunk long price.
          ViewThatFits(in: .horizontal) {
            ForEach([1, 0.9, 0.8, 0.7, 0.6], id: \.self) { scale in
              chartHeader(scale: scale)
            }
          }
          PriceChart(points: chartPoints, lineStyle: AnyShapeStyle(Self.chartLine),
                     fillStyle: AnyShapeStyle(Self.chartFill))
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      }
    }
  }

  /// One Text, so both runs keep their relative sizes. 2.18pt centres Inter 10 on the Inter 16
  /// line, as the design does, instead of sharing its baseline.
  private func chartHeader(scale: CGFloat) -> some View {
    (Text(formatter.price(series.latest) + " ").interFont(16 * scale)
      + Text(formatter.percentChange(of: series)).interFont(10 * scale).baselineOffset(2.18 * scale))
      .lineLimit(1)
  }
}
