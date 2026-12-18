import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import pluginReact from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig } from "eslint/config";

export default defineConfig([
  {
    // Workspace packages manage their own builds; aqua-neo-lwk is entirely
    // ubrn-generated bindings + native scaffolding (see packages/aqua-neo-lwk),
    // not app source — don't lint it from the app.
    ignores: ["packages/**", "dist/**", "**/build/**", "out/**"],
  },
  { files: ["**/*.{js,mjs,cjs,ts,mts,cts,jsx,tsx}"], plugins: { js }, extends: ["js/recommended"], languageOptions: { globals: globals.node } },
  tseslint.configs.recommended,
  pluginReact.configs.flat.recommended,
  {
    plugins: {
      'react-hooks': reactHooks
    },
    settings: {
      react: {
        version: 'detect',
      },
    },
    rules: {
      "react/prop-types": "off",
      "react/display-name": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          destructuredArrayIgnorePattern: "^_",
        },
      ],
    },
  },
  {
    // Apply only to plugin subdirectories (not to PluginContextFactory, which IS allowed)
    files: ["src/plugins/*/!(index).ts", "src/plugins/*/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "**/services/appService*",
                "**/services/gdk/**",
                "**/services/network/**",
                "**/services/storage/**",
                "**/services/wallet/WalletService*",
                "**/services/swap/SwapService*",
                "**/services/price/**",
                "**/services/fee/**",
              ],
              message:
                "Plugins must not import core services directly. " +
                "Use the AquaPluginContext received in onInitialize(), " +
                "or store it via your plugin's internal service.",
            },
          ],
        },
      ],
    },
  },
  {
    //  the service layer must NOT depend on the UI layer.
    files: ["src/services/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "**/components",
                "**/components/**",
                "**/screens",
                "**/screens/**",
              ],
              message:
                "services/** must not import UI (components/screens). Keep shared types in " +
                "the service's own types module and expose data/behaviour via a hook.",
            },
          ],
        },
      ],
    },
  },
  {
    // src/hooks/ import only react/react-native, third-party libs, ../navigation,
    // ../utils — no services or UI.
    files: ["src/hooks/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "**/services",
                "**/services/**",
                "**/components",
                "**/components/**",
                "**/screens",
                "**/screens/**",
              ],
              message:
                "src/hooks/ must stay pure: no services, components, or screens. It may import " +
                "react/react-native, third-party libs, ../navigation, and ../utils (infra). A hook " +
                "that needs a service belongs in services/<domain>/hooks/.",
            },
          ],
        },
      ],
    },
  },
  {
    // UI must use hooks, not service singletons/classes. Only the singleton/class
    // names are blocked; hooks/types/enums from the barrel stay allowed.
    files: ["src/components/**/*.{ts,tsx}", "src/screens/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/services"],
              importNamePattern: "Service$",
              message:
                "Components/screens must use hooks, not service singletons/classes " +
                "(e.g. useWallet() instead of importing walletService).",
            },
            {
              group: ["**/services"],
              importNames: [
                "secureStorage",
                "swapOrderStorage",
                "transactionMetadataStorage",
                "gdkEventEmitter",
                "i18n",
                "t",
              ],
              message:
                "Components/screens must use hooks, not storage/i18n singletons " +
                "(e.g. useTranslation() instead of importing t).",
            },
          ],
        },
      ],
    },
  },
]);
