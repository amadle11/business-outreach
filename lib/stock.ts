/**
 * Hand-picked free Unsplash photos (Unsplash License) for sample sites when a business has no
 * Google photos yet. Shown as placeholders and labeled as stock on the page.
 * First photo of each set is the hero; it should work behind large type.
 */
const SETS: Record<string, string[]> = {
  pizza: ["1716237389458-be18cf75fafe", "1716237388087-4e47595a6615", "1644917777632-04f68ce502dd", "1564936281403-f92f66f89ee0"],
  bakery: ["1568254183919-78a4f43a2877", "1517686469429-8bdb88b9f907", "1623334044303-241021148842", "1555507036-ab1f4038808a", "1608198093002-ad4e005484ec"],
  deli: ["1705647405231-c481e117e609", "1515936185222-2223551e65e0", "1784287746814-63aa7bf532c2", "1511018953270-acf4f613483a"],
  diner: ["1528207776546-365bb710ee93", "1541288097308-7b8e3f58c4c6", "1623953167060-8aab26c39079", "1517630871493-d7861e7ffa11"],
  cafe: ["1554118811-1e0d58224f24", "1541167760496-1628856ab772", "1495474472287-4d71bcdd2085", "1600093463592-8e36ae95ef56"],
  restaurant: ["1562050344-f7ad946cee35", "1565895405140-6b9830a88c19", "1565895405227-31cffbe0cf86", "1574966739987-65e38db0f7ce"],
  market: ["1591586116988-62fe65164f8d", "1485637701894-09ad422f6de6", "1437276030334-d2faf20c1323", "1599660869952-3852916ff82b"],
  barber: ["1585747860715-2ba37e788b70", "1503951914875-452162b0f3f1", "1621605815971-fbc98d665033", "1593702275687-f8b402bf1fb5"],
  salon: ["1633681926022-84c23e8cb2d6", "1634449571010-02389ed0f9b0", "1580618672591-eb180b1a973f", "1600948836101-f9ffda59d250"],
  auto: ["1625047509248-ec889cbff17f", "1645445522156-9ac06bc7a767", "1727893119356-1702fe921cf9", "1487754180451-c456f719a1fc"],
  marine: ["1584632252106-cf92568799c8", "1547205725-2a24bf99d0b8", "1647614923021-7ba40b7d2c9a"],
  plumbing: ["1676210134190-3f2c0d5cf58d", "1676210134188-4c05dd172f89", "1749532125405-70950966b0e5", "1640682841767-cdfce3aea6e0"],
  landscaping: ["1597201278257-3687be27d954", "1734303023491-db8037a21f09", "1668120089662-42642838cfef", "1734079692160-fcbe4be6ab96"],
  cleaning: ["1758273238415-01ec03d9ef27", "1585421514284-efb74c2b69ba", "1563453392212-326f5e854473", "1773579305267-8d75e0af5be4"],
  pet: ["1528846104175-4fd300ee59da", "1719464454959-9cf304ef4774", "1534361960057-19889db9621e", "1611173622933-91942d394b04"],
  retail: ["1441986300917-64674bd600d8", "1441984904996-e0b6ba687e04", "1546213290-e1b492ab3eee", "1630905119003-329447458f85"],
  town: ["1761850648640-2ee5870ee883", "1768180316485-2c7306ab38ff"],
};

const MATCH: [RegExp, string][] = [
  [/pizz/, "pizza"],
  [/bak|pastr|donut|bagel|dessert|cake/, "bakery"],
  [/deli|sandwich|sub|hoagie|butcher/, "deli"],
  [/diner|breakfast|brunch|pancake/, "diner"],
  [/coffee|cafe|café|espresso|\btea\b/, "cafe"],
  [/produce|market|grocer|farm/, "market"],
  [/restaurant|grill|bistro|kitchen|food|seafood|bar\b|tavern|pub/, "restaurant"],
  [/barber/, "barber"],
  [/salon|hair|beauty|nail|spa|lash|brow/, "salon"],
  [/boat|marine|marina/, "marine"],
  [/auto|car|tire|mechanic|body shop|collision|motorcycle/, "auto"],
  [/electric/, "electrical"],
  [/plumb|water heater|drain/, "plumbing"],
  [/heating|hvac|air cond|furnace|cooling|heat pump/, "hvac"],
  [/landscap|lawn|garden|tree|nursery/, "landscaping"],
  [/clean|maid|janitor|laundr/, "cleaning"],
  [/pet|dog|groom|vet|kennel/, "pet"],
  [/shop|store|boutique|tailor|cloth|gift|florist|jewel/, "retail"],
];

// Google often gives a vague category ("Service", "Contractor"), so the trade in the business's own name decides next.
const NAME_MATCH: [RegExp, string][] = [
  [/\bclean(ing|ers?)\b|\bmaids?\b|\bjanitorial\b/, "cleaning"],
  [/\belectric(al|ians?)?\b/, "electrical"],
  [/\bplumb(ing|ers?)\b/, "plumbing"],
  [/\bheating\b|\bhvac\b|\bair conditioning\b|\bcooling\b/, "hvac"],
  [/\blandscap(ing|ers?|es?)\b|\blawn\b/, "landscaping"],
  [/\b(marine|boats?|outboard)\b/, "marine"],
];

/** True when there are stock photos of this exact trade. Without them, no photo beats a photo of another trade. */
export function hasStock(kind: string) {
  return kind in SETS;
}

/** Which photo set (and look) fits the business, from its Google category, its name, then its profile. */
export function kindOf(category: string | null, profile: string | null, name: string | null = null): string {
  const hay = `${category || ""} ${profile || ""}`.toLowerCase();
  return (
    MATCH.find(([re]) => re.test(hay))?.[1] ??
    NAME_MATCH.find(([re]) => re.test((name || "").toLowerCase()))?.[1] ??
    (profile === "food" ? "restaurant" : profile === "home" ? "trade" : profile === "beauty" ? "salon" : profile === "auto" ? "auto" : profile === "pet" ? "pet" : profile === "retail" ? "retail" : "town")
  );
}

export function stockPhotos(kind: string): ((w: number) => string)[] {
  return (SETS[kind] ?? SETS.town).map((id) => (w: number) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${w}&q=72`);
}
