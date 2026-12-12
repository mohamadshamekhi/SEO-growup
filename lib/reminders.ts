// Nightly check (schedule key "reminders", 22:00 Tehran by default): what the team was asked
// to do on the site that still isn't done, sent to the project's Telegram group with the site
// mention. Instagram work is excluded on purpose. Read-only toward the site: it only syncs the
// article list to see what got published, never changes anything there.
import { getSetting, now as dbNow, q, setSetting } from "./db";
import type { ProjectRow } from "./projects";
import { jalaliToday, syncArticles } from "./planner";
import { getPublish, tgConfig, tgSend } from "./publisher";
import { buildMessages, isInstagram, jalaliStr, type Pending } from "./reminder-messages";

type ContentLite = { id: number; status: string; topic: string; output: string; updated: number };

export function collect(pid: string, now = dbNow()): Pending {
  const today = jalaliStr(jalaliToday(now));
  const published = new Map(q<{ slug: string; title: string; published: number }>(
    "SELECT slug, title, published FROM site_articles WHERE project_id=?", pid,
  ).map((r) => [r.slug, r]));
  const out: Pending = { unpublished: [], review: [], tasks: [] };

  for (const c of q<ContentLite>("SELECT id, status, topic, output, updated FROM content WHERE project_id=? AND kind='article' AND status IN ('review','approved','drafted')", pid)) {
    const o = JSON.parse(c.output || "{}") as Record<string, unknown>;
    const title = String(o.title || c.topic || "");
    const slug = String(o.slug || "");
    if (c.status === "drafted") {
      const site = published.get(slug);
      if (!site || site.published) continue; // published (done) or removed from the site
      out.unpublished.push({ title, slug, days: (now - Number(o.tg_sent || c.updated || now)) / 86400 });
    } else if (!o.draft_blocked) {
      out.review.push({ title, slug, days: (now - Number(c.updated || now)) / 86400 });
    }
  }

  for (const t of q<{ title: string; ref: string; due: string; assignee: string | null }>(
    `SELECT t.title, t.ref, t.due, u.name assignee FROM tasks t LEFT JOIN users u ON u.id=t.assignee_id
     WHERE t.project_id=? AND t.status!='done' ORDER BY t.due='', t.due, t.id`, pid,
  )) {
    if (isInstagram(t.title, t.ref)) continue;
    out.tasks.push({ title: t.title, assignee: t.assignee || "", due: t.due || "", overdue: !!t.due && t.due < today });
  }
  return out;
}

export async function runReminders(p: ProjectRow): Promise<{ unpublished: number; review: number; tasks: number; sent: number; skipped?: string }> {
  if (!tgConfig(p.id) || !getPublish(p.id).telegram) return { unpublished: 0, review: 0, tasks: 0, sent: 0, skipped: "تلگرام این پروژه تنظیم یا فعال نشده" };
  try { await syncArticles(p); } catch { /* site unreachable: fall back to the last synced article list */ }
  const now = dbNow();
  const pending = collect(p.id, now);
  const counts = { unpublished: pending.unpublished.length, review: pending.review.length, tasks: pending.tasks.length };
  const today = jalaliStr(jalaliToday(now));
  // One reminder per Tehran day even if the job is run by hand again.
  if (getSetting<string>(`reminders_sent:${p.id}`, "") === today) return { ...counts, sent: 0, skipped: "یادآوری امروز قبلاً ارسال شده" };
  let sent = 0;
  for (const m of buildMessages(pending, today)) {
    await tgSend(p.id, m);
    sent++;
  }
  if (sent) setSetting(`reminders_sent:${p.id}`, today);
  return { ...counts, sent };
}
