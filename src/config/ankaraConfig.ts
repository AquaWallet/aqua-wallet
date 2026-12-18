/**
 * Request-level developer settings, set at boot time by
 * FeatureFlagsService.preload(); this stays a plain module (no React) so
 * both service and UI layers can import it, and so the header hook that runs
 * inside every request can read them synchronously.
 */
import { ObservableManager, type Observer } from '../utils/observable';

export enum AnkaraEnvironment {
  PROD = 'prod',
  STAGING = 'staging',
  LOCAL = 'local',
}

let ankaraEnvironment: AnkaraEnvironment = AnkaraEnvironment.PROD;

const environmentObservable = new ObservableManager<AnkaraEnvironment>('AnkaraConfig');

export function setAnkaraEnvironment(env: AnkaraEnvironment): void {
  if (ankaraEnvironment === env) return;
  ankaraEnvironment = env;
  environmentObservable.notify(env);
}

export function subscribeAnkaraEnvironment(observer: Observer<AnkaraEnvironment>): () => void {
  return environmentObservable.subscribe(observer);
}

export function getAnkaraEnvironment(): AnkaraEnvironment {
  return ankaraEnvironment;
}

export function isAnkaraDevEnvironment(): boolean {
  return ankaraEnvironment !== AnkaraEnvironment.PROD;
}

/** LOCAL is a developer's machine reached over cleartext, so only dev builds may use it. */
export function isAnkaraEnvironmentAllowed(env: AnkaraEnvironment): boolean {
  return env !== AnkaraEnvironment.LOCAL || __DEV__;
}

/** Secret typed in Experimental Features, sent with every request to a JAN3 backend. */
let customRequestHeader: string | null = null;

export function setCustomRequestHeader(value: string | null): void {
  customRequestHeader = value !== null && value.length > 0 ? value : null;
}

export function getCustomRequestHeader(): string | null {
  return customRequestHeader;
}
