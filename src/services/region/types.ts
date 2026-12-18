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

// No official English country name uses "&" (e.g. "Trinidad and Tobago"), so this is safe to
// normalize globally rather than override per-region.
function normalizeRegionName(name: string): string {
  return name.replace(/ & /g, ' and ');
}

export function parseApiRegion(apiRegion: { Name: string; ISO: string }): Region {
  return {
    name: normalizeRegionName(apiRegion.Name),
    iso: apiRegion.ISO,
  };
}
