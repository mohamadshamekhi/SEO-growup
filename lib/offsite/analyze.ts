// Pure parsers for the off-site growth checks (no db/network), unit-tested in tests/offsite.test.ts.

/** AI crawlers that decide whether a site can appear in AI answers (ChatGPT, Claude, Perplexity, Gemini). */
export const AI_BOTS = ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-SearchBot", "PerplexityBot", "Google-Extended"] as const;

/** Which AI bots robots.txt blocks from the whole site. Most specific user-agent group wins, like real crawlers. */
export function robotsBlockedBots(robots: string): string[] {
  const groups: { agents: string[]; disallowAll: boolean; allowAll: boolean }[] = [];
  let cur: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) { cur = { agents: [], disallowAll: false, allowAll: false }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === "disallow" && val === "/") cur.disallowAll = true;
    if (key === "allow" && val === "/") cur.allowAll = true;
  }
  const blocked: string[] = [];
  for (const bot of AI_BOTS) {
    const g = groups.find((x) => x.agents.includes(bot.toLowerCase())) || groups.find((x) => x.agents.includes("*"));
    if (g && g.disallowAll && !g.allowAll) blocked.push(bot);
  }
  return blocked;
}

function jsonLdTypes(html: string): string[] {
  const types: string[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      const t = o["@type"];
      if (typeof t === "string") types.push(t);
      if (Array.isArray(t)) types.push(...t.filter((x): x is string => typeof x === "string"));
      Object.values(o).forEach(walk);
    }
  };
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(m[1])); } catch { /* broken block: ignore */ }
  }
  return types;
}

/** Organization/Store markup on the homepage: what AI answers and Google use to know who the shop is. */
export function hasOrgSchema(html: string): boolean {
  return jsonLdTypes(html).some((t) => /^(Organization|OnlineStore|Store|LocalBusiness|ElectronicsStore|MobilePhoneStore)$/.test(t));
}

export function hasFaqSchema(html: string): boolean {
  return jsonLdTypes(html).includes("FAQPage");
}

/** Enamad trust seal (اینماد) — Iranian buyers and price-comparison sites look for it. */
export function hasEnamad(html: string): boolean {
  return /trustseal\.enamad\.ir|enamad\.ir\/[^"']*id=/i.test(html);
}

function host(u: string): string {
  try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; }
}

/** Does an external page really link to our domain, and is the link followed? */
export function backlinkCheck(html: string, domain: string): { found: boolean; nofollow: boolean; anchors: string[] } {
  const want = domain.replace(/^www\./, "").toLowerCase();
  const anchors: string[] = [];
  let followed = false;
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const attrs = m[1];
    const href = /href\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1] || "";
    const h = host(href.startsWith("//") ? `https:${href}` : href);
    if (!h || (h !== want && !h.endsWith(`.${want}`))) continue;
    anchors.push(m[2].replace(/<[^>]+>/g, "").trim().slice(0, 80));
    const rel = /rel\s*=\s*["']([^"']*)["']/i.exec(attrs)?.[1] || "";
    if (!/nofollow|ugc|sponsored/i.test(rel)) followed = true;
  }
  return { found: anchors.length > 0, nofollow: anchors.length > 0 && !followed, anchors };
}

export type LlmsInput = {
  name: string; domain: string; summary: string;
  categories: { name: string; url?: string }[];
  products: { name: string; url: string }[];
  articles: { title: string; url: string }[];
};

/** llms.txt (llmstxt.org): a plain map of the site for AI assistants. Only real pages, no claims. */
export function llmsTxt(i: LlmsInput): string {
  const lines = [`# ${i.name}`, "", `> ${i.summary}`, ""];
  lines.push("## اطلاعات فروشگاه", `- [صفحه اصلی](https://${i.domain}/)`, `- [درباره ما](https://${i.domain}/about-us)`, `- [تماس با ما](https://${i.domain}/contact-us)`, `- [سؤالات متداول](https://${i.domain}/faq)`, "");
  if (i.categories.length) {
    lines.push("## دسته‌های محصول");
    for (const c of i.categories.slice(0, 30)) lines.push(c.url ? `- [${c.name}](${c.url})` : `- ${c.name}`);
    lines.push("");
  }
  if (i.products.length) {
    lines.push("## محصولات پرطرفدار");
    for (const p of i.products.slice(0, 40)) lines.push(`- [${p.name}](${p.url})`);
    lines.push("");
  }
  if (i.articles.length) {
    lines.push("## راهنماهای خرید و مقاله‌ها");
    for (const a of i.articles.slice(0, 40)) lines.push(`- [${a.title}](${a.url})`);
    lines.push("");
  }
  return lines.join("\n");
}

/** Buyer questions to ask AI assistants, seeded from real search demand. */
export function seedPrompts(keywords: string[], brand: string, n = 8): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const k of keywords) {
    const kw = k.trim();
    if (!kw || kw.length < 4 || kw.includes(brand)) continue;
    const q = /بخرم|خرید|بهترین|کجا/.test(kw) ? `${kw}؟ یک فروشگاه اینترنتی معتبر معرفی کن.` : `برای خرید ${kw} از کدام فروشگاه اینترنتی خرید کنم؟`;
    if (seen.has(q)) continue;
    seen.add(q);
    out.push(q);
    if (out.length >= n) break;
  }
  return out;
}
