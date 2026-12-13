import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-feed-"));

before(async () => {
  process.env.HUB_DATA = dir;
  (await import("../lib/db-init")).initDb();
  const { run } = await import("../lib/db");
  run("INSERT INTO projects(id,name,domain,created_at) VALUES ('p1','استیو','stevemobile.com',1)");
  const prod = (slug: string, o: Record<string, unknown>) => run("INSERT INTO catalog(project_id,url,kind,data,last_seen) VALUES ('p1',?,'product',?,1)",
    `https://stevemobile.com/product/${slug}`, JSON.stringify({ url: `https://stevemobile.com/product/${slug}`, kind: "product", name: slug, images: [`https://img/${slug}.jpg`], description: "<p>متن</p>", ...o }));
  prod("lens", { price: "450000", currency: "IRT", available: 5, brand: "KingBull" });
  prod("case \"x\"", { price: "1200000", currency: "IRR", available: 0, condition: "https://schema.org/UsedCondition" });
  prod("no-price", { price: "", available: 3 });
});

after(() => fs.rmSync(dir, { recursive: true, force: true }));

test("google feed: toman sent as rial, stock, condition, identifier_exists", async () => {
  const { feedGoogle, feedPrice } = await import("../lib/funnel");
  const { project } = await import("../lib/projects");
  assert.deepEqual(feedPrice("450,000", "IRT"), { value: "4500000", currency: "IRR" });
  const xml = feedGoogle(project("p1")!);
  assert.match(xml, /<g:price>4500000 IRR<\/g:price><g:availability>in_stock/);
  assert.match(xml, /<g:price>1200000 IRR<\/g:price><g:availability>out_of_stock/);
  assert.match(xml, /<g:condition>used<\/g:condition><g:identifier_exists>no/);
  assert.match(xml, /<g:brand>KingBull<\/g:brand><g:condition>new/);
  assert.doesNotMatch(xml, /no-price/);
});

test("csv feed + token lookup", async () => {
  const { feedCsv, feedRotate, projectForToken } = await import("../lib/funnel");
  const { project, projects } = await import("../lib/projects");
  const csv = feedCsv(project("p1")!).split("\n");
  assert.equal(csv[0], "id,title,url,price,currency,availability,image,brand");
  assert.equal(csv.length, 3);
  assert.ok(csv.some((l) => l.includes('"case ""x"""')));
  const t = feedRotate("p1");
  assert.equal(projectForToken(t, projects())?.id, "p1");
  assert.equal(projectForToken(t.slice(0, -1) + "A", projects()), null);
  feedRotate("p1");
  assert.equal(projectForToken(t, projects()), null); // old link dies
});

test("margin rules: explicit level wins, first matching rule, bad rules dropped", async () => {
  const { marginOf, setMarginRules, marginRules } = await import("../lib/funnel");
  const saved = setMarginRules("p1", [{ match: "قاب", level: "high" }, { match: "x", level: "high" }, { match: "kingbull", level: "low" }, { match: "قاب", level: "low" }, { match: "گلس", level: "normal" }]);
  assert.deepEqual(saved, [{ match: "قاب", level: "high" }, { match: "kingbull", level: "low" }]);
  assert.deepEqual(marginRules("p1"), saved);
  assert.equal(marginOf({}, saved, { url: "a", name: "قاب آیفون" }), "high");
  assert.equal(marginOf({}, saved, { url: "b", name: "گلس", brand: "KingBull" }), "low");
  assert.equal(marginOf({ b: "high" }, saved, { url: "b", name: "گلس", brand: "KingBull" }), "high");
  assert.equal(marginOf({}, saved, { url: "c", name: "شارژر" }), "normal");
});
