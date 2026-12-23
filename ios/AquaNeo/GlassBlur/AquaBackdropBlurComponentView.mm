#import "AquaBackdropBlurComponentView.h"

#import <react/renderer/components/AquaNeoSpec/ComponentDescriptors.h>
#import <react/renderer/components/AquaNeoSpec/Props.h>
#import <react/renderer/components/AquaNeoSpec/RCTComponentViewHelpers.h>

using namespace facebook::react;

// A linear alpha fade looks sharp far sooner, so the blur fades as 1 - t³.
static const NSInteger kMaskStops = 8;

// The material tint lives in undocumented sibling subviews of the backdrop; a future iOS may move it.
static NSString *const kBackdropClassMarker = @"Backdrop";

static BOOL IsBackdropView(UIView *view)
{
  return [NSStringFromClass(view.class) containsString:kBackdropClassMarker];
}

static UIView *_Nullable HideVisualEffectTint(UIVisualEffectView *effectView)
{
  NSArray<UIView *> *subviews = effectView.subviews;
  NSUInteger backdropIndex = [subviews indexOfObjectPassingTest:^BOOL(UIView *view, NSUInteger idx, BOOL *stop) {
    return IsBackdropView(view);
  }];
  // An unknown layout keeps the whole material: hiding by elimination would take the blur too.
  if (backdropIndex == NSNotFound) {
    return nil;
  }
  for (UIView *subview in subviews) {
    if (subview != effectView.contentView && !IsBackdropView(subview)) {
      subview.hidden = YES;
    }
  }
  return subviews[backdropIndex];
}

static NSString *const kGaussianBlurFilterName = @"gaussianBlur";
static NSString *const kBlurRadiusKey = @"inputRadius";

// UIKit offers only fixed materials, so this keeps just the backdrop's undocumented Gaussian blur filter
// and sets its radius. An unknown filter set keeps the material's own blur.
static void ApplyBlurRadius(CALayer *backdropLayer, CGFloat radius)
{
  NSArray *filters = backdropLayer.filters;
  NSUInteger blurIndex = [filters indexOfObjectPassingTest:^BOOL(id filter, NSUInteger idx, BOOL *stop) {
    return [[filter description] isEqualToString:kGaussianBlurFilterName];
  }];
  if (blurIndex == NSNotFound) {
    return;
  }
  NSObject *blur = filters[blurIndex];
  @try {
    if (filters.count == 1 && [[blur valueForKey:kBlurRadiusKey] isEqual:@(radius)]) {
      return;
    }
    [blur setValue:@(radius) forKey:kBlurRadiusKey];
  } @catch (NSException *exception) {
    return;
  }
  backdropLayer.backgroundColor = nil;
  backdropLayer.opaque = NO;
  backdropLayer.filters = @[ blur ];
}

@interface AquaBackdropBlurMaskView : UIView
@end

@implementation AquaBackdropBlurMaskView

+ (Class)layerClass
{
  return [CAGradientLayer class];
}

@end

@interface AquaBackdropBlurComponentView () <RCTAquaBackdropBlurViewViewProtocol>
@end

@implementation AquaBackdropBlurComponentView {
  UIVisualEffectView *_effectView;
  AquaBackdropBlurMaskView *_maskView;
  CGFloat _blurRadius;
  CGFloat _fadeStart;
  BOOL _isDark;
}

+ (ComponentDescriptorProvider)componentDescriptorProvider
{
  return concreteComponentDescriptorProvider<AquaBackdropBlurViewComponentDescriptor>();
}

- (instancetype)initWithFrame:(CGRect)frame
{
  if (self = [super initWithFrame:frame]) {
    static const auto defaultProps = std::make_shared<const AquaBackdropBlurViewProps>();
    _props = defaultProps;
    _fadeStart = 1;
    self.userInteractionEnabled = NO;

    _effectView = [[UIVisualEffectView alloc] initWithEffect:[self blurEffect]];
    _effectView.userInteractionEnabled = NO;
    self.contentView = _effectView;
    _maskView = [AquaBackdropBlurMaskView new];
  }
  return self;
}

- (void)updateProps:(Props::Shared const &)props oldProps:(Props::Shared const &)oldProps
{
  const auto &newProps = *std::static_pointer_cast<const AquaBackdropBlurViewProps>(props);
  _blurRadius = newProps.blurRadius;
  _fadeStart = newProps.fadeStart;
  BOOL isDarkChanged = _isDark != newProps.isDark;
  _isDark = newProps.isDark;

  [super updateProps:props oldProps:oldProps];

  if (isDarkChanged) {
    _effectView.effect = nil;
    _effectView.effect = [self blurEffect];
    [_effectView layoutIfNeeded];
  }
  [self applyFade];
  [self applyBlur];
}

// The material shows only where hiding its tint fails, so it follows the theme.
- (UIBlurEffect *)blurEffect
{
  return [UIBlurEffect effectWithStyle:_isDark ? UIBlurEffectStyleSystemUltraThinMaterialDark
                                               : UIBlurEffectStyleSystemUltraThinMaterialLight];
}

- (void)layoutSubviews
{
  [super layoutSubviews];
  _maskView.frame = _effectView.bounds;
  [self applyBlur];
}

- (void)didMoveToWindow
{
  [super didMoveToWindow];
  [self applyBlur];
}

- (void)traitCollectionDidChange:(UITraitCollection *)previousTraitCollection
{
  [super traitCollectionDidChange:previousTraitCollection];
  [self applyBlur];
}

- (void)applyBlur
{
  UIView *backdrop = HideVisualEffectTint(_effectView);
  if (backdrop != nil && _blurRadius > 0) {
    // Assumes the filter's radius is a Gaussian sigma, as Core Image's CIGaussianBlur radius is.
    ApplyBlurRadius(backdrop.layer, _blurRadius);
  }
}

- (void)applyFade
{
  if (_fadeStart >= 1) {
    _effectView.maskView = nil;
    return;
  }
  CGFloat fadeStart = MAX(_fadeStart, 0);
  NSMutableArray *colors = [NSMutableArray arrayWithCapacity:kMaskStops + 1];
  NSMutableArray<NSNumber *> *locations = [NSMutableArray arrayWithCapacity:kMaskStops + 1];
  for (NSInteger index = 0; index <= kMaskStops; index++) {
    CGFloat t = (CGFloat)index / kMaskStops;
    [colors addObject:(id)[UIColor colorWithWhite:0 alpha:1 - t * t * t].CGColor];
    [locations addObject:@(fadeStart + (1 - fadeStart) * t)];
  }
  CAGradientLayer *gradient = (CAGradientLayer *)_maskView.layer;
  gradient.colors = colors;
  gradient.locations = locations;
  _effectView.maskView = _maskView;
}

@end
