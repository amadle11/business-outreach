import puppeteer from "puppeteer-core";
import fs from "node:fs";

fs.mkdirSync("/tmp/look", { recursive: true });
const B = "https://anthony-builds.amadle11.workers.dev/p/";
const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const w = (ms) => new Promise((r) => setTimeout(r, ms));
const slugs = ["wire-wiz-electrician-services-0iuuu", "nj-cleaning-llc-dkxzq", "buds-outboard-marine-inc-yjm5x", "crestwood-diner-jrt3z", "action-painting-restoration-llc-sinbh"];
for (const [i, s] of slugs.entries())
  for (const m of [false, true]) {
    const p = await b.newPage();
    const errs = [];
    p.on("pageerror", (e) => errs.push(String(e.message).slice(0, 100)));
    await p.setViewport(m ? { width: 390, height: 844, isMobile: true, hasTouch: true } : { width: 1360, height: 860 });
    const r = await p.goto(B + s + "?src=qa", { waitUntil: "load", timeout: 40000 });
    await w(3500);
    await p.screenshot({ path: `/tmp/look/${i}${m ? "m" : "d"}1.png` });
    await p.click(".ab-bar button");
    await w(2600);
    await p.screenshot({ path: `/tmp/look/${i}${m ? "m" : "d"}2.png` });
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    console.log("sample", i + 1, m ? "phone" : "desktop", r.status(), "offer rows", (await p.$$(".ab li")).length, "sideways", wide, "errors", errs.length, errs[0] || "");
    await p.close();
  }
await b.close();
