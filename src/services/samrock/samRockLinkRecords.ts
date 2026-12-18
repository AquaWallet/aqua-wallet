import type { SamRockLinkRecord } from '../storage/types';

export const SAMROCK_LINKS_MAX = 10;

/** Newest last, one record per host, oldest dropped past the cap. */
export function mergeSamRockLink(
  existing: readonly SamRockLinkRecord[] | undefined,
  link: SamRockLinkRecord,
): SamRockLinkRecord[] {
  return [...(existing ?? []).filter(record => record.host !== link.host), link].slice(
    -SAMROCK_LINKS_MAX,
  );
}
