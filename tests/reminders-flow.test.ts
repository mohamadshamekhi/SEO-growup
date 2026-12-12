// End-to-end for the nightly reminder: real SQLite (temp dir), real job code, a local fake
// Telegram API capturing what would reach the group. Ends at "message delivered", not the UI.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-reminders-"));
const sent: { chat_id: string; text: string }[] = [];
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    if (req.url?.endsWith("/sendMessage")) sent.push(JSON.parse(body));
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: true, result: {} }));
  });
});

type Mods = {
  db: typeof import("../lib/db");
  reminders: typeof import("../lib/reminders");
  projects: typeof import("../lib/projects");
  queues: typeof import("../lib/jobs/queues");
  schedule: typeof import("../lib/schedule");
};
let m: Mods;

before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.HUB_DATA = dir;
  process.env.HUB_TELEGRAM_API = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  delete process.env.EGRESS_PROXY_URL;
  delete process.env.GOOGLE_PROXY_URL;
  const { initDb } = await import("../lib/db-init");
  initDb();
  m = {
    db: await import("../lib/db"),
    reminders: await import("../lib/reminders"),
    projects: await import("../lib/projects"),
    queues: await import("../lib/jobs/queues"),
    schedule: await import("../lib/schedule"),
  };
  const { run } = m.db;
  const now = Date.now() / 1000;
  run("INSERT INTO projects(id,name,domain,created_at) VALUES ('p1','Steve','stevemobile.com',?)", now);
  fs.mkdirSync(path.join(dir, "keys"), { recursive: true });
  fs.writeFileSync(path.join(dir, "keys", "telegram_p1.json"), JSON.stringify({ token: "T", chat: "-100777", mention_site: "@ms_Fallah01", mention_ig: "@pouriazhd" }));
  run("INSERT INTO users(username,name,pass_hash,created_at) VALUES ('f','فلاح','x',?)", now);
  const task = "INSERT INTO tasks(project_id,title,ref,assignee_id,due,status,created_by,created,updated) VALUES ('p1',?,?,1,?,?,'admin',?,?)";
  run(task, "اصلاح عنوان صفحه گوشی دانش آموزی", "", "1400/01/01", "todo", now, now);
  run(task, "ریلز معرفی محافظ لنز", "", "1400/01/01", "todo", now, now);
  run(task, "کار انجام شده", "", "", "done", now, now);
  const content = "INSERT INTO content(project_id,kind,status,topic,brief,output,flags,note,created,updated) VALUES ('p1',?,?,?,'{}',?,'[]','',?,?)";
  run(content, "article", "review", "راهنمای خرید ساعت هوشمند", JSON.stringify({ title: "راهنمای خرید ساعت هوشمند", slug: "smartwatch" }), now, now - 2 * 86400);
  run(content, "article", "drafted", "گوشی دانش آموزی", JSON.stringify({ title: "بهترین گوشی دانش آموزی", slug: "student-phone", draft_id: "1", tg_sent: now - 3 * 86400 }), now, now);
  run(content, "article", "drafted", "منتشرشده", JSON.stringify({ title: "منتشرشده", slug: "done-article", draft_id: "2" }), now, now);
  run(content, "ig_post", "review", "پست اینستا", JSON.stringify({ caption: "x" }), now, now);
  run("INSERT INTO site_articles(project_id,slug,title,published,synced) VALUES ('p1','student-phone','بهترین گوشی دانش آموزی',0,?),('p1','done-article','منتشرشده',1,?)", now, now);
});

after(() => {
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("collect: unpublished drafts, unreviewed articles and open site tasks; no instagram, nothing done", () => {
  const p = m.reminders.collect("p1");
  assert.deepEqual(p.unpublished.map((a) => a.slug), ["student-phone"]);
  assert.ok(p.unpublished[0].days >= 3 && p.unpublished[0].days < 3.1);
  assert.deepEqual(p.review.map((a) => a.slug), ["smartwatch"]);
  assert.deepEqual(p.tasks.map((t) => [t.title, t.assignee, t.overdue]), [["اصلاح عنوان صفحه گوشی دانش آموزی", "فلاح", true]]);
});

test("schedule: reminders job exists, on by default at 22:00 Tehran", () => {
  const cfg = m.schedule.get(m.projects.project("p1")!).reminders;
  assert.deepEqual([cfg.on, cfg.at, cfg.hours], [true, 22, 24]);
});

test("job run delivers the reminders to the group with the site mention, once per day", async () => {
  void m.queues.startWorker("jobs", "current");
  assert.ok(m.queues.enqueue({ project: "p1", kind: "reminders" }));
  const deadline = Date.now() + 15000;
  let row: { status: string; summary: string; error: string } | undefined;
  while (Date.now() < deadline) {
    row = m.db.one("SELECT status, summary, error FROM runs WHERE project_id='p1' AND kind='reminders' AND finished_at IS NOT NULL");
    if (row) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(row?.status, "ok", row?.error);
  // No site adapter in this test, so the article sync falls back to the (empty) crawl list and
  // the drafted article no longer shows as pending; the review + task reminders still go out.
  assert.equal(sent.length, 2);
  for (const s of sent) {
    assert.equal(s.chat_id, "-100777");
    assert.ok(s.text.startsWith("@ms_Fallah01\n"), s.text);
    assert.doesNotMatch(s.text, /@pouriazhd|ریلز|اینستا/);
    assert.ok(s.text.split("\n").length <= 8);
  }
  assert.match(sent[0].text, /راهنمای خرید ساعت هوشمند/);
  assert.match(sent[1].text, /اصلاح عنوان صفحه گوشی دانش آموزی - مسئول: فلاح - مهلت: 1400\/01\/01 \(گذشته\)/);

  const again = await m.reminders.runReminders(m.projects.project("p1")!);
  assert.equal(again.sent, 0);
  assert.equal(sent.length, 2);
});
