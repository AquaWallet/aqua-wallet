#import "AquaGlassBlurComponentView.h"

#import <react/renderer/components/AquaNeoSpec/ComponentDescriptors.h>
#import <react/renderer/components/AquaNeoSpec/Props.h>
#import <react/renderer/components/AquaNeoSpec/RCTComponentViewHelpers.h>

using namespace facebook::react;

// The material tint lives in undocumented sibling subviews of the backdrop; a future iOS may move it.
static NSString *const kBackdropClassMarker = @"Backdrop";

static BOOL IsBackdropView(UIView *view)
{
  return [NSStringFromClass(view.class) containsString:kBackdropClassMarker];
}

@interface AquaGlassBlurComponentView () <RCTAquaGlassBlurViewViewProtocol>
@end

@implementation AquaGlassBlurComponentView {
  UIVisualEffectView *_effectView;
  BOOL _isDark;
}

+ (ComponentDescriptorProvider)componentDescriptorProvider
{
  return concreteComponentDescriptorProvider<AquaGlassBlurViewComponentDescriptor>();
}

- (instancetype)initWithFrame:(CGRect)frame
{
  if (self = [super initWithFrame:frame]) {
    static const auto defaultProps = std::make_shared<const AquaGlassBlurViewProps>();
    _props = defaultProps;
    self.userInteractionEnabled = NO;

    _effectView = [UIVisualEffectView new];
    _effectView.userInteractionEnabled = NO;
    self.contentView = _effectView;
    [self applyEffect];

    [[NSNotificationCenter defaultCenter] addObserver:self
                                             selector:@selector(applyEffect)
                                                 name:UIAccessibilityReduceTransparencyStatusDidChangeNotification
                                               object:nil];
  }
  return self;
}

- (void)dealloc
{
  [[NSNotificationCenter defaultCenter] removeObserver:self];
}

- (void)updateProps:(Props::Shared const &)props oldProps:(Props::Shared const &)oldProps
{
  const auto &newProps = *std::static_pointer_cast<const AquaGlassBlurViewProps>(props);
  BOOL changed = _isDark != newProps.isDark;
  _isDark = newProps.isDark;

  [super updateProps:props oldProps:oldProps];

  if (changed) {
    [self applyEffect];
  }
}

- (void)layoutSubviews
{
  [super layoutSubviews];
  [self stripEffectSubviews];
}

- (void)didMoveToWindow
{
  [super didMoveToWindow];
  [self stripEffectSubviews];
}

- (void)traitCollectionDidChange:(UITraitCollection *)previousTraitCollection
{
  [super traitCollectionDidChange:previousTraitCollection];
  [self stripEffectSubviews];
}

- (void)applyEffect
{
  _effectView.effect = nil;
  _effectView.effect = [UIBlurEffect effectWithStyle:_isDark ? UIBlurEffectStyleSystemUltraThinMaterialDark
                                                             : UIBlurEffectStyleSystemUltraThinMaterialLight];
  [_effectView layoutIfNeeded];
  [self stripEffectSubviews];
}

- (void)stripEffectSubviews
{
  if (UIAccessibilityIsReduceTransparencyEnabled()) {
    return;
  }
  NSArray<UIView *> *subviews = _effectView.subviews;
  NSUInteger backdropIndex = [subviews indexOfObjectPassingTest:^BOOL(UIView *view, NSUInteger idx, BOOL *stop) {
    return IsBackdropView(view);
  }];
  // An unknown layout keeps the whole material: hiding by elimination would take the blur too.
  if (backdropIndex == NSNotFound) {
    return;
  }
  for (UIView *subview in subviews) {
    if (subview != _effectView.contentView && !IsBackdropView(subview)) {
      subview.hidden = YES;
    }
  }
}

@end
