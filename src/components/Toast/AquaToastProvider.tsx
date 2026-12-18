import React, { createContext, useContext, useState, useCallback, ReactNode } from 'react';
import { View, StyleSheet, Platform } from 'react-native';
import { AquaToast } from './AquaToast';

interface ToastConfig {
  id: string;
  message: string;
  duration?: number;
  bottomOffset?: number;
}

export interface ShowToastOptions {
  duration?: number;
  bottomOffset?: number;
  /**
   * Bypass the Android 13+ skip below. Only for a toast that's an explicit product/design
   * requirement (e.g. matches a Figma spec) rather than generic clipboard-copy feedback —
   * OEM skins (Samsung One UI, etc.) don't reliably surface the OS's own clipboard toast,
   * or style it anything like our design system.
   */
  force?: boolean;
}

interface AquaToastContextType {
  showToast: (message: string, options?: ShowToastOptions) => string | null;
  dismissToast: (id: string) => void;
}

const AquaToastContext = createContext<AquaToastContextType | undefined>(undefined);

export interface AquaToastProviderProps {
  children: ReactNode;
}

const ANDROID_13_SDK = 33;

export const AquaToastProvider: React.FC<AquaToastProviderProps> = ({ children }) => {
  const [toast, setToast] = useState<ToastConfig | null>(null);

  const showToast = useCallback((message: string, options?: ShowToastOptions) => {
    // Android 13+ shows its own system notification, so skip our toast — unless the caller
    // explicitly needs this exact toast to appear (see ShowToastOptions.force).
    if (Platform.OS === 'android' && Platform.Version >= ANDROID_13_SDK && !options?.force) {
      return null;
    }

    const id = Date.now().toString();
    setToast({ id, message, duration: options?.duration, bottomOffset: options?.bottomOffset });
    return id;
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToast(current => (current?.id === id ? null : current));
  }, []);

  const hideToast = useCallback(() => {
    setToast(null);
  }, []);

  return (
    <AquaToastContext.Provider value={{ showToast, dismissToast }}>
      {children}
      {toast && (
        <View style={styles.toastContainer} pointerEvents="none">
          <AquaToast
            key={toast.id}
            message={toast.message}
            duration={toast.duration}
            bottomOffset={toast.bottomOffset}
            onHide={hideToast}
          />
        </View>
      )}
    </AquaToastContext.Provider>
  );
};

export const useAquaToast = (): AquaToastContextType => {
  const context = useContext(AquaToastContext);
  if (!context) {
    throw new Error('useAquaToast must be used within AquaToastProvider');
  }
  return context;
};

const styles = StyleSheet.create({
  toastContainer: {
    ...StyleSheet.absoluteFill,
    zIndex: 9999,
  },
});
