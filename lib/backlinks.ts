// Backlink monitoring from Bing Webmaster Tools (the same API key the «Bing» connection already uses):
// which pages of other sites link to us, with anchor text; new links and lost links since the last sync.
// Google's own link report has no API, so Bing's index is the source; it is a sample, not every link.
import { getSetting, now, q, run, setSetting } from "./db";
import { bingKey } from "./indexing-auto";
import type { ProjectRow } from "./projects";

const API = () => (process.env.HUB_BING_API || "https://ssl.bing.com/webmaster/api.svc/json").replace(/\/+$/, "");

export type Backlink = { target: string; source: string; anchor: string; first_seen: number; last_seen: number; lost_at: number | null };

async function call<T>(p: ProjectRow, method: string, params: Record<string, string | number>): Promise<T> {
  const key = bingKey(p.id);
  if (!key) throw new Error("کلید API بینگ وارد نشده (تب اتصال‌ها → Bing Webmaster).");
  const qs = new URLSearchParams({ siteUrl: `https://${p.domain}`, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])), apikey: key });
  const r = await fetch(`${API()}/${method}?${qs}`, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(r.status === 401 || r.status === 400 ? "کلید بینگ معتبر نیست یا سایت در Bing Webmaster Tools تأیید نشده." : `بینگ پاسخ ${r.status} داد`);
  return ((await r.json()) as { d: T }).d;
}

const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };

/** Pulls our most-linked pages and their referring pages; marks links Bing no longer reports as lost. */
export async function syncBacklinks(p: ProjectRow, maxTargets = 60): Promise<{ links: number; added: number; lost: number; domains: number }> {
  const targets: { Url: string; Count: number }[] = [];
  for (let page = 0; page < 5; page++) {
    const d = await call<{ Links?: { Url: string; Count: number }[]; TotalPages?: number }>(p, "GetLinkCounts", { page });
    targets.push(...(d.Links || []));
    if (page + 1 >= (d.TotalPages || 1)) break;
  }
  targets.sort((a, b) => b.Count - a.Count);
  const t = now();
  const before = new Set(q<{ k: string }>("SELECT target||' '||source k FROM inbound_links WHERE project_id=? AND lost_at IS NULL", p.id).map((r) => r.k));
  const seen = new Set<string>();
  let added = 0;
  for (const tg of targets.slice(0, maxTargets)) {
    for (let page = 0; page < 3; page++) {
      const d = await call<{ Details?: { Url: string; AnchorText: string }[]; TotalPages?: number }>(p, "GetUrlLinks", { link: tg.Url, page });
      for (const x of d.Details || []) {
        if (!x.Url || host(x.Url) === host(`https://${p.domain}`)) continue;
        const k = `${tg.Url} ${x.Url}`;
        if (seen.has(k)) continue;
        seen.add(k);
        if (!before.has(k)) added++;
        run(`INSERT INTO inbound_links(project_id,target,source,anchor,first_seen,last_seen,lost_at) VALUES (?,?,?,?,?,?,NULL)
             ON CONFLICT(project_id,target,source) DO UPDATE SET anchor=excluded.anchor, last_seen=excluded.last_seen, lost_at=NULL`,
          p.id, tg.Url, x.Url, String(x.AnchorText || "").slice(0, 200), t, t);
      }
      if (page + 1 >= (d.TotalPages || 1)) break;
    }
  }
  let lost = 0;
  for (const k of before) if (!seen.has(k)) { const [target, source] = [k.slice(0, k.indexOf(" ")), k.slice(k.indexOf(" ") + 1)]; run("UPDATE inbound_links SET lost_at=? WHERE project_id=? AND target=? AND source=?", t, p.id, target, source); lost++; }
  const res = { links: seen.size, added, lost, domains: new Set([...seen].map((k) => host(k.slice(k.indexOf(" ") + 1)))).size };
  setSetting(`backlinks_sync:${p.id}`, { at: t, ...res });
  return res;
}

export function lastSync(pid: string): { at: number; links: number; added: number; lost: number; domains: number } | null {
  return getSetting(`backlinks_sync:${pid}`, null);
}

export function summary(pid: string) {
  const live = q<Backlink>("SELECT target, source, anchor, first_seen, last_seen, lost_at FROM inbound_links WHERE project_id=? AND lost_at IS NULL", pid);
  const byDomain = new Map<string, { domain: string; links: number; targets: Set<string> }>();
  for (const l of live) {
    const d = host(l.source);
    const e = byDomain.get(d) || { domain: d, links: 0, targets: new Set<string>() };
    e.links++; e.targets.add(l.target); byDomain.set(d, e);
  }
  const weekAgo = now() - 7 * 86400;
  return {
    total: live.length,
    domains: [...byDomain.values()].map((x) => ({ domain: x.domain, links: x.links, targets: x.targets.size })).sort((a, b) => b.links - a.links).slice(0, 50),
    fresh: live.filter((l) => l.first_seen >= weekAgo).sort((a, b) => b.first_seen - a.first_seen).slice(0, 50),
    lost: q<Backlink>("SELECT target, source, anchor, first_seen, last_seen, lost_at FROM inbound_links WHERE project_id=? AND lost_at IS NOT NULL ORDER BY lost_at DESC LIMIT 50", pid),
    topTargets: Object.entries(live.reduce<Record<string, number>>((m, l) => ((m[l.target] = (m[l.target] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([url, n]) => ({ url, n })),
  };
}
