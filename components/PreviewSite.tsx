import { getProfile } from "@/lib/profiles";
import { parseJson, type Business, type Review } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import PreviewMotion from "./PreviewMotion";

function photo(name: string, w = 1600) {
  return `/api/photo?name=${encodeURIComponent(name)}&w=${w}`;
}

type Theme = {
  display: string;
  fontUrl: string;
  weight: number;
  tracking: string;
  bg: string;
  panel: string;
  ink: string;
  soft: string;
  accent: string;
  onAccent: string;
  dark?: boolean;
  headline: string;
  closer: string;
};

const SERIF = "family=Fraunces:ital,opsz,wght@0,9..144,400..700;1,9..144,400..600";
const GROTESK = "family=Archivo:wght@500..900";
const ELEGANT = "family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500";

/** Look and feel per kind of business. */
const THEMES: Record<string, Theme> = {
  food: { display: "Fraunces", fontUrl: SERIF, weight: 560, tracking: "-0.025em", bg: "#f7f1e8", panel: "#fffaf3", ink: "#1f1610", soft: "#6b5b4c", accent: "#c2410c", onAccent: "#fff", headline: "Good food, close to home.", closer: "Come hungry." },
  beauty: { display: "Cormorant Garamond", fontUrl: ELEGANT, weight: 500, tracking: "-0.01em", bg: "#111012", panel: "#1b191c", ink: "#f5f0ea", soft: "#aaa197", accent: "#d6a676", onAccent: "#1b1208", dark: true, headline: "Leave looking your best.", closer: "Your chair is waiting." },
  auto: { display: "Archivo", fontUrl: GROTESK, weight: 800, tracking: "-0.035em", bg: "#eef0f3", panel: "#ffffff", ink: "#0b1220", soft: "#525d6d", accent: "#e8590c", onAccent: "#fff", headline: "Straight answers. Solid work.", closer: "Back on the road, fast." },
  home: { display: "Archivo", fontUrl: GROTESK, weight: 800, tracking: "-0.035em", bg: "#f1f4ef", panel: "#ffffff", ink: "#12231a", soft: "#53635a", accent: "#2f7d4a", onAccent: "#fff", headline: "Done right the first time.", closer: "Let's get it done right." },
  pet: { display: "Fraunces", fontUrl: SERIF, weight: 560, tracking: "-0.025em", bg: "#fbf5ee", panel: "#fffaf5", ink: "#2a1c0e", soft: "#715e4c", accent: "#0e7490", onAccent: "#fff", headline: "Gentle hands, happy pets.", closer: "Tails will wag." },
  retail: { display: "Fraunces", fontUrl: SERIF, weight: 560, tracking: "-0.025em", bg: "#f6f3ef", panel: "#ffffff", ink: "#19171c", soft: "#645f69", accent: "#6d28d9", onAccent: "#fff", headline: "Worth the trip.", closer: "Stop by soon." },
  default: { display: "Fraunces", fontUrl: SERIF, weight: 560, tracking: "-0.025em", bg: "#f4f5f7", panel: "#ffffff", ink: "#111827", soft: "#566070", accent: "#1d4ed8", onAccent: "#fff", headline: "Here when you need us.", closer: "We'd love to help." },
};

/** Lucide-style icon paths (24px grid, stroked). */
const I = {
  phone: "M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z",
  pin: "M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0ZM12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2",
  arrow: "M7 17 17 7M7 7h10v10",
  utensils: "M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7",
  bag: "M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4ZM3 6h18M16 10a4 4 0 0 1-8 0",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  sparkle: "M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z",
  scissors: "M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12",
  drop: "M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5S5 13 5 15a7 7 0 0 0 7 7z",
  check: "M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-3",
  gift: "M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z",
  wrench: "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  home: "M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10",
  file: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8",
  zap: "M13 2 3 14h9l-1 8 10-12h-9l1-8z",
  heart: "M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z",
  tag: "M12 2H2v10l9.29 9.29a1 1 0 0 0 1.41 0l8.59-8.59a1 1 0 0 0 0-1.41zM7 7h.01",
  star: "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z",
};
type IconName = keyof typeof I;

function Ico({ n, size = 18 }: { n: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={I[n]} />
    </svg>
  );
}

function Stars({ n }: { n: number }) {
  return (
    <span className="stars" aria-label={`${n.toFixed(1)} out of 5 stars`}>
      {[0, 1, 2, 3, 4].map((i) => (
        <svg key={i} width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" style={{ opacity: n >= i + 0.75 ? 1 : n >= i + 0.25 ? 0.55 : 0.22 }}>
          <path d={I.star} fill="currentColor" />
        </svg>
      ))}
    </span>
  );
}

/** Icon + one supporting line per service, for each kind of business. */
const SERVICE_DETAIL: Record<string, [IconName, string][]> = {
  food: [["utensils", "Pull up a chair and stay a while."], ["bag", "Call ahead and it's ready when you walk in."], ["users", "Feeding a crowd? Ask about party orders."], ["sparkle", "Ask what's good today."]],
  beauty: [["scissors", "Cuts and styles that suit you."], ["drop", "Color and treatments done with care."], ["check", "Stop in, or call to save your spot."], ["gift", "An easy gift for someone you love."]],
  auto: [["search", "We find the problem before we fix it."], ["shield", "The parts that keep you safe, done right."], ["wrench", "Regular upkeep so small things stay small."], ["file", "Know the price before the work starts."]],
  home: [["home", "Homes and businesses, big jobs and small."], ["file", "A clear quote before any work begins."], ["zap", "When it can't wait, call us."], ["shield", "Covered, so you're covered."]],
  pet: [["scissors", "Fresh cuts for every breed and size."], ["drop", "Clean, soft and smelling great."], ["check", "Quick, calm and stress free."], ["heart", "Patience first, every visit."]],
  retail: [["home", "Owned and run right here in town."], ["users", "Real people who know what they sell."], ["bag", "Can't find it? Ask and we'll try."], ["gift", "Something for everyone on your list."]],
  default: [["home", "Owned and run right here in town."], ["users", "Friendly people who pick up the phone."], ["tag", "Straight pricing, no surprises."], ["phone", "Call and we'll walk you through it."]],
};

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "9:00 AM – 6:00 PM" → "9 AM – 6 PM" */
const tidy = (h: string) => h.replace(/:00/g, "").replace(/\s*–\s*/g, " – ");

/** Works out whether the business is open right now (New Jersey time) from Google's hours lines. */
function openState(hours: string[]): { today: string; open: boolean | null } {
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" }));
  const day = DAYS[now.getDay()];
  const line = hours.find((h) => h.startsWith(day));
  if (!line) return { today: "", open: null };
  const text = line.split(": ").slice(1).join(": ");
  if (/closed/i.test(text)) return { today: "Closed today", open: false };
  if (/24 hours/i.test(text)) return { today: "Open 24 hours", open: true };
  const mins = now.getHours() * 60 + now.getMinutes();
  const re = /(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*[–-]\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/gi;
  let m: RegExpExecArray | null;
  let found = false;
  let open = false;
  const to = (h: string, mm: string | undefined, ap: string | undefined) => ((+h % 12) + (/p/i.test(ap || "") ? 12 : 0)) * 60 + (+(mm || 0));
  while ((m = re.exec(text))) {
    found = true;
    const s = to(m[1], m[2], m[3] || m[6]);
    let e = to(m[4], m[5], m[6]);
    if (e <= s) e += 1440;
    if ((mins >= s && mins < e) || (mins + 1440 >= s && mins + 1440 < e)) open = true;
  }
  return { today: tidy(text), open: found ? open : null };
}

/** The one-page sample site each business gets. Self-contained styles so it reads as a real site. */
export default function PreviewSite({ b, s, banner = true }: { b: Business; s: Settings; banner?: boolean }) {
  const p = getProfile(b.profile);
  const t = THEMES[p.key] ?? THEMES.default;
  const details = SERVICE_DETAIL[p.key] ?? SERVICE_DETAIL.default;
  const town = b.city || "your area";
  const state = b.state || "NJ";
  const photos = parseJson<{ name: string; attribution?: string }[]>(b.photos, []).filter((x) => x?.name);
  const reviews = parseJson<Review[]>(b.reviews, []).filter((r) => r.text && r.rating >= 4).slice(0, 3);
  const hours = parseJson<string[]>(b.hours, []);
  const tel = b.phone ? `tel:${b.phone.replace(/[^\d+]/g, "")}` : undefined;
  const mapQ = encodeURIComponent(b.address || `${b.name} ${town}`);
  const directions = `https://www.google.com/maps/dir/?api=1&destination=${mapQ}`;
  const { today, open } = openState(hours);
  const todayName = DAYS[new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" })).getDay()];
  const street = (b.street || b.address || town).replace(/, USA$/, "");
  const category = b.category || p.label;
  const hero = photos[0];
  const quote = reviews[0];
  const myTel = s.my_phone ? s.my_phone.replace(/[^\d+]/g, "") : "";
  const clip = (x: string, n: number) => (x.length > n ? x.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : x);
  const status = open === null ? "Today" : open ? "Open now" : "Closed now";

  const cards = (
    <div className="cards">
      <div className="pcard c-rate" data-card>
        {b.rating ? (
          <>
            <div className="rate">
              <b className="d">{b.rating.toFixed(1)}</b>
              <div>
                <Stars n={b.rating} />
                <small>{b.review_count ?? 0} Google reviews</small>
              </div>
            </div>
            {quote && (
              <figure>
                <blockquote>“{clip(quote.text, 120)}”</blockquote>
                <figcaption>
                  <span className="av">{quote.author.trim()[0] || "★"}</span>
                  {quote.author}
                </figcaption>
              </figure>
            )}
          </>
        ) : (
          <>
            <span className="pic"><Ico n={details[0][0]} /></span>
            <b className="d pbig">{category}</b>
            <small>{p.tagline(town).replace(/\.$/, "")}.</small>
          </>
        )}
      </div>
      <div className="pcard c-hours" data-card>
        <span className="pic"><Ico n="clock" /></span>
        <small className={open === true ? "plive" : ""}>{status}</small>
        <b>{today || "Call for hours"}</b>
      </div>
      <a className="pcard c-map" href={directions} target="_blank" rel="noreferrer" data-card>
        <span className="pic"><Ico n="pin" /></span>
        <small>
          Directions <Ico n="arrow" size={13} />
        </small>
        <b>{street}</b>
      </a>
    </div>
  );

  return (
    <div className={`ps ${hero ? "has-photo" : "no-photo"}`} data-ps>
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link rel="stylesheet" href={`https://fonts.googleapis.com/css2?${t.fontUrl}&family=Inter:wght@400;500;600;700&display=swap`} />
      <script
        // Hides the hero only while the entrance animation is about to play; shown again after 2.5s no matter what.
        dangerouslySetInnerHTML={{
          __html: `(function(){try{if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;var st=document.createElement('style');st.id='ps-hide';st.textContent='[data-ps] [data-hero]>*,[data-ps] [data-card]{opacity:0}';document.head.appendChild(st);setTimeout(function(){st.remove()},2500)}catch(e){}})();`,
        }}
      />
      <style>{`
.ps{--bg:${t.bg};--panel:${t.panel};--ink:${t.ink};--soft:${t.soft};--a:${t.accent};--on-a:${t.onAccent};
  --line:${t.dark ? "rgba(255,255,255,.10)" : "rgba(20,16,12,.09)"};--tint:color-mix(in srgb,var(--a) 9%,var(--bg));
  --shadow:${t.dark ? "0 1px 0 rgba(255,255,255,.04) inset,0 18px 40px -12px rgba(0,0,0,.6)" : "0 1px 2px rgba(20,16,12,.05),0 16px 36px -14px rgba(20,16,12,.18)"};
  font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink);background:var(--bg);line-height:1.6;font-size:16px;
  -webkit-font-smoothing:antialiased;-webkit-tap-highlight-color:transparent;overflow-x:clip;min-height:100vh}
.ps *{box-sizing:border-box}
.ps a{color:inherit;text-decoration:none}
.ps img{display:block;max-width:100%}
.ps .d{font-family:"${t.display}",Georgia,serif;font-weight:${t.weight};letter-spacing:${t.tracking};line-height:1}
.ps .pwrap{max-width:1200px;margin:0 auto;padding:0 32px}
.ps .peyebrow{display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;letter-spacing:.02em;color:var(--a)}
.ps .peyebrow i{width:7px;height:7px;border-radius:50%;background:currentColor}
.ps h2{font-size:clamp(36px,4.6vw,60px);margin:14px 0 18px;text-wrap:balance}

/* Buttons */
.ps .pbtn{display:inline-flex;align-items:center;justify-content:center;gap:9px;height:52px;padding:0 24px;border-radius:999px;font-weight:600;font-size:15.5px;
  background:var(--a);color:var(--on-a);transition:transform .2s cubic-bezier(.2,.8,.2,1),box-shadow .2s,background .2s;box-shadow:0 8px 20px -8px color-mix(in srgb,var(--a) 70%,transparent)}
.ps .pbtn:hover{transform:translateY(-2px);box-shadow:0 14px 28px -10px color-mix(in srgb,var(--a) 80%,transparent)}
.ps .pbtn:active{transform:scale(.97);transition-duration:.08s}
.ps .pbtn.pghost{background:transparent;color:var(--ink);box-shadow:inset 0 0 0 1.5px var(--line)}
.ps .pbtn.pghost:hover{box-shadow:inset 0 0 0 1.5px color-mix(in srgb,var(--ink) 35%,transparent)}
.ps .pbtn svg{transition:transform .2s}
.ps .pbtn:hover svg{transform:translate(2px,-2px)}
.ps :focus-visible{outline:2.5px solid var(--a);outline-offset:3px;border-radius:12px}

/* Sample note */
.ps .banner{display:flex;align-items:center;justify-content:center;gap:10px;background:#0b0b0d;color:#cfcfd4;font-size:13px;padding:9px 16px;text-align:center}
.ps .banner em{font-style:normal;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;background:#fff;color:#0b0b0d;border-radius:999px;padding:2px 8px}
.ps .banner .short{display:none}
.ps .banner a{color:#fff;font-weight:600;text-decoration:underline;text-underline-offset:3px}

/* Nav */
.ps nav{position:sticky;top:0;z-index:20;background:color-mix(in srgb,var(--bg) 82%,transparent);backdrop-filter:saturate(1.6) blur(14px);-webkit-backdrop-filter:saturate(1.6) blur(14px);border-bottom:1px solid var(--line)}
.ps nav .pwrap{display:flex;flex-wrap:nowrap;justify-content:space-between;align-items:center;height:68px;gap:20px}
.ps nav .logo{font-size:23px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.ps nav .links{display:flex;gap:6px;font-size:14.5px;align-items:center;flex:none}
.ps nav .links a:not(.pbtn){padding:8px 14px;border-radius:999px;color:var(--soft);transition:color .15s,background .15s}
.ps nav .links a:not(.pbtn):hover{color:var(--ink);background:color-mix(in srgb,var(--ink) 6%,transparent)}
.ps nav .pbtn{height:42px;padding:0 18px;font-size:14px;margin-left:8px}

/* Hero: no photo, type-led with live info cards */
.ps .hero{position:relative;padding:76px 0 88px;isolation:isolate}
.ps.no-photo .hero::before{content:"";position:absolute;inset:0;z-index:-1;
  background:radial-gradient(900px 520px at 88% 8%,color-mix(in srgb,var(--a) 16%,transparent),transparent 70%),
             radial-gradient(700px 420px at -10% 100%,color-mix(in srgb,var(--a) 8%,transparent),transparent 70%)}
.ps.no-photo .hero::after{content:"";position:absolute;inset:0;z-index:-1;opacity:${t.dark ? ".25" : ".5"};
  background-image:radial-gradient(color-mix(in srgb,var(--ink) 14%,transparent) 1px,transparent 1px);background-size:22px 22px;
  -webkit-mask-image:linear-gradient(180deg,transparent,#000 30%,#000 60%,transparent);mask-image:linear-gradient(180deg,transparent,#000 30%,#000 60%,transparent)}
.ps .hero .grid{display:grid;grid-template-columns:1.1fr .9fr;gap:64px;align-items:center}
.ps .hero h1{font-size:clamp(50px,7vw,104px);margin:20px 0 24px;text-wrap:balance}
.ps .hero .lede{font-size:clamp(18px,1.6vw,21px);color:var(--soft);max-width:30ch;margin:0 0 34px;text-wrap:pretty}
.ps .hero .prow{display:flex;gap:12px;flex-wrap:wrap}
.ps .ppill{display:inline-flex;align-items:center;gap:8px;height:34px;padding:0 14px 0 12px;border-radius:999px;background:var(--panel);box-shadow:var(--shadow);font-size:13.5px;font-weight:600;color:var(--ink)}
.ps .ppill .psep{width:1px;height:14px;background:var(--line)}
.ps .ppill .pmuted{color:var(--soft);font-weight:500}
.ps .pdot{width:8px;height:8px;border-radius:50%;background:#9ca3af;flex:none}
.ps .pdot.pon{background:#16a34a;box-shadow:0 0 0 0 rgba(22,163,74,.5);animation:ps-pulse 2.2s infinite}
@keyframes ps-pulse{0%{box-shadow:0 0 0 0 rgba(22,163,74,.45)}70%{box-shadow:0 0 0 8px rgba(22,163,74,0)}100%{box-shadow:0 0 0 0 rgba(22,163,74,0)}}

/* Info cards */
.ps .cards{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.ps .pcard{position:relative;display:flex;flex-direction:column;gap:6px;background:var(--panel);border-radius:24px;padding:22px;box-shadow:var(--shadow);border:1px solid var(--line);
  transition:transform .35s cubic-bezier(.2,.8,.2,1),box-shadow .35s}
.ps .pcard small{font-size:13px;color:var(--soft);font-weight:500;display:inline-flex;align-items:center;gap:6px}
.ps .pcard small.plive{color:#15803d;font-weight:600}
.ps .pcard b{font-size:18px;font-weight:600;line-height:1.3}
.ps .pcard .pic{width:38px;height:38px;border-radius:12px;display:grid;place-items:center;background:var(--tint);color:var(--a);margin-bottom:8px}
.ps .c-rate{grid-column:1/-1;gap:14px;padding:26px}
.ps .c-rate .rate{display:flex;align-items:center;gap:16px}
.ps .c-rate .rate b.d{font-variant-numeric:lining-nums;font-size:64px;font-weight:${t.weight}}
.ps .c-rate .rate small{display:block;margin-top:2px}
.ps .c-rate .pbig{font-size:30px;line-height:1.1}
.ps .c-rate figure{margin:0;padding-top:16px;border-top:1px solid var(--line)}
.ps .c-rate blockquote{margin:0 0 12px;font-size:17px;line-height:1.5;text-wrap:pretty}
.ps .c-rate figcaption{display:flex;align-items:center;gap:10px;font-size:13.5px;color:var(--soft);font-weight:500}
.ps .av{width:28px;height:28px;border-radius:50%;display:grid;place-items:center;background:var(--a);color:var(--on-a);font-size:12.5px;font-weight:700}
.ps .c-hours{background:var(--a);color:var(--on-a);border-color:transparent}
.ps .c-hours small,.ps .c-hours small.plive{color:color-mix(in srgb,var(--on-a) 80%,transparent)}
.ps .c-hours .pic{background:color-mix(in srgb,var(--on-a) 16%,transparent);color:var(--on-a)}
.ps a.pcard:hover{transform:translateY(-4px)}
.ps a.pcard:active{transform:scale(.98)}
.ps .stars{display:inline-flex;gap:2px;color:#f5a524}
.ps.no-photo .cards{transform:rotate(1.2deg)}
.ps.no-photo .cards .pcard:nth-child(1){transform:rotate(-2deg) translateX(-10px)}
.ps.no-photo .cards .pcard:nth-child(3){transform:rotate(1.5deg) translateY(10px)}
.ps.no-photo .cards:hover .pcard{transform:none}

/* Hero: with a real photo, full bleed */
.ps.has-photo .hero{padding:0;color:#fff}
.ps.has-photo .hero .media{position:relative;min-height:min(78vh,760px);display:flex;align-items:flex-end;overflow:hidden}
.ps.has-photo .hero .media img{position:absolute;inset:-6% 0 0;width:100%;height:112%;object-fit:cover;z-index:-2}
.ps.has-photo .hero .media::after{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(90deg,rgba(0,0,0,.5),rgba(0,0,0,.08) 70%),linear-gradient(180deg,rgba(0,0,0,.25) 0%,rgba(0,0,0,.1) 35%,rgba(0,0,0,.78) 100%)}
.ps.has-photo .hero h1,.ps.has-photo .hero .lede{text-shadow:0 2px 24px rgba(0,0,0,.35)}
.ps.has-photo .hero .copy{padding:0 0 140px}
.ps.has-photo .hero h1{color:#fff;max-width:14ch}
.ps.has-photo .hero .lede{color:rgba(255,255,255,.86)}
.ps.has-photo .hero .pbtn.pghost{color:#fff;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.45);backdrop-filter:blur(8px)}
.ps.has-photo .cards{grid-template-columns:1.5fr 1fr 1fr;margin-top:-92px;position:relative;z-index:2;color:var(--ink)}
.ps.has-photo .c-rate{grid-column:auto}
.ps.has-photo .c-rate figure{display:none}

/* Ticker */
.ps .ticker{border-block:1px solid var(--line);overflow:hidden;padding:18px 0;margin-top:0;background:var(--panel)}
.ps.has-photo .ticker{margin-top:72px}
.ps .ticker .ptrack{display:flex;width:max-content;gap:0;animation:ps-tick 38s linear infinite}
.ps .ticker span{display:inline-flex;align-items:center;gap:28px;padding-right:28px;font-size:22px;white-space:nowrap}
.ps .ticker span i{color:var(--a);font-style:normal;font-size:16px}
.ps .ticker:hover .ptrack{animation-play-state:paused}
@keyframes ps-tick{to{transform:translateX(-50%)}}

/* Sections */
.ps section{padding:112px 0}
.ps .about .grid{display:grid;grid-template-columns:.9fr 1.1fr;gap:72px;align-items:start}
.ps .about p.plead{font-size:19px;color:var(--soft);margin:0 0 30px;max-width:42ch;text-wrap:pretty}
.ps .bento{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.ps .svc{background:var(--panel);border:1px solid var(--line);border-radius:24px;padding:26px;transition:transform .35s cubic-bezier(.2,.8,.2,1),border-color .2s,box-shadow .35s}
.ps .svc:hover{transform:translateY(-4px);border-color:color-mix(in srgb,var(--a) 35%,var(--line));box-shadow:var(--shadow)}
.ps .svc .pic{width:44px;height:44px;border-radius:14px;display:grid;place-items:center;background:var(--tint);color:var(--a);margin-bottom:22px;transition:transform .35s}
.ps .svc:hover .pic{transform:rotate(-8deg) scale(1.06)}
.ps .svc h3{margin:0 0 6px;font-size:18px;font-weight:600;letter-spacing:-.01em}
.ps .svc p{margin:0;color:var(--soft);font-size:15px;line-height:1.5}
.ps .svc:first-child{background:var(--ink);color:var(--bg);border-color:transparent}
.ps .svc:first-child p{color:color-mix(in srgb,var(--bg) 70%,transparent)}
.ps .svc:first-child .pic{background:color-mix(in srgb,var(--bg) 12%,transparent);color:var(--bg)}

.ps .gallery{display:grid;grid-template-columns:2fr 1fr 1fr;grid-auto-rows:240px;gap:14px}
.ps .gallery figure{margin:0;overflow:hidden;border-radius:22px;background:var(--tint)}
.ps .gallery figure:first-child{grid-row:span 2}
.ps .gallery img{width:100%;height:100%;object-fit:cover;transition:transform .8s cubic-bezier(.2,.8,.2,1)}
.ps .gallery figure:hover img{transform:scale(1.04)}

.ps .reviews{background:var(--panel);border-block:1px solid var(--line)}
.ps .reviews .grid{display:grid;grid-template-columns:.8fr 1.6fr;gap:64px;align-items:start}
.ps .score b{font-variant-numeric:lining-nums;font-size:clamp(84px,9vw,128px);display:block;margin:10px 0 6px}
.ps .score p{color:var(--soft);margin:10px 0 22px}
.ps .rv{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px}
.ps .rv figure{margin:0;background:var(--bg);border:1px solid var(--line);border-radius:24px;padding:26px;display:flex;flex-direction:column;gap:16px}
.ps .rv blockquote{margin:0;font-size:17px;line-height:1.55;flex:1;text-wrap:pretty}
.ps .rv figcaption{display:flex;align-items:center;gap:10px;font-size:14px;font-weight:600}
.ps .rv figcaption small{display:block;font-weight:500;color:var(--soft);font-size:12.5px}

.ps .visit .grid{display:grid;grid-template-columns:1fr 1.1fr;gap:20px;align-items:stretch}
.ps .visit .info{background:var(--panel);border:1px solid var(--line);border-radius:28px;padding:40px}
.ps .visit h2{margin-top:16px}
.ps .visit .addr{font-size:18px;color:var(--soft);margin:0 0 26px}
.ps .hours{list-style:none;padding:0;margin:0 0 30px}
.ps .hours li{display:flex;justify-content:space-between;gap:16px;padding:11px 0;border-bottom:1px solid var(--line);font-size:15px;color:var(--soft);font-variant-numeric:tabular-nums}
.ps .hours li:last-child{border-bottom:0}
.ps .hours li.now{color:var(--ink);font-weight:600}
.ps .hours li.now span:first-child::after{content:"Today";margin-left:10px;font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--a);background:var(--tint);border-radius:999px;padding:3px 8px}
.ps .map{border-radius:28px;overflow:hidden;min-height:440px;border:1px solid var(--line);background:var(--tint)}
.ps .map iframe{width:100%;height:100%;min-height:440px;border:0;display:block;${t.dark ? "filter:invert(.9) hue-rotate(180deg) saturate(.6);" : "filter:saturate(.85);"}}

.ps .cta{padding:0 0 112px}
.ps .cta .box{position:relative;overflow:hidden;border-radius:36px;background:var(--a);color:var(--on-a);padding:88px 56px;text-align:center;isolation:isolate}
.ps .cta .box::before,.ps .cta .box::after{content:"";position:absolute;border-radius:50%;z-index:-1;border:1.5px solid color-mix(in srgb,var(--on-a) 22%,transparent)}
.ps .cta .box::before{width:520px;height:520px;right:-160px;top:-220px}
.ps .cta .box::after{width:380px;height:380px;left:-140px;bottom:-200px}
.ps .cta h2{font-size:clamp(46px,7.5vw,104px);margin:0 0 30px;color:var(--on-a)}
.ps .cta .pbtn{background:var(--on-a);color:var(--a);box-shadow:0 14px 30px -12px rgba(0,0,0,.35)}
.ps .cta .pbtn.pghost{background:transparent;color:var(--on-a);box-shadow:inset 0 0 0 1.5px color-mix(in srgb,var(--on-a) 45%,transparent)}
.ps .cta .prow{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}

.ps footer{padding:30px 0 40px;font-size:13.5px;color:var(--soft);border-top:1px solid var(--line)}
.ps footer .pwrap{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}
.ps .mbar{display:none}


@media (max-width:900px){
  .ps .pwrap{padding:0 20px}
  .ps .banner{font-size:12px;padding:8px 14px}
  .ps .banner .long{display:none}
  .ps .banner .short{display:inline}
  .ps nav .pwrap{height:58px}
  .ps nav .logo{font-size:20px}
  .ps nav .links a:not(.pbtn){display:none}
  .ps nav .pbtn{display:none}
  .ps .hero{padding:36px 0 44px}
  .ps .hero .grid{grid-template-columns:1fr;gap:40px}
  .ps .hero h1{font-size:clamp(44px,13vw,64px);margin:16px 0 16px}
  .ps .hero .lede{font-size:17.5px;margin-bottom:26px}
  .ps .hero .prow{flex-direction:column}
  .ps .hero .prow .pbtn{width:100%}
  .ps.no-photo .cards,.ps.no-photo .cards .pcard{transform:none!important}
  .ps .pcard{padding:18px;border-radius:20px}
  .ps .c-rate{padding:20px}
  .ps .c-rate .rate b.d{font-size:52px}
  .ps .pcard b{font-size:16px}
  .ps.has-photo .hero .media{min-height:78svh}
  .ps.has-photo .hero .copy{padding-bottom:40px}
  .ps.has-photo .cards{grid-template-columns:1fr 1fr;margin-top:16px}
  .ps.has-photo .c-rate{grid-column:1/-1}
  .ps.has-photo .ticker{margin-top:44px}
  .ps .ticker{padding:14px 0}
  .ps .ticker span{font-size:18px;gap:20px;padding-right:20px}
  .ps section{padding:72px 0}
  .ps .about .grid,.ps .reviews .grid,.ps .visit .grid{grid-template-columns:1fr;gap:32px}
  .ps .bento{gap:10px}
  .ps .svc{padding:20px;border-radius:20px}
  .ps .svc .pic{margin-bottom:16px;width:40px;height:40px}
  .ps .svc h3{font-size:16px}
  .ps .svc p{font-size:14px}
  .ps .gallery{grid-template-columns:1fr 1fr;grid-auto-rows:150px;gap:10px}
  .ps .gallery figure:first-child{grid-column:span 2;grid-row:span 1}
  .ps .rv{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;margin:0 -20px;padding:0 20px 4px;scrollbar-width:none}
  .ps .rv::-webkit-scrollbar{display:none}
  .ps .rv figure{flex:0 0 84%;scroll-snap-align:center}
  .ps .visit .info{padding:26px;border-radius:24px}
  .ps .map,.ps .map iframe{min-height:300px;border-radius:24px}
  .ps .cta{padding-bottom:72px}
  .ps .cta .box{padding:56px 22px;border-radius:28px}
  .ps .cta .prow .pbtn{flex:1 1 100%}
  .ps .mbar{display:grid;grid-template-columns:1.3fr 1fr;gap:8px;position:fixed;left:10px;right:10px;bottom:calc(10px + env(safe-area-inset-bottom));z-index:30;
    padding:6px;border-radius:999px;background:color-mix(in srgb,var(--panel) 80%,transparent);backdrop-filter:saturate(1.6) blur(16px);-webkit-backdrop-filter:saturate(1.6) blur(16px);
    box-shadow:0 12px 34px -8px rgba(0,0,0,.3),inset 0 0 0 1px var(--line)}
  .ps .mbar .pbtn{height:50px;box-shadow:none}
  .ps .mbar .pbtn.pghost{background:transparent}
  .ps footer{padding-bottom:calc(96px + env(safe-area-inset-bottom))}
}
@media (prefers-reduced-motion:reduce){
  .ps .ticker .ptrack,.ps .pdot.pon{animation:none}
  .ps *{transition-duration:.01ms!important}
}
`}</style>

      {banner && (
        <div className="banner">
          <em>Sample</em>
          <span>
            <span className="long">A free {b.lead_type === "outdated" ? "redesign" : "website"} made for {b.name} by {s.my_name}. </span>
            <span className="short">Made by {s.my_name}. </span>
            {myTel ? (
              <>
                Like it? Call or text <a href={`tel:${myTel}`}>{s.my_phone}</a>
              </>
            ) : (
              "Like it? Reply to my message"
            )}
          </span>
        </div>
      )}

      <nav>
        <div className="pwrap">
          <a href="#top" className="logo d">{b.name}</a>
          <div className="links">
            <a href="#about">About</a>
            {reviews.length > 0 && <a href="#reviews">Reviews</a>}
            <a href="#visit">Visit</a>
            {tel && (
              <a className="pbtn" href={tel}>
                <Ico n="phone" size={16} />
                {p.cta}
              </a>
            )}
          </div>
        </div>
      </nav>

      <header className="hero" id="top">
        {hero ? (
          <>
            <div className="media">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo(hero.name)} alt={b.name} data-parallax fetchPriority="high" />
              <div className="pwrap" style={{ width: "100%" }}>
                <div className="copy" data-hero>
                  <HeroCopy />
                </div>
              </div>
            </div>
            <div className="pwrap">{cards}</div>
          </>
        ) : (
          <div className="pwrap grid">
            <div data-hero>
              <HeroCopy />
            </div>
            {cards}
          </div>
        )}
      </header>

      <div className="ticker" aria-hidden="true">
        <div className="ptrack">
          {[0, 1].map((k) => (
            <span key={k} className="d">
              {[...p.services, b.name, `${town}, ${state}`].map((x, i) => (
                <span key={i}>
                  {x} <i>✦</i>
                </span>
              ))}
            </span>
          ))}
        </div>
      </div>

      <section className="about" id="about">
        <div className="pwrap grid">
          <div data-reveal>
            <span className="peyebrow"><i />About us</span>
            <h2 className="d">{t.headline}</h2>
            <p className="plead">{p.about(b.name, town)}</p>
            {tel && (
              <a className="pbtn pghost" href={tel}>
                <Ico n="phone" size={16} />
                {b.phone}
              </a>
            )}
          </div>
          <div className="bento">
            {p.services.map((x, i) => (
              <div className="svc" key={x} data-reveal>
                <span className="pic"><Ico n={details[i]?.[0] ?? "check"} size={20} /></span>
                <h3>{x}</h3>
                <p>{details[i]?.[1]}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {photos.length > 1 && (
        <section style={{ paddingTop: 0 }}>
          <div className="pwrap gallery">
            {photos.slice(1, 6).map((ph) => (
              <figure key={ph.name} data-reveal>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo(ph.name, 900)} alt={`${b.name}`} loading="lazy" />
              </figure>
            ))}
          </div>
        </section>
      )}

      {reviews.length > 0 && (
        <section className="reviews" id="reviews">
          <div className="pwrap grid">
            <div className="score" data-reveal>
              <span className="peyebrow"><i />Reviews</span>
              {b.rating ? (
                <>
                  <b className="d">{b.rating.toFixed(1)}</b>
                  <Stars n={b.rating} />
                  <p>From {b.review_count ?? 0} reviews on Google</p>
                </>
              ) : (
                <h2 className="d">What people say.</h2>
              )}
              {b.maps_url && (
                <a className="pbtn pghost" href={b.maps_url} target="_blank" rel="noreferrer">
                  Read them all <Ico n="arrow" size={15} />
                </a>
              )}
            </div>
            <div className="rv">
              {reviews.map((r, i) => (
                <figure key={i} data-reveal>
                  <Stars n={r.rating} />
                  <blockquote>“{clip(r.text, 260)}”</blockquote>
                  <figcaption>
                    <span className="av">{r.author.trim()[0] || "★"}</span>
                    <span>
                      {r.author}
                      {r.when && <small>{r.when}</small>}
                    </span>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="visit" id="visit">
        <div className="pwrap grid">
          <div className="info" data-reveal>
            <span className="ppill">
              <span className={`pdot ${open ? "pon" : ""}`} />
              {status}
              {today && (
                <>
                  <span className="psep" />
                  <span className="pmuted">{today}</span>
                </>
              )}
            </span>
            <h2 className="d">Come see us.</h2>
            {b.address && <p className="addr">{b.address.replace(/, USA$/, "")}</p>}
            {hours.length > 0 && (
              <ul className="hours">
                {hours.map((h) => {
                  const [d, ...rest] = h.split(": ");
                  return (
                    <li key={h} className={d === todayName ? "now" : ""}>
                      <span>{d}</span>
                      <span>{tidy(rest.join(": "))}</span>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="prow" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <a className="pbtn" href={directions} target="_blank" rel="noreferrer">
                Get directions <Ico n="arrow" size={15} />
              </a>
              {tel && (
                <a className="pbtn pghost" href={tel}>
                  <Ico n="phone" size={16} />
                  Call
                </a>
              )}
            </div>
          </div>
          <div className="map" data-reveal>
            <iframe title={`Map to ${b.name}`} loading="lazy" src={`https://www.google.com/maps?q=${mapQ}&output=embed`} />
          </div>
        </div>
      </section>

      <section className="cta">
        <div className="pwrap">
          <div className="box" data-reveal>
            <h2 className="d">{t.closer}</h2>
            <div className="prow">
              {tel && (
                <a className="pbtn" href={tel}>
                  <Ico n="phone" size={16} />
                  {b.phone}
                </a>
              )}
              <a className="pbtn pghost" href={directions} target="_blank" rel="noreferrer">
                Directions <Ico n="arrow" size={15} />
              </a>
            </div>
          </div>
        </div>
      </section>

      <footer>
        <div className="pwrap">
          <span>
            © {new Date().getFullYear()} {b.name} · {street}
            {street.includes(town) ? "" : `, ${town}`}
          </span>
          {banner && <span>Sample site by {s.my_name}{photos.length ? " · Photos from Google" : ""}</span>}
        </div>
      </footer>

      {tel && (
        <div className="mbar">
          <a className="pbtn" href={tel}>
            <Ico n="phone" size={17} />
            {p.cta.length > 16 ? "Call now" : p.cta}
          </a>
          <a className="pbtn pghost" href={directions} target="_blank" rel="noreferrer">
            <Ico n="pin" size={17} />
            Directions
          </a>
        </div>
      )}

      <PreviewMotion />
    </div>
  );

  function HeroCopy() {
    return (
      <>
        <span className="ppill">
          <span className={`pdot ${open ? "pon" : ""}`} />
          {category}
          <span className="psep" />
          <span className="pmuted">{town}, {state}</span>
        </span>
        <h1 className="d">{b.name}</h1>
        <p className="lede">{p.tagline(town).replace(/\.$/, "")}.</p>
        <div className="prow">
          {tel && (
            <a className="pbtn" href={tel}>
              <Ico n="phone" size={17} />
              {p.cta}
            </a>
          )}
          <a className="pbtn pghost" href={directions} target="_blank" rel="noreferrer">
            Get directions <Ico n="arrow" size={15} />
          </a>
        </div>
      </>
    );
  }
}
