/** Remote setup config from Ankara GET /api/v1/config/setup/ */

export interface RemoteSetupFlag {
  name: string;
  active_at_start: boolean;
  excluded_regions?: string[];
}

export interface RemoteSetupConfig {
  date: string;
  /**
   * Service hosts keyed by hyphenated name, e.g. `submarine-ln-swaps-mainnet`
   * or `changelly`. Not Lightning-specific, and the client does not convert
   * key casing, so keys stay exactly as the server sends them. Optional: a
   * config that predates the block, or one that omits it, must not throw.
   */
  base_urls?: Record<string, string>;
  flags: RemoteSetupFlag[];
  /** The tiles of the region sent, or of the base setup. Checked by `parseMarketplaceTiles`. */
  marketplace_tiles?: unknown;
}
