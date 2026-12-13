import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-recover-"));
before(async () => {
  process.env.HUB_DATA = dir;
  (await import("../lib/db-init")).initDb();
  const { run } = await import("../lib/db");
  run("INSERT INTO projects(id,name,domain,created_at) VALUES ('p1','s','s.ir',1)");
  for (const k of ["audit", "catalog", "audit", "uptime"]) run("INSERT INTO runs(project_id,kind,started_at,status) VALUES ('p1',?,1,'running')", k);
  run("INSERT INTO runs(project_id,kind,started_at,finished_at,status) VALUES ('p1','gsc',1,2,'ok')");
  run("INSERT INTO runs(project_id,kind,started_at,status) VALUES ('gone','audit',1,'running')");
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test("restart: stuck 'running' rows are closed and their jobs queued again once", async () => {
  const { recoverInterrupted } = await import("../lib/jobs/queues");
  const { q } = await import("../lib/db");
  assert.deepEqual(recoverInterrupted(), [{ project: "p1", kind: "audit" }, { project: "p1", kind: "catalog" }]);
  assert.equal(q("SELECT id FROM runs WHERE finished_at IS NULL").length, 0);
  assert.equal(q<{ status: string }>("SELECT status FROM runs WHERE kind='gsc'")[0].status, "ok");
  assert.equal(q("SELECT id FROM runs WHERE status='error' AND error LIKE '%ری‌استارت%'").length, 5);
  assert.deepEqual(recoverInterrupted(), []);
});
