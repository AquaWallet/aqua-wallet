import React from 'react';
import { StyleSheet, View } from 'react-native';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useAquaTheme } from '../theme';
import type { RootStackParamList } from './types';
import { Routes } from './types';
import { routeScreens } from './routes';

const Stack = createNativeStackNavigator<RootStackParamList>();

/**
 * Shared navigation ref for use outside React components (e.g., auto-lock).
 * Must be passed to NavigationContainer.
 */
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

interface RootNavigatorProps {
  initialRouteName?: keyof RootStackParamList;

  onReady?: () => void;
}

export const RootNavigator: React.FC<RootNavigatorProps> = ({
  initialRouteName = Routes.SPLASH,
  onReady,
}) => {
  const { theme } = useAquaTheme();

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}>
      <NavigationContainer ref={navigationRef} onReady={onReady}>
        <Stack.Navigator
          initialRouteName={initialRouteName}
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
