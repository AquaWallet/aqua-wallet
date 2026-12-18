# Quickstart

Build and register a working plugin in five minutes. This example adds a Marketplace tile that opens a screen. No database or payments needed — those are covered in the guides.

## 1. Create the screen

```tsx
// src/plugins/myplugin/screens/MyScreen.tsx
import React from 'react';
import { View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AquaTopAppBar } from '../../../components';
import { AquaText } from '../../../components/Text/AquaText';
import { useAppNavigation } from '../../../navigation';
import { useAquaTheme } from '../../../theme/theme';

export const MyScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.colors.surfaceBackground }}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title="My Plugin" showBackButton onBackPressed={() => navigation.goBack()} />
      <View style={styles.content}>
        <AquaText.body1 text="Hello from my plugin!" />
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  content: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
```

## 2. Create the plugin manifest

```ts
// src/plugins/myplugin/index.ts
import type { AquaPlugin } from '../PluginContext';
import type { PluginRouteParams } from '../../navigation/types';
import { AquaIcon } from '../../components/Icon/AquaIcon';
import { MyScreen } from './screens/MyScreen';

// satisfies keyof PluginRouteParams → compile error if the route isn't declared in step 3
export const MYPLUGIN_ROUTE = '/plugin/mypluginScreen' as const satisfies keyof PluginRouteParams;

export const MyPlugin: AquaPlugin = {
  id: 'myplugin',
  name: 'My Plugin',
  version: '1.0.0',

  tile: {
    title: 'My Plugin',
    subtitle: 'A brief description',
    icon: ({ size, color }) => <AquaIcon.wallet size={size} color={color!} />,
  },

  screen: {
    routeKey: MYPLUGIN_ROUTE,
    component: MyScreen,
  },

  onInitialize(context) {
    // context is the AquaPluginContext — store it if you need it later
    console.log('MyPlugin initialized, wallet:', context.wallet.getCurrent()?.id);
  },
};
```

## 3. Add the route type

Open `src/navigation/types.ts` and add one line to `PluginRouteParams`:

```ts
export type PluginRouteParams = {
  '/plugin/devtoolsScreen': undefined;
  '/plugin/mypluginScreen': undefined; // ← add this
};
```

This is the only core file you need to touch. The `satisfies` constraint in step 2 will produce a TypeScript compile error if this line is missing.

## 4. Register the plugin

Open `src/plugins/registry.ts` and add two lines:

```ts
import { pluginRegistry } from './PluginRegistry';
import { MyPlugin } from './myplugin'; // ← add this

if (__DEV__) {
  const { DevToolsPlugin } = require('./devtools') as typeof import('./devtools');
  pluginRegistry.register(DevToolsPlugin);
}

pluginRegistry.register(MyPlugin); // ← add this (or inside __DEV__ if debug-only)
```

## Done

Run the app. Your tile appears at the bottom of the Marketplace tab. Tapping it navigates to `MyScreen`.

---

## Next steps

- [Constraints](./constraints.md) — naming rules, ESLint enforcement, what not to import
- [AquaPluginContext API](./api/PluginContext.md) — full reference for `wallet`, `payments`, `balances`, `database`, `format`, `events`
