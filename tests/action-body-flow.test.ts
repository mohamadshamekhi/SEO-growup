// End-to-end for «اعمال در مقاله»: real SQLite, fake AI gateway and fake site API (Steve contract).
// Ends at "the live article body was PATCHed", plus the guards that must block a bad merge.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-body-"));
const OLD = '<p>محافظ لنز برای آیفون ۱۷ مهم است و از دوربین محافظت می‌کند.</p><img src="/a.jpg" alt="لنز"><p>به <a href="https://stevemobile.com/product/x">محصول</a> سر بزنید.</p>';
let body = OLD;
let aiOut = "";
let pdesc = "<p>محافظ لنز فلزی مناسب آیفون ۱۷ پرو با پوشش کامل.</p>";
const patches: Record<string, unknown>[] = [];
const server = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/v1/chat") return res.end(JSON.stringify({ result: aiOut }));
    if (req.url?.startsWith("/article/storefront/get-by-slug/")) return res.end(JSON.stringify({ data: { article: { id: "A1", title: "لنز", meta_description: "" } } }));
    if (req.url === "/article/A1" && req.method === "GET") return res.end(JSON.stringify({ data: { article: { id: "A1", title: "لنز", body } } }));
    if (req.url === "/article/A1" && req.method === "PATCH") { const b = JSON.parse(raw); patches.push(b); if (b.body) body = b.body; return res.end(JSON.stringify({ data: {} })); }
    if (req.url?.startsWith("/product/storefront/get-by-slug/")) return res.end(JSON.stringify({ data: { product: { _id: "P1", description: pdesc } } }));
    if (req.url === "/product/P1" && req.method === "GET") return res.end(JSON.stringify({ data: { product: { _id: "P1", description: pdesc, is_second_hand: false } } }));
    if (req.url === "/product/P1" && req.method === "PATCH") { const b = JSON.parse(raw); patches.push(b); if (b.description) pdesc = b.description; return res.end(JSON.stringify({ data: {} })); }
    res.statusCode = 404; res.end("{}");
  });
});

let m: { db: typeof import("../lib/db"); body: typeof import("../lib/action-body"); ga: typeof import("../lib/growth-actions"); projects: typeof import("../lib/projects") };
let aid = 0;
const merged = (extra: string) => `<p>محافظ لنز برای آیفون ۱۷ مهم است و از دوربین محافظت می‌کند.</p>{{IMG1}}<p>به <a href="https://stevemobile.com/product/x">محصول</a> سر بزنید.</p>${extra}`;

before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.HUB_DATA = dir;
  process.env.AI_GATEWAY_URL = `${base}/v1/chat`;
  process.env.AI_GATEWAY_TOKEN = "t";
  delete process.env.EGRESS_PROXY_URL;
  (await import("../lib/db-init")).initDb();
  m = { db: await import("../lib/db"), body: await import("../lib/action-body"), ga: await import("../lib/growth-actions"), projects: await import("../lib/projects") };
  const now = Date.now() / 1000;
  m.db.run("INSERT INTO projects(id,name,domain,created_at) VALUES ('p1','Steve','stevemobile.com',?)", now);
  fs.mkdirSync(path.join(dir, "keys"), { recursive: true });
  fs.writeFileSync(path.join(dir, "keys", "adapter_p1.json"), JSON.stringify({ type: "steve", base_url: base, token: "k" }));
  aid = Number(m.db.run(
    "INSERT INTO growth_actions(project_id,skey,source,kind,title,target,url,impact,effort,status,draft,baseline,created_by,created,updated) VALUES ('p1','k','seo','optimize','لنز','لنز آیفون ۱۷','https://stevemobile.com/blog/lens',50,'low','doing',?,'null','admin',?,?)",
    JSON.stringify({ title: "t", meta: "m", add_sections: [{ h2: "انواع محافظ لنز", points: ["فلزی"] }], faq: [{ q: "فرق دارد؟", a: "بله" }] }), now, now,
  ).lastInsertRowid);
});

after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test("card offers «اعمال در مقاله» as a system click", () => {
  const w = m.ga.get(aid)!.work;
  assert.ok(w.steps.some((s) => s.who === "system" && s.state === "click" && s.key === "body"));
  assert.ok(!w.steps.some((s) => s.who === "human" && /پرسش متداول/.test(s.text)));
});

test("guards: a merge that drops a link or an image is refused, nothing written", async () => {
  aiOut = "<p>محافظ لنز برای آیفون ۱۷ مهم است و از دوربین محافظت می‌کند. به محصول سر بزنید.</p>{{IMG1}}<h2>انواع محافظ لنز</h2><p>فلزی و شیشه‌ای و بیشتر</p>";
  await assert.rejects(m.body.prepareBody(m.projects.project("p1")!, aid), /لینک موجود/);
  aiOut = merged("<h2>انواع</h2><p>فلزی</p>").replace("{{IMG1}}", "");
  await assert.rejects(m.body.prepareBody(m.projects.project("p1")!, aid), /عکس/);
  assert.equal(patches.length, 0);
});

test("prepare shows preview only; apply writes the article and marks the step done", async () => {
  aiOut = merged("<h2>انواع محافظ لنز</h2><ul><li>فلزی</li></ul><h2>پرسش‌های متداول</h2><h3>فرق دارد؟</h3><p>بله</p>");
  const pre = await m.body.prepareBody(m.projects.project("p1")!, aid);
  assert.equal(patches.length, 0);
  assert.ok(pre.html.includes('<img src="/a.jpg" alt="لنز">'));
  assert.ok(pre.words[1] > pre.words[0]);
  const a = await m.body.applyBody(m.projects.project("p1")!, "admin", aid, pre.fix_id);
  assert.equal(patches.length, 1);
  assert.match(String(patches[0].body), /پرسش‌های متداول/);
  assert.ok(a.work.steps.some((s) => s.key === "body" && s.state === "done"));
});

test("article changed after preview: apply is refused", async () => {
  aiOut = merged("<h2>بخش تازه</h2><p>متن بیشتر برای مقاله</p>").replace(OLD.slice(0, 5), OLD.slice(0, 5));
  body = OLD;
  const pre = await m.body.prepareBody(m.projects.project("p1")!, aid);
  body = OLD + "<p>کسی دستی عوضش کرد</p>";
  await assert.rejects(m.body.applyBody(m.projects.project("p1")!, "admin", aid, pre.fix_id), /عوض شده/);
  assert.equal(patches.length, 1);
});

test("one click «به‌روزرسانی خودکار سایت»: title/meta and article body written, no preview step", async () => {
  const now = Date.now() / 1000;
  body = OLD;
  const before = patches.length;
  const id = Number(m.db.run(
    "INSERT INTO growth_actions(project_id,skey,source,kind,title,target,url,impact,effort,status,draft,baseline,created_by,created,updated) VALUES ('p1','k2','seo','optimize','لنز ۲','لنز آیفون ۱۷','https://stevemobile.com/blog/lens',50,'low','doing',?,'null','admin',?,?)",
    JSON.stringify({ title: "لنز آیفون ۱۷ | راهنمای خرید محافظ لنز دوربین", meta: "راهنمای خرید محافظ لنز دوربین آیفون ۱۷ در استیو موبایل؛ تفاوت مدل‌های پرو و پرو مکس، انواع فلزی و شیشه‌ای و نکات انتخاب درست برای حفظ کیفیت عکاسی.", faq: [{ q: "فرق دارد؟", a: "بله" }] }), now, now,
  ).lastInsertRowid);
  aiOut = merged("<h2>پرسش‌های متداول</h2><h3>فرق دارد؟</h3><p>بله</p>");
  const r = await m.body.autoUpdate(m.projects.project("p1")!, "admin", id);
  assert.deepEqual(r.failed, []);
  assert.deepEqual(r.done, ["عنوان و توضیح", "متن مقاله"]);
  const sent = patches.slice(before);
  assert.ok(sent.some((p) => p.title === "لنز آیفون ۱۷ | راهنمای خرید محافظ لنز دوربین"));
  assert.ok(sent.some((p) => typeof p.meta_description === "string"));
  assert.ok(sent.some((p) => /پرسش‌های متداول/.test(String(p.body || ""))));
  assert.equal(r.action.work.owner, "done");
  await assert.rejects(m.body.autoUpdate(m.projects.project("p1")!, "admin", id), /کار خودکاری/);
});

test("product page: one click merges FAQ into the product description", async () => {
  const now = Date.now() / 1000;
  const id = Number(m.db.run(
    "INSERT INTO growth_actions(project_id,skey,source,kind,title,target,url,impact,effort,status,draft,baseline,created_by,created,updated) VALUES ('p1','k3','seo','optimize','محصول','محافظ لنز','https://stevemobile.com/product/lens',50,'low','doing',?,'null','admin',?,?)",
    JSON.stringify({ faq: [{ q: "نصبش آسان است؟", a: "بله" }] }), now, now,
  ).lastInsertRowid);
  aiOut = "<p>محافظ لنز فلزی مناسب آیفون ۱۷ پرو با پوشش کامل.</p><h2>پرسش‌های متداول</h2><h3>نصبش آسان است؟</h3><p>بله</p>";
  const r = await m.body.autoUpdate(m.projects.project("p1")!, "admin", id);
  assert.deepEqual(r.done, ["توضیحات محصول"]);
  assert.match(pdesc, /نصبش آسان است/);
});

test("landing without a page: one click queues it as a draft article", async () => {
  const now = Date.now() / 1000;
  const id = Number(m.db.run(
    "INSERT INTO growth_actions(project_id,skey,source,kind,title,target,url,impact,effort,status,draft,baseline,created_by,created,updated) VALUES ('p1','k4','seo','landing','صفحه','گلس آیفون ۱۷','',50,'mid','doing',?,'null','admin',?,?)",
    JSON.stringify({ title: "t", meta: "m", h1: "گلس آیفون ۱۷", sections: [{ h2: "انواع" }] }), now, now,
  ).lastInsertRowid);
  const r = await m.body.autoUpdate(m.projects.project("p1")!, "admin", id);
  assert.equal(r.done.length, 1);
  const cid = r.action.draft.content_id as number;
  assert.equal(m.db.one<{ status: string; kind: string }>("SELECT status, kind FROM content WHERE id=?", cid)?.status, "queued");
  assert.equal(r.action.work.steps[0].state, "running");
});

test("product FAQ goes to the product's FAQ field (FAQPage schema), not into the description", async () => {
  const now = Date.now() / 1000;
  const before = patches.length;
  const id = Number(m.db.run(
    "INSERT INTO growth_actions(project_id,skey,source,kind,title,target,url,impact,effort,status,draft,baseline,created_by,created,updated) VALUES ('p1','k5','seo','optimize','محصول ۲','محافظ لنز','https://stevemobile.com/product/lens',50,'low','doing',?,'null','admin',?,?)",
    JSON.stringify({ faq: [{ q: "این محافظ با قاب سازگار است؟", a: "بله، ضخامت کمی دارد و با بیشتر قاب‌ها مشکلی ندارد." }] }), now, now,
  ).lastInsertRowid);
  const r = await m.body.autoUpdate(m.projects.project("p1")!, "admin", id);
  assert.deepEqual(r.failed, []);
  assert.match(r.done[0], /پرسش متداول محصول/);
  const faqPatch = patches.slice(before).find((p) => Array.isArray(p.faq));
  assert.deepEqual(faqPatch?.faq, [{ question: "این محافظ با قاب سازگار است؟", answer: "بله، ضخامت کمی دارد و با بیشتر قاب‌ها مشکلی ندارد." }]);
});

test("merge redirects: site without a redirect API → clear failure, nothing marked done", async () => {
  const now = Date.now() / 1000;
  const id = Number(m.db.run(
    "INSERT INTO growth_actions(project_id,skey,source,kind,title,target,url,impact,effort,status,draft,baseline,created_by,created,updated) VALUES ('p1','k6','seo','merge','یکی کردن','لنز','https://stevemobile.com/blog/lens',40,'mid','doing',?,'null','admin',?,?)",
    JSON.stringify({ redirects: [{ from: "https://stevemobile.com/blog/old-lens", to: "https://stevemobile.com/blog/lens" }] }), now, now,
  ).lastInsertRowid);
  const r = await m.body.autoUpdate(m.projects.project("p1")!, "admin", id);
  assert.match(r.failed.join(" "), /API ریدایرکت هنوز روی سایت فعال نیست/);
  assert.equal(r.action.work.steps.find((s) => s.key === "redirects")?.state, "click");
});
