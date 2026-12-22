/**
 * Page content for the standard multi-page sample site, by kind of business (see kindOf in lib/stock).
 * Everything here has to be true for any business of that kind: no prices, no menu items, no years,
 * no awards. Specific facts (hours, address, phone, rating, reviews) come from the Google listing.
 */

export type Family = "food" | "style" | "trade";
export type Kit = {
  family: Family;
  /** The second page: a menu for food, services for everyone else. */
  offer: { label: string; path: "menu" | "services"; title: string; intro: string; sections: { title: string; blurb: string }[] };
  /** What a visitor does: "order", "book", "get a quote". Used in buttons and the FAQ. */
  action: { verb: string; button: string };
  /** Line on the closing call-to-action band. */
  closer: string;
  /** Second "about" paragraph, after the profile's first. */
  story: (name: string, town: string) => string;
  values: { title: string; blurb: string }[];
  /** Only trades get a how-it-works strip. */
  steps?: { title: string; blurb: string }[];
};

const FOOD_VALUES = [
  { title: "Made to order", blurb: "Your food is made when you order it, not hours before." },
  { title: "Local through and through", blurb: "Owned and run right here, by people who live nearby." },
  { title: "Come as you are", blurb: "Grab it to go, or sit down and stay a while." },
];
const STYLE_VALUES = [
  { title: "Real attention", blurb: "You get time to say what you want, and someone who listens." },
  { title: "Local regulars", blurb: "Plenty of the people in the chair today were here last month too." },
  { title: "Easy to book", blurb: "Call ahead to hold a spot, or ask about walk-ins." },
];
const TRADE_VALUES = [
  { title: "Straight answers", blurb: "You hear what's wrong and what it takes to fix it before work starts." },
  { title: "Local and nearby", blurb: "Based in town, so help isn't coming from two counties away." },
  { title: "Done right", blurb: "The job isn't finished until it works and you're happy with it." },
];
const TRADE_STEPS = [
  { title: "Call or text", blurb: "Tell us what's going on. A photo helps if you have one." },
  { title: "Get a clear quote", blurb: "We look at the problem and tell you what it will take." },
  { title: "Consider it handled", blurb: "We do the work and make sure it's right before we leave." },
];

const food = (title: string, intro: string, sections: Kit["offer"]["sections"], closer: string): Kit => ({
  family: "food",
  offer: { label: "Menu", path: "menu", title, intro, sections },
  action: { verb: "order", button: "Call to order" },
  closer,
  story: (n, t) =>
    `Stop in when you're hungry, or call ahead and it'll be ready when you get here. Either way, ${n} is the kind of place ${t} keeps coming back to.`,
  values: FOOD_VALUES,
});
const style = (title: string, intro: string, sections: Kit["offer"]["sections"], button = "Book a visit"): Kit => ({
  family: "style",
  offer: { label: "Services", path: "services", title, intro, sections },
  action: { verb: "book", button },
  closer: "Ready when you are.",
  story: (n, t) =>
    `Whether you know exactly what you want or need a second opinion, ${n} takes the time to get it right. Call to book, or stop by and see what's open in ${t} today.`,
  values: STYLE_VALUES,
});
const trade = (title: string, intro: string, sections: Kit["offer"]["sections"], closer: string): Kit => ({
  family: "trade",
  offer: { label: "Services", path: "services", title, intro, sections },
  action: { verb: "get a quote", button: "Call for a quote" },
  closer,
  story: (n, t) =>
    `When something breaks, you want a real person on the phone and someone who shows up. ${n} works across ${t} and the towns around it.`,
  values: TRADE_VALUES,
  steps: TRADE_STEPS,
});

export const KITS: Record<string, Kit> = {
  pizza: food(
    "What's coming out of the oven",
    "Pizza made to order, plus the rest of the menu you come back for. Call ahead and it'll be hot when you walk in.",
    [
      { title: "Pizza", blurb: "Made to order, the way you like it." },
      { title: "Takeout", blurb: "Call ahead, skip the wait, pick it up hot." },
      { title: "Feeding a crowd", blurb: "Ordering for a party, a team or the office? Call and we'll sort it out." },
    ],
    "Order ahead or stop by.",
  ),
  deli: food(
    "Stacked, sliced and made to order",
    "Sandwiches built the way you ask, plus everything else behind the counter.",
    [
      { title: "Sandwiches", blurb: "Built to order, as big as you want them." },
      { title: "From the counter", blurb: "Ask what's fresh today." },
      { title: "Platters and parties", blurb: "Feeding a group? Call ahead and we'll get it ready." },
    ],
    "Call ahead, skip the line.",
  ),
  market: food(
    "Fresh every day",
    "Stop in for the week's groceries or just what you need for tonight.",
    [
      { title: "Fresh picks", blurb: "What came in today is out on the shelves." },
      { title: "Everyday staples", blurb: "The basics, close to home." },
      { title: "Ask us", blurb: "Looking for something? Call and we'll check." },
    ],
    "Stop by today.",
  ),
  bakery: food(
    "Out of the oven this morning",
    "Baked fresh daily. Come early for the best pick, or call ahead and we'll set it aside.",
    [
      { title: "Fresh every morning", blurb: "Baked here, daily." },
      { title: "Something sweet", blurb: "For you, or for the table." },
      { title: "Special orders", blurb: "Celebrating something? Call and ask what we can do." },
    ],
    "Come early, or call ahead.",
  ),
  diner: food(
    "Breakfast, lunch, and everything in between",
    "Classic diner comfort, served friendly and fast.",
    [
      { title: "Breakfast", blurb: "The way breakfast should be." },
      { title: "Lunch and more", blurb: "Plates that fill you up." },
      { title: "To go", blurb: "Call it in and grab it on your way." },
    ],
    "Pull up a booth.",
  ),
  cafe: food(
    "Pour, sip, stay a while",
    "Coffee and something good to go with it.",
    [
      { title: "Coffee", blurb: "Made the way you take it." },
      { title: "Something to eat", blurb: "Ask what's on the counter today." },
      { title: "To go", blurb: "In a hurry? We'll be quick." },
    ],
    "Your next coffee is waiting.",
  ),
  restaurant: food(
    "What's on the table",
    "Sit down, settle in, and let us take care of the rest.",
    [
      { title: "Dine in", blurb: "Settle in and stay a while." },
      { title: "Takeout", blurb: "Call ahead and pick it up on your way home." },
      { title: "Groups and gatherings", blurb: "Bringing a crowd? Call and we'll plan it with you." },
    ],
    "Save room. Come hungry.",
  ),
  barber: style(
    "In the chair",
    "Cuts and cleanups done right, by people who care how you walk out.",
    [
      { title: "Haircuts", blurb: "Classic or current, tell us what you're after." },
      { title: "Beard and line‑ups", blurb: "Clean edges, sharp lines." },
      { title: "Kids' cuts", blurb: "Ask about cuts for the little ones." },
      { title: "Walk-ins", blurb: "Call ahead to check the wait." },
    ],
    "Book a cut",
  ),
  salon: style(
    "Services",
    "Time set aside just for you, with someone who listens first.",
    [
      { title: "Cut and style", blurb: "A look that suits you and is easy to live with." },
      { title: "Color", blurb: "From a refresh to something new." },
      { title: "Treatments", blurb: "Ask what's right for your hair." },
      { title: "Special occasions", blurb: "Weddings, events, a big day? Call to plan it." },
    ],
  ),
  pet: style(
    "Pampering, the gentle way",
    "Calm hands and patience, so your pet comes home happy.",
    [
      { title: "Grooming", blurb: "Bath, brush and tidy, done with care." },
      { title: "Nail trims", blurb: "Quick, careful and calm." },
      { title: "First visits", blurb: "Nervous pup? Tell us and we'll take it slow." },
    ],
    "Book a visit",
  ),
  retail: style(
    "What you'll find",
    "A shop worth the trip, with people who know what's on the shelves.",
    [
      { title: "New arrivals", blurb: "There's always something new. Stop in and look around." },
      { title: "Gifts", blurb: "Need an idea? Just ask." },
      { title: "Special orders", blurb: "Can't find it? We'll see if we can get it." },
    ],
    "Call the shop",
  ),
  town: style(
    "How we can help",
    "Local, reliable, and easy to reach.",
    [
      { title: "Friendly service", blurb: "A real person who knows the area." },
      { title: "Questions welcome", blurb: "Not sure what you need? Call and ask." },
      { title: "Close to home", blurb: "Right here in town." },
    ],
    "Call us",
  ),
  plumbing: trade(
    "What we fix",
    "Leaks, clogs, heat, hot water. If it runs through pipes, call us.",
    [
      { title: "Repairs", blurb: "Leaks, drips, clogs and breaks, found and fixed." },
      { title: "Heating and hot water", blurb: "When the heat or hot water quits, call." },
      { title: "Installs and upgrades", blurb: "New fixtures and equipment, put in properly." },
      { title: "Homes and businesses", blurb: "Residential and commercial work around town." },
    ],
    "Tell us what needs fixing.",
  ),
  hvac: trade(
    "Heating and cooling",
    "Heat when it's cold, cool air when it's hot, and someone to call when either one quits.",
    [
      { title: "Repairs", blurb: "No heat or no cooling? Tell us what it's doing." },
      { title: "Seasonal tune-ups", blurb: "A check before the weather turns, so it runs when you need it." },
      { title: "New systems", blurb: "Replacements sized for your space and put in properly." },
      { title: "Homes and businesses", blurb: "Residential and commercial work around town." },
    ],
    "Comfortable again, soon.",
  ),
  auto: trade(
    "Under the hood",
    "Straight answers about your car, and work done right the first time.",
    [
      { title: "Diagnostics", blurb: "Warning light on? We'll find out why." },
      { title: "Brakes and suspension", blurb: "Stop well, ride smooth." },
      { title: "Maintenance", blurb: "Oil changes and the regular upkeep that keeps you going." },
      { title: "Repairs", blurb: "Tell us what it's doing and we'll take a look." },
    ],
    "Let's get you back on the road.",
  ),
  marine: trade(
    "Back on the water",
    "Service and repair to keep your boat ready when the weather is.",
    [
      { title: "Service", blurb: "Regular upkeep before and during the season." },
      { title: "Repairs", blurb: "Tell us what's wrong and we'll get to it." },
      { title: "Seasonal prep", blurb: "Ready in spring, put away right in the fall." },
    ],
    "Get back on the water.",
  ),
  landscaping: trade(
    "Outside, handled",
    "Lawns, beds and yards kept the way you want them.",
    [
      { title: "Lawn care", blurb: "Cut, edged and looking sharp." },
      { title: "Planting and beds", blurb: "Fresh color and clean lines." },
      { title: "Cleanups", blurb: "Spring and fall cleanups, done thoroughly." },
      { title: "Bigger projects", blurb: "Have a plan for the yard? Let's talk it through." },
    ],
    "Let's make the yard yours again.",
  ),
  electrical: trade(
    "Electrical work, done safely",
    "Repairs, upgrades and new wiring for homes and businesses.",
    [
      { title: "Repairs", blurb: "Dead outlets, tripping breakers, lights that flicker." },
      { title: "Panels and wiring", blurb: "Room for everything you plug in." },
      { title: "Lighting", blurb: "Inside and out, put where you need it." },
      { title: "Bigger projects", blurb: "Renovating or adding on? Let's plan the electrical early." },
    ],
    "Got an electrical problem? Call.",
  ),
  trade: trade(
    "Good work, start to finish",
    "Tell us what you need done and we'll talk through how to do it right.",
    [
      { title: "Repairs", blurb: "Small fixes before they turn into big ones." },
      { title: "New work", blurb: "Planned with you, then done properly." },
      { title: "Homes", blurb: "Careful in the places you live." },
      { title: "Businesses", blurb: "Work scheduled around your day." },
    ],
    "Have a job in mind? Call.",
  ),
  cleaning: trade(
    "Clean, top to bottom",
    "Reliable cleaning for homes and businesses, done the same careful way every time.",
    [
      { title: "Regular cleaning", blurb: "Weekly, every other week, or whatever fits." },
      { title: "Deep cleans", blurb: "The once-in-a-while top-to-bottom." },
      { title: "Move in, move out", blurb: "Leave it spotless, or start fresh." },
      { title: "Businesses", blurb: "Offices and shops kept clean." },
    ],
    "Come home to clean.",
  ),
};

export function kitFor(kind: string): Kit {
  return KITS[kind] ?? KITS.town;
}

/** URL segment after /p/[slug]/ for each page of the standard site. */
export type SitePage = "home" | "offer" | "about" | "visit";
export function pageFromSegment(seg: string): SitePage | null {
  if (seg === "menu" || seg === "services") return "offer";
  if (seg === "about") return "about";
  if (seg === "visit") return "visit";
  return null;
}
