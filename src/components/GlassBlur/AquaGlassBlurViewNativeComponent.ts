import { codegenNativeComponent } from 'react-native';
import type { HostComponent, ViewProps } from 'react-native';

export interface NativeProps extends ViewProps {
  isDark: boolean;
}

export default codegenNativeComponent<NativeProps>('AquaGlassBlurView', {
  excludedPlatforms: ['android'],
}) as HostComponent<NativeProps>;
