import { useState, useEffect, useCallback } from 'react';
import { featureFlagsService } from '../FeatureFlagsService';
import { RemoteFlagKeys, type RemoteFlagKey } from '../keys';
import { AnkaraEnvironment } from '../../../config/ankaraConfig';

interface RemoteFlagState {
  backend: boolean;
  override: boolean | null;
  active: boolean;
}

const readRemoteFlag = (key: RemoteFlagKey): RemoteFlagState => ({
  backend: featureFlagsService.getRawRemoteFlag(key),
  override: featureFlagsService.getRemoteFlagOverride(key),
  active: featureFlagsService.isRemoteFlagActive(key),
});

const readRemoteFlags = (): Record<RemoteFlagKey, RemoteFlagState> => ({
  [RemoteFlagKeys.lnAddress]: readRemoteFlag(RemoteFlagKeys.lnAddress),
  [RemoteFlagKeys.sideShiftBtcLusdt]: readRemoteFlag(RemoteFlagKeys.sideShiftBtcLusdt),
});

/**
 * Surfaces the independent flag systems from `FeatureFlagsService`.
 *
 * - Local dev flags (`flags`), DB-backed via `observeFlags()`
 * - Remote setup flags from the Ankara config with their testing overrides (`remoteFlags`)
 * - Request-level developer settings (`ankaraEnvironment`, `customRequestHeader`), DB-backed
 */
export function useFeatureFlags() {
  const [flags, setFlags] = useState<Record<string, boolean>>(
    () => featureFlagsService.getLastReadFlags() ?? {},
  );
  const [remoteSetupReady, setRemoteSetupReady] = useState(
    featureFlagsService.isRemoteSetupFetched(),
  );
  const [remoteFlags, setRemoteFlags] = useState(readRemoteFlags);
  // Initialises to PROD synchronously; the effect below patches it from DB asynchronously.
  // Brief visual inconsistency on the experimental screen is acceptable.
  const [ankaraEnvironment, setAnkaraEnvironmentState] = useState<AnkaraEnvironment>(
    AnkaraEnvironment.PROD,
  );

  useEffect(() => {
    const subscription = featureFlagsService
      .observeFlags()
      .subscribe(observed => setFlags(observed));

    return () => subscription.unsubscribe();
  }, []);

  // Empty string stands for "not set" so the text field it feeds is always controlled.
  const [customRequestHeader, setCustomRequestHeaderState] = useState('');

  useEffect(() => {
    void featureFlagsService.getAnkaraEnvironment().then(setAnkaraEnvironmentState);
    void featureFlagsService
      .getCustomRequestHeader()
      .then(value => setCustomRequestHeaderState(value ?? ''));
  }, []);

  useEffect(() => {
    const syncRemote = () => {
      setRemoteSetupReady(featureFlagsService.isRemoteSetupFetched());
      setRemoteFlags(readRemoteFlags());
    };

    syncRemote();
    return featureFlagsService.subscribeRemoteSetup(syncRemote);
  }, []);

  const setFlag = useCallback(async (key: string, value: boolean) => {
    await featureFlagsService.setFlag(key, value);
  }, []);

  const setAnkaraEnvironment = useCallback(async (env: AnkaraEnvironment) => {
    await featureFlagsService.setAnkaraEnvironment(env);
    setAnkaraEnvironmentState(env);
  }, []);

  const setCustomRequestHeader = useCallback(async (value: string) => {
    await featureFlagsService.setCustomRequestHeader(value);
    setCustomRequestHeaderState(value.trim());
  }, []);

  const setRemoteFlagOverride = useCallback(async (key: RemoteFlagKey, value: boolean | null) => {
    await featureFlagsService.setRemoteFlagOverride(key, value);
  }, []);

  return {
    flags,
    setFlag,
    remoteSetupReady,
    remoteFlags,
    setRemoteFlagOverride,
    isLnAddressEnabled: remoteFlags[RemoteFlagKeys.lnAddress].active,
    ankaraEnvironment,
    setAnkaraEnvironment,
    customRequestHeader,
    setCustomRequestHeader,
  };
}
