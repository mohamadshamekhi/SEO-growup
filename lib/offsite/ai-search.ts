// AI-search visibility: can AI crawlers read the site (robots.txt, llms.txt, store markup), and
// does the shop come up when the team asks AI assistants real buyer questions. Answers are
// recorded by hand: the panel never scrapes ChatGPT/Gemini/etc.
import { catalogRows } from "../catalog";
import { fetchUrl } from "../crawl";
import { getSetting, now as dbNow, one, q, run, setSetting } from "../db";
import { catalogGroups } from "../planner";
import type { ProjectRow } from "../projects";
import { AI_BOTS, hasFaqSchema, hasOrgSchema, llmsTxt, robotsBlockedBots, seedPrompts } from "./analyze";

export const ENGINES: Record<string, string> = { chatgpt: "ChatGPT", gemini: "Gemini", claude: "Claude", perplexity: "Perplexity", copilot: "Copilot", deepseek: "DeepSeek" };

export type Readiness = {
  at: number; robots: { ok: boolean; blocked: string[]; detail: string }; llms: { ok: boolean; detail: string };
  org_schema: { ok: boolean; detail: string }; faq_schema: { ok: boolean; detail: string };
};

export function readiness(pid: string): Readiness | null {
  return getSetting<Readiness | null>(`ai_ready:${pid}`, null);
}

export async function runReadiness(p: ProjectRow): Promise<Readiness> {
  const base = `https://${p.domain}`;
  const [robots, llms, home, faq] = await Promise.all([fetchUrl(`${base}/robots.txt`), fetchUrl(`${base}/llms.txt`), fetchUrl(`${base}/`), fetchUrl(`${base}/faq`)]);
  const blocked = robots.status === 200 ? robotsBlockedBots(robots.body) : [];
  const llmsOk = llms.status === 200 && /^#\s/m.test(llms.body) && !/<html/i.test(llms.body);
  const homeOk = home.status === 200;
  const faqOk = (faq.status === 200 && hasFaqSchema(faq.body)) || (homeOk && hasFaqSchema(home.body));
  const out: Readiness = {
    at: dbNow(),
    robots: { ok: !blocked.length, blocked, detail: robots.status !== 200 ? "robots.txt پیدا نشد (یعنی منعی نیست)" : blocked.length ? `این ربات‌ها از کل سایت منع شده‌اند: ${blocked.join("، ")}` : `هیچ‌کدام از ${AI_BOTS.length} ربات هوش مصنوعی منع نشده‌اند` },
    llms: { ok: llmsOk, detail: llmsOk ? "فایل llms.txt روی سایت هست" : "فایل llms.txt روی سایت نیست؛ متن آماده پایین همین صفحه را به تیم فرانت بدهید" },
    org_schema: { ok: homeOk && hasOrgSchema(home.body), detail: !homeOk ? "صفحه اصلی باز نشد" : hasOrgSchema(home.body) ? "داده ساخت‌یافته فروشگاه در صفحه اصلی هست" : "صفحه اصلی داده ساخت‌یافته Organization/Store ندارد" },
    faq_schema: { ok: faqOk, detail: faqOk ? "داده ساخت‌یافته FAQ هست" : "صفحه سؤالات متداول داده ساخت‌یافته FAQPage ندارد" },
  };
  setSetting(`ai_ready:${p.id}`, out);
  return out;
}

/** llms.txt built only from real pages the catalog has seen. */
export function llmsFile(p: ProjectRow): string {
  const prods = catalogRows(p.id, "product").filter((r) => r.available !== 0 && r.name);
  const arts = catalogRows(p.id, "article").filter((r) => r.title);
  return llmsTxt({
    name: p.name, domain: p.domain,
    summary: `${p.name} فروشگاه اینترنتی (${p.domain}). این فایل فهرست صفحه‌های اصلی سایت برای دستیارهای هوش مصنوعی است.`,
    categories: catalogGroups(p.id).map((g) => ({ name: g.name })),
    products: prods.map((r) => ({ name: r.name, url: r.url })),
    articles: arts.map((a) => ({ title: a.title, url: a.url })),
  });
}

/** Buyer questions from the search terms people already use to reach the site (latest Search Console snapshot). */
export function prompts(p: ProjectRow, n = 8): string[] {
  const snap = one<{ s: string | null }>("SELECT MAX(snap) s FROM gsc_snap WHERE project_id=? AND dim='query'", p.id)?.s;
  const kws = snap ? q<{ key: string }>("SELECT key FROM gsc_snap WHERE project_id=? AND snap=? AND dim='query' ORDER BY impressions DESC LIMIT 200", p.id, snap).map((r) => r.key) : [];
  return seedPrompts(kws, p.name, n);
}

export type Check = { id: number; prompt: string; engine: string; mentioned: number; competitors: string; user_name: string; ts: number };

export function checks(pid: string): Check[] {
  return q<Check>("SELECT id, prompt, engine, mentioned, competitors, user_name, ts FROM ai_checks WHERE project_id=? ORDER BY id DESC LIMIT 200", pid);
}

export function record(pid: string, b: { prompt?: unknown; engine?: unknown; mentioned?: unknown; competitors?: unknown }, user: string): number {
  const prompt = String(b.prompt || "").trim().slice(0, 300);
  const engine = String(b.engine || "");
  if (prompt.length < 4) throw new Error("سؤال را بنویسید");
  if (!ENGINES[engine]) throw new Error("دستیار هوش مصنوعی را انتخاب کنید");
  const comps = String(b.competitors || "").split(/[,،\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 10).join("، ");
  return Number(run("INSERT INTO ai_checks(project_id,prompt,engine,mentioned,competitors,user_name,ts) VALUES (?,?,?,?,?,?,?)", pid, prompt, engine, b.mentioned ? 1 : 0, comps, user, dbNow()).lastInsertRowid);
}

export function removeCheck(pid: string, id: number) {
  run("DELETE FROM ai_checks WHERE project_id=? AND id=?", pid, id);
}

/** Mention rate per engine and the rivals AI names most, over the last 90 days. */
export function summary(pid: string) {
  const since = dbNow() - 90 * 86400;
  const rows = q<Check>("SELECT engine, mentioned, competitors FROM ai_checks WHERE project_id=? AND ts>=?", pid, since);
  const engines: Record<string, { asked: number; mentioned: number }> = {};
  const rivals = new Map<string, number>();
  for (const r of rows) {
    const e = (engines[r.engine] ||= { asked: 0, mentioned: 0 });
    e.asked++;
    if (r.mentioned) e.mentioned++;
    for (const c of r.competitors.split("، ").filter(Boolean)) rivals.set(c, (rivals.get(c) || 0) + 1);
  }
  return {
    asked: rows.length, mentioned: rows.filter((r) => r.mentioned).length,
    engines: Object.entries(engines).map(([id, v]) => ({ id, name: ENGINES[id] || id, ...v })),
    rivals: [...rivals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, n]) => ({ name, n })),
  };
}
