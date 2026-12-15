import { getProfile } from "@/lib/profiles";
import { kindOf, stockPhotos } from "@/lib/stock";
import { parseJson, type Business, type Review } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import PreviewMotion from "./PreviewMotion";

/**
 * The sample homepage each business gets before an AI-built one exists.
 * Three layouts, chosen by kind of business, each with its own type and colors:
 *  - poster   (food): full-bleed photo, huge name, colored info bar
 *  - studio   (salons, shops, pets): split hero, name set large beside a tall photo
 *  - dispatch (trades, auto, marine): the phone number is the headline
 * Real Google photos are used when the listing has them; otherwise hand-picked stock photos, labeled as such.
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
};
function Ico({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export default function PreviewSite({ b, s, banner = true }: { b: Business; s: Settings; banner?: boolean }) {
  const p = getProfile(b.profile);
  const kind = kindOf(b.category, b.profile);
  const L = LOOKS[kind] ?? LOOKS.town;
  const town = b.city || "your area";
  const state = b.state || "NJ";
  const google = parseJson<{ name: string }[]>(b.photos, []).filter((x) => x?.name);
  const usingStock = google.length < 3;
  const pics: ((w: number) => string)[] = usingStock
    ? stockPhotos(kind)
    : google.map((g) => (w: number) => `/api/photo?name=${encodeURIComponent(g.name)}&w=${w}`);
  const pic = (i: number, w: number) => pics[i % pics.length](w);
  const reviews = parseJson<Review[]>(b.reviews, []).filter((r) => r.text && r.rating >= 4 && r.text.length > 40).slice(0, 3);
  const hours = parseJson<string[]>(b.hours, []);
  const tel = b.phone ? `tel:${b.phone.replace(/[^\d+]/g, "")}` : undefined;
  const mapQ = encodeURIComponent(b.address || `${b.name} ${town}`);
  const directions = `https://www.google.com/maps/dir/?api=1&destination=${mapQ}`;
  const t = today(hours);
  const todayName = DAYS[nowNJ().getDay()];
  const street = (b.street || b.address?.split(",")[0] || "").replace(/\bRd\b/, "Road").replace(/\bAve\b/, "Avenue").replace(/\bSt\b/, "Street");
  const category = (b.category || p.label).replace(/^./, (c) => c.toUpperCase());
  const where = street ? `${category} ${/^\d/.test(street) ? "at" : "on"} ${street} in ${town}.` : `${category} in ${town}, ${state}.`;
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
  const quote = reviews[0];

  const callBtn = (label?: string) =>
    tel ? (
      <a className="b-btn" href={tel}>
        <Ico d={P.phone} size={17} />
        {label ?? b.phone}
      </a>
    ) : null;

  return (
    <div className={`ps L-${L.layout} K-${kind}`} data-ps>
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

      <nav className="top" data-top>
        <div className="w">
          <a href="#top" className="wm">
            {b.name}
          </a>
          <div className="nl">
            <a href="#about">About</a>
            <a href="#visit">Hours</a>
            {tel && (
              <a className="nl-call" href={tel} aria-label={`Call ${b.phone}`}>
                <Ico d={P.phone} size={16} />
                <span>{b.phone}</span>
              </a>
            )}
          </div>
        </div>
      </nav>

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
              <a className="bar-addr" href={directions} target="_blank" rel="noreferrer" data-hero-fade>
                {street ? `${street}, ${town}` : town}
              </a>
              <span data-hero-fade>{callBtn(p.cta)}</span>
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
              {callBtn(p.cta)}
              <a className="b-ghost" href={directions} target="_blank" rel="noreferrer">
                Get directions
              </a>
            </div>
            <dl className="facts" data-hero-fade>
              <div>
                <dt>Today</dt>
                <dd>{status}</dd>
              </div>
              {b.rating ? (
                <div>
                  <dt>On Google</dt>
                  <dd>
                    {b.rating.toFixed(1)} stars from {b.review_count} reviews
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
              ) : null}
              <p className="hd-sub" data-hero-fade>
                Call or text for a quote. {status}.
              </p>
              <ul className="hd-list" data-hero-fade>
                {p.services.map((x) => (
                  <li key={x}>
                    <Ico d={P.check} size={18} />
                    {x}
                  </li>
                ))}
              </ul>
            </div>
            <div className="hd-img">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={pic(0, 1400)} alt="" data-hero-img fetchPriority="high" />
            </div>
          </div>
        </header>
      )}

      <section className="ab" id="about">
        <div className="w ab-grid">
          <div className="ab-copy">
            <h2>{L.layout === "studio" ? `Welcome to ${b.name}.` : L.headline}</h2>
            <p>{p.about(b.name, town)}</p>
            {L.layout !== "dispatch" && (
              <ul className="svc">
                {p.services.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            )}
          </div>
          <figure className="ab-img" data-reveal-img>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pic(1, 1200)} alt="" loading="lazy" />
          </figure>
        </div>
      </section>

      {pics.length > 2 && (
        <section className={`gal g${Math.min(3, pics.length - 2)}`} aria-label="Photos">
          {[2, 3, 4].slice(0, Math.max(1, Math.min(3, pics.length - 2))).map((i) => (
            <figure key={i} data-reveal-img>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={pic(i, 1000)} alt="" loading="lazy" />
            </figure>
          ))}
        </section>
      )}

      {(b.rating || quote) && (
        <section className="rv">
          <div className="w">
            {b.rating ? (
              <p className="rv-big" data-reveal-text>
                Rated {b.rating.toFixed(1)} out of 5 by {b.review_count ?? "hundreds of"} people on Google.
              </p>
            ) : null}
            {quote && (
              <figure className="rv-q">
                <blockquote>“{clip(quote.text, 240)}”</blockquote>
                <figcaption>{quote.author}</figcaption>
              </figure>
            )}
            {b.maps_url && (
              <a className="rv-link" href={b.maps_url} target="_blank" rel="noreferrer">
                Read the reviews on Google
              </a>
            )}
          </div>
        </section>
      )}

      <section className="vs" id="visit">
        <div className="w vs-grid">
          <div>
            <h2>Hours</h2>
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
            <h2>Find us</h2>
            {b.address && <p className="addr">{b.address.replace(/, USA$/, "")}</p>}
            <div className="acts">
              <a className="b-btn" href={directions} target="_blank" rel="noreferrer">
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

      <section className="cta" aria-label="Get in touch">
        <div className="w cta-grid">
          <h2>{L.layout === "poster" ? "Order ahead or stop by." : L.layout === "studio" ? "Ready when you are." : "Tell us what needs fixing."}</h2>
          <div className="cta-acts">
            {tel ? (
              <a className="cta-phone" href={tel}>
                {b.phone}
              </a>
            ) : null}
            <a className="cta-dir" href={directions} target="_blank" rel="noreferrer">
              <Ico d={P.pin} size={17} />
              {street ? `${street}, ${town}` : `Directions to ${b.name}`}
            </a>
          </div>
        </div>
      </section>

      <footer className="ft">
        <div className="w">
          <div>
            <div className="ft-nm">{b.name}</div>
            <p>
              {b.address?.replace(/, USA$/, "")}
              {b.phone ? (
                <>
                  <br />
                  {b.phone}
                </>
              ) : null}
            </p>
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
          <a href={directions} target="_blank" rel="noreferrer">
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
  return `
.ps{--paper:${L.paper};--ink:${L.ink};--soft:${L.soft};--a:${L.accent};--on-a:${L.onAccent};--band:${L.band};--on-band:${L.onBand};
  --line:color-mix(in srgb,var(--ink) 14%,transparent);
  font-family:"${L.body}",system-ui,-apple-system,"Segoe UI",sans-serif;font-size:17px;line-height:1.6;color:var(--ink);background:var(--paper);
  -webkit-font-smoothing:antialiased;-webkit-tap-highlight-color:transparent;overflow-x:clip;min-height:100vh}
.ps *{box-sizing:border-box}
.ps a{color:inherit;text-decoration:none}
.ps img{display:block;width:100%;height:100%;object-fit:cover}
.ps figure{margin:0}
.ps h1,.ps h2,.ps p{margin:0}
.ps .w{max-width:1240px;margin:0 auto;padding:0 40px;flex-wrap:nowrap}
.ps :focus-visible{outline:3px solid var(--a);outline-offset:3px}
.ps h2{${disp}font-size:clamp(34px,4.4vw,56px);line-height:1.02;margin-bottom:22px;text-wrap:balance}

.ps .b-btn,.ps .b-ghost{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:54px;padding:0 26px;border-radius:999px;font-weight:600;font-size:16px;
  transition:transform .18s ease,background-color .18s ease,box-shadow .18s ease}
.ps .b-btn{background:var(--a);color:var(--on-a)}
.ps .b-btn:hover{transform:translateY(-1px);background:color-mix(in srgb,var(--a) 88%,#000)}
.ps .b-ghost{box-shadow:inset 0 0 0 2px var(--line)}
.ps .b-ghost:hover{box-shadow:inset 0 0 0 2px var(--ink)}
.ps .b-btn:active,.ps .b-ghost:active{transform:scale(.97)}
.ps .acts{display:flex;gap:12px;flex-wrap:wrap}

.ps .smp{background:var(--ink);color:color-mix(in srgb,var(--paper) 80%,transparent);font-size:13.5px;text-align:center;padding:9px 16px}
.ps .smp a{color:var(--paper);font-weight:600;text-decoration:underline;text-underline-offset:3px}
.ps .smp .short{display:none}

.ps .top{position:sticky;top:0;z-index:20;background:color-mix(in srgb,var(--paper) 92%,transparent);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-bottom:1px solid var(--line)}
.ps .top .w{display:flex;align-items:center;justify-content:space-between;gap:24px;height:70px}
.ps .wm{${disp}font-size:${L.upper ? "26px" : "24px"};line-height:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.ps .nl{display:flex;align-items:center;gap:30px;font-size:15.5px;font-weight:500;flex:none}
.ps .nl a{color:var(--soft);transition:color .15s}
.ps .nl a:hover{color:var(--ink)}
.ps .nl a:not(.nl-call){background:linear-gradient(currentColor,currentColor) 0 100%/0 1.5px no-repeat;padding-bottom:2px;transition:color .15s,background-size .25s ease}
.ps .nl a:not(.nl-call):hover{background-size:100% 1.5px}
.ps .top{transition:box-shadow .3s ease}
.ps .top.is-scrolled{box-shadow:0 8px 24px -16px rgba(0,0,0,.35)}
.ps .b-btn svg{transition:transform .25s ease}
.ps .b-btn:hover svg{transform:rotate(-12deg)}
.ps .bar-addr{transition:text-decoration-color .2s}
.ps .bar-addr:hover{text-decoration-color:currentColor}
.ps .rv-link{transition:text-underline-offset .2s}
.ps .rv-link:hover{text-underline-offset:8px}
.ps .hrs tr{transition:background-color .2s}
.ps .hrs tr:hover th,.ps .hrs tr:hover td{color:var(--ink)}
.ps .nl .nl-call{display:inline-flex;align-items:center;gap:8px;color:var(--ink);font-weight:700;font-variant-numeric:tabular-nums}

.ps .kick{font-size:17px;font-weight:500;margin-bottom:18px}
.ps .nm{${disp}line-height:.92;text-wrap:balance}

/* Poster */
.ps .hp{position:relative;height:min(84svh,860px);min-height:520px;overflow:hidden;color:#fff;display:flex;align-items:flex-end;isolation:isolate}
.ps .hp>img{position:absolute;inset:0;z-index:-2}
.ps [data-hero-img]{top:-8%;height:108%}
.ps .hp::after{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg,rgba(0,0,0,.05) 25%,rgba(0,0,0,.7) 100%)}
.ps .hp-copy{width:100%;padding-bottom:44px}
.ps .hp .kick{color:rgba(255,255,255,.92);text-shadow:0 1px 12px rgba(0,0,0,.4)}
.ps .hp .nm{font-size:clamp(64px,11vw,176px);max-width:13ch;text-shadow:0 2px 30px rgba(0,0,0,.25)}
.ps .bar{background:var(--a);color:var(--on-a)}
.ps .bar .w{display:grid;grid-template-columns:auto 1fr auto;gap:40px;align-items:center;min-height:96px}
.ps .bar-status{display:inline-flex;align-items:center;gap:10px;font-weight:600;font-size:18px}
.ps .bar-status i{width:10px;height:10px;border-radius:50%;background:color-mix(in srgb,var(--on-a) 45%,transparent)}
.ps .bar-status i.on{background:#3ddc84;box-shadow:0 0 0 4px color-mix(in srgb,#3ddc84 30%,transparent)}
.ps .bar-addr{font-size:18px;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:5px;text-decoration-color:color-mix(in srgb,var(--on-a) 45%,transparent)}
.ps .bar .b-btn{background:var(--on-a);color:var(--a)}

/* Studio */
.ps .hs{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);min-height:min(86svh,860px)}
.ps .hs-copy{display:flex;flex-direction:column;justify-content:center;padding:72px 64px 72px max(40px,calc((100vw - 1240px)/2 + 40px))}
.ps .hs .kick{color:var(--soft)}
.ps .hs .nm{font-size:clamp(56px,7vw,116px);margin-bottom:26px}
.ps .lede{font-size:21px;color:var(--soft);max-width:28ch;margin-bottom:34px}
.ps .facts{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin:44px 0 0;padding-top:26px;border-top:1px solid var(--line);max-width:520px}
.ps .facts>div{display:block}
.ps .facts dt{font-size:14px;color:var(--soft);margin-bottom:4px}
.ps .facts dd{margin:0;font-weight:600}
.ps .hs-img{position:relative;overflow:hidden;min-height:420px}
.ps .hs-img img{position:absolute;inset:0}

/* Dispatch */
.ps .hd{background:var(--band);color:var(--on-band);overflow:hidden}
.ps .hd-grid{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr);gap:64px;align-items:stretch;padding-top:72px;padding-bottom:80px}
.ps .hd-h{font-size:clamp(22px,2.2vw,28px);font-weight:600;margin-bottom:6px}
.ps .hd-phone{display:block;${disp}font-size:clamp(56px,6vw,96px);line-height:1;color:var(--a);font-variant-numeric:tabular-nums;white-space:nowrap;transition:opacity .15s}
.ps .hd-phone:hover{opacity:.85}
.ps .hd-sub{font-size:19px;margin:16px 0 32px;color:color-mix(in srgb,var(--on-band) 85%,transparent)}
.ps .hd-list{list-style:none;padding:28px 0 0;margin:0;display:grid;grid-template-columns:1fr 1fr;gap:14px 28px;border-top:1px solid color-mix(in srgb,var(--on-band) 20%,transparent);font-weight:500}
.ps .hd-list li{display:flex;gap:10px;align-items:center}
.ps .hd-list svg{color:var(--a);flex:none}
.ps .hd-img{position:relative;border-radius:6px;overflow:hidden;min-height:460px;box-shadow:14px 14px 0 var(--a)}
.ps .hd-img img{position:absolute;inset:0}

.ps .ab{padding:120px 0}
.ps .ab-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:80px;align-items:center}
.ps .ab-copy>p{font-size:19px;color:var(--soft);max-width:44ch}
.ps .svc{list-style:none;padding:0;margin:36px 0 0;max-width:520px;border-top:1px solid var(--line)}
.ps .svc li{display:flex;align-items:center;gap:14px;padding:15px 0;border-bottom:1px solid var(--line);font-weight:500;font-size:18px;line-height:1.35}
.ps .svc li::before{content:"";width:7px;height:7px;flex:none;background:var(--a)}
.ps .ab-img{aspect-ratio:4/5;overflow:hidden;border-radius:${L.layout === "dispatch" ? "6px" : "0"}}
.L-studio .ab-img{order:-1}
.L-dispatch .ab-img{aspect-ratio:5/4}

.ps .gal{display:grid;grid-template-columns:2fr 1fr 1fr;gap:6px;height:min(50vw,560px)}
.ps .gal.g2{grid-template-columns:1.5fr 1fr}
.ps .gal.g1{grid-template-columns:1fr}
.ps .gal figure{overflow:hidden}
.ps .gal img{transition:transform 1.2s cubic-bezier(.2,.7,.2,1)}
.ps .gal figure:hover img{transform:scale(1.03)}

.ps .rv{background:var(--band);color:var(--on-band);padding:110px 0}
.L-dispatch .rv{background:var(--a);color:var(--on-a)}
.ps .rv-big{${disp}font-size:clamp(38px,5.2vw,74px);line-height:1;text-wrap:balance;max-width:18ch}
.ps .rv-q{margin-top:44px;padding-left:24px;border-left:3px solid currentColor;max-width:62ch}
.ps .rv-q blockquote{margin:0 0 12px;font-size:21px;line-height:1.5}
.ps .rv-q figcaption{font-weight:600}
.ps .rv-link{display:inline-block;margin-top:36px;font-weight:600;text-decoration:underline;text-underline-offset:5px}

.ps .vs{padding:110px 0}
.ps .vs-grid{display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,1.2fr);gap:80px}
.ps .hrs{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
.ps .hrs th,.ps .hrs td{padding:13px 0;border-bottom:1px solid var(--line);text-align:left;font-weight:400;color:var(--soft)}
.ps .hrs td{text-align:right}
.ps .hrs tr.now th,.ps .hrs tr.now td{color:var(--ink);font-weight:700}
.ps .addr{font-size:19px;margin-bottom:24px}
.ps .map{margin-top:32px;height:340px;overflow:hidden;border-radius:${L.layout === "dispatch" ? "6px" : "0"};background:color-mix(in srgb,var(--ink) 6%,var(--paper))}
.ps .map iframe{width:100%;height:100%;border:0;filter:grayscale(.3)}
.ps .muted{color:var(--soft)}

.ps .cta{background:${L.layout === "dispatch" ? "var(--band)" : "var(--a)"};color:${L.layout === "dispatch" ? "var(--on-band)" : "var(--on-a)"};padding:96px 0}
.ps .cta-grid{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:48px;align-items:end}
.ps .cta h2{margin:0;font-size:clamp(40px,5.6vw,80px);line-height:.98;max-width:14ch}
.ps .cta-acts{display:grid;gap:14px;justify-items:start}
.ps .cta-phone{${disp}font-size:clamp(36px,4.2vw,60px);line-height:1;font-variant-numeric:tabular-nums;white-space:nowrap;${L.layout === "dispatch" ? "color:var(--a);" : ""}
  background:linear-gradient(currentColor,currentColor) 0 100%/0 3px no-repeat;padding-bottom:6px;transition:background-size .3s ease}
.ps .cta-phone:hover{background-size:100% 3px}
.ps .cta-phone:active{opacity:.75}
.ps .cta-dir{display:inline-flex;align-items:center;gap:8px;font-weight:600;font-size:17px;opacity:.88;transition:opacity .15s}
.ps .cta-dir:hover{opacity:1;text-decoration:underline;text-underline-offset:4px}
.ps .ft{border-top:1px solid var(--line);padding:48px 0 56px;color:var(--soft);font-size:15px}
.ps .ft .w{display:flex;justify-content:space-between;gap:32px;flex-wrap:wrap;align-items:flex-end}
.ps .ft-nm{${disp}font-size:28px;color:var(--ink);margin-bottom:8px;line-height:1}
.ps .ft-note{max-width:40ch;text-align:right}
.ps .mb{display:none}

@media (max-width:900px){
  .ps{font-size:16px}
  .ps .w{padding:0 20px}
  .ps .smp{font-size:12.5px;padding:8px 14px}
  .ps .smp .long{display:none}
  .ps .smp .short{display:inline}
  .ps .top .w{height:58px}
  .ps .wm{font-size:${L.upper ? "22px" : "20px"}}
  .ps .nl a:not(.nl-call){display:none}
  .ps .nl .nl-call span{display:none}
  .ps .nl .nl-call{width:42px;height:42px;justify-content:center;border-radius:50%;background:var(--a);color:var(--on-a)}
  .ps .kick{font-size:15px;margin-bottom:12px}
  .ps .hp{height:60svh;min-height:400px}
  .ps .hp-copy{padding-bottom:28px}
  .ps .hp .nm{font-size:clamp(52px,15vw,96px)}
  .ps .bar .w{grid-template-columns:1fr;gap:8px;padding-top:22px;padding-bottom:24px}
  .ps .bar .b-btn{width:100%;margin-top:10px}
  .ps .hs{grid-template-columns:1fr;min-height:0}
  .ps .hs-img{order:-1;min-height:0;aspect-ratio:4/3.2}
  .ps .hs-copy{padding:30px 20px 48px}
  .ps .hs .nm{font-size:clamp(46px,13vw,76px);margin-bottom:18px}
  .ps .lede{font-size:18px;margin-bottom:24px}
  .ps .acts .b-btn,.ps .acts .b-ghost{flex:1 1 100%}
  .ps .facts{margin-top:30px}
  .ps .hd-grid{grid-template-columns:1fr;gap:36px;padding-top:36px;padding-bottom:48px}
  .ps .hd-phone{font-size:clamp(44px,13.4vw,76px)}
  .ps .hd-sub{font-size:17px;margin:14px 0 24px}
  .ps .hd-list{grid-template-columns:1fr;gap:10px}
  .ps .hd-img{min-height:0;aspect-ratio:4/3;box-shadow:8px 8px 0 var(--a);margin-right:8px}
  .ps .ab{padding:72px 0}
  .ps .ab-grid{grid-template-columns:1fr;gap:36px}
  .ps .ab-img{aspect-ratio:4/3}
  .L-studio .ab-img{order:0}
  .ps .ab-copy>p{font-size:17px}
  .ps .gal{grid-template-columns:1fr 1fr;height:auto}
  .ps .gal figure{aspect-ratio:1}
  .ps .gal figure:first-child{grid-column:span 2;aspect-ratio:16/10}
  .ps .rv{padding:72px 0}
  .ps .cta{padding:64px 0 68px}
  .ps .cta-grid{grid-template-columns:1fr;gap:28px}
  .ps .svc li{font-size:17px;padding:13px 0}
  .ps .rv-q blockquote{font-size:18px}
  .ps .vs{padding:72px 0}
  .ps .vs-grid{grid-template-columns:1fr;gap:56px}
  .ps .map{height:260px}
  .ps .ft{padding-bottom:calc(110px + env(safe-area-inset-bottom))}
  .ps .ft-note{text-align:left}
  .ps .mb{display:grid;grid-template-columns:1fr 1fr;position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:30;
    border-radius:18px;overflow:hidden;background:var(--paper);box-shadow:0 14px 40px -10px rgba(0,0,0,.4),0 0 0 1px var(--line)}
  .ps .mb a{display:flex;align-items:center;justify-content:center;gap:8px;height:56px;font-weight:700;font-size:16px;transition:background-color .15s}
  .ps .mb a:active{background:color-mix(in srgb,var(--ink) 8%,transparent)}
  .ps .mb .mb-call{background:var(--a);color:var(--on-a)}
}
@media (prefers-reduced-motion:reduce){.ps *{transition:none!important}}
`;
}
