export interface SearchableItem {
  name: string;
  iso?: string;
  searchCode?: string;
}

// Query aliases so a common abbreviation still finds its region by name or ISO code.
const ALIAS_NAMES: Record<string, string[]> = {
  usa: ['united states', 'united states of america'],
  us: ['united states', 'united states of america'],
  uk: ['united kingdom', 'great britain'],
  uae: ['united arab emirates'],
};

const ALIAS_ISOS: Record<string, string[]> = {
  usa: ['us'],
  us: ['us'],
  uk: ['gb', 'uk'],
  uae: ['ae'],
};

export function rankSearchItem(region: SearchableItem, query: string): 0 | 1 | null {
  const regionName = region.name.toLowerCase();
  const regionIso = (region.iso ?? region.searchCode ?? '').toLowerCase();

  const nameCandidates = [query, ...(ALIAS_NAMES[query] ?? [])];
  const isoCandidates = [query, ...(ALIAS_ISOS[query] ?? [])];

  const startsWith = nameCandidates.some(candidate => regionName.startsWith(candidate));
  const isoMatches = isoCandidates.some(candidate => regionIso === candidate);
  if (startsWith || isoMatches) return 0;

  const contains = nameCandidates.some(
    candidate => regionName.includes(candidate) && !regionName.startsWith(candidate),
  );
  if (contains) return 1;

  return null;
}
