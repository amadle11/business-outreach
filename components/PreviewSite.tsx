import { getProfile } from "@/lib/profiles";
import { parseJson, type Business, type Review } from "@/lib/types";
import type { Settings } from "@/lib/settings";

function photo(name: string, w = 1400) {
  return `/api/photo?name=${encodeURIComponent(name)}&w=${w}`;
}

/** Look and feel per kind of business: fonts, colors and a closing line. */
const THEMES: Record<string, { display: string; font: string; bg: string; panel: string; ink: string; soft: string; accent: string; dark?: boolean; closer: string; eyebrowCase?: boolean }> = {
  food: { display: "Fraunces", font: "Inter", bg: "#f8f2e9", panel: "#fffaf3", ink: "#22180f", soft: "#7a6a5a", accent: "#c2410c", closer: "Come hungry." },
  beauty: { display: "Cormorant Garamond", font: "Inter", bg: "#121112", panel: "#1b1a1b", ink: "#f4efe8", soft: "#a59d93", accent: "#c9a47a", dark: true, closer: "Your chair is waiting." },
  auto: { display: "Archivo", font: "Inter", bg: "#f2f3f5", panel: "#ffffff", ink: "#0d1320", soft: "#5d6675", accent: "#e8590c", closer: "Back on the road, fast.", eyebrowCase: true },
  home: { display: "Archivo", font: "Inter", bg: "#f3f5f0", panel: "#ffffff", ink: "#13241a", soft: "#5b6b60", accent: "#2f7d4a", closer: "Let's get it done right.", eyebrowCase: true },
  pet: { display: "Fraunces", font: "Inter", bg: "#fdf5ec", panel: "#fffaf4", ink: "#2a1c0e", soft: "#7c6a58", accent: "#d9480f", closer: "Tails will wag." },
  retail: { display: "Fraunces", font: "Inter", bg: "#f6f4f1", panel: "#ffffff", ink: "#19171c", soft: "#6e6a72", accent: "#5f3dc4", closer: "Stop by soon." },
  default: { display: "Fraunces", font: "Inter", bg: "#f5f4f1", panel: "#ffffff", ink: "#16181a", soft: "#676d72", accent: "#0b7285", closer: "We'd love to help." },
};

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** The one-page sample site each business gets. Self-contained styles so it looks like a real site. */
export default function PreviewSite({ b, s, banner = true }: { b: Business; s: Settings; banner?: boolean }) {
  const p = getProfile(b.profile);
  const t = THEMES[p.key] ?? THEMES.default;
  const town = b.city || "your area";
  const photos = parseJson<{ name: string; attribution?: string }[]>(b.photos, []);
  const reviews = parseJson<Review[]>(b.reviews, []).filter((r) => r.text && r.rating >= 4).slice(0, 3);
  const hours = parseJson<string[]>(b.hours, []);
  const tel = b.phone ? `tel:${b.phone.replace(/[^\d+]/g, "")}` : undefined;
  const mapQ = encodeURIComponent(b.address || `${b.name} ${town}`);
  const directions = `https://www.google.com/maps/dir/?api=1&destination=${mapQ}`;
  const today = DAYS[new Date().getDay()];
  const todayHours = hours.find((h) => h.startsWith(today))?.split(": ").slice(1).join(": ");
  const eyebrow = `${b.category || p.label} · ${town}, ${b.state || "NJ"}`;
  const initial = b.name.replace(/^the\s+/i, "").trim()[0]?.toUpperCase() || "•";
  const fonts = [...new Set([t.display, t.font])]
    .map((f) => `family=${f.replace(/ /g, "+")}:ital,wght@0,400;0,500;0,600;0,700;1,400`)
    .join("&");

  return (
    <div className="ps">
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link rel="stylesheet" href={`https://fonts.googleapis.com/css2?${fonts}&display=swap`} />
      <style>{`
.ps{--bg:${t.bg};--panel:${t.panel};--ink:${t.ink};--soft:${t.soft};--a:${t.accent};--line:${t.dark ? "rgba(255,255,255,.1)" : "rgba(0,0,0,.09)"};
  font-family:"${t.font}",system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink);background:var(--bg);line-height:1.6;font-size:16px;-webkit-font-smoothing:antialiased}
.ps *{box-sizing:border-box}
.ps a{color:inherit}
.ps .d{font-family:"${t.display}",Georgia,serif;font-weight:${t.display === "Archivo" ? 700 : 500};letter-spacing:${t.display === "Archivo" ? "-0.03em" : "-0.015em"};line-height:1.02}
.ps .wrap{max-width:1180px;margin:0 auto;padding:0 28px}
.ps .banner{background:#0c0c0e;color:#d4d4d8;font-size:13px;text-align:center;padding:8px 16px}
.ps .banner a{color:#fff;font-weight:600}
.ps nav{position:sticky;top:0;z-index:5;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.ps nav .wrap{display:flex;justify-content:space-between;align-items:center;height:68px}
.ps nav .logo{font-size:22px}
.ps nav .links{display:flex;gap:28px;font-size:14.5px;align-items:center}
.ps nav .links a{text-decoration:none;opacity:.8}
.ps nav .links a:hover{opacity:1}
.ps .btn{display:inline-flex;align-items:center;gap:8px;background:var(--a);color:#fff!important;padding:13px 22px;border-radius:999px;font-weight:600;font-size:15px;text-decoration:none;opacity:1!important;transition:transform .15s,filter .15s}
.ps .btn:hover{filter:brightness(1.07);transform:translateY(-1px)}
.ps .btn.ghost{background:transparent;color:var(--ink)!important;border:1.5px solid var(--line)}
.ps nav .btn{padding:9px 18px;font-size:14px}
.ps .hero{padding:72px 0 64px}
.ps .hero .wrap{display:grid;grid-template-columns:1.05fr 1fr;gap:56px;align-items:center}
.ps .eyebrow{font-size:13px;font-weight:600;color:var(--a);${t.eyebrowCase ? "text-transform:uppercase;letter-spacing:.12em;" : "letter-spacing:.01em;"}margin-bottom:18px}
.ps .hero h1{font-size:clamp(46px,6.4vw,88px);margin:0 0 22px}
.ps .hero .lede{font-size:19px;color:var(--soft);max-width:520px;margin:0 0 32px}
.ps .hero .row{display:flex;gap:12px;flex-wrap:wrap}
.ps .stars{color:#f5a524;letter-spacing:2px}
.ps .art{position:relative;aspect-ratio:4/5;border-radius:28px;overflow:hidden;background:var(--a)}
.ps .art img{width:100%;height:100%;object-fit:cover;display:block}
.ps .art .mono{position:absolute;inset:0;display:grid;place-items:center;color:rgba(255,255,255,.92);font-size:clamp(160px,22vw,300px);background:radial-gradient(circle at 30% 20%,rgba(255,255,255,.22),transparent 55%),linear-gradient(160deg,var(--a),color-mix(in srgb,var(--a) 55%,#000))}
.ps .art .badge{position:absolute;left:18px;bottom:18px;background:var(--panel);color:var(--ink);border-radius:16px;padding:12px 16px;box-shadow:0 12px 30px rgba(0,0,0,.18);font-size:14px}
.ps .art .badge b{font-size:22px;display:block;line-height:1.1}
.ps .strip{border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.ps .strip .wrap{display:grid;grid-template-columns:repeat(3,1fr)}
.ps .strip div.i{padding:24px 0 24px 28px;border-left:1px solid var(--line)}
.ps .strip div.i:first-child{border-left:none;padding-left:0}
.ps .strip small{display:block;color:var(--soft);font-size:12.5px;${t.eyebrowCase ? "text-transform:uppercase;letter-spacing:.1em;" : ""}margin-bottom:4px}
.ps .strip span{font-size:17px;font-weight:600}
.ps .strip a{text-decoration:none}
.ps section{padding:96px 0}
.ps h2{font-size:clamp(34px,4.2vw,54px);margin:0 0 18px}
.ps .about .wrap{display:grid;grid-template-columns:1fr 1fr;gap:64px}
.ps .about p{font-size:18px;color:var(--soft);margin:0}
.ps .list{list-style:none;margin:0;padding:0;border-top:1px solid var(--line)}
.ps .list li{display:flex;gap:18px;align-items:baseline;padding:18px 0;border-bottom:1px solid var(--line);font-size:19px}
.ps .list li span{font-size:13px;color:var(--a);font-weight:600;font-variant-numeric:tabular-nums}
.ps .gallery{display:grid;grid-template-columns:2fr 1fr 1fr;grid-auto-rows:220px;gap:14px}
.ps .gallery img{width:100%;height:100%;object-fit:cover;border-radius:18px;display:block}
.ps .gallery img:first-child{grid-row:span 2}
.ps .reviews{background:var(--panel);border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.ps .rv{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:40px;margin-top:40px}
.ps .rv blockquote{margin:0}
.ps .rv blockquote p{font-size:22px;line-height:1.35;margin:12px 0 14px}
.ps .rv cite{font-style:normal;font-size:14px;color:var(--soft)}
.ps .visit .wrap{display:grid;grid-template-columns:1fr 1.15fr;gap:56px;align-items:start}
.ps .hours{list-style:none;padding:0;margin:24px 0 0}
.ps .hours li{display:flex;justify-content:space-between;border-bottom:1px solid var(--line);padding:11px 0;font-size:15.5px;color:var(--soft)}
.ps .hours li.now{color:var(--ink);font-weight:600}
.ps .visit iframe{width:100%;height:420px;border:0;border-radius:24px;${t.dark ? "filter:invert(.9) hue-rotate(180deg);" : ""}}
.ps .close{text-align:center;padding:110px 0;background:var(--a);color:#fff}
.ps .close h2{color:#fff;font-size:clamp(44px,7vw,96px);margin-bottom:28px}
.ps .close .btn{background:#fff;color:#111!important}
.ps footer{padding:28px 0;font-size:13px;color:var(--soft)}
.ps footer .wrap{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}
.ps .mbar{display:none}
@media (max-width:860px){
  .ps .wrap{padding:0 20px}
  .ps nav .links a:not(.btn){display:none}
  .ps .hero{padding:36px 0 44px}
  .ps .hero .wrap,.ps .about .wrap,.ps .visit .wrap{grid-template-columns:1fr;gap:36px}
  .ps .art{aspect-ratio:4/3.4;border-radius:22px}
  .ps .strip .wrap{grid-template-columns:1fr}
  .ps .strip div.i{border-left:none;padding:16px 0;border-top:1px solid var(--line)}
  .ps .strip div.i:first-child{border-top:none}
  .ps section{padding:64px 0}
  .ps .gallery{grid-template-columns:1fr 1fr;grid-auto-rows:150px}
  .ps .gallery img:first-child{grid-column:span 2}
  .ps .visit iframe{height:300px}
  .ps .mbar{display:grid;grid-template-columns:1fr 1fr;gap:10px;position:fixed;left:12px;right:12px;bottom:12px;z-index:9}
  .ps .mbar .btn{justify-content:center;box-shadow:0 10px 30px rgba(0,0,0,.25)}
  .ps .mbar .btn.ghost{background:var(--panel)}
  .ps footer{padding-bottom:90px}
}
`}</style>
      {banner && (
        <div className="banner">
          A free {b.lead_type === "outdated" ? "redesign" : "website"} sample made for {b.name} by {s.my_name}.{" "}
          {s.my_phone ? (
            <>
              Like it? Call or text <a href={`tel:${s.my_phone.replace(/[^\d+]/g, "")}`}>{s.my_phone}</a>
            </>
          ) : (
            "Like it? Reply to my message"
          )}
        </div>
      )}
      <nav>
        <div className="wrap">
          <div className="logo d">{b.name}</div>
          <div className="links">
            <a href="#about">About</a>
            {reviews.length > 0 && <a href="#reviews">Reviews</a>}
            <a href="#visit">Hours & location</a>
            {tel && (
              <a className="btn" href={tel}>
                {p.cta}
              </a>
            )}
          </div>
        </div>
      </nav>

      <header className="hero">
        <div className="wrap">
          <div>
            <div className="eyebrow">{eyebrow}</div>
            <h1 className="d">{b.name}</h1>
            <p className="lede">{p.tagline(town).replace(/\.$/, "")}.</p>
            <div className="row">
              {tel && (
                <a className="btn" href={tel}>
                  {p.cta}
                </a>
              )}
              <a className="btn ghost" href={directions} target="_blank" rel="noreferrer">
                Get directions
              </a>
            </div>
          </div>
          <div className="art">
            {photos[0] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo(photos[0].name)} alt={b.name} />
            ) : (
              <div className="mono d">{initial}</div>
            )}
            {b.rating ? (
              <div className="badge">
                <b>{b.rating.toFixed(1)} <span className="stars">★</span></b>
                {b.review_count} Google reviews
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <div className="strip">
        <div className="wrap">
          <div className="i">
            <small>Today</small>
            <span>{todayHours || "Call for hours"}</span>
          </div>
          <div className="i">
            <small>Call</small>
            <span>{tel ? <a href={tel}>{b.phone}</a> : "—"}</span>
          </div>
          <div className="i">
            <small>Find us</small>
            <span>
              <a href={directions} target="_blank" rel="noreferrer">
                {(b.street || b.address || town).replace(/, USA$/, "")}
              </a>
            </span>
          </div>
        </div>
      </div>

      <section className="about" id="about">
        <div className="wrap">
          <div>
            <h2 className="d">A {town} favorite.</h2>
            <p>{p.about(b.name, town)}</p>
          </div>
          <ul className="list">
            {p.services.map((x, i) => (
              <li key={x}>
                <span>0{i + 1}</span>
                {x}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {photos.length > 1 && (
        <section style={{ paddingTop: 0 }}>
          <div className="wrap">
            <div className="gallery">
              {photos.slice(1, 6).map((ph) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={ph.name} src={photo(ph.name, 800)} alt={`${b.name} photo`} loading="lazy" />
              ))}
            </div>
          </div>
        </section>
      )}

      {reviews.length > 0 && (
        <section className="reviews" id="reviews">
          <div className="wrap">
            <div className="eyebrow">
              {b.rating ? `${b.rating.toFixed(1)} stars from ${b.review_count} reviews` : "Reviews"}
            </div>
            <h2 className="d">What people say.</h2>
            <div className="rv">
              {reviews.map((r, i) => (
                <blockquote key={i}>
                  <div className="stars">{"★".repeat(Math.round(r.rating))}</div>
                  <p className="d">“{r.text.length > 220 ? r.text.slice(0, 217).trim() + "…" : r.text}”</p>
                  <cite>{r.author}</cite>
                </blockquote>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="visit" id="visit">
        <div className="wrap">
          <div>
            <h2 className="d">Come see us.</h2>
            {b.address && <p style={{ fontSize: 18, color: "var(--soft)", margin: 0 }}>{b.address.replace(/, USA$/, "")}</p>}
            {hours.length > 0 && (
              <ul className="hours">
                {hours.map((h) => {
                  const [d, ...rest] = h.split(": ");
                  return (
                    <li key={h} className={d === today ? "now" : ""}>
                      <span>{d}</span>
                      <span>{rest.join(": ")}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <iframe title="Map" loading="lazy" src={`https://www.google.com/maps?q=${mapQ}&output=embed`} />
        </div>
      </section>

      <section className="close">
        <div className="wrap">
          <h2 className="d">{t.closer}</h2>
          {tel && (
            <a className="btn" href={tel}>
              Call {b.phone}
            </a>
          )}
        </div>
      </section>

      <footer>
        <div className="wrap">
          <span>© {new Date().getFullYear()} {b.name} · {town}, {b.state || "NJ"}</span>
          {banner && <span>Sample site by {s.my_name}{photos.length ? " · Photos via Google" : ""}</span>}
        </div>
      </footer>

      {tel && (
        <div className="mbar">
          <a className="btn" href={tel}>
            Call
          </a>
          <a className="btn ghost" href={directions} target="_blank" rel="noreferrer">
            Directions
          </a>
        </div>
      )}
    </div>
  );
}
