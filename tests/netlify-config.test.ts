import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

// Netlify skips a build when the ignore command exits 0. Production must never be skipped by it.
test("Netlify skips previews and branch deploys, never production", () => {
  const toml = fs.readFileSync(path.join(__dirname, "../netlify.toml"), "utf8");
  const command = JSON.parse(toml.match(/^\s*ignore = (".*")$/m)![1]) as string;
  const skipped = (CONTEXT: string) => spawnSync("bash", ["-c", command], { env: { ...process.env, CONTEXT } }).status === 0;
  assert.equal(skipped("deploy-preview"), true);
  assert.equal(skipped("branch-deploy"), true);
  assert.equal(skipped("production"), false);
  assert.equal(skipped(""), false);
});
