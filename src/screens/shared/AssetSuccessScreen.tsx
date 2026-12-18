import React, { useCallback } from 'react';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../../navigation/types';
import { useAppNavigation, Routes } from '../../navigation';
import { SendSuccessContent } from '../send/SendSuccessContent';
import { ReceiveSuccessContent } from '../receive/ReceiveSuccessContent';

// Share the route without mounting hooks from the other flow.
export const AssetSuccessScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.ASSET_SUCCESS>>();
  const navigation = useAppNavigation();
  const { params } = route;

  const handleDone = useCallback(() => {
    navigation.reset({
      index: 0,
      routes: [{ name: Routes.HOME }],
    });
  }, [navigation]);

  return params.isReceive ? (
    <ReceiveSuccessContent params={params} onDone={handleDone} />
  ) : (
    <SendSuccessContent params={params} onDone={handleDone} />
  );
};
