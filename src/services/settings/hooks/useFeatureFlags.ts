import { useState, useEffect, useCallback } from 'react';
import { featureFlagsService } from '../FeatureFlagsService';
import { AnkaraEnvironment } from '../../../config/ankaraConfig';

const REMOTE_FLAG_KEYS = ['ln_address'];

function buildRemoteBackendFlags(): Record<string, boolean> {
  const result: Record<string, boolean> = {};
  for (const key of REMOTE_FLAG_KEYS) {
    result[key] = featureFlagsService.getRawRemoteFlag(key);
  }
  return result;
}

/**
 * Surfaces three independent flag systems from `FeatureFlagsService`.
 *
 * - Local dev flags (`flags`), DB-backed via `observeFlags()`
 * - Raw remote setup flags fetched from the Ankara config (`remoteBackendFlags`)
 * - A per-flag override layer for testing (`lnAddressOverride`)
 * - `isLnAddressEnabled` is the resolved value (override → remote → false), not the raw remote flag
 * - Request-level developer settings (`ankaraEnvironment`, `customRequestHeader`), DB-backed
 */
export function useFeatureFlags() {
  const [flags, setFlags] = useState<Record<string, boolean>>(
    () => featureFlagsService.getLastReadFlags() ?? {},
  );
  const [remoteSetupReady, setRemoteSetupReady] = useState(
    featureFlagsService.isRemoteSetupFetched(),
  );
  const [isLnAddressEnabled, setIsLnAddressEnabled] = useState(
    featureFlagsService.isLnAddressEnabled(),
  );
  const [lnAddressOverride, setLnAddressOverride] = useState<boolean | null>(null);
  const [remoteBackendFlags, setRemoteBackendFlags] =
    useState<Record<string, boolean>>(buildRemoteBackendFlags);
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
      setIsLnAddressEnabled(featureFlagsService.isLnAddressEnabled());
      setRemoteBackendFlags(buildRemoteBackendFlags());
      void featureFlagsService.getRemoteFlagOverride('ln_address').then(setLnAddressOverride);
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

  const setRemoteFlagOverride = useCallback(async (name: string, value: boolean | null) => {
    await featureFlagsService.setRemoteFlagOverride(name, value);
    if (name === 'ln_address') {
      setLnAddressOverride(await featureFlagsService.getRemoteFlagOverride('ln_address'));
    }
    setIsLnAddressEnabled(featureFlagsService.isLnAddressEnabled());
  }, []);

  return {
    flags,
    setFlag,
    remoteSetupReady,
    isLnAddressEnabled,
    ankaraEnvironment,
    setAnkaraEnvironment,
    customRequestHeader,
    setCustomRequestHeader,
    lnAddressOverride,
    remoteBackendFlags,
    setRemoteFlagOverride,
  };
}
