import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATABASE_URL = "file:" + path.join(fs.mkdtempSync(path.join(os.tmpdir(), "swap-")), "t.db");

test("a wording change is one database call, keeps what was typed, and two pages at once are fine", async () => {
  const { db, all } = await import("../lib/db");
  const { getSettings, setSetting, DEFAULTS } = await import("../lib/settings");
  const c = await db();
  await setSetting("email_body", "typed by Anthony");
  let calls = 0;
  const execute = c.execute.bind(c), batch = c.batch.bind(c);
  c.execute = ((...a: Parameters<typeof execute>) => (calls++, execute(...a))) as typeof c.execute;
  c.batch = ((...a: Parameters<typeof batch>) => (calls++, batch(...a))) as typeof c.batch;
  const [a, b] = await Promise.all([getSettings(), getSettings()]);
  assert.ok(calls <= 6, `took ${calls} calls`);
  assert.equal(a.email_body, DEFAULTS.email_body);
  assert.equal(b.email_body, DEFAULTS.email_body);
  assert.equal((await all<{ value: string }>("SELECT value FROM settings WHERE key LIKE 'before_%_email_body'"))[0].value, "typed by Anthony");
});

test("crash notes never carry contact details", async () => {
  const { scrub } = await import("../lib/scrub");
  const s = scrub("no row for joe@biz.com, call (609) 555-0123, libsql://db-name.turso.io/x token abcdefghijklmnopqrstuvwxyz0123456789");
  assert.doesNotMatch(s, /joe|555|turso|abcdefgh/);
});
