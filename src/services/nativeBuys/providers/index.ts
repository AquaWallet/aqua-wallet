import { RampProvider, parseRampProvider } from '../types';
import type { NativeBuysProviderHandler } from './NativeBuysProviderHandler';

const HANDLERS: Partial<Record<RampProvider, NativeBuysProviderHandler>> = {};

export function getProviderHandler(provider: RampProvider): NativeBuysProviderHandler | null {
  return HANDLERS[provider] ?? null;
}

export function getAllProviderHandlers(): NativeBuysProviderHandler[] {
  return Object.values(HANDLERS).filter((h): h is NativeBuysProviderHandler => h !== undefined);
}

/** Buy entry points hide while no provider is registered, so they never open a dead-end flow. */
export function hasNativeBuysProviders(): boolean {
  return getAllProviderHandlers().length > 0;
}

/** Display name for a provider slug, falling back to the raw slug if unregistered. */
export function getProviderName(provider: string): string {
  const parsed = parseRampProvider(provider);
  if (parsed == null) return provider;
  return getProviderHandler(parsed)?.name ?? provider;
}

export { NativeBuysProviderHandler, isNoQuote } from './NativeBuysProviderHandler';
export type {
  ProceedContext,
  ProceedResult,
  NativeBuysProviderContext,
  VerificationBlockedMessageKeys,
} from './NativeBuysProviderHandler';
