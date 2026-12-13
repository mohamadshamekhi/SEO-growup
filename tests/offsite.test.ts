import { test } from "node:test";
import assert from "node:assert/strict";
import { backlinkCheck, hasEnamad, hasFaqSchema, hasOrgSchema, llmsTxt, robotsBlockedBots, seedPrompts } from "../lib/offsite/analyze";

test("robots: specific group wins over *, allow / overrides", () => {
  const r = "User-agent: *\nDisallow: /admin\n\nUser-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /\n\nUser-agent: PerplexityBot\nDisallow: /\nAllow: /\n";
  assert.deepEqual(robotsBlockedBots(r), ["GPTBot", "ClaudeBot"]);
  assert.deepEqual(robotsBlockedBots("User-agent: *\nDisallow: /\n").length, 7);
  assert.deepEqual(robotsBlockedBots("User-agent: *\nDisallow: /\nUser-agent: GPTBot\nAllow: /\n").includes("GPTBot"), false);
  assert.deepEqual(robotsBlockedBots(""), []);
});

test("schema + enamad detection", () => {
  const ld = (o: unknown) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
  assert.equal(hasOrgSchema(ld({ "@graph": [{ "@type": "WebSite" }, { "@type": ["OnlineStore"] }] })), true);
  assert.equal(hasOrgSchema(ld({ "@type": "Product" }) + '<script type="application/ld+json">{broken'), false);
  assert.equal(hasFaqSchema(ld({ "@type": "FAQPage" })), true);
  assert.equal(hasEnamad('<a href="https://trustseal.enamad.ir/?id=123&Code=x">'), true);
  assert.equal(hasEnamad("<p>enamad</p>"), false);
});

test("backlink: found, nofollow only when every link is nofollow, subdomain counts", () => {
  const html = '<a href="https://www.shop.ir/p/1" rel="nofollow">قاب <b>آیفون</b></a> <a href="https://other.ir">x</a>';
  assert.deepEqual(backlinkCheck(html, "shop.ir"), { found: true, nofollow: true, anchors: ["قاب آیفون"] });
  assert.equal(backlinkCheck(html + '<a href="//blog.shop.ir/a">b</a>', "shop.ir").nofollow, false);
  assert.equal(backlinkCheck('<a href="https://notshop.ir">x</a>', "shop.ir").found, false);
});

test("llms.txt and seed prompts", () => {
  const t = llmsTxt({ name: "فروشگاه", domain: "shop.ir", summary: "خلاصه", categories: [{ name: "قاب" }], products: [{ name: "گلس", url: "https://shop.ir/p/1" }], articles: [] });
  assert.match(t, /^# فروشگاه\n\n> خلاصه/);
  assert.match(t, /- \[گلس\]\(https:\/\/shop\.ir\/p\/1\)/);
  assert.doesNotMatch(t, /راهنماهای خرید/);
  const p = seedPrompts(["خرید گلس آیفون", "گلس آیفون", "فروشگاه استیو", "ab", "گلس آیفون"], "استیو", 5);
  assert.deepEqual(p, ["خرید گلس آیفون؟ یک فروشگاه اینترنتی معتبر معرفی کن.", "برای خرید گلس آیفون از کدام فروشگاه اینترنتی خرید کنم؟"]);
});
