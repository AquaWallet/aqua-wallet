export enum DisplayUnit {
  BTC = 'BTC',
  Sats = 'Sats',
  Bits = 'Bits',
}

export interface DisplayUnitConfig {
  satsPerUnit: number;
  displayPrecision: number;
}

export const DISPLAY_UNIT_CONFIG: Record<DisplayUnit, DisplayUnitConfig> = {
  [DisplayUnit.BTC]: {
    satsPerUnit: 100_000_000,
    displayPrecision: 8,
  },
  [DisplayUnit.Sats]: {
    satsPerUnit: 1,
    displayPrecision: 0,
  },
  [DisplayUnit.Bits]: {
    satsPerUnit: 100,
    displayPrecision: 2,
  },
};

// Descending by unit size — 1 BTC = 1,000,000 bits = 100,000,000 sats — so the picker reads
// as a scale. This array is the rendered order; the enum's declaration order carries no meaning.
export const DISPLAY_UNITS: DisplayUnit[] = [DisplayUnit.BTC, DisplayUnit.Bits, DisplayUnit.Sats];
