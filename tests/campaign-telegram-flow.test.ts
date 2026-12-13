// End-to-end for «تأیید و ارسال به تلگرام»: real SQLite (temp dir), real campaign + plan rows,
// local fake Telegram API. Ends at "message delivered to the group", with topics split.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-campaign-tg-"));
const sent: { chat_id: string; text: string }[] = [];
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

let m: {
  db: typeof import("../lib/db");
  campaigns: typeof import("../lib/campaigns");
  tg: typeof import("../lib/campaign-telegram");
  projects: typeof import("../lib/projects");
};
let cid = 0;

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
    campaigns: await import("../lib/campaigns"),
    tg: await import("../lib/campaign-telegram"),
    projects: await import("../lib/projects"),
  };
  const now = Date.now() / 1000;
  m.db.run("INSERT INTO projects(id,name,domain,created_at) VALUES ('p1','Steve','stevemobile.com',?)", now);
  fs.mkdirSync(path.join(dir, "keys"), { recursive: true });
  fs.writeFileSync(path.join(dir, "keys", "telegram_p1.json"), JSON.stringify({ token: "T", chat: "-100777", mention_site: "@ms_Fallah01", mention_ig: "@pouriazhd" }));
  cid = m.campaigns.create("p1", "admin", {
    name: "کمپین شب یلدا", type: "seasonal", goal: "فروش هدایای یلدا", start_date: "1405/09/22", end_date: "1405/09/30",
    discount_percent: 10, budget: 5000000, product_urls: ["https://stevemobile.com/product/%D8%B4%D8%A7%D8%B1%DA%98"],
    note: "(پیشنهاد هوش مصنوعی — بررسی و ویرایش کن) هدیه یلدا",
  });
  const plan = {
    overview: "شرح", why_now: "یلدا", audience: [], big_idea: "هدیه عملی", key_message: "پیام", offer: "۱۰٪",
    storyline: [], timeline: [], products: [], kpis: [], checklist: ["بررسی موجودی"], risks: [], created: now,
    content: [
      { channel: "سایت", format: "بنر", when: "1405/09/22", hook: "هوک سایت", copy: "متن سایت", cta: "خرید" },
      { channel: "اینستاگرام", format: "ریلز", when: "1405/09/23", hook: "هوک ریلز", copy: "متن ریلز", cta: "دایرکت" },
    ],
  };
  m.db.run("INSERT INTO campaign_plans(campaign_id,data,created) VALUES (?,?,?)", cid, JSON.stringify(plan), now);
});

after(() => {
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("failed send: nothing is marked approved", async () => {
  fail = true;
  await assert.rejects(m.tg.approveAndSend(m.projects.project("p1")!, cid, "فلاح"));
  fail = false;
  assert.equal(m.tg.approval(cid), null);
});

test("approve: site brief to group with site mention, instagram content separately, approval recorded", async () => {
  const a = await m.tg.approveAndSend(m.projects.project("p1")!, cid, "فلاح");
  assert.equal(a.by, "فلاح");
  assert.equal(sent.length, 2);
  const [site, ig] = sent;
  assert.equal(site.chat_id, "-100777");
  assert.ok(site.text.startsWith("@ms_Fallah01\n"));
  assert.match(site.text, /کمپین تأییدشده/);
  assert.match(site.text, /کمپین شب یلدا/);
  assert.match(site.text, /1405\/09\/22 تا 1405\/09\/30/);
  assert.match(site.text, /هوک سایت/);
  assert.match(site.text, /شارژ/); // product url decoded
  assert.doesNotMatch(site.text, /هوک ریلز|@pouriazhd|5000000|۵٬?۰۰۰٬?۰۰۰|پیشنهاد هوش مصنوعی/);
  assert.ok(ig.text.startsWith("@pouriazhd\n"));
  assert.match(ig.text, /هوک ریلز/);
  assert.doesNotMatch(ig.text, /@ms_Fallah01|هوک سایت/);
  assert.deepEqual(m.tg.approvals([cid])[cid]?.by, "فلاح");
});
