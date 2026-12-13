// Backlinks (fake Bing Webmaster API), local SEO check, and off-site items becoming assignable tasks.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-bl-"));
let links: Record<string, { Url: string; AnchorText: string }[]> = {
  "https://stevemobile.com/blog/lens": [{ Url: "https://forum.example.ir/t/1", AnchorText: "محافظ لنز" }, { Url: "https://news.example.com/a", AnchorText: "استیو" }],
  "https://stevemobile.com/": [{ Url: "https://dir.example.org/shops", AnchorText: "استیو موبایل" }, { Url: "https://stevemobile.com/blog/x", AnchorText: "self" }],
};
const sent: { text: string }[] = [];
const server = http.createServer((req, res) => {
  let raw = ""; req.on("data", (c) => (raw += c));
  req.on("end", () => {
    res.setHeader("Content-Type", "application/json");
    const u = new URL(req.url!, "http://x");
    if (u.pathname === "/bing/GetLinkCounts") return res.end(JSON.stringify({ d: { Links: Object.entries(links).map(([Url, l]) => ({ Url, Count: l.length })), TotalPages: 1 } }));
    if (u.pathname === "/bing/GetUrlLinks") return res.end(JSON.stringify({ d: { Details: links[u.searchParams.get("link")!] || [], TotalPages: 1 } }));
    if (u.pathname.endsWith("/sendMessage")) { sent.push(JSON.parse(raw)); return res.end(JSON.stringify({ ok: true })); }
    res.statusCode = 404; res.end("{}");
  });
});

let bl: typeof import("../lib/backlinks"), projects: typeof import("../lib/projects"), db: typeof import("../lib/db");
before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.HUB_DATA = dir; process.env.HUB_BING_API = `${base}/bing`; process.env.HUB_TELEGRAM_API = base;
  delete process.env.EGRESS_PROXY_URL;
  (await import("../lib/db-init")).initDb();
  db = await import("../lib/db"); bl = await import("../lib/backlinks"); projects = await import("../lib/projects");
  db.run("INSERT INTO projects(id,name,domain,created_at) VALUES ('p1','Steve','stevemobile.com',?)", Date.now() / 1000);
  db.setSetting("bing_key:p1", "K");
  fs.mkdirSync(path.join(dir, "keys"), { recursive: true });
  fs.writeFileSync(path.join(dir, "keys", "telegram_p1.json"), JSON.stringify({ token: "T", chat: "-1", mention_site: "@s", mention_ig: "@i" }));
  db.run("INSERT INTO users(username,name,pass_hash,created_at,telegram_chat,active) VALUES ('f','فلاح','x',?,'@ms_Fallah01',1)", Date.now() / 1000);
  db.run("INSERT INTO members(user_id,project_id,role) VALUES (1,'p1','viewer')");
});
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test("backlinks: external links stored, own-site links ignored, then a lost link is detected", async () => {
  const r1 = await bl.syncBacklinks(projects.project("p1")!);
  assert.deepEqual([r1.links, r1.added, r1.lost, r1.domains], [3, 3, 0, 3]);
  links = { ...links, "https://stevemobile.com/blog/lens": [links["https://stevemobile.com/blog/lens"][0]] };
  const r2 = await bl.syncBacklinks(projects.project("p1")!);
  assert.deepEqual([r2.links, r2.added, r2.lost], [2, 0, 1]);
  const s = bl.summary("p1");
  assert.equal(s.total, 2);
  assert.equal(s.lost[0].source, "https://news.example.com/a");
});

test("local SEO: reads MobilePhoneStore schema; missing hours and map links are flagged", async () => {
  const { checkLocal } = await import("../lib/offsite/local");
  const html = `<html><body><footer>تلفن: ۰۹۳۷۹۳۷۷۷۹۷</footer><script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": ["Organization", "MobilePhoneStore"], name: "استیو موبایل", telephone: "+989379377797", address: { streetAddress: "خیابان جمهوری", addressLocality: "ساری" }, geo: { latitude: 36.5, longitude: 53.05 } })}</script></body></html>`;
  const r = checkLocal(html);
  const bad = r.checks.filter((c) => !c.ok).map((c) => c.id);
  assert.deepEqual(bad, ["hours", "maps"]);
  assert.equal(r.score, 75);
  assert.equal(checkLocal("<html></html>").found, false);
});

test("off-site item → task with brief → assigned from its page (viewer-member gets the Telegram notice)", async () => {
  const flow = await import("../lib/task-flow");
  const id = flow.createTask("p1", "مدیر", "سئوی محلی: ساعت کاری", { problem: "ساعت کاری در سایت نیست", steps: [{ text: "افزودن openingHoursSpecification", done: false }], acceptance: ["سبز شدن بررسی"] });
  const t = await flow.assignExisting(projects.project("p1")!, id, 1, "مدیر", { due: "1405/10/01", priority: "low" }, "https://hub.x");
  assert.deepEqual([t.assignee_id, t.due, t.priority], [1, "1405/10/01", "low"]);
  assert.ok(sent.at(-1)!.text.startsWith("@ms_Fallah01 یک کار به شما اساین شد"));
  assert.ok(sent.at(-1)!.text.includes(`https://hub.x/p/p1/tasks/${id}`));
});
