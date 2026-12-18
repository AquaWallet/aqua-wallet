export interface MarketplaceTileConfig {
  name: string;
  is_active: boolean;
  /** Absent on servers that predate the field. */
  coming_soon?: boolean;
}
