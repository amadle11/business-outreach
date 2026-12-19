/** One part of a Google Places address (city, state, zip...). */
export type AddressComponent = { longText?: string; shortText?: string; types?: string[] };

/**
 * Finds one address part by type. Google leaves `types` out of a part when it has none, so a
 * missing list must be skipped, not read: reading it crashed every weekly lead search from Dec 17.
 */
export function addressPart(parts: AddressComponent[] | undefined, type: string, short = false): string | null {
  const c = parts?.find((a) => Array.isArray(a.types) && a.types.includes(type));
  if (!c) return null;
  return (short ? c.shortText : c.longText) ?? c.longText ?? c.shortText ?? null;
}
