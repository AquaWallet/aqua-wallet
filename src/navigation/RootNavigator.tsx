import React from 'react';
import { StyleSheet, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useAquaTheme } from '../theme';
import { useReportTransition } from '../contexts';
import type { RootStackParamList } from './types';
import { Routes } from './types';
import { routeScreens } from './routes';
import { navigationRef } from './navigationRef';

const Stack = createNativeStackNavigator<RootStackParamList>();

interface RootNavigatorProps {
  initialRouteName?: keyof RootStackParamList;

  onReady?: () => void;
}

export const RootNavigator: React.FC<RootNavigatorProps> = ({
  initialRouteName = Routes.SPLASH,
  onReady,
}) => {
  const { theme } = useAquaTheme();
  const reportTransition = useReportTransition();

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}>
      <NavigationContainer ref={navigationRef} onReady={onReady}>
        <Stack.Navigator
          initialRouteName={initialRouteName}
          screenListeners={({ route }) => ({
            transitionStart: e =>
              reportTransition({ routeKey: route.key, phase: 'start', closing: e.data.closing }),
            transitionEnd: e =>
              reportTransition({ routeKey: route.key, phase: 'end', closing: e.data.closing }),
          })}
          screenOptions={{
            headerShown: false,
            animation: 'default', // Platform-specific animation
            gestureEnabled: true, // Enable swipe back gesture on iOS
            contentStyle: {
              backgroundColor: 'transparent', // Allow theme background to show through
            },
          }}
        >
          {routeScreens.map(route => (
            <Stack.Screen
              key={route.name}
              name={route.name}
              component={route.component}
              options={route.options}
            />
          ))}
        </Stack.Navigator>
      </NavigationContainer>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
