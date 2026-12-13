import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { pick, messages, type StoryInput } from "../lib/story-picks";

const now = 1_800_000_000;
const row = (url: string, o: Partial<StoryInput> = {}): StoryInput => ({
  url, name: url, image: `https://img/${url}.jpg`, available: 5, units: 0, views: 0, carts: 0, impressions: 0, clicks: 0, stage: null, score: 0, ...o,
});

test("one product per role, never out of stock / without photo / shown recently", () => {
  const rows = [
    row("best", { units: 9 }),
    row("best-oos", { units: 50, available: 0 }),
    row("best-nophoto", { units: 40, image: "" }),
    row("best-recent", { units: 30 }),
    row("nudge", { views: 300, stage: "no_sale" }),
    row("search", { impressions: 900 }),
    row("stock", { available: 80 }),
  ];
  const picks = pick(rows, { "best-recent": now - 3 * 86400 }, 3, now);
  assert.deepEqual(picks.map((p) => [p.url, p.role]), [["best", "best"], ["nudge", "nudge"], ["search", "search"]]);
  assert.deepEqual(pick(rows, { "best-recent": now - 20 * 86400 }, 1, now).map((p) => p.url), ["best-recent"]); // rotation window over
});

test("few signals (new site): still fills up from what's in stock", () => {
  const picks = pick([row("a", { available: 2, score: 1 }), row("b", { available: 9 }), row("c", { available: null, score: 5 })], {}, 3, now);
  assert.deepEqual(picks.map((p) => p.url).sort(), ["a", "b", "c"]);
});

test("messages: ready to post, link + photo, no invented price/discount, within line limit", () => {
  const msgs = messages(pick([row("x", { units: 3, name: "محافظ لنز آیفون 16" })], {}, 3, now), "1405/09/22");
  assert.equal(msgs.length, 1);
  assert.ok(msgs[0].split("\n").length <= 7);
  assert.match(msgs[0], /استوری امروز 1405\/09\/22 \(1 از 1\): محافظ لنز آیفون 16/);
  assert.match(msgs[0], /لینک محصول: x/);
  assert.match(msgs[0], /عکس: https:\/\/img\/x\.jpg/);
  assert.doesNotMatch(msgs[0], /تومان|تخفیف|٪|%|ارسال رایگان|ارسال سریع|data\/|\.md\b/);
});

// ---- whole flow: catalog + sales in a real temp DB -> job -> fake Telegram ----
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-stories-"));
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

before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.HUB_DATA = dir;
  process.env.HUB_TELEGRAM_API = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  delete process.env.EGRESS_PROXY_URL;
  delete process.env.GOOGLE_PROXY_URL;
  (await import("../lib/db-init")).initDb();
  const { run, setSetting } = await import("../lib/db");
  run("INSERT INTO projects(id,name,domain,created_at) VALUES ('p1','Steve','stevemobile.com',?)", now);
  fs.mkdirSync(path.join(dir, "keys"), { recursive: true });
  fs.writeFileSync(path.join(dir, "keys", "telegram_p1.json"), JSON.stringify({ token: "T", chat: "-100777", mention_site: "@ms_Fallah01", mention_ig: "@pouriazhd @hadiisshafiei" }));
  const prod = (slug: string, available: number, img: string) => run(
    "INSERT INTO catalog(project_id,url,kind,data,last_seen) VALUES ('p1',?,'product',?,?)",
    `https://stevemobile.com/product/${slug}`,
    JSON.stringify({ url: `https://stevemobile.com/product/${slug}`, kind: "product", name: slug, title: slug, images: img ? [img] : [], available, words: 200 }), now,
  );
  prod("lens-16", 12, "https://stevemobile.com/images/products/lens-16.jpg");
  prod("case-15", 0, "https://stevemobile.com/images/products/case-15.jpg");
  prod("speaker", 40, "https://stevemobile.com/images/products/speaker.jpg");
  prod("no-photo", 9, "");
  setSetting("sales:p1", { at: now, products: { "https://stevemobile.com/product/lens-16": { name: "lens-16", units: 7 }, "https://stevemobile.com/product/case-15": { name: "case-15", units: 20 } } });
});

after(() => {
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("stories job sends today's picks to the Instagram team only, once a day, then rotates", async () => {
  const { enqueue, startWorker } = await import("../lib/jobs/queues");
  const { one } = await import("../lib/db");
  const { get: schedule } = await import("../lib/schedule");
  const { project } = await import("../lib/projects");
  const { runStories } = await import("../lib/stories");
  const cfg = schedule(project("p1")!).stories;
  assert.deepEqual([cfg.on, cfg.at], [true, 10]);

  void startWorker("jobs", "current");
  assert.ok(enqueue({ project: "p1", kind: "stories" }));
  const deadline = Date.now() + 15000;
  let r: { status: string; error: string } | undefined;
  while (Date.now() < deadline && !(r = one("SELECT status, error FROM runs WHERE kind='stories' AND finished_at IS NOT NULL"))) await new Promise((x) => setTimeout(x, 100));
  assert.equal(r?.status, "ok", r?.error);

  assert.equal(sent.length, 2); // lens-16 (best seller) + speaker (stock); case-15 is out of stock, no-photo has no image
  for (const s of sent) {
    assert.equal(s.chat_id, "-100777");
    assert.ok(s.text.startsWith("@pouriazhd @hadiisshafiei\n"), s.text);
    assert.doesNotMatch(s.text, /@ms_Fallah01/);
    assert.ok(s.text.split("\n").length <= 8);
  }
  assert.match(sent[0].text, /lens-16/);
  assert.match(sent[0].text, /پرفروش/);
  assert.match(sent[1].text, /speaker/);
  assert.doesNotMatch(sent.map((s) => s.text).join("\n"), /case-15|no-photo/);

  assert.equal((await runStories(project("p1")!)).sent, 0); // once per day
});

test("higher-margin product wins a close call in the same role", () => {
  const rows = [row("cheap", { units: 10, weight: 0.5 }), row("profit", { units: 7, weight: 2 })];
  assert.equal(pick(rows, {}, 1, now)[0].url, "profit");
  assert.equal(pick([row("cheap", { units: 10 }), row("profit", { units: 7 })], {}, 1, now)[0].url, "cheap"); // no weights: units decide
});
