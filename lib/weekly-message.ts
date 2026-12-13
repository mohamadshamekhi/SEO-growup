// Weekly growth report as one Telegram message for the site team (lib/extras.ts runReport).
// Follows the group rules: plain Persian, no questions, no file paths, no sales amounts, ≤ 8 lines.
import { one, q } from "./db";
import type { ProjectRow } from "./projects";
import { plan } from "./roadmap";

export type Snap = { clicks?: number; impressions?: number; critical?: number; fixed_week?: number; done_fixes?: number; tasks_open?: number; uptime?: number | null; mobile_speed?: number | null };
export type Move = { key: string; from: number; to: number };

const fa = (n: number) => Math.round(n).toLocaleString("fa-IR");
function delta(cur: number, prev: number | undefined): string {
  if (prev === undefined || prev === null) return "";
  if (!prev) return cur ? " (هفته قبل ۰)" : "";
  const p = Math.round(((cur - prev) / prev) * 100);
  return p === 0 ? " (بدون تغییر)" : ` (${p > 0 ? "+" : "−"}${fa(Math.abs(p))}٪ نسبت به هفته قبل)`;
}

export function moves(pid: string): { up: Move[]; down: Move[] } {
  const snap = one<{ s: string | null }>("SELECT MAX(snap) s FROM gsc_snap WHERE project_id=? AND dim='query'", pid)?.s;
  if (!snap) return { up: [], down: [] };
  const rows = q<{ key: string; position: number; prev_position: number | null; impressions: number }>(
    "SELECT key, position, prev_position, impressions FROM gsc_snap WHERE project_id=? AND snap=? AND dim='query' AND prev_position IS NOT NULL AND impressions>=20", pid, snap,
  ).map((r) => ({ key: r.key, from: r.prev_position!, to: r.position }));
  const up = rows.filter((r) => r.from - r.to >= 2).sort((a, b) => (b.from - b.to) - (a.from - a.to)).slice(0, 3);
  const down = rows.filter((r) => r.to - r.from >= 3).sort((a, b) => (b.to - b.from) - (a.to - a.from)).slice(0, 2);
  return { up, down };
}

export function message(name: string, cur: Snap, prev: Snap, mv: { up: Move[]; down: Move[] }, extra: { outreach: number; roadmap?: { done: number; total: number; day: number } }): string {
  const lines = [`گزارش هفتگی رشد ${name}`];
  lines.push(`کلیک از گوگل: ${fa(cur.clicks || 0)}${delta(cur.clicks || 0, prev.clicks)}، نمایش: ${fa(cur.impressions || 0)}${delta(cur.impressions || 0, prev.impressions)}`);
  if (mv.up.length) lines.push(`بالا رفتند: ${mv.up.map((m) => `«${m.key}» ${fa(m.from)}←${fa(m.to)}`).join("، ")}`);
  if (mv.down.length) lines.push(`افت کردند (بررسی شود): ${mv.down.map((m) => `«${m.key}» ${fa(m.from)}←${fa(m.to)}`).join("، ")}`);
  lines.push(`این هفته: ${fa(cur.fixed_week || 0)} مشکل فنی رفع شد، ${fa(cur.done_fixes || 0)} اصلاح روی سایت ثبت شد${extra.outreach ? `، ${fa(extra.outreach)} لینک تازه از سایت‌های دیگر` : ""}.`);
  const warn = [cur.critical ? `${fa(cur.critical)} مشکل بحرانی باز` : "", cur.uptime != null && cur.uptime < 99 ? `آپتایم ${cur.uptime.toLocaleString("fa-IR", { maximumFractionDigits: 1 })}٪` : "", cur.mobile_speed != null && cur.mobile_speed < 50 ? `سرعت موبایل ${fa(cur.mobile_speed)} از ۱۰۰` : ""].filter(Boolean);
  if (warn.length) lines.push(`نیاز به رسیدگی: ${warn.join("، ")}`);
  if (extra.roadmap && extra.roadmap.done < extra.roadmap.total) lines.push(`برنامه ۳۰ روزه: روز ${fa(extra.roadmap.day)}، ${fa(extra.roadmap.done)} از ${fa(extra.roadmap.total)} قدم انجام شده`);
  lines.push(`کارهای باز تیم: ${fa(cur.tasks_open || 0)}`);
  return lines.slice(0, 8).join("\n");
}

export function weeklyMessage(p: ProjectRow, cur: Snap, prev: Snap, now: number): string {
  const outreach = one<{ n: number }>("SELECT COUNT(*) n FROM outreach WHERE project_id=? AND status='live' AND checked>?", p.id, now - 7 * 86400)?.n || 0;
  const rm = plan(p, now);
  return message(p.name, cur, prev, moves(p.id), { outreach, roadmap: { done: rm.done, total: rm.total, day: rm.day } });
}
