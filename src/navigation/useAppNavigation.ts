import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from './types';

// Kept separate from index.ts to avoid a circular dependency — index.ts pulls in
// routes.tsx (screens), which import components. Only @react-navigation/* and
// type-only imports here, so this file is safe to use inside components/.
export const useAppNavigation = () => {
  return useNavigation<NativeStackNavigationProp<RootStackParamList>>();
};
