// Who-does-what on «امروز چه کنم» cards: system parts vs specialist parts.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-work-"));
let workOf: typeof import("../lib/action-work").workOf;
before(async () => {
  process.env.HUB_DATA = dir;
  (await import("../lib/db-init")).initDb();
  workOf = (await import("../lib/action-work")).workOf;
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const draft = { title: "t", meta: "m", h1: "h", add_sections: [{}, {}], faq: [{}, {}, {}], internal_links: [{}] };

test("optimize: title/meta waits for one click, body work goes to a specialist", () => {
  const w = workOf({ kind: "optimize", url: "https://x/product/a", draft, status: "doing" });
  assert.equal(w.owner, "click");
  assert.deepEqual(w.steps.map((s) => [s.who, s.state]), [["system", "click"], ["human", "todo"], ["human", "todo"], ["human", "todo"], ["human", "todo"]]);
  assert.match(w.steps[3].text, /۳|3/);
});

test("optimize after apply: only specialist work remains", () => {
  const w = workOf({ kind: "optimize", url: "https://x/product/a", draft: { ...draft, applied_at: 1 }, status: "doing" });
  assert.equal(w.owner, "human");
  assert.equal(w.steps[0].state, "done");
});

test("landing without url: a new page is a specialist job, not a system click", () => {
  const w = workOf({ kind: "landing", url: "", draft: { title: "t", meta: "m" }, status: "doing" });
  assert.deepEqual(w.steps.map((s) => s.who), ["human"]);
});

test("published action: everything done", () => {
  assert.equal(workOf({ kind: "optimize", url: "https://x/a", draft, status: "published" }).owner, "done");
});

test("article page: sections/FAQ/links are a system click («اعمال در مقاله»), not specialist work", () => {
  const w = workOf({ kind: "optimize", url: "https://x/blog/a", draft, status: "doing" });
  assert.deepEqual(w.steps.map((s) => [s.who, s.state]), [["system", "click"], ["system", "click"]]);
  assert.match(w.steps[1].text, /«به‌روزرسانی خودکار سایت»/);
});
