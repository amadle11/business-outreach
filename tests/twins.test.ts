import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";

process.env.DATABASE_URL = `file:${path.join(os.tmpdir(), `twins-${process.pid}.db`)}`;

test("a queued lead with the same phone as a finished sample is held, not built", async () => {
  const { run, one } = await import("../lib/db");
  const { pendingJobs } = await import("../lib/worker-jobs");
  const add = (id: number, name: string, phone: string, status: string, html: string | null) =>
    run("INSERT INTO businesses (id,name,slug,token,place_id,phone,status,custom_html,lead_type) VALUES (?,?,?,?,?,?,?,?,'no_site')", [id, name, `s${id}`, `t${id}`, `p${id}`, phone, status, html]);
  await add(1, "Crestwood Diner", "(609) 555-0001", "approved", "<html></html>");
  await add(2, "Surfside West Diner", "(609) 555-0001", "queued", null);
  await add(3, "Another Shop", "(609) 555-0002", "queued", null);
  await add(4, "No Phone", "", "queued", null);
  const jobs = await pendingJobs(null, 6);
  assert.deepEqual(jobs.builds.map((b) => b.id).sort(), [3, 4]);
  const held = await one<{ qa_status: string; build_error: string }>("SELECT qa_status, build_error FROM businesses WHERE id=2");
  assert.equal(held!.qa_status, "failed");
  assert.match(held!.build_error, /same phone number as Crestwood Diner/);
});
