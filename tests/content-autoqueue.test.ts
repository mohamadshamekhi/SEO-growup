// The scheduled "content" job must find something to write on its own: with an empty queue it
// picks the best fresh idea (here a target keyword) and queues it, then waits until it's written.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-autoqueue-"));
let planner: typeof import("../lib/planner");
let db: typeof import("../lib/db");
let projects: typeof import("../lib/projects");

before(async () => {
  process.env.HUB_DATA = dir;
  (await import("../lib/db-init")).initDb();
  db = await import("../lib/db");
  planner = await import("../lib/planner");
  projects = await import("../lib/projects");
  db.run("INSERT INTO projects(id,name,domain,keywords,created_at) VALUES ('p1','Steve','stevemobile.com',?,?)",
    JSON.stringify(["راهنمای خرید ساعت هوشمند", "خرید گوشی دانش آموزی ارزان"]), Date.now() / 1000);
});

after(() => fs.rmSync(dir, { recursive: true, force: true }));

test("empty queue -> best idea gets queued as an article; nothing more until it's written", async () => {
  const p = projects.project("p1")!;
  const first = await planner.autoQueue(p, 1);
  assert.deepEqual(first, { queued: 1, no_ideas: false });
  const rows = db.q<{ kind: string; status: string; topic: string }>("SELECT kind, status, topic FROM content WHERE project_id='p1'");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, "article");
  assert.equal(rows[0].status, "queued");
  assert.ok(["راهنمای خرید ساعت هوشمند", "خرید گوشی دانش آموزی ارزان"].includes(rows[0].topic));

  assert.deepEqual(await planner.autoQueue(p, 1), { queued: 0, no_ideas: false }); // one is already waiting

  db.run("UPDATE content SET status='review' WHERE project_id='p1'");
  assert.deepEqual(await planner.autoQueue(p, 1), { queued: 1, no_ideas: false }); // the other keyword
  assert.deepEqual(await planner.autoQueue(p, 1), { queued: 0, no_ideas: false });
  db.run("UPDATE content SET status='review' WHERE project_id='p1'");
  assert.deepEqual(await planner.autoQueue(p, 1), { queued: 0, no_ideas: true }); // ideas used up
});
