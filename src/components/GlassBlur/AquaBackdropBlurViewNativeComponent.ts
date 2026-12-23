import { codegenNativeComponent } from 'react-native';
import type { CodegenTypes, HostComponent, ViewProps } from 'react-native';

export interface NativeProps extends ViewProps {
  blurRadius: CodegenTypes.Float;
  fadeStart: CodegenTypes.Float;
  isDark: boolean;
}

export default codegenNativeComponent<NativeProps>(
  'AquaBackdropBlurView',
) as HostComponent<NativeProps>;
