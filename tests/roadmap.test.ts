import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-roadmap-"));

before(async () => {
  process.env.HUB_DATA = dir;
  (await import("../lib/db-init")).initDb();
  (await import("../lib/db")).run("INSERT INTO projects(id,name,domain,created_at) VALUES ('p1','s','s.ir',1)");
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test("30-day plan: day count, done read from data, today's 3 (overdue first)", async () => {
  const { plan, startedAt } = await import("../lib/roadmap");
  const { project } = await import("../lib/projects");
  const { run, now } = await import("../lib/db");
  const { feedRotate } = await import("../lib/funnel");
  const { setState } = await import("../lib/offsite/channels");
  const p = project("p1")!;
  const t0 = startedAt("p1");

  const a = plan(p, t0);
  assert.equal(a.day, 1);
  assert.deepEqual(a.phases.flatMap((x) => x.steps).filter((x) => x.done).map((x) => x.key), ["auto"]); // kwgap job is on by default
  assert.equal(a.total, a.phases.reduce((x, ph) => x + ph.steps.length, 0));
  assert.deepEqual(a.today.map((x) => x.key), ["audit", "gsc", "ga"]);

  feedRotate("p1");
  setState("p1", "torob", { status: "done" });
  for (let i = 0; i < 3; i++) run("INSERT INTO outreach(project_id,platform,topic,target_url,status,created,updated) VALUES ('p1','virgool','t','u','live',?,?)", now(), now());
  const b = plan(p, t0 + 40 * 86400);
  assert.equal(b.day, 30); // capped
  const st = Object.fromEntries(b.phases.flatMap((x) => x.steps).map((x) => [x.key, x]));
  assert.ok(st.feed.done && st.torob.done && st.outreach.done);
  assert.equal(st.outreach.progress, "3 از 3");
  assert.equal(b.done, 4);
  assert.equal(b.today.length, 3);
  assert.ok(b.today.every((x) => !x.done && x.day <= 30));
});
