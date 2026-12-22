import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import puppeteer from "puppeteer-core";
import { capture } from "../lib/capture";

const CHROME = process.env.CHROME_PATH || "/usr/bin/google-chrome";
const skip = fs.existsSync(CHROME) ? false : "no Chrome here (set CHROME_PATH)";
const copy = "<p>Real words about a real local business. </p>".repeat(20);

// A script that is only right when it runs once: it adds one badge, and fades a section in to its CSS opacity.
const custom = `<!DOCTYPE html><html><body><h1>Bud's Outboard</h1><div id="t"></div><section id="s">${copy}</section><script>
document.getElementById('t').insertAdjacentHTML('beforeend','<b class="badge">Today</b>');
if(document.querySelectorAll('.badge').length>1) throw new Error('scripts ran twice');
</script></body></html>`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

// Netlify's free plan adds this to every page. The check once judged it instead of the sample.
const BADGE = `<iframe id="nl-badge-frame" title="Powered by Netlify" srcdoc="<p>Powered by Netlify</p>"></iframe>`;

const pages: Record<string, string> = {
  "/custom": `<!DOCTYPE html>${BADGE}<iframe data-custom-site="" srcdoc="${esc(custom)}" style="width:100%;height:600px"></iframe>`,
  "/standard": `<!DOCTYPE html><h1>NJ Cleaning</h1>${copy}${BADGE}`,
  "/empty": `<!DOCTYPE html><p>Hi</p>`,
};

test("quality check looks at the right page, once", { skip }, async (t) => {
  const server = http.createServer((q, r) => {
    const body = pages[q.url!];
    r.writeHead(body ? 200 : 500, { "content-type": "text/html" }).end(body ?? "broken");
  });
  await new Promise<void>((r) => server.listen(0, r));
  const base = `http://localhost:${(server.address() as { port: number }).port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
  const see = (p: string) => capture(browser, base + p, false);
  try {
    await Promise.all([
      t.test("a custom design's scripts run once, on its original HTML", async () => {
        const c = await see("/custom");
        assert.deepEqual(c.checks, []);
        assert.equal(c.html, custom);
      }),
      t.test("a standard design is judged on its own content", async () => {
        const c = await see("/standard");
        assert.deepEqual(c.checks, []);
        assert.equal(c.html, null);
      }),
      t.test("a really empty page still fails", async () => {
        assert.deepEqual((await see("/empty")).checks, ["page has almost no text", "page has no main heading"]);
      }),
      t.test("a server error is retried, not counted against the design", async () => {
        await assert.rejects(see("/down"), /HTTP 500/);
      }),
    ]);
  } finally {
    await browser.close();
    server.close();
  }
});
