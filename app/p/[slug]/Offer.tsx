"use client";

import { useEffect, useRef, useState } from "react";
import { BUNDLES, SERVICES } from "@/lib/offer";

type Chat = { mount: (d: Document, o: object) => { open: () => void } };
type Look = { accent: string; on: string; display: string | null; body: string | null };

/** The sample at full height with the offer under it. The sample itself is never touched. */
export default function Sample({ html, name, short, note, look, tel, phone, me }: { html: string; name: string; short: string; note: string; look: Look; tel: string; phone: string; me: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const offer = useRef<HTMLElement>(null);
  const [atEnd, setAtEnd] = useState(false);
  const [seen, setSeen] = useState(false);
  const [bundle, setBundle] = useState(2);
  const [open, setOpen] = useState(0);
  const [picked, setPicked] = useState([0, 1]);

  // The sample scrolls inside its own frame, so the page can't tell when it ends without asking it.
  useEffect(() => {
    const f = frame.current;
    if (!f) return;
    let off = () => {};
    const hook = () => {
      off();
      const w = f.contentWindow, d = f.contentDocument;
      if (!w || !d) return;
      const check = () => setAtEnd(d.documentElement.scrollHeight > w.innerHeight + 40 && w.scrollY + w.innerHeight >= d.documentElement.scrollHeight - 60);
      w.addEventListener("scroll", check, { passive: true });
      off = () => w.removeEventListener("scroll", check);
    };
    hook();
    f.addEventListener("load", hook);
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.08 });
    if (offer.current) io.observe(offer.current);
    return () => { off(); f.removeEventListener("load", hook); io.disconnect(); };
  }, []);

  const go = () => offer.current?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  const n = BUNDLES[bundle].pick;
  const isOn = (i: number) => (n === 0 ? false : n >= SERVICES.length ? true : picked.includes(i));
  const tap = (i: number) => {
    setOpen(i);
    if (bundle === 1 && !picked.includes(i)) setPicked([picked[1], i]);
  };
  // Always On Chat, for real: it reads this sample's own words and answers from nothing else (public/widget/chat.js).
  const tryChat = async () => {
    const w = window as unknown as { AskThisPage?: Chat };
    if (!w.AskThisPage)
      await new Promise<void>((ok, no) => {
        const el = Object.assign(document.createElement("script"), { src: "/widget/chat.js", onload: () => ok(), onerror: () => no(new Error("chat")) });
        document.head.appendChild(el);
      }).catch(() => {});
    const d = frame.current?.contentDocument;
    if (!w.AskThisPage || !d?.body) return;
    w.AskThisPage.mount(d, { name: short, color: look.accent, on: look.on }).open();
    scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const s = SERVICES[open];
  const example = (cls: string) => (
    <div className={`ab-ex ${cls}`}>
      <small>Example</small>
      <div key={s.key}>{s.example.map((m, i) => <p key={i} className={m.who} style={{ animationDelay: `${0.12 + i * 0.5}s` }}>{m.text.replace("{name}", short)}</p>)}</div>
      {s.key === "chat" && <button className="ab-try" onClick={tryChat}>Try it on the sample above</button>}
      {s.key === "reviews" && <a className="ab-try" href="/demo/reviews/" target="_blank" rel="noreferrer">Try the reviews demo</a>}
    </div>
  );
  const fam = [look.display, look.body].filter((x, i, a) => x && a.indexOf(x) === i).map((x) => `family=${encodeURIComponent(x!)}`).join("&");

  return (
    <div className="ab" style={{ "--a": look.accent, "--on": look.on, "--fd": look.display ? `'${look.display}', system-ui, sans-serif` : "system-ui, sans-serif", "--fb": look.body ? `'${look.body}', system-ui, sans-serif` : "system-ui, sans-serif" } as React.CSSProperties}>
      {fam && <link rel="stylesheet" href={`https://fonts.googleapis.com/css2?${fam}&display=swap`} />}
      <style>{CSS}</style>
      <div className="ab-bar">
        <span><i className="wide">{note} </i><i className="slim">Free sample by {me}. </i>{tel ? <>Like it? Call or text <a href={`tel:${tel}`}>{phone}</a></> : "Like it? Reply to my message"}</span>
        <button onClick={go}>What comes with it</button>
      </div>
      <iframe ref={frame} data-custom-site="" /* how the quality check finds this frame (lib/capture.ts) */ srcDoc={html} title={name} />
      <button className={`ab-next ${atEnd && !seen ? "on" : ""}`} onClick={go} tabIndex={atEnd && !seen ? 0 : -1}>Next: what comes with it</button>

      <section ref={offer} className={`ab-offer ${seen ? "in" : ""}`} aria-labelledby="ab-h">
        <div className="ab-w">
          <h2 id="ab-h">Start with the website. Then let it do some of the work.</h2>
          <div className="ab-tabs" role="group" aria-label="Packages" style={{ "--i": bundle } as React.CSSProperties}>
            {BUNDLES.map((b, i) => <button key={b.key} aria-pressed={bundle === i} onClick={() => setBundle(i)}>{b.name}</button>)}
          </div>
          <p className="ab-line" key={bundle}>{BUNDLES[bundle].line}{bundle === 1 ? " Tap to choose." : ""}</p>
          <div className="ab-grid">
            <ul>
              <li className="on site"><div><b>Your website</b><span>The one above, finished with you and put on your own address. Paid once.</span></div></li>
              {SERVICES.map((x, i) => (
                <li key={x.key} className={`${isOn(i) ? "on" : ""} ${open === i ? "open" : ""}`}>
                  <button onClick={() => tap(i)} aria-pressed={isOn(i)}><b>{x.name}{x.soon && <em>Coming soon</em>}</b><span>{x.gets}</span></button>
                  {open === i && example("under")}
                </li>
              ))}
            </ul>
            {example("side")}
          </div>
          <div className="ab-ops">
            <h3>What about the work behind the counter?</h3>
            <p>That&apos;s most of what I build. Your data sources connected, invoices tracked, weekly reports that put themselves together, and the stuff somebody still does by hand every week. With AI where it helps, or without any.</p>
            <div><a href="/demo/systems/" target="_blank" rel="noreferrer">Try a working tool</a><a href="/demo/automations/" target="_blank" rel="noreferrer">Watch a report make itself</a><a href="/offer/" target="_blank" rel="noreferrer">Questions and who I am</a></div>
          </div>
          <p className="ab-foot">The extras are monthly. Start with the website and add one when it would help. {tel ? <>Call or text {me} at <a href={`tel:${tel}`}>{phone}</a>.</> : <>Reply to {me}&apos;s message to talk it over.</>}</p>
        </div>
      </section>
    </div>
  );
}

const CSS = `
.ab{background:#fff;color:#141414;font:17px/1.5 var(--fb)}
.ab-bar{position:sticky;top:0;z-index:3;height:48px;display:flex;align-items:center;justify-content:center;gap:18px;padding:0 16px;background:#0c0c0e;color:#d4d4d8;font:13px/1.3 system-ui,-apple-system,sans-serif}
.ab-bar a{color:#fff;font-weight:600}.ab-bar button{flex:none;height:32px;padding:0 14px;border:0;border-radius:99px;background:#fff;color:#0c0c0e;font:600 13px system-ui,sans-serif;cursor:pointer}
.ab iframe{display:block;width:100%;height:calc(100vh - 48px);height:calc(100dvh - 48px);border:0}
.ab-next{position:fixed;left:50%;bottom:calc(92px + env(safe-area-inset-bottom));z-index:4;transform:translate(-50%,30px);opacity:0;pointer-events:none;height:48px;padding:0 22px;border:0;border-radius:99px;background:#0c0c0e;color:#fff;font:600 15px system-ui,sans-serif;white-space:nowrap;cursor:pointer;transition:opacity .3s,transform .45s cubic-bezier(.2,.9,.2,1);box-shadow:0 10px 30px #0004}
.ab-next.on{opacity:1;transform:translate(-50%,0);pointer-events:auto}
.ab-offer{background:color-mix(in srgb,var(--a) 9%,#fff);overflow:hidden;scroll-margin-top:48px}
.ab-w{max-width:1120px;margin:auto;padding:clamp(56px,9vw,112px) 20px clamp(48px,7vw,88px)}
.ab h2{font:700 clamp(32px,5vw,58px)/1.06 var(--fd);letter-spacing:-.015em;margin:0 0 32px;max-width:17ch;text-wrap:balance}
.ab-tabs{position:relative;display:inline-grid;grid-template-columns:repeat(3,minmax(96px,132px));padding:5px;border-radius:99px;background:#fff}
.ab-tabs:before{content:'';position:absolute;top:5px;bottom:5px;left:5px;width:calc((100% - 10px)/3);border-radius:99px;background:var(--a);transform:translateX(calc(var(--i)*100%));transition:transform .45s cubic-bezier(.2,.9,.2,1)}
.ab-tabs button{position:relative;height:46px;border:0;background:none;font:600 16px var(--fb);color:#141414;cursor:pointer;transition:color .25s}.ab-tabs [aria-pressed=true]{color:var(--on)}
.ab-line{font-size:19px;margin:16px 0 30px;animation:ab-up .4s both}
.ab-grid{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:clamp(24px,5vw,72px);align-items:center}
.ab ul{list-style:none;margin:0;padding:0}.ab li{position:relative;border-top:1px solid #0002;transition:opacity .35s;opacity:.66}.ab li:last-child{border-bottom:1px solid #0002}.ab li.on{opacity:1}
.ab li:before{content:'';position:absolute;left:2px;top:27px;width:14px;height:14px;border-radius:50%;box-shadow:inset 0 0 0 2px #0006;transition:background .3s,box-shadow .3s,transform .4s cubic-bezier(.2,1.6,.4,1)}
.ab li.on:before{background:var(--a);box-shadow:inset 0 0 0 2px var(--a),0 0 0 5px color-mix(in srgb,var(--a) 20%,transparent)}
.ab li>button,.ab li>div:not(.ab-ex){display:block;width:100%;padding:19px 0 19px 38px;border:0;background:none;color:inherit;font:inherit;text-align:left}.ab li button{cursor:pointer}
.ab li b{display:flex;align-items:center;flex-wrap:wrap;gap:4px 12px;font:700 22px/1.2 var(--fd)}.ab li em{font:600 13px/1 var(--fb);padding:5px 9px;border-radius:99px;background:#0001}.ab li span{display:block;margin-top:5px;max-width:54ch}
.ab-ex{min-height:330px;padding:26px 24px 30px;border-radius:30px;background:#141414;color:#fff;box-shadow:0 30px 60px -20px color-mix(in srgb,var(--a) 45%,#0006)}.ab-ex small{font-size:14px;opacity:.65}
.ab-ex p{width:fit-content;max-width:88%;margin:14px 0 0;padding:12px 16px;border-radius:20px;animation:ab-up .5s cubic-bezier(.2,.9,.2,1) both}.ab-ex .them{background:#ffffff1f;border-bottom-left-radius:6px}.ab-ex .you{margin-left:auto;background:var(--a);color:var(--on);border-bottom-right-radius:6px}.ab-ex .note{margin:22px auto 8px;padding:0;font-size:15px;opacity:.75}
.ab-ex.under{display:none}.ab-bar i{font-style:normal}.ab .slim{display:none}
.ab-try{display:inline-flex;align-items:center;min-height:46px;margin-top:22px;padding:0 20px;border:0;border-radius:99px;background:#fff;color:#141414;font:600 16px var(--fb);text-decoration:none;cursor:pointer}
.ab-ops{margin-top:clamp(48px,7vw,84px);padding:clamp(26px,4vw,44px);border-radius:24px;background:#fff}.ab-ops h3{font:700 clamp(25px,3vw,36px)/1.12 var(--fd);margin:0 0 12px;max-width:22ch;text-wrap:balance}.ab-ops p{margin:0;max-width:62ch}.ab-ops div{display:flex;flex-wrap:wrap;gap:10px 26px;margin-top:18px}.ab-ops a{display:inline-flex;align-items:center;min-height:44px;color:inherit;font-weight:600;text-underline-offset:4px}
.ab-foot{margin:34px 0 0;max-width:62ch}.ab-foot a{color:inherit;font-weight:700}
.ab :focus-visible{outline:3px solid var(--a);outline-offset:3px}
@keyframes ab-up{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
@media(max-width:820px){.ab-bar{height:58px;justify-content:space-between;gap:12px;text-align:left;font-size:12px}.ab iframe{height:calc(100vh - 58px);height:calc(100dvh - 58px)}.ab-offer{scroll-margin-top:58px}.ab-grid{grid-template-columns:minmax(0,1fr)}.ab-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}.ab-ex.side,.ab .wide{display:none}.ab .slim{display:inline}.ab-bar a{white-space:nowrap}.ab-ex.under{display:block;min-height:0;margin:0 0 24px;border-radius:24px}.ab li.site+li{margin-top:0}}
@media(prefers-reduced-motion:reduce){.ab *,.ab *:before{animation:none!important;transition:none!important}}
`;
