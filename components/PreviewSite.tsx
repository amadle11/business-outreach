import { getProfile } from "@/lib/profiles";
import { hasStock, kindOf, stockPhotos } from "@/lib/stock";
import { parseJson, type Business, type Review } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import { kitFor, type SitePage } from "@/lib/sitekit";
import PreviewMotion from "./PreviewMotion";

/**
 * The standard sample site each business gets (and the fallback when an AI-built one doesn't pass the check).
 * Four pages: home, menu or services, about, visit. Three art directions, chosen by kind of business:
 *  - poster   (food): full-bleed photo, huge name, colored info bar, a menu board, a rating stamp
 *  - studio   (salons, barbers, shops, pets): an editorial lookbook, split hero, ruled service list
 *  - dispatch (trades, auto, marine): the phone number is the headline, how-it-works steps
 * Real Google photos are used when the listing has them; otherwise hand-picked stock photos, labeled as such.
 * Page copy is generic-but-true for the kind of business (lib/sitekit); facts come from the Google listing.
 */

type Layout = "poster" | "studio" | "dispatch";
type Look = {
  layout: Layout;
  display: string;
  body: string;
  fonts: string;
  dw: number;
  stretch?: string;
  upper?: boolean;
  track: string;
  paper: string;
  ink: string;
  soft: string;
  accent: string;
  onAccent: string;
  band: string;
  onBand: string;
  headline: string;
};

const BRICO = "family=Bricolage+Grotesque:opsz,wdth,wght@12..96,75..100,400..800";
const FIG = "family=Figtree:wght@400;500;600;700";
const BARLOW = "family=Barlow+Condensed:wght@600;700;800&family=Barlow:wght@400;500;600;700";

const LOOKS: Record<string, Look> = {
  pizza: { layout: "poster", display: "Bricolage Grotesque", body: "Figtree", fonts: `${BRICO}&${FIG}`, dw: 800, stretch: "75%", track: "-0.02em", paper: "#ffffff", ink: "#1b1512", soft: "#5d5550", accent: "#c8281e", onAccent: "#ffffff", band: "#1f4a33", onBand: "#ffffff", headline: "Hot, fresh, and made right here." },
  deli: { layout: "poster", display: "Bricolage Grotesque", body: "Figtree", fonts: `${BRICO}&${FIG}`, dw: 800, stretch: "75%", track: "-0.02em", paper: "#ffffff", ink: "#14251c", soft: "#53605a", accent: "#1f5b3f", onAccent: "#ffffff", band: "#e3b23c", onBand: "#14251c", headline: "Stacked high and made to order." },
  market: { layout: "poster", display: "Bricolage Grotesque", body: "Figtree", fonts: `${BRICO}&${FIG}`, dw: 800, stretch: "75%", track: "-0.02em", paper: "#ffffff", ink: "#16261a", soft: "#55625a", accent: "#2e6b34", onAccent: "#ffffff", band: "#f28c28", onBand: "#16261a", headline: "Fresh every day, close to home." },
  bakery: { layout: "poster", display: "Young Serif", body: "Figtree", fonts: `family=Young+Serif&${FIG}`, dw: 400, track: "-0.01em", paper: "#ffffff", ink: "#3b2416", soft: "#6b5a4f", accent: "#3b2416", onAccent: "#fbe9c2", band: "#f2b134", onBand: "#3b2416", headline: "Baked fresh, every morning." },
  diner: { layout: "poster", display: "Shrikhand", body: "Figtree", fonts: `family=Shrikhand&${FIG}`, dw: 400, track: "0", paper: "#ffffff", ink: "#1d3557", soft: "#4f5d70", accent: "#d7263d", onAccent: "#ffffff", band: "#a8dadc", onBand: "#1d3557", headline: "Pull up a booth." },
  cafe: { layout: "poster", display: "DM Serif Display", body: "DM Sans", fonts: "family=DM+Serif+Display&family=DM+Sans:wght@400;500;600;700", dw: 400, track: "-0.01em", paper: "#f6f4f2", ink: "#2b1d16", soft: "#625650", accent: "#2a6f6b", onAccent: "#ffffff", band: "#2b1d16", onBand: "#eadbc8", headline: "Your new regular spot." },
  restaurant: { layout: "poster", display: "Gloock", body: "Figtree", fonts: `family=Gloock&${FIG}`, dw: 400, track: "-0.01em", paper: "#ffffff", ink: "#2a1a26", soft: "#5f5560", accent: "#7a1f3d", onAccent: "#ffffff", band: "#2a1a26", onBand: "#e9d8a6", headline: "Good food, good company." },
  barber: { layout: "studio", display: "Big Shoulders Display", body: "Barlow", fonts: "family=Big+Shoulders+Display:wght@700;800;900&family=Barlow:wght@400;500;600;700", dw: 800, upper: true, track: "0.01em", paper: "#ededE9", ink: "#102a43", soft: "#4c5b6b", accent: "#102a43", onAccent: "#ededE9", band: "#b7894b", onBand: "#102a43", headline: "Sharp cuts, no fuss." },
  salon: { layout: "studio", display: "Instrument Serif", body: "Inter Tight", fonts: "family=Instrument+Serif:ital@0;1&family=Inter+Tight:wght@400;500;600;700", dw: 400, track: "-0.01em", paper: "#ffffff", ink: "#2e1a2b", soft: "#66586a", accent: "#2e1a2b", onAccent: "#ffffff", band: "#ead8d2", onBand: "#2e1a2b", headline: "Leave feeling like yourself, only better." },
  pet: { layout: "studio", display: "Fredoka", body: "Nunito Sans", fonts: "family=Fredoka:wght@500;600;700&family=Nunito+Sans:wght@400;600;700", dw: 600, track: "-0.01em", paper: "#ffffff", ink: "#17324d", soft: "#4f6378", accent: "#17324d", onAccent: "#ffffff", band: "#d7ecff", onBand: "#17324d", headline: "Gentle hands, happy pets." },
  retail: { layout: "studio", display: "Syne", body: "Inter Tight", fonts: "family=Syne:wght@600;700;800&family=Inter+Tight:wght@400;500;600;700", dw: 700, track: "-0.03em", paper: "#ffffff", ink: "#1e1e24", soft: "#5c5c66", accent: "#2546f0", onAccent: "#ffffff", band: "#eef0f7", onBand: "#1e1e24", headline: "Worth the trip." },
  town: { layout: "studio", display: "Bricolage Grotesque", body: "Figtree", fonts: `${BRICO}&${FIG}`, dw: 700, track: "-0.03em", paper: "#ffffff", ink: "#1c2733", soft: "#56616d", accent: "#0f766e", onAccent: "#ffffff", band: "#e6f0ee", onBand: "#1c2733", headline: "Here when you need us." },
  plumbing: { layout: "dispatch", display: "Barlow Condensed", body: "Barlow", fonts: BARLOW, dw: 800, upper: true, track: "0", paper: "#ffffff", ink: "#0b2545", soft: "#4d5d72", accent: "#ff6b1a", onAccent: "#0b2545", band: "#0b2545", onBand: "#ffffff", headline: "Fixed right the first time." },
  hvac: { layout: "dispatch", display: "Barlow Condensed", body: "Barlow", fonts: BARLOW, dw: 800, upper: true, track: "0", paper: "#ffffff", ink: "#0b2545", soft: "#4d5d72", accent: "#3fa9f5", onAccent: "#0b2545", band: "#0b2545", onBand: "#ffffff", headline: "Comfortable, all year." },
  electrical: { layout: "dispatch", display: "Barlow Condensed", body: "Barlow", fonts: BARLOW, dw: 800, upper: true, track: "0", paper: "#ffffff", ink: "#0b2545", soft: "#4d5d72", accent: "#ffc21a", onAccent: "#0b2545", band: "#0b2545", onBand: "#ffffff", headline: "Safe, clean electrical work." },
  trade: { layout: "dispatch", display: "Barlow Condensed", body: "Barlow", fonts: BARLOW, dw: 800, upper: true, track: "0", paper: "#ffffff", ink: "#0b2545", soft: "#4d5d72", accent: "#ff6b1a", onAccent: "#0b2545", band: "#0b2545", onBand: "#ffffff", headline: "Done right, start to finish." },
  auto: { layout: "dispatch", display: "Barlow Condensed", body: "Barlow", fonts: BARLOW, dw: 800, upper: true, track: "0", paper: "#ffffff", ink: "#1f232b", soft: "#585e69", accent: "#ffc700", onAccent: "#1f232b", band: "#1f232b", onBand: "#ffffff", headline: "Straight answers. Solid work." },
  marine: { layout: "dispatch", display: "Barlow Condensed", body: "Barlow", fonts: BARLOW, dw: 800, upper: true, track: "0", paper: "#ffffff", ink: "#0a3150", soft: "#4b6075", accent: "#5fd0df", onAccent: "#0a3150", band: "#0a3150", onBand: "#ffffff", headline: "Back on the water, fast." },
  landscaping: { layout: "dispatch", display: "Barlow Condensed", body: "Barlow", fonts: BARLOW, dw: 800, upper: true, track: "0", paper: "#ffffff", ink: "#183a24", soft: "#4f6555", accent: "#a4de02", onAccent: "#183a24", band: "#1e5631", onBand: "#ffffff", headline: "A yard you'll want to sit in." },
  cleaning: { layout: "dispatch", display: "Barlow Condensed", body: "Barlow", fonts: BARLOW, dw: 800, upper: true, track: "0", paper: "#ffffff", ink: "#12355b", soft: "#4d6078", accent: "#7fe3ec", onAccent: "#12355b", band: "#12355b", onBand: "#ffffff", headline: "Come home to clean." },
};

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const tidy = (h: string) => h.replace(/:00/g, "").replace(/\s*[–-]\s*/g, " to ");

function nowNJ() {
  return new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" }));
}

/** Today's hours and whether it's open right now (New Jersey time), from Google's hours lines. */
function today(hours: string[]): { line: string; open: boolean | null; until: string } {
  const now = nowNJ();
  const raw = hours.find((h) => h.startsWith(DAYS[now.getDay()]))?.split(": ").slice(1).join(": ");
  if (!raw) return { line: "", open: null, until: "" };
  if (/closed/i.test(raw)) return { line: "Closed today", open: false, until: "" };
  if (/24 hours/i.test(raw)) return { line: "Open 24 hours", open: true, until: "" };
  const mins = now.getHours() * 60 + now.getMinutes();
  const re = /(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*[–-]\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/gi;
  const to = (h: string, m: string | undefined, ap: string | undefined) => ((+h % 12) + (/p/i.test(ap || "") ? 12 : 0)) * 60 + +(m || 0);
  let open: boolean | null = null;
  let until = "";
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    open = open ?? false;
    const s = to(m[1], m[2], m[3] || m[6]);
    let e = to(m[4], m[5], m[6]);
    if (e <= s) e += 1440;
    if (mins >= s && mins < e) {
      open = true;
      until = `${m[4]}${m[5] && m[5] !== "00" ? `:${m[5]}` : ""} ${(m[6] || "").toUpperCase()}`.trim();
    }
  }
  return { line: tidy(raw), open, until };
}

const P = {
  phone: "M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z",
  pin: "M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0ZM12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  check: "M20 6 9 17l-5-5",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM12 6v6l4 2",
  star: "m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z",
  arrow: "M5 12h14M13 6l6 6-6 6",
};
function Ico({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}


export default function PreviewSite({ b, s, banner = true, page = "home" }: { b: Business; s: Settings; banner?: boolean; page?: SitePage }) {
  const p = getProfile(b.profile);
  const kind = kindOf(b.category, b.profile, b.name);
  const L = LOOKS[kind] ?? LOOKS.town;
  const kit = kitFor(kind);
  const town = b.city || "your area";
  const state = b.state || "NJ";
  const google = parseJson<{ name: string }[]>(b.photos, []).filter((x) => x?.name);
  // Even one real photo of theirs beats stock when there is no stock of their exact trade.
  const usingStock = google.length < (hasStock(kind) ? 3 : 1);
  const pics: ((w: number) => string)[] = usingStock
    ? stockPhotos(kind)
    : google.map((g) => (w: number) => `/api/photo?name=${encodeURIComponent(g.name)}&w=${w}`);
  const pic = (i: number, w: number) => pics[i % pics.length](w);
  const allReviews = parseJson<Review[]>(b.reviews, []).filter((r) => r.text && r.rating >= 4 && r.text.length > 40);
  const hours = parseJson<string[]>(b.hours, []);
  const tel = b.phone ? `tel:${b.phone.replace(/[^\d+]/g, "")}` : undefined;
  const mapQ = encodeURIComponent(b.address || `${b.name} ${town}`);
  const directions = `https://www.google.com/maps/dir/?api=1&destination=${mapQ}`;
  const t = today(hours);
  const todayName = DAYS[nowNJ().getDay()];
  const street = (b.street || b.address?.split(",")[0] || "").replace(/\bRd\b/, "Road").replace(/\bAve\b/, "Avenue").replace(/\bSt\b/, "Street");
  const category = (b.category || p.label).replace(/^./, (c) => c.toUpperCase());
  const where = street ? `${category} ${/^\d/.test(street) ? "at" : "on"} ${street} in ${town}.` : `${category} in ${town}, ${state}.`;
  const place = street ? `${street}, ${town}` : `${town}, ${state}`;
  const address = b.address?.replace(/, USA$/, "") ?? place;
  const status =
    t.open === true
      ? t.until
        ? `Open now until ${t.until}`
        : "Open now"
      : t.line
        ? t.open === false && t.line !== "Closed today"
          ? `Closed now. Today ${t.line}`
          : t.line
        : "Call for hours";
  const myTel = s.my_phone ? s.my_phone.replace(/[^\d+]/g, "") : "";
  const clip = (x: string, n: number) => (x.length > n ? x.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : x);
  const rating = b.rating ? b.rating.toFixed(1) : "";
  const food = kit.family === "food";

  const base = `/p/${b.slug}`;
  const links: { key: SitePage; href: string; label: string }[] = [
    { key: "home", href: base, label: "Home" },
    { key: "offer", href: `${base}/${kit.offer.path}`, label: kit.offer.label },
    { key: "about", href: `${base}/about`, label: "About" },
    { key: "visit", href: `${base}/visit`, label: "Visit" },
  ];
  const href = (k: SitePage) => links.find((l) => l.key === k)!.href;
  const ext = { target: "_blank", rel: "noreferrer" } as const;

  const callBtn = (label: string = kit.action.button, cls = "b-btn") =>
    tel ? (
      <a className={cls} href={tel}>
        <Ico d={P.phone} size={17} />
        {label}
      </a>
    ) : (
      <a className={cls} href={directions} {...ext}>
        <Ico d={P.pin} size={17} />
        Get directions
      </a>
    );

  /* ---------- pieces ---------- */

  const Stamp = () =>
    rating ? (
      <div className="stamp" aria-label={`Rated ${rating} out of 5 on Google`}>
        <svg viewBox="0 0 200 200" aria-hidden="true">
          <defs>
            <path id="stamp-c" d="M100,100 m-80,0 a80,80 0 1,1 160,0 a80,80 0 1,1 -160,0" />
          </defs>
          <text>
            <textPath href="#stamp-c" startOffset="0">
              {`Rated on Google  ✦  ${b.review_count ?? ""} reviews  ✦  Rated on Google  ✦  `}
            </textPath>
          </text>
        </svg>
        <span className="stamp-n">{rating}</span>
        <span className="stamp-s">
          <Ico d={P.star} size={14} />
          out of 5
        </span>
      </div>
    ) : null;

  const Offers = () => (
    <section className="of" aria-labelledby="of-h">
      <div className="w">
        <div className="of-head">
          <h2 id="of-h" data-reveal-text>
            {kit.offer.title}
          </h2>
          <a className="tl" href={href("offer")}>
            See the full {kit.offer.label.toLowerCase()}
            <Ico d={P.arrow} size={18} />
          </a>
        </div>
        <ul className="of-list">
          {kit.offer.sections.map((x) => (
            <li key={x.title}>
              <h3>{x.title}</h3>
              <p>{x.blurb}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );

  const Steps = () =>
    kit.steps ? (
      <section className="sp" aria-labelledby="sp-h">
        <div className="w">
          <h2 id="sp-h" data-reveal-text>
            How it works
          </h2>
          <ol className="sp-list">
            {kit.steps.map((x, i) => (
              <li key={x.title}>
                <span className="sp-n" aria-hidden="true">
                  {i + 1}
                </span>
                <h3>{x.title}</h3>
                <p>{i === 0 && b.phone ? `${x.blurb} ${b.phone}.` : x.blurb}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
    ) : null;

  const Gallery = ({ from, count }: { from: number; count: number }) => {
    const n = Math.max(1, Math.min(count, pics.length));
    return (
      <section className={`gal g${n}`} aria-label="Photos">
        {Array.from({ length: n }, (_, k) => from + k).map((i) => (
          <figure key={i} data-reveal-img>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pic(i, 1100)} alt="" loading="lazy" />
          </figure>
        ))}
      </section>
    );
  };

  const Reviews = ({ max }: { max: number }) => {
    const list = allReviews.slice(0, max);
    if (!rating && !list.length) return null;
    return (
      <section className="rv" aria-label="Reviews">
        <div className="w">
          <div className="rv-head">
            {rating ? (
              <p className="rv-big" data-reveal-text>
                Rated {rating} out of 5 by {b.review_count ?? "hundreds of"} people on Google.
              </p>
            ) : (
              <p className="rv-big" data-reveal-text>
                What people say.
              </p>
            )}
            {b.maps_url && (
              <a className="rv-link" href={b.maps_url} {...ext}>
                Read every review on Google
              </a>
            )}
          </div>
          {list.length > 0 && (
            <div className={`rv-grid n${list.length}`}>
              {list.map((r, i) => (
                <figure key={i} className={i === 0 ? "rv-q lead" : "rv-q"} style={i === 0 && list.length > 2 ? { gridRow: `span ${list.length - 1}` } : undefined}>
                  <div className="rv-stars" aria-label={`${r.rating} stars`}>
                    {Array.from({ length: 5 }, (_, k) => (
                      <Ico key={k} d={P.star} size={15} />
                    ))}
                  </div>
                  <blockquote>“{clip(r.text, i === 0 ? 280 : 200)}”</blockquote>
                  <figcaption>{r.author}</figcaption>
                </figure>
              ))}
            </div>
          )}
        </div>
      </section>
    );
  };

  const Visit = ({ title = "Come by" }: { title?: string }) => (
    <section className="vs" id="visit" aria-label="Hours and location">
      <div className="w vs-grid">
        <div>
          <h2>{title}</h2>
          <p className={`vs-status ${t.open ? "on" : ""}`}>
            <i />
            {status}
          </p>
          {hours.length ? (
            <table className="hrs">
              <tbody>
                {hours.map((h) => {
                  const [d, ...rest] = h.split(": ");
                  return (
                    <tr key={h} className={d === todayName ? "now" : ""}>
                      <th scope="row">{d}</th>
                      <td>{tidy(rest.join(": "))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <p className="muted">Call for hours.</p>
          )}
        </div>
        <div>
          <p className="addr">{address}</p>
          <div className="acts">
            <a className="b-btn" href={directions} {...ext}>
              <Ico d={P.pin} size={17} />
              Get directions
            </a>
            {tel && (
              <a className="b-ghost" href={tel}>
                Call {b.phone}
              </a>
            )}
          </div>
          <div className="map">
            <iframe title={`Map showing ${b.name}`} loading="lazy" src={`https://www.google.com/maps?q=${mapQ}&output=embed`} />
          </div>
        </div>
      </div>
    </section>
  );

  const PageHero = ({ title, sub, img }: { title: string; sub: string; img: number }) => (
    <header className="ph" id="top">
      <div className="ph-img">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={pic(img, 1800)} alt="" data-hero-img fetchPriority="high" />
      </div>
      <div className="w ph-copy">
        <p className="kick" data-hero-fade>
          {b.name}
        </p>
        <h1 className="ph-t" data-hero-line>
          {title}
        </h1>
        <p className="ph-sub" data-hero-fade>
          {sub}
        </p>
      </div>
    </header>
  );

  /* ---------- pages ---------- */

  const Home = () => (
    <>
      {L.layout === "poster" && (
        <header id="top">
          <div className="hp">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pic(0, 2000)} alt="" data-hero-img fetchPriority="high" />
            <div className="w hp-copy">
              <p className="kick" data-hero-fade>
                {where}
              </p>
              <h1 className="nm" data-hero-line>
                {b.name}
              </h1>
            </div>
          </div>
          <div className="bar">
            <div className="w">
              <span className="bar-status" data-hero-fade>
                <i className={t.open ? "on" : ""} />
                {status}
              </span>
              <a className="bar-addr" href={directions} {...ext} data-hero-fade>
                {place}
              </a>
              <span data-hero-fade>{callBtn()}</span>
            </div>
          </div>
        </header>
      )}

      {L.layout === "studio" && (
        <header id="top" className="hs">
          <div className="hs-copy">
            <p className="kick" data-hero-fade>
              {where}
            </p>
            <h1 className="nm" data-hero-line>
              {b.name}
            </h1>
            <p className="lede" data-hero-fade>
              {L.headline}
            </p>
            <div className="acts" data-hero-fade>
              {callBtn()}
              <a className="b-ghost" href={href("offer")}>
                See {kit.offer.label.toLowerCase()}
              </a>
            </div>
            <dl className="facts" data-hero-fade>
              <div>
                <dt>Today</dt>
                <dd>{status}</dd>
              </div>
              {rating ? (
                <div>
                  <dt>On Google</dt>
                  <dd>
                    {rating} stars, {b.review_count} reviews
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>
          <div className="hs-img">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pic(0, 1600)} alt="" data-hero-img fetchPriority="high" />
          </div>
        </header>
      )}

      {L.layout === "dispatch" && (
        <header id="top" className="hd">
          <div className="w hd-grid">
            <div className="hd-copy">
              <h1 className="hd-h" data-hero-fade>
                {category} in {town}, {state}
              </h1>
              {tel ? (
                <a className="hd-phone" href={tel} data-hero-line>
                  {b.phone}
                </a>
              ) : (
                <p className="hd-phone" data-hero-line>
                  {b.name}
                </p>
              )}
              <p className="hd-sub" data-hero-fade>
                {L.headline} Call or text for a quote.
              </p>
              <dl className="hd-facts" data-hero-fade>
                <div>
                  <dt>Today</dt>
                  <dd>{status}</dd>
                </div>
                {rating ? (
                  <div>
                    <dt>On Google</dt>
                    <dd>
                      {rating} stars, {b.review_count} reviews
                    </dd>
                  </div>
                ) : null}
                <div>
                  <dt>Based in</dt>
                  <dd>
                    {town}, {state}
                  </dd>
                </div>
              </dl>
            </div>
            <div className="hd-img">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={pic(0, 1400)} alt="" data-hero-img fetchPriority="high" />
            </div>
          </div>
        </header>
      )}

      <section className="in" id="about">
        <div className="w in-grid">
          <div className="in-copy">
            <h2 data-reveal-text>{L.layout === "studio" ? `Welcome to ${b.name}.` : L.layout === "dispatch" ? `Local help from people who pick up.` : L.headline}</h2>
            <p className="lead">{p.about(b.name, town)}</p>
            <div className="acts">
              <a className="b-btn" href={href("offer")}>
                {food ? "See the menu" : "See our services"}
              </a>
              <a className="b-ghost" href={href("about")}>
                About us
              </a>
            </div>
          </div>
          <div className="in-media">
            <figure className="in-img" data-reveal-img>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={pic(1, 1200)} alt="" loading="lazy" />
            </figure>
            {L.layout === "poster" && <Stamp />}
          </div>
        </div>
      </section>

      <Offers />
      <Steps />
      {pics.length > 2 && <Gallery from={2} count={3} />}
      <Reviews max={3} />
      <Visit title={kit.family === "trade" ? "Hours and location" : "Come by"} />
    </>
  );

  const Offer = () => (
    <>
      <PageHero title={kit.offer.label} sub={kit.offer.intro} img={2} />
      <section className="ol">
        <div className="w">
          <h2 className="ol-h" data-reveal-text>
            {kit.offer.title}
          </h2>
          <div className={`ol-grid n${kit.offer.sections.length}`}>
            {kit.offer.sections.map((x, i) => (
              <article className="ol-item" key={x.title}>
                <figure data-reveal-img>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={pic(i + 1, 1200)} alt="" loading="lazy" />
                </figure>
                <h3>{x.title}</h3>
                <p>{x.blurb}</p>
              </article>
            ))}
          </div>
        </div>
      </section>
      <section className="nt">
        <div className="w nt-box">
          <div>
            <h2>{food ? "Hungry already?" : "Not sure what you need?"}</h2>
            <p>{food ? "Call ahead and it'll be ready when you get here." : "Call and tell us what's going on. We'll point you the right way."}</p>
          </div>
          <div className="nt-act">
            {callBtn()}
            <p className="fine">
              {food ? "Your full menu and prices go right here." : "Your full list of services, with prices if you like, goes right here."}
            </p>
          </div>
        </div>
      </section>
      <Steps />
    </>
  );

  const About = () => (
    <>
      <PageHero title="Our story" sub={where} img={1} />
      <section className="st">
        <div className="w st-grid">
          <h2 data-reveal-text>{L.layout === "studio" ? L.headline : `${b.name}, right here in ${town}.`}</h2>
          <div className="st-copy">
            <p className="lead">{p.about(b.name, town)}</p>
            <p>{kit.story(b.name, town)}</p>
          </div>
        </div>
      </section>
      <section className="va" aria-label="What we care about">
        <div className="w">
          <ul className="va-list">
            {kit.values.map((x) => (
              <li key={x.title}>
                <h3>{x.title}</h3>
                <p>{x.blurb}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>
      <Gallery from={0} count={pics.length >= 4 ? 3 : pics.length} />
      <Reviews max={6} />
    </>
  );

  const faqs: { q: string; a: string }[] = [
    { q: "When are you open?", a: hours.length ? `${status}. The full week is listed above.` : "Call and we'll tell you today's hours." },
    { q: "Where are you?", a: `${address}. Tap “Get directions” for the fastest route.` },
    ...(tel ? [{ q: `How do I ${kit.action.verb}?`, a: `Call ${b.phone}. A real person picks up.` }] : []),
    ...(rating ? [{ q: "What do people say?", a: `We're rated ${rating} out of 5 from ${b.review_count} reviews on Google.` }] : []),
  ];
  const VisitPage = () => (
    <>
      <PageHero title="Visit" sub={`${status}. ${place}.`} img={3} />
      <Visit title="Hours" />
      <section className="fq" aria-labelledby="fq-h">
        <div className="w fq-grid">
          <h2 id="fq-h">Good to know</h2>
          <div className="fq-list">
            {faqs.map((f, i) => (
              <details key={f.q} open={i === 0}>
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </>
  );

  return (
    <div className={`ps L-${L.layout} K-${kind} P-${page}`} data-ps>
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link rel="stylesheet" href={`https://fonts.googleapis.com/css2?${L.fonts}&display=swap`} />
      <script
        dangerouslySetInnerHTML={{
          __html: `(function(){try{if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;var st=document.createElement('style');st.id='ps-hide';st.textContent='[data-ps] [data-hero-line],[data-ps] [data-hero-fade]{opacity:0}[data-ps] [data-mbar]{transform:translateY(140%)}';document.head.appendChild(st);setTimeout(function(){st.remove()},2500)}catch(e){}})();`,
        }}
      />
      <style>{css(L)}</style>

      {banner && (
        <div className="smp">
          <span className="long">This is a free {b.lead_type === "outdated" ? "redesign" : "website"} sample for {b.name}, made by {s.my_name}. </span>
          <span className="short">Free sample site by {s.my_name}. </span>
          {myTel ? (
            <>
              Like it? Call or text <a href={`tel:${myTel}`}>{s.my_phone}</a>
            </>
          ) : (
            "Like it? Reply to my message"
          )}
        </div>
      )}

      <nav className="top" data-top aria-label="Main">
        <div className="w">
          <a href={base} className="wm">
            {b.name}
          </a>
          <div className="nl">
            {links.map((l) => (
              <a key={l.key} href={l.href} aria-current={l.key === page ? "page" : undefined}>
                {l.label}
              </a>
            ))}
          </div>
          <div className="nr">
            {tel && (
              <a className="nl-call" href={tel} aria-label={`Call ${b.phone}`}>
                <Ico d={P.phone} size={16} />
                <span>{b.phone}</span>
              </a>
            )}
            <details className="mm">
              <summary aria-label="Open menu">
                <span />
                <span />
              </summary>
              <div className="mm-sheet">
                <ul>
                  {links.map((l) => (
                    <li key={l.key}>
                      <a href={l.href} aria-current={l.key === page ? "page" : undefined}>
                        {l.label}
                      </a>
                    </li>
                  ))}
                </ul>
                <div className="mm-info">
                  <p className={`vs-status ${t.open ? "on" : ""}`}>
                    <i />
                    {status}
                  </p>
                  <p>{address}</p>
                </div>
              </div>
            </details>
          </div>
        </div>
      </nav>

      <main>
        {page === "home" && <Home />}
        {page === "offer" && <Offer />}
        {page === "about" && <About />}
        {page === "visit" && <VisitPage />}
      </main>

      <section className="cta" aria-label="Get in touch">
        <div className="w cta-grid">
          <h2>{kit.closer}</h2>
          <div className="cta-acts">
            {tel ? (
              <a className="cta-phone" href={tel}>
                {b.phone}
              </a>
            ) : null}
            <a className="cta-dir" href={directions} {...ext}>
              <Ico d={P.pin} size={17} />
              {place}
            </a>
          </div>
        </div>
      </section>

      <footer className="ft">
        <div className="w">
          <div className="ft-top">
            <a className="ft-nm" href={base}>
              {b.name}
            </a>
            <ul className="ft-nav">
              {links.map((l) => (
                <li key={l.key}>
                  <a href={l.href}>{l.label}</a>
                </li>
              ))}
            </ul>
          </div>
          <div className="ft-cols">
            <div>
              <h3>Find us</h3>
              <p>{address}</p>
            </div>
            <div>
              <h3>Today</h3>
              <p>{status}</p>
            </div>
            <div>
              <h3>Call</h3>
              <p>{b.phone ?? "Not listed"}</p>
            </div>
          </div>
          <p className="ft-note">
            {usingStock ? "Photos are stock placeholders from Unsplash until we add your own." : "Photos from Google."}
            {banner ? ` Sample site by ${s.my_name}.` : ""}
          </p>
        </div>
      </footer>

      {tel && (
        <div className="mb" data-mbar>
          <a href={tel} className="mb-call">
            <Ico d={P.phone} size={18} />
            Call
          </a>
          <a href={directions} {...ext}>
            <Ico d={P.pin} size={18} />
            Directions
          </a>
        </div>
      )}

      <PreviewMotion />
    </div>
  );
}

function css(L: Look) {
  const disp = `font-family:"${L.display}",Georgia,serif;font-weight:${L.dw};letter-spacing:${L.track};${L.stretch ? `font-stretch:${L.stretch};` : ""}${L.upper ? "text-transform:uppercase;" : ""}`;
  const r = L.layout === "dispatch" ? "8px" : "0";
  return `

.ps{--paper:${L.paper};--ink:${L.ink};--soft:${L.soft};--a:${L.accent};--on-a:${L.onAccent};--band:${L.band};--on-band:${L.onBand};--r:${r};
  --line:color-mix(in srgb,var(--ink) 14%,transparent);--tint:color-mix(in srgb,var(--ink) 4%,var(--paper));
  --sec:clamp(80px,9vw,136px);
  font-family:"${L.body}",system-ui,-apple-system,"Segoe UI",sans-serif;font-size:17px;line-height:1.6;color:var(--ink);background:var(--paper);
  -webkit-font-smoothing:antialiased;-webkit-tap-highlight-color:transparent;overflow-x:clip;min-height:100vh}
.ps *{box-sizing:border-box}
.ps a{color:inherit;text-decoration:none}
.ps img{display:block;width:100%;height:100%;object-fit:cover}
.ps figure{margin:0}
.ps h1,.ps h2,.ps h3,.ps p,.ps ul,.ps ol,.ps dl,.ps dd{margin:0}
.ps ul,.ps ol{padding:0;list-style:none}
.ps .w{max-width:1280px;margin:0 auto;padding:0 48px}
.ps :focus-visible{outline:3px solid var(--a);outline-offset:3px}
.ps h2{${disp}font-size:clamp(36px,4.6vw,64px);line-height:1;text-wrap:balance}
.ps h3{${disp}font-size:clamp(22px,2vw,28px);line-height:1.1}
.ps .lead{font-size:20px;line-height:1.55;color:var(--soft);max-width:46ch}
.ps .muted{color:var(--soft)}
.ps .kick{font-size:16px;font-weight:500;margin-bottom:18px}

/* Buttons */
.ps .b-btn,.ps .b-ghost{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:54px;padding:0 26px;border-radius:999px;font-weight:600;font-size:16px;
  transition:transform .18s ease,background-color .18s ease,box-shadow .18s ease,color .18s ease;cursor:pointer}
.L-poster .b-btn,.L-poster .b-ghost,.L-studio .b-btn,.L-studio .b-ghost{border-radius:2px}
.ps .b-btn{background:var(--a);color:var(--on-a)}
.ps .b-btn:hover{transform:translateY(-1px);background:color-mix(in srgb,var(--a) 86%,#000)}
.ps .b-ghost{box-shadow:inset 0 0 0 1.5px var(--line)}
.ps .b-ghost:hover{box-shadow:inset 0 0 0 1.5px var(--ink)}
.ps .b-btn:active,.ps .b-ghost:active{transform:scale(.97)}
.ps .b-btn svg{transition:transform .25s ease}
.ps .b-btn:hover svg{transform:rotate(-12deg)}
.ps .acts{display:flex;gap:12px;flex-wrap:wrap}
.ps .tl{display:inline-flex;align-items:center;gap:10px;font-weight:600;font-size:17px;padding:6px 0;border-bottom:1.5px solid currentColor}
.ps .tl svg{transition:transform .25s ease}
.ps .tl:hover svg{transform:translateX(4px)}

/* Sample note */
.ps .smp{background:#111;color:rgba(255,255,255,.78);font-size:13.5px;text-align:center;padding:9px 16px}
.ps .smp a{color:#fff;font-weight:600;text-decoration:underline;text-underline-offset:3px}
.ps .smp .short{display:none}

/* Top bar */
.ps .top{position:sticky;top:0;z-index:40;background:color-mix(in srgb,var(--paper) 90%,transparent);backdrop-filter:saturate(1.4) blur(14px);-webkit-backdrop-filter:saturate(1.4) blur(14px);border-bottom:1px solid var(--line);transition:box-shadow .3s ease}
.ps .top.is-scrolled{box-shadow:0 10px 30px -20px rgba(0,0,0,.4)}
.ps .top .w{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:24px;height:72px}
.ps .wm{${disp}font-size:${L.upper ? "25px" : "23px"};line-height:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.ps .nl{display:flex;gap:6px}
.ps .nl a{position:relative;padding:10px 14px;font-size:15.5px;font-weight:500;color:var(--soft);border-radius:999px;transition:color .15s,background-color .15s}
.ps .nl a:hover{color:var(--ink);background:var(--tint)}
.ps .nl a[aria-current]{color:var(--ink)}
.ps .nl a[aria-current]::after{content:"";position:absolute;left:14px;right:14px;bottom:3px;height:2px;background:var(--a)}
.ps .nr{display:flex;align-items:center;justify-content:flex-end;gap:10px}
.ps .nl-call{display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 18px;border-radius:999px;background:var(--a);color:var(--on-a);font-weight:700;font-size:15px;font-variant-numeric:tabular-nums;transition:background-color .15s,transform .15s}
.ps .nl-call:hover{background:color-mix(in srgb,var(--a) 86%,#000)}
.ps .nl-call:active{transform:scale(.96)}
.ps .mm{display:none}

/* Poster hero */
.ps .hp{position:relative;height:min(84svh,880px);min-height:540px;overflow:hidden;color:#fff;display:flex;align-items:flex-end;isolation:isolate}
.ps .hp>img{position:absolute;inset:0;z-index:-2}
.ps [data-hero-img]{top:-8%;height:108%}
.ps .hp::after{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg,rgba(0,0,0,.05) 25%,rgba(0,0,0,.72) 100%)}
.ps .hp-copy{width:100%;padding-bottom:48px}
.ps .hp .kick{color:rgba(255,255,255,.92);text-shadow:0 1px 12px rgba(0,0,0,.4)}
.ps .nm{${disp}line-height:.9;text-wrap:balance}
.ps .hp .nm{font-size:clamp(64px,11vw,184px);max-width:13ch;text-shadow:0 2px 30px rgba(0,0,0,.25)}
.ps .bar{background:var(--a);color:var(--on-a)}
.ps .bar .w{display:grid;grid-template-columns:auto 1fr auto;gap:40px;align-items:center;min-height:96px}
.ps .bar-status{display:inline-flex;align-items:center;gap:10px;font-weight:600;font-size:18px}
.ps .bar-status i,.ps .vs-status i{width:10px;height:10px;border-radius:50%;background:color-mix(in srgb,currentColor 40%,transparent);flex:none}
.ps .bar-status i.on,.ps .vs-status.on i{background:#3ddc84;box-shadow:0 0 0 4px color-mix(in srgb,#3ddc84 30%,transparent)}
.ps .bar-addr{font-size:18px;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:5px;text-decoration-color:color-mix(in srgb,var(--on-a) 45%,transparent);transition:text-decoration-color .2s}
.ps .bar-addr:hover{text-decoration-color:currentColor}
.ps .bar .b-btn{background:var(--on-a);color:var(--a)}
.ps .bar .b-btn:hover{background:color-mix(in srgb,var(--on-a) 88%,var(--a))}

/* Studio hero */
.ps .hs{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);min-height:min(86svh,880px)}
.ps .hs-copy{display:flex;flex-direction:column;justify-content:center;padding:80px 64px 80px max(48px,calc((100vw - 1280px)/2 + 48px))}
.ps .hs .kick{color:var(--soft)}
.ps .hs .nm{font-size:clamp(56px,7vw,120px);margin-bottom:26px}
.ps .lede{font-size:21px;color:var(--soft);max-width:28ch;margin-bottom:34px}
.ps .facts,.ps .hd-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:24px;margin-top:44px;padding-top:24px;border-top:1px solid var(--line);max-width:560px}
.ps .facts dt,.ps .hd-facts dt{font-size:14px;color:var(--soft);margin-bottom:4px}
.ps .facts dd,.ps .hd-facts dd{font-weight:600;line-height:1.35}
.ps .hs-img{position:relative;overflow:hidden;min-height:440px}
.ps .hs-img img{position:absolute;inset:0}

/* Dispatch hero */
.ps .hd{background:var(--band);color:var(--on-band);overflow:hidden}
.ps .hd-grid{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr);gap:72px;align-items:stretch;padding-top:88px;padding-bottom:96px}
.ps .hd-copy{min-width:0}
.ps .hd-h{font-size:clamp(20px,2vw,26px);font-weight:600;margin-bottom:10px}
.ps .hd-phone{display:block;${disp}font-size:clamp(56px,6.4vw,104px);line-height:1;color:var(--a);font-variant-numeric:tabular-nums;white-space:nowrap;transition:opacity .15s}
.ps a.hd-phone:hover{opacity:.85}
.ps .hd-sub{font-size:20px;margin-top:18px;color:color-mix(in srgb,var(--on-band) 85%,transparent);max-width:34ch}
.ps .hd-facts{border-color:color-mix(in srgb,var(--on-band) 22%,transparent)}
.ps .hd-facts dt{color:color-mix(in srgb,var(--on-band) 65%,transparent)}
.ps .hd-img{position:relative;border-radius:var(--r);overflow:hidden;min-height:480px;box-shadow:16px 16px 0 var(--a)}
.ps .hd-img img{position:absolute;inset:0}

/* Page heroes (menu, about, visit) */
.ps .ph{position:relative;overflow:hidden;isolation:isolate}
.L-poster .ph{min-height:min(62svh,620px);display:flex;align-items:flex-end;color:#fff}
.L-poster .ph-img{position:absolute;inset:0;z-index:-2}
.L-poster .ph::after{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg,rgba(0,0,0,.1),rgba(0,0,0,.7))}
.L-poster .ph-copy{width:100%;padding-top:120px;padding-bottom:56px}
.L-poster .ph .kick{color:rgba(255,255,255,.9)}
.ps .ph-t{${disp}font-size:clamp(64px,10vw,168px);line-height:.9}
.ps .ph-sub{font-size:20px;max-width:44ch;margin-top:22px;line-height:1.5}
.L-poster .ph-sub{color:rgba(255,255,255,.9)}
.L-studio .ph,.L-dispatch .ph{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);min-height:min(60svh,600px)}
.L-studio .ph-img,.L-dispatch .ph-img{order:2;position:relative;overflow:hidden}
.L-studio .ph-img img,.L-dispatch .ph-img img{position:absolute;inset:0}
.L-studio .ph-copy,.L-dispatch .ph-copy{max-width:none;margin:0;display:flex;flex-direction:column;justify-content:center;padding:96px 64px 96px max(48px,calc((100vw - 1280px)/2 + 48px))}
.L-studio .ph .kick,.L-studio .ph-sub{color:var(--soft)}
.L-dispatch .ph{background:var(--band);color:var(--on-band)}
.L-dispatch .ph .kick,.L-dispatch .ph-sub{color:color-mix(in srgb,var(--on-band) 80%,transparent)}
.L-dispatch .ph-t{color:var(--a)}

/* Intro */
.ps .in{padding:var(--sec) 0}
.ps .in-grid{position:relative;display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr);gap:96px;align-items:center}
.ps .in h2{margin-bottom:28px;max-width:14ch}
.ps .in .acts{margin-top:40px}
.ps .in-img{aspect-ratio:4/5;overflow:hidden;border-radius:var(--r)}
.L-dispatch .in-img{aspect-ratio:5/4}
.ps .in-media{position:relative}
.L-studio .in-media{order:-1}
.ps .stamp{position:absolute;left:-88px;bottom:56px;width:176px;height:176px;border-radius:50%;background:var(--band);color:var(--on-band);display:grid;place-content:center;justify-items:center;transform:rotate(-10deg);z-index:2}
.ps .stamp svg{position:absolute;inset:0;width:100%;height:100%;animation:ps-spin 40s linear infinite}
.ps .stamp text{font:700 12px/1 "${L.body}",sans-serif;letter-spacing:.14em;text-transform:uppercase;fill:currentColor}
.ps .stamp-n{${disp}font-size:48px;line-height:1}
.ps .stamp-s{display:flex;align-items:center;gap:4px;font-size:12px;font-weight:700;margin-top:2px}
.ps .stamp-s svg{position:static;width:12px;height:12px;animation:none;fill:currentColor}
@keyframes ps-spin{to{transform:rotate(360deg)}}

/* Offers (home) */
.ps .of{padding:var(--sec) 0;background:var(--tint)}
.L-poster .of{background:var(--band);color:var(--on-band)}
.ps .of-head{display:flex;justify-content:space-between;align-items:flex-end;gap:32px;margin-bottom:56px}
.ps .of-head h2{max-width:16ch}
.ps .of-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:40px}
.ps .of-list li{border-top:1px solid var(--line);padding-top:28px}
.L-poster .of-list li{border-color:color-mix(in srgb,var(--on-band) 28%,transparent)}
.ps .of-list h3{font-size:clamp(28px,2.6vw,40px);line-height:1;margin-bottom:14px}
.ps .of-list p{color:var(--soft);font-size:17px;max-width:30ch}
.L-poster .of-list p{color:color-mix(in srgb,var(--on-band) 78%,transparent)}

/* Steps (trades) */
.ps .sp{padding:var(--sec) 0}
.ps .sp h2{margin-bottom:56px}
.ps .sp-list{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:48px}
.ps .sp-list li{border-top:3px solid var(--ink);padding-top:28px}
.ps .sp-n{display:block;${disp}font-size:72px;line-height:.9;color:var(--a);margin-bottom:20px;font-variant-numeric:tabular-nums}
.ps .sp-list h3{margin-bottom:10px}
.ps .sp-list p{color:var(--soft)}
.P-offer .sp{background:var(--tint)}

/* Gallery */
.ps .gal{display:grid;grid-template-columns:2fr 1fr 1fr;gap:6px;height:min(48vw,600px)}
.ps .gal.g2{grid-template-columns:1.5fr 1fr}
.ps .gal.g1{grid-template-columns:1fr}
.ps .gal figure{overflow:hidden}
.ps .gal img{transition:transform 1.2s cubic-bezier(.2,.7,.2,1)}
.ps .gal figure:hover img{transform:scale(1.03)}

/* Reviews */
.ps .rv{background:var(--band);color:var(--on-band);padding:var(--sec) 0}
.L-poster .rv{background:var(--paper);color:var(--ink)}
.L-dispatch .rv{background:var(--a);color:var(--on-a)}
.ps .rv-head{display:flex;justify-content:space-between;align-items:flex-end;gap:40px;margin-bottom:64px}
.ps .rv-big{${disp}font-size:clamp(40px,5.4vw,80px);line-height:1;text-wrap:balance;max-width:16ch}
.ps .rv-link{flex:none;font-weight:600;text-decoration:underline;text-underline-offset:5px;transition:text-underline-offset .2s}
.ps .rv-link:hover{text-underline-offset:8px}
.ps .rv-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 64px}
.ps .rv-grid.n1{grid-template-columns:minmax(0,1fr)}
.ps .rv-q{padding:32px 0;border-top:1px solid color-mix(in srgb,currentColor 22%,transparent)}
.ps .rv-grid{align-items:start}
.ps .rv-stars{display:flex;gap:3px;margin-bottom:16px;color:${L.layout === "poster" ? "var(--a)" : "currentColor"}}
.ps .rv-stars svg{fill:currentColor;stroke:none}
.ps .rv-q blockquote{margin:0 0 16px;font-size:19px;line-height:1.55}
.ps .rv-q.lead blockquote{${disp}${L.upper ? "text-transform:none;" : ""}font-size:clamp(26px,2.6vw,36px);line-height:1.2}
.ps .rv-q figcaption{font-weight:600;opacity:.8}

/* Visit */
.ps .vs{padding:var(--sec) 0}
.L-poster .vs,.L-studio .vs{background:var(--tint)}
.P-visit .vs{background:var(--paper)}
.ps .vs-grid{display:grid;grid-template-columns:minmax(0,.85fr) minmax(0,1.15fr);gap:96px}
.ps .vs h2{margin-bottom:20px}
.ps .vs-status{display:inline-flex;align-items:center;gap:10px;font-weight:600;margin-bottom:28px}
.ps .hrs{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
.ps .hrs th,.ps .hrs td{padding:14px 0;border-bottom:1px solid var(--line);text-align:left;font-weight:400;color:var(--soft)}
.ps .hrs td{text-align:right}
.ps .hrs tr.now th,.ps .hrs tr.now td{color:var(--ink);font-weight:700}
.ps .hrs tr.now th::before{content:"";display:inline-block;width:7px;height:7px;background:var(--a);margin:0 10px 2px 0;border-radius:${L.layout === "dispatch" ? "50%" : "0"}}
.ps .addr{${disp}${L.upper ? "" : ""}font-size:clamp(26px,2.6vw,36px);line-height:1.15;margin-bottom:28px;max-width:20ch}
.ps .map{margin-top:32px;height:380px;overflow:hidden;border-radius:var(--r);background:color-mix(in srgb,var(--ink) 6%,var(--paper))}
.ps .map iframe{width:100%;height:100%;border:0;filter:grayscale(.3)}

/* Menu / services page */
.ps .ol{padding:var(--sec) 0}
.ps .ol-h{max-width:18ch;margin-bottom:56px}
.ps .ol-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:56px 32px}
.ps .ol-grid.n4,.ps .ol-grid.n2{grid-template-columns:repeat(2,minmax(0,1fr))}
.ps .ol-item figure{aspect-ratio:4/5;overflow:hidden;border-radius:var(--r);margin-bottom:24px}
.ps .ol-grid.n4 figure,.ps .ol-grid.n2 figure{aspect-ratio:16/10}
.ps .ol-item h3{font-size:clamp(28px,2.6vw,40px);line-height:1;margin-bottom:10px}
.ps .ol-item p{font-size:18px;color:var(--soft);max-width:34ch}
.ps .nt{padding:0 0 var(--sec)}
.ps .nt-box{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:48px;align-items:center;padding-top:56px;border-top:1px solid var(--line)}
.ps .nt-box h2{margin-bottom:14px}
.ps .nt-box p{color:var(--soft);font-size:19px}
.ps .nt-act{display:grid;gap:14px;justify-items:start}
.ps .fine{font-size:14px !important;max-width:30ch}

/* About page */
.ps .st{padding:var(--sec) 0 calc(var(--sec)*.7)}
.ps .st-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:96px;align-items:start}
.ps .st-copy{display:grid;gap:22px}
.ps .st-copy p:not(.lead){font-size:19px;color:var(--soft);max-width:46ch}
.ps .va{padding:0 0 var(--sec)}
.ps .va-list{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:48px}
.ps .va-list li{border-top:3px solid var(--a);padding-top:24px}
.ps .va-list h3{margin-bottom:10px}
.ps .va-list p{color:var(--soft)}

/* FAQ */
.ps .fq{padding:0 0 var(--sec)}
.ps .fq-grid{display:grid;grid-template-columns:minmax(0,.85fr) minmax(0,1.15fr);gap:96px;padding-top:var(--sec);border-top:1px solid var(--line)}
.ps .fq-list{border-top:1px solid var(--line)}
.ps .fq details{border-bottom:1px solid var(--line)}
.ps .fq summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:24px;padding:24px 0;font-size:20px;font-weight:600}
.ps .fq summary::-webkit-details-marker{display:none}
.ps .fq summary::after{content:"+";font-size:28px;font-weight:400;line-height:1;transition:transform .25s ease;color:var(--a)}
.ps .fq details[open] summary::after{transform:rotate(45deg)}
.ps .fq details p{padding:0 0 26px;color:var(--soft);font-size:18px;max-width:52ch}

/* Closing call to action */
.ps .cta{background:${L.layout === "dispatch" ? "var(--band)" : "var(--a)"};color:${L.layout === "dispatch" ? "var(--on-band)" : "var(--on-a)"};padding:clamp(80px,8vw,120px) 0}
.ps .cta-grid{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:48px;align-items:end}
.ps .cta h2{font-size:clamp(44px,6vw,92px);line-height:.95;max-width:13ch}
.ps .cta-acts{display:grid;gap:14px;justify-items:start}
.ps .cta-phone{${disp}font-size:clamp(36px,4.4vw,64px);line-height:1;font-variant-numeric:tabular-nums;white-space:nowrap;${L.layout === "dispatch" ? "color:var(--a);" : ""}
  background:linear-gradient(currentColor,currentColor) 0 100%/0 3px no-repeat;padding-bottom:6px;transition:background-size .3s ease}
.ps .cta-phone:hover{background-size:100% 3px}
.ps .cta-phone:active{opacity:.75}
.ps .cta-dir{display:inline-flex;align-items:center;gap:8px;font-weight:600;font-size:17px;opacity:.88;transition:opacity .15s}
.ps .cta-dir:hover{opacity:1;text-decoration:underline;text-underline-offset:4px}

/* Footer */
.ps .ft{background:var(--ink);color:color-mix(in srgb,var(--paper) 72%,transparent);padding:80px 0 56px;font-size:15.5px}
.ps .ft-top{display:flex;justify-content:space-between;align-items:flex-start;gap:40px;padding-bottom:48px;border-bottom:1px solid color-mix(in srgb,var(--paper) 16%,transparent)}
.ps .ft-nm{${disp}font-size:clamp(32px,3.6vw,52px);line-height:1;color:var(--paper);max-width:14ch}
.ps .ft-nav{display:flex;gap:28px;flex-wrap:wrap}
.ps .ft-nav a{font-weight:600;color:var(--paper);opacity:.8;transition:opacity .15s}
.ps .ft-nav a:hover{opacity:1}
.ps .ft-cols{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:40px;padding:40px 0}
.ps .ft h3{font-family:"${L.body}",sans-serif;font-size:13px;font-weight:600;letter-spacing:0;text-transform:none;color:color-mix(in srgb,var(--paper) 50%,transparent);margin-bottom:8px}
.ps .ft-cols p{color:var(--paper)}
.ps .ft-note{font-size:13.5px;color:color-mix(in srgb,var(--paper) 50%,transparent)}
.L-studio .ft,.L-dispatch .ft{background:var(--tint);color:var(--soft)}
.L-studio .ft-nm,.L-dispatch .ft-nm,.L-studio .ft-nav a,.L-dispatch .ft-nav a,.L-studio .ft-cols p,.L-dispatch .ft-cols p{color:var(--ink)}
.L-studio .ft h3,.L-dispatch .ft h3,.L-studio .ft-note,.L-dispatch .ft-note{color:var(--soft)}
.L-studio .ft-top,.L-dispatch .ft-top{border-color:var(--line)}
.ps .mb{display:none}

@media (max-width:1080px){
  .ps .w{padding:0 32px}
  .ps .top .w{grid-template-columns:1fr auto}
  .ps .nl{display:none}
  .ps .mm{display:block}
  .ps .mm summary{list-style:none;cursor:pointer;width:44px;height:44px;border-radius:50%;display:grid;place-content:center;gap:6px;box-shadow:inset 0 0 0 1.5px var(--line);transition:background-color .15s}
  .ps .mm summary::-webkit-details-marker{display:none}
  .ps .mm summary span{display:block;width:18px;height:2px;background:var(--ink);transition:transform .25s ease}
  .ps .mm[open] summary span:first-child{transform:translateY(4px) rotate(45deg)}
  .ps .mm[open] summary span:last-child{transform:translateY(-4px) rotate(-45deg)}
  .ps .mm summary:active{background:var(--tint)}
  .ps .mm-sheet{position:absolute;left:0;right:0;top:100%;height:calc(100dvh - 60px);background:var(--paper);padding:24px 24px calc(40px + env(safe-area-inset-bottom));display:flex;flex-direction:column;justify-content:space-between;overflow:auto;border-top:1px solid var(--line);animation:ps-sheet .28s ease}
  .ps .mm-sheet a{display:block;${disp}font-size:44px;line-height:1.15;padding:10px 0;border-bottom:1px solid var(--line)}
  .ps .mm-sheet a[aria-current]{color:var(--a)}
  .ps .mm-info{display:grid;gap:8px;color:var(--soft);padding-top:32px}
  .ps .mm-info .vs-status{margin:0;color:var(--ink)}
  @keyframes ps-sheet{from{opacity:0;transform:translateY(-8px)}}
  .ps .in-grid,.ps .vs-grid,.ps .st-grid,.ps .fq-grid{gap:56px}
}

@media (max-width:820px){
  .ps{font-size:16px;--sec:72px}
  .ps .w{padding:0 20px}
  .ps .smp{font-size:12.5px;padding:8px 14px}
  .ps .smp .long{display:none}
  .ps .smp .short{display:inline}
  .ps .top .w{height:60px;gap:12px}
  .ps .wm{font-size:${L.upper ? "21px" : "19px"}}
  .ps .nl-call{width:44px;padding:0;justify-content:center}
  .ps .nl-call span{display:none}
  .ps .lead{font-size:18px}
  .ps .kick{font-size:15px;margin-bottom:12px}
  .ps .hp{height:64svh;min-height:420px}
  .ps .hp-copy{padding-bottom:28px}
  .ps .hp .nm{font-size:clamp(52px,15vw,96px)}
  .ps .bar .w{grid-template-columns:1fr;gap:8px;padding-top:22px;padding-bottom:24px}
  .ps .bar .b-btn{width:100%;margin-top:10px}
  .ps .hs{grid-template-columns:1fr;min-height:0}
  .ps .hs-img{order:-1;min-height:0;aspect-ratio:4/3.2}
  .ps .hs-copy{padding:32px 20px 56px}
  .ps .hs .nm{font-size:clamp(46px,13vw,76px);margin-bottom:18px}
  .ps .lede{font-size:18px;margin-bottom:24px}
  .ps .acts .b-btn,.ps .acts .b-ghost{flex:1 1 100%}
  .ps .facts,.ps .hd-facts{margin-top:32px;gap:18px;grid-template-columns:1fr 1fr}
  .ps .hd-grid{grid-template-columns:1fr;gap:40px;padding-top:40px;padding-bottom:56px}
  .ps .hd-phone{font-size:clamp(44px,13.4vw,76px)}
  .ps .hd-sub{font-size:17px}
  .ps .hd-img{min-height:0;aspect-ratio:4/3;box-shadow:8px 8px 0 var(--a);margin-right:8px}
  .L-poster .ph{min-height:52svh}
  .L-poster .ph-copy{padding-top:96px;padding-bottom:32px}
  .L-studio .ph,.L-dispatch .ph{grid-template-columns:1fr;min-height:0}
  .L-studio .ph-img,.L-dispatch .ph-img{order:-1;aspect-ratio:16/10}
  .L-studio .ph-copy,.L-dispatch .ph-copy{padding:32px 20px 48px}
  .ps .ph-t{font-size:clamp(56px,17vw,96px)}
  .ps .ph-sub{font-size:17px;margin-top:14px}
  .ps .in-grid,.ps .vs-grid,.ps .st-grid,.ps .fq-grid,.ps .cta-grid,.ps .nt-box{grid-template-columns:1fr;gap:36px}
  .ps .in-img{aspect-ratio:4/3.4}
  .L-studio .in-media{order:0}
  .ps .stamp{width:116px;height:116px;left:auto;right:-6px;bottom:-40px}
  .ps .stamp text{font-size:13.5px}
  .ps .stamp-n{font-size:38px}
  .ps .stamp-s{font-size:10px}
  .ps .of-head{flex-direction:column;align-items:flex-start;gap:20px;margin-bottom:32px}
  .ps .of-list{grid-template-columns:1fr;gap:0}
  .ps .of-list li{padding:22px 0}
  .ps .of-list h3{margin-bottom:8px}
  .ps .sp h2{margin-bottom:32px}
  .ps .sp-list{grid-template-columns:1fr;gap:32px}
  .ps .sp-n{font-size:52px;margin-bottom:12px}
  .ps .gal{grid-template-columns:1fr 1fr;height:auto}
  .ps .gal figure{aspect-ratio:1}
  .ps .gal figure:first-child{grid-column:span 2;aspect-ratio:16/10}
  .ps .gal.g1 figure:first-child{grid-column:auto}
  .ps .rv-head{flex-direction:column;align-items:flex-start;gap:20px;margin-bottom:28px}
  .ps .rv-grid{grid-template-columns:1fr}
  .ps .rv-q.lead{grid-row:auto !important}
  .ps .rv-q blockquote{font-size:17px}
  .ps .map{height:280px}
  .ps .ol-h{margin-bottom:32px}
  .ps .ol-grid,.ps .ol-grid.n4,.ps .ol-grid.n2{grid-template-columns:1fr;gap:40px}
  .ps .ol-item figure,.ps .ol-grid.n4 figure{aspect-ratio:4/3;margin-bottom:18px}
  .ps .va-list{grid-template-columns:1fr;gap:32px}
  .ps .fq summary{font-size:18px;padding:20px 0}
  .ps .cta h2{font-size:clamp(40px,12vw,64px)}
  .ps .ft{padding:56px 0 calc(110px + env(safe-area-inset-bottom))}
  .ps .ft-top{flex-direction:column;gap:24px;padding-bottom:32px}
  .ps .ft-cols{grid-template-columns:1fr;gap:20px;padding:28px 0}
  .ps .mb{display:grid;grid-template-columns:1fr 1fr;position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:30;
    border-radius:18px;overflow:hidden;background:var(--paper);box-shadow:0 14px 40px -10px rgba(0,0,0,.4),0 0 0 1px var(--line)}
  .ps .mb a{display:flex;align-items:center;justify-content:center;gap:8px;height:56px;font-weight:700;font-size:16px;transition:background-color .15s}
  .ps .mb a:active{background:color-mix(in srgb,var(--ink) 8%,transparent)}
  .ps .mb .mb-call{background:var(--a);color:var(--on-a)}
}
@media (prefers-reduced-motion:reduce){.ps *{transition:none!important;animation:none!important}}
`;
}
