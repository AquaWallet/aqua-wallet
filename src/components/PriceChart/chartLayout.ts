// Pixel geometry shared by the fullscreen chart's gesture math, axis labels and layout.

export const MODAL_H_PADDING = 16;

/**
 * Present-time gutter: the curve stops here so the trailing dot has room. Passed to
 * the chart as `rightMargin`, so touch→fraction mapping must use the same value.
 */
export const CHART_RIGHT_MARGIN_PX = 16;

/** Fits one caption2 label; the padding keeps it clear of the curve above. */
export const X_AXIS_BAR_HEIGHT = 32;
export const X_AXIS_BAR_PADDING_V = 8;

/** Fixed width lets X labels center on their timestamp without measuring text. */
export const X_LABEL_PILL_W = 56;
