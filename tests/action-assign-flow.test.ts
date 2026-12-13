// End-to-end for «اساین و اطلاع در تلگرام»: real SQLite (temp dir), fake Telegram API.
// Ends at "group got the message with the person mentioned and the card link".
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-assign-"));
const sent: { chat_id: string; text: string; parse_mode?: string }[] = [];
let fail = false;
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    if (req.url?.endsWith("/sendMessage") && !fail) sent.push(JSON.parse(body));
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: !fail, result: {} }));
  });
});

let m: { db: typeof import("../lib/db"); assign: typeof import("../lib/action-assign"); ga: typeof import("../lib/growth-actions"); projects: typeof import("../lib/projects") };
let aid = 0, taskId = 0;

before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.HUB_DATA = dir;
  process.env.HUB_TELEGRAM_API = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  delete process.env.EGRESS_PROXY_URL;
  delete process.env.GOOGLE_PROXY_URL;
  (await import("../lib/db-init")).initDb();
  m = { db: await import("../lib/db"), assign: await import("../lib/action-assign"), ga: await import("../lib/growth-actions"), projects: await import("../lib/projects") };
  const { run } = m.db;
  const now = Date.now() / 1000;
  run("INSERT INTO projects(id,name,domain,created_at) VALUES ('p1','Steve','stevemobile.com',?)", now);
  fs.mkdirSync(path.join(dir, "keys"), { recursive: true });
  fs.writeFileSync(path.join(dir, "keys", "telegram_p1.json"), JSON.stringify({ token: "T", chat: "-100777", mention_site: "@ms_Fallah01", mention_ig: "@pouriazhd" }));
  run("INSERT INTO users(username,name,pass_hash,created_at,telegram_chat,active) VALUES ('f','فلاح','x',?,'@ms_Fallah01',1)", now);
  run("INSERT INTO users(username,name,pass_hash,created_at,telegram_chat,active) VALUES ('h','هادی','x',?,'123456789',1)", now);
  run("INSERT INTO users(username,name,pass_hash,created_at,telegram_chat,active) VALUES ('o','بیرونی','x',?,'',1)", now);
  run("INSERT INTO members(user_id,project_id,role) VALUES (1,'p1','editor'),(2,'p1','editor')");
  taskId = Number(run("INSERT INTO tasks(project_id,title,ref,assignee_id,due,status,created_by,created,updated) VALUES ('p1','بهینه‌سازی','',NULL,'','todo','admin',?,?)", now, now).lastInsertRowid);
  aid = Number(run(
    "INSERT INTO growth_actions(project_id,skey,source,kind,title,target,url,impact,effort,status,draft,baseline,task_id,created_by,created,updated) VALUES ('p1','k','seo','optimize','«لنز آیفون ۱۷» به ۳ تای اول','لنز آیفون ۱۷','https://stevemobile.com/category/x',50,'low','doing',?,?,?,'admin',?,?)",
    JSON.stringify({ title: "t", meta: "m", faq: [{}, {}] }), JSON.stringify({ position: 9.6, impressions: 1, clicks: 0, snap: null }), taskId, now, now,
  ).lastInsertRowid);
});

after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test("members: only people in the project", () => {
  assert.deepEqual(m.assign.members("p1").map((x) => x.name).sort(), ["فلاح", "هادی"].sort());
});

test("non-member cannot be assigned", async () => {
  await assert.rejects(m.assign.assignAction(m.projects.project("p1")!, aid, 3, "admin", "https://hub.x"), /عضو پروژه نیست/);
  assert.equal(sent.length, 0);
});

test("telegram refuses: nothing assigned", async () => {
  fail = true;
  await assert.rejects(m.assign.assignAction(m.projects.project("p1")!, aid, 1, "admin", "https://hub.x"));
  fail = false;
  assert.equal(m.ga.get(aid)!.draft.assignee, undefined);
});

test("assign: group gets mention + card link, task and card show the assignee", async () => {
  const a = await m.assign.assignAction(m.projects.project("p1")!, aid, 1, "مدیر", "https://hub.x/");
  assert.equal(a.name, "فلاح");
  const msg = sent.at(-1)!;
  assert.equal(msg.chat_id, "-100777");
  assert.equal(msg.parse_mode, "HTML");
  assert.ok(msg.text.startsWith("@ms_Fallah01 یک کار به شما اساین شد"));
  assert.match(msg.text, /«لنز آیفون ۱۷» به ۳ تای اول/);
  assert.match(msg.text, /مشکل: .*نتیجه شماره ۱۰.*۱ بار/);
  assert.match(msg.text, /کاری که شما باید انجام دهید: اضافه کردن ۲ پرسش متداول/);
  assert.doesNotMatch(msg.text, /کاری که شما باید انجام دهید:.*عنوان سئو/);
  assert.ok(msg.text.split("\n").length <= 8);
  assert.ok(msg.text.includes(`https://hub.x/p/p1/today?a=${aid}`));
  assert.equal(m.db.one<{ assignee_id: number }>("SELECT assignee_id FROM tasks WHERE id=?", taskId)!.assignee_id, 1);
  assert.equal((m.ga.get(aid)!.draft.assignee as { name: string }).name, "فلاح");
});

test("numeric telegram id becomes a clickable mention", async () => {
  await m.assign.assignAction(m.projects.project("p1")!, aid, 2, "مدیر", "https://hub.x");
  assert.ok(sent.at(-1)!.text.startsWith('<a href="tg://user?id=123456789">هادی</a>'));
});
