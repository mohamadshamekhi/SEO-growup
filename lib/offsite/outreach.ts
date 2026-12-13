// Off-site publishing: a unique article/answer for another platform (never a copy of the site's
// own text), written by the AI gateway, assigned to a team member as a task, then the page they
// publish is fetched to confirm it really links back (and whether the link is followed).
import { askAI, parseJsonLoose } from "../ai";
import { catalogRows } from "../catalog";
import { fetchUrl } from "../crawl";
import { now as dbNow, one, q, run } from "../db";
import type { ProjectRow } from "../projects";
import { backlinkCheck } from "./analyze";

export const PLATFORMS: Record<string, { name: string; kind: "article" | "answer"; words: string; url: string }> = {
  virgool: { name: "ویرگول", kind: "article", words: "۶۰۰ تا ۹۰۰", url: "https://virgool.io" },
  medium: { name: "Medium (فارسی)", kind: "article", words: "۶۰۰ تا ۹۰۰", url: "https://medium.com" },
  linkedin: { name: "مقاله لینکدین", kind: "article", words: "۴۰۰ تا ۶۰۰", url: "https://www.linkedin.com" },
  forum: { name: "پاسخ در انجمن/پرسش‌وپاسخ", kind: "answer", words: "۱۵۰ تا ۳۰۰", url: "" },
};

export type Status = "draft" | "assigned" | "published" | "live" | "no_link";
export const STATUS_FA: Record<Status, string> = { draft: "پیش‌نویس", assigned: "سپرده شده", published: "منتشر شده (بررسی نشده)", live: "لینک تأیید شد", no_link: "لینک پیدا نشد" };

export type Outreach = {
  id: number; platform: string; topic: string; target_url: string; title: string; body: string;
  assignee_id: number | null; assignee: string | null; task_id: number | null; status: Status;
  published_url: string; link_ok: number | null; nofollow: number | null; checked: number | null; error: string; created: number; updated: number;
};

export function list(pid: string): Outreach[] {
  return q<Outreach>("SELECT o.*, u.name assignee FROM outreach o LEFT JOIN users u ON u.id=o.assignee_id WHERE o.project_id=? ORDER BY o.id DESC LIMIT 200", pid);
}

function get(pid: string, id: number): Outreach {
  const r = one<Outreach>("SELECT o.*, u.name assignee FROM outreach o LEFT JOIN users u ON u.id=o.assignee_id WHERE o.project_id=? AND o.id=?", pid, id);
  if (!r) throw new Error("مورد پیدا نشد");
  return r;
}

/** Site pages worth a link from outside: articles first (guides earn links), then in-stock products. */
export function targets(pid: string): { url: string; label: string }[] {
  const arts = catalogRows(pid, "article").map((a) => ({ url: a.url, label: `مقاله: ${a.title || a.url}` }));
  const prods = catalogRows(pid, "product").filter((p) => p.available !== 0).map((p) => ({ url: p.url, label: `محصول: ${p.name || p.title || p.url}` }));
  return [...arts.slice(0, 40), ...prods.slice(0, 40)];
}

export function prompt(p: ProjectRow, platform: string, topic: string, target: string, pageTitle: string): string {
  const pl = PLATFORMS[platform];
  return [
    `برای انتشار در «${pl.name}» یک ${pl.kind === "article" ? "مقاله" : "پاسخ کوتاه و کاربردی"} فارسی به طول ${pl.words} کلمه بنویس.`,
    `موضوع: ${topic}`,
    `فروشگاه: ${p.name} (${p.domain}). صفحه‌ای که باید یک بار و طبیعی داخل متن به آن لینک بدهی: ${target}${pageTitle ? ` (${pageTitle})` : ""}.`,
    "قوانین: متن کاملاً تازه و مفید برای خواننده باشد، نه تبلیغ؛ از متن سایت کپی نکن؛ هیچ قیمت، گارانتی، آمار یا ادعای ساختگی ننویس؛ لینک را فقط یک بار با متن لینک توصیفی (نه «اینجا») بگذار؛ لحن صمیمی و حرفه‌ای.",
    "خروجی فقط JSON بدون توضیح: {\"title\": \"...\", \"body\": \"...\"} که body با Markdown باشد و لینک به شکل [متن](آدرس).",
  ].join("\n");
}

export async function draft(p: ProjectRow, platform: string, topic: string, target: string): Promise<Outreach> {
  if (!PLATFORMS[platform]) throw new Error("پلتفرم ناشناخته");
  topic = String(topic || "").trim().slice(0, 200);
  target = String(target || "").trim();
  if (topic.length < 4) throw new Error("موضوع را بنویسید");
  let host = "";
  try { host = new URL(target).hostname.replace(/^www\./, ""); } catch { /* checked below */ }
  if (host !== p.domain.replace(/^www\./, "")) throw new Error(`صفحه مقصد باید از ${p.domain} باشد`);
  const page = catalogRows(p.id).find((c) => c.url === target);
  const out = parseJsonLoose(await askAI(prompt(p, platform, topic, target, page?.title || "")));
  const title = String(out.title || "").trim().slice(0, 200), body = String(out.body || "").trim();
  if (!title || body.length < 100) throw new Error("خروجی هوش مصنوعی ناقص بود؛ دوباره امتحان کنید");
  if (!body.includes(host)) throw new Error("متن نوشته‌شده لینک صفحه مقصد را نداشت؛ دوباره امتحان کنید");
  const t = dbNow();
  const r = run("INSERT INTO outreach(project_id,platform,topic,target_url,title,body,status,created,updated) VALUES (?,?,?,?,?,?,'draft',?,?)", p.id, platform, topic, target, title, body, t, t);
  return get(p.id, Number(r.lastInsertRowid));
}

export function edit(pid: string, id: number, b: { title?: unknown; body?: unknown }): Outreach {
  const cur = get(pid, id);
  run("UPDATE outreach SET title=?, body=?, updated=? WHERE id=?", b.title !== undefined ? String(b.title).slice(0, 200) : cur.title, b.body !== undefined ? String(b.body) : cur.body, dbNow(), id);
  return get(pid, id);
}

/** Hand the piece to a team member: a task in «کارها» they can follow. */
export function assign(pid: string, id: number, assigneeId: number, by: string): Outreach {
  const cur = get(pid, id);
  if (!one("SELECT id FROM users WHERE id=? AND active=1", assigneeId)) throw new Error("کاربر پیدا نشد");
  const t = dbNow();
  const title = `انتشار در ${PLATFORMS[cur.platform]?.name || cur.platform}: ${cur.title}`.slice(0, 200);
  let task = cur.task_id;
  if (task && one("SELECT id FROM tasks WHERE id=?", task)) run("UPDATE tasks SET assignee_id=?, title=?, updated=? WHERE id=?", assigneeId, title, t, task);
  else task = Number(run("INSERT INTO tasks(project_id,title,ref,assignee_id,due,status,created_by,created,updated) VALUES (?,?,?,?,'','todo',?,?,?)", pid, title, `offsite:${id}`, assigneeId, by, t, t).lastInsertRowid);
  run("UPDATE outreach SET assignee_id=?, task_id=?, status=CASE WHEN status='draft' THEN 'assigned' ELSE status END, updated=? WHERE id=?", assigneeId, task, t, id);
  return get(pid, id);
}

/** Fetch the published page and look for a real link to the shop. */
export async function verify(p: ProjectRow, id: number): Promise<Outreach> {
  const cur = get(p.id, id);
  if (!cur.published_url) throw new Error("لینک صفحه منتشرشده ثبت نشده");
  const r = await fetchUrl(cur.published_url);
  const t = dbNow();
  if (r.status !== 200) {
    run("UPDATE outreach SET checked=?, error=?, updated=? WHERE id=?", t, `صفحه باز نشد (${r.status || r.error})`, t, id);
    return get(p.id, id);
  }
  const c = backlinkCheck(r.body, p.domain);
  run("UPDATE outreach SET status=?, link_ok=?, nofollow=?, checked=?, error='', updated=? WHERE id=?", c.found ? "live" : "no_link", c.found ? 1 : 0, c.nofollow ? 1 : 0, t, t, id);
  if (c.found && cur.task_id) run("UPDATE tasks SET status='done', updated=? WHERE id=? AND status!='done'", t, cur.task_id);
  return get(p.id, id);
}

export async function published(p: ProjectRow, id: number, url: string): Promise<Outreach> {
  url = String(url || "").trim();
  if (!/^https?:\/\//.test(url)) throw new Error("لینک باید با http شروع شود");
  get(p.id, id);
  run("UPDATE outreach SET published_url=?, status='published', link_ok=NULL, nofollow=NULL, updated=? WHERE id=?", url.slice(0, 500), dbNow(), id);
  return verify(p, id);
}

export function remove(pid: string, id: number) {
  const cur = get(pid, id);
  if (cur.task_id) run("DELETE FROM tasks WHERE id=? AND ref=?", cur.task_id, `offsite:${id}`);
  run("DELETE FROM outreach WHERE id=?", id);
}

/** Weekly recheck: links on other sites get removed or turned nofollow without notice. */
export async function recheckAll(p: ProjectRow): Promise<{ checked: number; live: number }> {
  let checked = 0, live = 0;
  for (const r of q<{ id: number }>("SELECT id FROM outreach WHERE project_id=? AND published_url!='' ORDER BY checked LIMIT 50", p.id)) {
    const o = await verify(p, r.id);
    checked++;
    if (o.status === "live") live++;
  }
  return { checked, live };
}
