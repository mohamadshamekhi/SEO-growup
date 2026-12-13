// 30-day launch plan for a site: four weekly phases (foundation, technical + quick wins, content,
// off-site + trust). Every step's "done" is read from the panel's own data, so the plan updates
// itself as work lands; nothing here is ticked by hand.
import { getSetting, now as dbNow, one, setSetting } from "./db";
import { checklist } from "./onboard";
import { feedToken } from "./funnel";
import { checks as offsiteChecks, states as channelStates } from "./offsite/channels";
import { readiness } from "./offsite/ai-search";
import type { ProjectRow } from "./projects";

export type Step = { key: string; day: number; title: string; why: string; done: boolean; href: string; progress?: string };
export type Phase = { id: string; title: string; days: [number, number]; steps: Step[] };

export function startedAt(pid: string): number {
  let t = getSetting<number>(`roadmap_start:${pid}`, 0);
  if (!t) { t = dbNow(); setSetting(`roadmap_start:${pid}`, t); }
  return t;
}

const n = (sql: string, ...a: unknown[]) => Number(Object.values(one<Record<string, number>>(sql, ...a) || { c: 0 })[0] || 0);

export function plan(p: ProjectRow, now = dbNow()): { day: number; phases: Phase[]; done: number; total: number; today: Step[] } {
  const pid = p.id;
  const href = (t: string) => `/p/${pid}/${t}`;
  const setup = checklist(p).steps;
  const s = (k: string) => setup.find((x) => x.key === k)?.done ?? false;
  const ch = channelStates(pid);
  const chDone = (id: string) => ["done", "skip"].includes(ch[id]?.status || "");
  const oc = offsiteChecks(pid);
  const ai = readiness(pid);
  const critical = n("SELECT COUNT(*) c FROM issues WHERE project_id=? AND status='open' AND severity='critical'", pid);
  const fixedIssues = n("SELECT COUNT(*) c FROM issues WHERE project_id=? AND status!='open'", pid);
  const actions = (kinds: string[], statuses = ["published", "measured"]) =>
    n(`SELECT COUNT(*) c FROM growth_actions WHERE project_id=? AND kind IN (${kinds.map(() => "?").join(",")}) AND status IN (${statuses.map(() => "?").join(",")})`, pid, ...kinds, ...statuses);
  const optimized = actions(["optimize", "refresh", "merge"]);
  const articles = n("SELECT COUNT(*) c FROM content WHERE project_id=? AND kind='article' AND status IN ('review','approved','drafted','published','done')", pid) + actions(["article"]);
  const landings = actions(["landing"]);
  const outreachLive = n("SELECT COUNT(*) c FROM outreach WHERE project_id=? AND status='live'", pid);
  const aiChecks = n("SELECT COUNT(*) c FROM ai_checks WHERE project_id=?", pid);
  const prog = (have: number, want: number) => `${Math.min(have, want)} از ${want}`;

  const phases: Phase[] = [
    { id: "base", title: "هفته ۱: پایه", days: [1, 7], steps: [
      { key: "audit", day: 1, title: "ممیزی فنی و خواندن محصولات", why: "بدون این دو، پنل نمی‌داند سایت چه دارد و چه کم دارد.", done: s("audit") && s("catalog"), href: href("issues") },
      { key: "gsc", day: 1, title: "اتصال Search Console", why: "منبع اصلی کلمه‌ها، جایگاه و ایندکس.", done: s("gsc"), href: href("connections") },
      { key: "ga", day: 2, title: "اتصال Google Analytics", why: "برای دیدن بازدید، سبد و فروش هر صفحه.", done: s("ga"), href: href("connections") },
      { key: "adapter", day: 2, title: "اتصال برای ثبت تغییر روی سایت", why: "تا اصلاح عنوان و متن و پیش‌نویس مقاله مستقیم روی سایت برود.", done: s("adapter"), href: href("settings") },
      { key: "competitors", day: 3, title: "پیدا کردن رقبا", why: "برای پیدا کردن کلمه‌هایی که رقبا دارند و شما ندارید.", done: s("competitors"), href: href("kwgap") },
      { key: "search_engines", day: 3, title: "گوگل و بینگ وصل باشند", why: "ایندکس سریع صفحه‌های تازه.", done: !!oc.gsc?.ok && !!oc.bing?.ok, href: href("offsite") },
      { key: "trust", day: 4, title: "اینماد، شماره تماس و داده ساخت‌یافته فروشگاه", why: "اعتماد خریدار و شرط لیست شدن در موتورهای قیمت.", done: !!oc.enamad?.ok && !!oc.contact?.ok && !!oc.org_schema?.ok, href: href("offsite") },
      { key: "ai_ready", day: 5, title: "آمادگی برای جستجوی هوش مصنوعی (robots و llms.txt)", why: "تا ChatGPT و Gemini بتوانند سایت را بخوانند و پیشنهاد بدهند.", done: !!ai?.robots.ok && !!ai?.llms.ok, href: `${href("offsite")}?tab=ai` },
      { key: "feed", day: 6, title: "ساخت لینک فید محصولات", why: "برای Google Merchant و موتورهای مقایسه قیمت.", done: !!feedToken(pid), href: href("funnel") },
      { key: "auto", day: 7, title: "کارهای خودکار روشن", why: "پنل هر روز خودش بررسی و پیشنهاد کند.", done: s("auto"), href: href("schedule") },
    ] },
    { id: "tech", title: "هفته ۲: فنی و بردهای سریع", days: [8, 14], steps: [
      { key: "critical", day: 8, title: "رفع مشکلات بحرانی فنی", why: "صفحه‌ای که خطا دارد رتبه نمی‌گیرد.", done: critical === 0 && s("audit"), href: href("issues"), progress: critical ? `${critical} مانده` : undefined },
      { key: "fixes", day: 10, title: "اصلاح ۱۰ مشکل فنی یا متنی", why: "عنوان، توضیح و لینک‌های شکسته سریع‌ترین بهبود را می‌دهند.", done: fixedIssues >= 10, href: href("fixes"), progress: prog(fixedIssues, 10) },
      { key: "optimize", day: 12, title: "بهینه‌سازی ۵ صفحه نزدیک صفحه اول گوگل", why: "صفحه‌های جایگاه ۵ تا ۱۵ با کمترین کار بیشترین کلیک اضافه را می‌آورند.", done: optimized >= 5, href: href("today"), progress: prog(optimized, 5) },
      { key: "torob", day: 14, title: "ثبت در ترب", why: "بزرگ‌ترین منبع خریدار آماده برای فروشگاه موبایل.", done: chDone("torob"), href: href("offsite") },
    ] },
    { id: "content", title: "هفته ۳: محتوا", days: [15, 21], steps: [
      { key: "articles", day: 15, title: "۴ مقاله راهنمای خرید", why: "جواب سؤال‌هایی که مردم واقعاً جستجو می‌کنند.", done: articles >= 4, href: href("content"), progress: prog(articles, 4) },
      { key: "landing", day: 18, title: "۲ صفحه فرود برای کلمه‌های پرجستجو", why: "مثلاً «لوازم جانبی آیفون 16» با لینک به همه محصولات مرتبط.", done: landings >= 2, href: href("kwgap"), progress: prog(landings, 2) },
      { key: "emalls", day: 20, title: "ثبت در ایمالز و Google Merchant", why: "مسیر دوم خریدار مقایسه‌گر.", done: chDone("emalls"), href: href("offsite") },
    ] },
    { id: "offsite", title: "هفته ۴: بیرون سایت و اعتماد", days: [22, 30], steps: [
      { key: "maps", day: 22, title: "ثبت در نشان و بلد (اگر فروشگاه حضوری دارید)", why: "جستجوی محلی و اعتماد.", done: chDone("neshan") && chDone("balad"), href: href("offsite") },
      { key: "outreach", day: 24, title: "۳ مقاله در سایت‌های دیگر با لینک تأییدشده", why: "لینک از سایت‌های دیگر اعتبار دامنه را بالا می‌برد.", done: outreachLive >= 3, href: `${href("offsite")}?tab=outreach`, progress: prog(outreachLive, 3) },
      { key: "ai_checks", day: 26, title: "۱۰ سؤال خرید از دستیارهای هوش مصنوعی", why: "ببینید ChatGPT و Gemini چه کسی را پیشنهاد می‌دهند.", done: aiChecks >= 10, href: `${href("offsite")}?tab=ai`, progress: prog(aiChecks, 10) },
      { key: "video", day: 28, title: "کانال آپارات با ۳ ویدیو", why: "جستجوی ویدیویی و دیده شدن در گوگل.", done: chDone("aparat"), href: href("offsite") },
      { key: "review", day: 30, title: "مرور گزارش هفتگی و برنامه ماه بعد", why: "ببینید کدام کار جواب داد و همان را بیشتر کنید.", done: n("SELECT COUNT(*) c FROM runs WHERE project_id=? AND kind='report' AND status='ok'", pid) > 0, href: href("reports") },
    ] },
  ];
  const day = Math.min(30, Math.floor((now - startedAt(pid)) / 86400) + 1);
  const all = phases.flatMap((x) => x.steps);
  // Today: everything overdue first, then what's due today; at most 3 so the list stays doable.
  const today = all.filter((x) => !x.done && x.day <= day).slice(0, 3);
  if (today.length < 3) today.push(...all.filter((x) => !x.done && x.day > day).slice(0, 3 - today.length));
  return { day, phases, done: all.filter((x) => x.done).length, total: all.length, today };
}

/** Morning Telegram for the site team: today's plan steps. Plain text, no questions, no panel links, ≤ 8 lines. */
export function todayMessage(p: ProjectRow, now = dbNow()): string | null {
  const r = plan(p, now);
  if (!r.today.length || r.done >= r.total) return null;
  const lines = [`برنامه رشد ${p.name}، روز ${r.day.toLocaleString("fa-IR")} از ۳۰ (${r.done.toLocaleString("fa-IR")} از ${r.total.toLocaleString("fa-IR")} قدم انجام شده)`, "کار امروز:"];
  r.today.forEach((s, i) => lines.push(`${(i + 1).toLocaleString("fa-IR")}) ${s.title}${s.progress ? ` (${s.progress.replace(/\d+/g, (d) => Number(d).toLocaleString("fa-IR"))})` : ""}${s.day < r.day ? " - عقب افتاده" : ""}: ${s.why}`));
  return lines.slice(0, 8).join("\n");
}

export async function runRoadmap(p: ProjectRow, send: (text: string) => Promise<unknown>, today: string, now = dbNow()): Promise<{ sent: boolean; skipped?: string }> {
  if (getSetting<string>(`roadmap_sent:${p.id}`, "") === today) return { sent: false, skipped: "پیام امروز قبلاً ارسال شده" };
  const msg = todayMessage(p, now);
  if (!msg) return { sent: false, skipped: "همه قدم‌های برنامه انجام شده" };
  await send(msg);
  setSetting(`roadmap_sent:${p.id}`, today);
  return { sent: true };
}
