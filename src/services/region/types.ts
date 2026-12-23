export interface Region {
  name: string;
  iso: string;
}

// API response format from ankara.aquabtc.com
export interface RegionApiResponse {
  QueryResponse: {
    Regions: Array<{
      Name: string;
      ISO: string;
    }>;
  };
}

// Luna was LN before XL: a setting saved by an earlier release has it, and so does an Ankara
// that does not have the XL code yet.
const CURRENT_REGION_CODES: Record<string, string> = { LN: 'XL' };

export const currentRegionCode = (iso: string): string => CURRENT_REGION_CODES[iso] ?? iso;

// No official English country name uses "&" (e.g. "Trinidad and Tobago"), so this is safe to
// normalize globally rather than override per-region.
function normalizeRegionName(name: string): string {
  return name.replace(/ & /g, ' and ');
}

export function parseApiRegion(apiRegion: { Name: string; ISO: string }): Region {
  return {
    name: normalizeRegionName(apiRegion.Name),
    iso: currentRegionCode(apiRegion.ISO),
  };
}
