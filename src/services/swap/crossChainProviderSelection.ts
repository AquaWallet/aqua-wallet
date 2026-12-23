/**
 * Cross-chain provider selection rules, shared by the alt-USDt Send and Receive
 * flows so both resolve the active provider identically.
 */

import { ServiceType } from './types';

/** Send-side bounds in smallest units. Both are real amounts: `0 < minAmount <= maxAmount`. */
export interface CrossChainLimitRange {
  minAmount: number;
  maxAmount: number;
}

export interface CrossChainProviderOption extends CrossChainLimitRange {
  serviceType: ServiceType;
  name: string;
  feePercent: number;
}

/** Rejects anything that isn't a real range: 0 means "unknown", never "no limit". */
export function readProviderLimitRange({
  provider,
  minAmount,
  maxAmount,
}: {
  provider: string;
  minAmount: number;
  maxAmount: number;
}): CrossChainLimitRange {
  const usable =
    Number.isFinite(minAmount) &&
    Number.isFinite(maxAmount) &&
    minAmount > 0 &&
    maxAmount > 0 &&
    minAmount <= maxAmount;

  if (!usable) {
    throw new Error(
      `${provider} returned unusable pair limits: min=${minAmount}, max=${maxAmount}`,
    );
  }

  return { minAmount, maxAmount };
}

export function readProviderRate({ provider, rate }: { provider: string; rate: number }): number {
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error(`${provider} returned an unusable rate: ${rate}`);
  }
  return rate;
}

const PROVIDER_PREFERENCE: readonly ServiceType[] = [ServiceType.CHANGELLY, ServiceType.SIDESHIFT];

const preferenceIndex = (serviceType: ServiceType): number => {
  const index = PROVIDER_PREFERENCE.indexOf(serviceType);
  return index === -1 ? PROVIDER_PREFERENCE.length : index;
};

const withinRange = (option: CrossChainProviderOption, amount: number): boolean =>
  amount >= option.minAmount && amount <= option.maxAmount;

export function filterProvidersForAmount(
  options: readonly CrossChainProviderOption[],
  amount?: number,
): CrossChainProviderOption[] {
  if (!amount || amount <= 0) return [...options];
  return options.filter(option => withinRange(option, amount));
}

// Every amount inside the offered range must have a provider, so ranges merge only
// while they meet; across a gap the preferred provider's own bounds are offered.
export function combinedProviderRange(
  options: readonly CrossChainProviderOption[],
): CrossChainLimitRange | undefined {
  const byFloor = [...options].sort((a, b) => a.minAmount - b.minAmount);
  const lowest = byFloor[0];
  if (!lowest) return undefined;

  let maxAmount = lowest.maxAmount;
  for (const option of byFloor.slice(1)) {
    if (option.minAmount > maxAmount) {
      const preferred = sortByProviderPreference(options)[0];
      return { minAmount: preferred.minAmount, maxAmount: preferred.maxAmount };
    }
    maxAmount = Math.max(maxAmount, option.maxAmount);
  }

  return { minAmount: lowest.minAmount, maxAmount };
}

export function sortByProviderPreference(
  options: readonly CrossChainProviderOption[],
): CrossChainProviderOption[] {
  return [...options].sort(
    (a, b) => preferenceIndex(a.serviceType) - preferenceIndex(b.serviceType),
  );
}

export function resolveSelectedProvider(
  options: readonly CrossChainProviderOption[],
  preferred?: ServiceType,
): ServiceType | undefined {
  if (preferred !== undefined && options.some(option => option.serviceType === preferred)) {
    return preferred;
  }
  return sortByProviderPreference(options)[0]?.serviceType;
}
