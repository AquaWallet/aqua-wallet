import { useCallback, useEffect, useRef, useState } from 'react';

export type SwapConnectionToastKind = 'reconnecting' | 'reconnected';

// Reconnects that succeed on the first or second retry land within it: a short drop shows
// nothing.
const OUTAGE_AFTER_MS = 5000;

/**
 * Reports connection state rather than raw socket errors, whatever the cause (offline included).
 * No manual retry: the socket keeps retrying on its own, even past its attempt budget.
 */
export function useSwapConnectionToast(wsConnected: boolean): {
  kind: SwapConnectionToastKind;
  visible: boolean;
  dismiss: () => void;
} {
  // `kind` outlives `visible` so the toast keeps its text while it animates out.
  const [kind, setKind] = useState<SwapConnectionToastKind>('reconnecting');
  const [visible, setVisible] = useState(false);
  // Survives a swiped-away warning: the user still learns the connection came back.
  const hadOutageRef = useRef(false);

  useEffect(() => {
    if (wsConnected) {
      if (hadOutageRef.current) {
        hadOutageRef.current = false;
        setKind('reconnected');
        setVisible(true);
      }
      return;
    }
    const timer = setTimeout(() => {
      hadOutageRef.current = true;
      setKind('reconnecting');
      setVisible(true);
    }, OUTAGE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [wsConnected]);

  const dismiss = useCallback(() => setVisible(false), []);

  return { kind, visible, dismiss };
}
