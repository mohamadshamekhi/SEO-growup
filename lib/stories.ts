// I/O side of lib/story-picks.ts: reads the catalog + funnel, sends today's picks to the
// Instagram team on Telegram, remembers what was shown so products rotate.
import { catalogRows, realImage } from "./catalog";
import { getSetting, now as dbNow, setSetting } from "./db";
import { marginWeight, rows as funnelRows } from "./funnel";
import { jalaliToday } from "./planner";
import type { ProjectRow } from "./projects";
import { tgConfig, tgSend } from "./publisher";
import { jalaliStr } from "./reminder-messages";
import { messages, pick, ROTATE_DAYS, type StoryInput, type StoryPick } from "./story-picks";

export function inputs(pid: string): StoryInput[] {
  const images = new Map(catalogRows(pid, "product").map((c) => [c.url, realImage(c.images || [])]));
  return funnelRows(pid).map((r) => ({
    url: r.url, name: r.name, image: images.get(r.url) || "", available: r.available,
    units: r.units, views: r.views, carts: r.carts, impressions: r.impressions, clicks: r.clicks, stage: r.stage, score: r.score, weight: marginWeight(r.margin),
  }));
}

export function todayPicks(project: ProjectRow, n = 3, now = dbNow()): StoryPick[] {
  return pick(inputs(project.id), getSetting<Record<string, number>>(`story_shown:${project.id}`, {}), n, now);
}

export async function runStories(project: ProjectRow, n = 3): Promise<{ picks: { name: string; role: string; url: string }[]; sent: number; skipped?: string }> {
  const pid = project.id;
  const now = dbNow();
  const today = jalaliStr(jalaliToday(now));
  if (!tgConfig(pid)) return { picks: [], sent: 0, skipped: "تلگرام این پروژه تنظیم نشده" };
  if (getSetting<string>(`stories_sent:${pid}`, "") === today) return { picks: [], sent: 0, skipped: "پیشنهاد استوری امروز قبلاً ارسال شده" };
  const picks = todayPicks(project, n, now);
  if (!picks.length) return { picks: [], sent: 0, skipped: "محصول موجود با عکس برای پیشنهاد نبود (کاتالوگ را اجرا کنید)" };
  let sent = 0;
  for (const m of messages(picks, today)) {
    await tgSend(pid, m, "instagram");
    sent++;
  }
  const shown = getSetting<Record<string, number>>(`story_shown:${pid}`, {});
  for (const p of picks) shown[p.url] = now;
  for (const [u, t] of Object.entries(shown)) if (now - t > ROTATE_DAYS * 2 * 86400) delete shown[u];
  setSetting(`story_shown:${pid}`, shown);
  setSetting(`stories_sent:${pid}`, today);
  return { picks: picks.map((p) => ({ name: p.name, role: p.role, url: p.url })), sent };
}
