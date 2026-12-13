// Whole off-site flow in a real temp DB: AI draft (fake gateway) -> assigned task -> published
// page fetched (fake site) -> link verified -> task done; plus AI-search answers and summary.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-offsite-"));
const target = "https://stevemobile.com/blog/glass-guide";
let aiBody = "";
const server = http.createServer((req, res) => {
  if (req.url === "/v1/chat") {
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify({ result: aiBody }));
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  if (req.url === "/with-link") return res.end(`<p>متن</p><a href="${target}">راهنمای انتخاب گلس</a>`);
  if (req.url === "/nofollow") return res.end(`<a rel="nofollow" href="${target}">گلس</a>`);
  res.end("<p>بدون لینک</p>");
});
let base = "";

before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.HUB_DATA = dir;
  process.env.AI_GATEWAY_URL = `${base}/v1/chat`;
  process.env.AI_GATEWAY_TOKEN = "t";
  delete process.env.EGRESS_PROXY_URL;
  (await import("../lib/db-init")).initDb();
  const { run } = await import("../lib/db");
  run("INSERT INTO projects(id,name,domain,created_at) VALUES ('p1','استیو','stevemobile.com',1)");
  run("INSERT INTO users(username,name,pass_hash,is_admin,active) VALUES ('ali','علی','x',0,1)");
  run("INSERT INTO catalog(project_id,url,kind,data,last_seen) VALUES ('p1',?,'article',?,1)", target, JSON.stringify({ url: target, kind: "article", title: "راهنمای گلس", name: "", images: [], available: null }));
});

after(() => {
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("outreach: draft -> assign -> publish -> link verified -> task done", async () => {
  const o = await import("../lib/offsite/outreach");
  const { project } = await import("../lib/projects");
  const { one } = await import("../lib/db");
  const p = project("p1")!;

  await assert.rejects(o.draft(p, "virgool", "انتخاب گلس", "https://other.com/x"), /stevemobile\.com/);
  aiBody = JSON.stringify({ title: "گلس", body: "x".repeat(200) });
  await assert.rejects(o.draft(p, "virgool", "انتخاب گلس", target), /لینک صفحه مقصد/);
  aiBody = "```json\n" + JSON.stringify({ title: "چطور گلس مناسب انتخاب کنیم", body: `${"متن مفید ".repeat(30)}\n[راهنمای انتخاب گلس](${target})` }) + "\n```";
  const d = await o.draft(p, "virgool", "انتخاب گلس", target);
  assert.equal(d.status, "draft");
  assert.equal(d.title, "چطور گلس مناسب انتخاب کنیم");

  const a = o.assign("p1", d.id, 1, "مدیر");
  assert.equal(a.status, "assigned");
  assert.equal(a.assignee, "علی");
  const task = one<{ title: string; assignee_id: number; status: string; ref: string }>("SELECT * FROM tasks WHERE id=?", a.task_id);
  assert.deepEqual([task?.assignee_id, task?.status, task?.ref], [1, "todo", `offsite:${d.id}`]);
  assert.match(task!.title, /^انتشار در ویرگول: /);

  const bad = await o.published(p, d.id, `${base}/none`);
  assert.equal(bad.status, "no_link");
  assert.equal(one<{ status: string }>("SELECT status FROM tasks WHERE id=?", a.task_id)?.status, "todo");

  const nf = await o.published(p, d.id, `${base}/nofollow`);
  assert.deepEqual([nf.status, nf.nofollow], ["live", 1]);
  const ok = await o.published(p, d.id, `${base}/with-link`);
  assert.deepEqual([ok.status, ok.link_ok, ok.nofollow], ["live", 1, 0]);
  assert.equal(one<{ status: string }>("SELECT status FROM tasks WHERE id=?", a.task_id)?.status, "done");
  assert.deepEqual(await o.recheckAll(p), { checked: 1, live: 1 });

  o.remove("p1", d.id);
  assert.equal(o.list("p1").length, 0);
  assert.equal(one("SELECT id FROM tasks WHERE id=?", a.task_id), undefined);
});

test("ai checks: validation, summary per engine, rivals", async () => {
  const ai = await import("../lib/offsite/ai-search");
  assert.throws(() => ai.record("p1", { prompt: "سؤال خرید گلس", engine: "bing" }, "علی"), /دستیار/);
  ai.record("p1", { prompt: "گلس آیفون از کجا بخرم", engine: "chatgpt", mentioned: false, competitors: "دیجی‌کالا، تکنولایف" }, "علی");
  ai.record("p1", { prompt: "گلس آیفون از کجا بخرم", engine: "gemini", mentioned: true, competitors: "دیجی‌کالا" }, "علی");
  const s = ai.summary("p1");
  assert.deepEqual([s.asked, s.mentioned], [2, 1]);
  assert.deepEqual(s.rivals[0], { name: "دیجی‌کالا", n: 2 });
  assert.deepEqual(s.engines.map((e) => [e.id, e.asked, e.mentioned]).sort(), [["chatgpt", 1, 0], ["gemini", 1, 1]]);
});

test("offsite job is scheduled weekly and accepted by the run route", async () => {
  const { get: schedule } = await import("../lib/schedule");
  const { project } = await import("../lib/projects");
  const cfg = schedule(project("p1")!).offsite;
  assert.deepEqual([cfg.on, cfg.hours], [true, 168]);
  assert.match(fs.readFileSync(path.join(process.cwd(), "app/api/projects/[id]/run/route.ts"), "utf8"), /"offsite"/);
});
