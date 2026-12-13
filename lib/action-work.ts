// «امروز چه کنم» → in-progress card: who does each part of the action. The system does only what
// it really can (write title/meta on the site, write articles, build campaigns); everything else
// is listed as a specialist's job, so nobody waits for the system to do something it never will.
import { q } from "./db";
import { faNum } from "./intl/fa";
import { approval } from "./campaign-telegram";
import { canAutoFix } from "./issue-autofix";
import type { Action, Kind } from "./growth-actions";

export type WorkState = "running" | "click" | "todo" | "done";
export type WorkStep = { who: "system" | "human"; text: string; state: WorkState; key?: "title_meta" | "body" | "landing" | "issues" | "redirects" };
export type Work = { owner: "system" | "click" | "human" | "done"; steps: WorkStep[]; problem: string };

type ProblemInput = Pick<Action, "kind" | "target" | "url" | "baseline">;

/** One plain sentence a non-SEO person understands: what is wrong, from the real numbers only. */
export function problemOf(a: ProblemInput): string {
  const t = a.target ? `«${a.target}»` : "";
  const pos = a.baseline?.position;
  const seen = a.baseline?.impressions || 0;
  const where = pos != null ? `در گوگل نتیجه شماره ${faNum(Math.round(pos))} است` : "در گوگل جای خوبی ندارد";
  const views = seen ? ` و در این مدت فقط ${faNum(seen)} بار به کسی نشان داده شده` : "";
  switch (a.kind) {
    case "optimize":
      return `وقتی کسی ${t || "این موضوع"} را جستجو می‌کند، این صفحه ${where}${views}؛ یعنی تقریباً کسی آن را نمی‌بیند. متن صفحه باید کامل‌تر و دقیق‌تر درباره ${t || "همین موضوع"} شود تا گوگل آن را بالاتر (۳ نتیجه اول) نشان دهد.`;
    case "refresh":
      return `این صفحه در گوگل پایین آمده (الان ${pos != null ? `نتیجه شماره ${faNum(Math.round(pos))}` : "جای خوبی ندارد"}) و بازدیدش کم شده؛ مطالبش قدیمی یا ناقص است و باید به‌روز شود.`;
    case "landing":
      return `مردم ${t || "این موضوع"} را در گوگل جستجو می‌کنند ولی سایت صفحه‌ای برایش ندارد؛ باید یک صفحه مخصوص آن ساخته شود.`;
    case "merge":
      return `چند صفحه از سایت برای ${t || "یک جستجو"} با هم رقابت می‌کنند و گوگل نمی‌داند کدام را نشان دهد؛ باید یکی شوند تا یک صفحه قوی بماند.`;
    case "article":
      return `مردم ${t || "این سؤال"} را جستجو می‌کنند و سایت مقاله‌ای برایش ندارد؛ مقاله نوشته می‌شود و باید بازبینی و منتشر شود.`;
    case "social":
      return `مردم به ${t || "این محصول"} علاقه نشان می‌دهند؛ یک پست/ریل درباره‌اش در اینستاگرام لازم است.`;
    case "campaign":
      return "یک مناسبت نزدیک است و کمپین آن آماده شده؛ باید بررسی، تأیید و اجرا شود.";
    case "fix_issues":
      return "چند مشکل فنی در سایت هست که نمی‌گذارد گوگل صفحه‌ها را درست ببیند؛ باید برنامه‌نویس رفعشان کند.";
    case "review_content":
      return "محتوایی نوشته شده و منتظر بازبینی و انتشار است.";
    case "plan_week":
      return "این هفته برای اینستاگرام پستی برنامه‌ریزی نشده؛ محتوای هفته باید آماده و منتشر شود.";
  }
  return "";
}

/** SEO action on an article whose draft has body changes the system can merge in («به‌روزرسانی خودکار سایت»). */
export function canApplyBody(a: Pick<Action, "kind" | "url" | "draft">): boolean {
  const d = a.draft;
  const has = [d.add_sections, d.sections, d.update, d.faq, d.internal_links].some((v) => Array.isArray(v) && v.length);
  return ["optimize", "refresh"].includes(a.kind) && /\/(blog|product)\//.test(a.url || "") && has;
}

const len = (v: unknown) => (Array.isArray(v) ? v.length : 0);

function contentStatuses(ids: number[]): string[] {
  if (!ids.length) return [];
  return q<{ status: string }>(`SELECT status FROM content WHERE id IN (${ids.map(() => "?").join(",")})`, ...ids).map((r) => r.status);
}

function draftSteps(kind: Kind, url: string, d: Record<string, unknown>): WorkStep[] {
  const S: WorkStep[] = [];
  const h = (text: string) => S.push({ who: "human", text, state: "todo" });
  if (typeof d.title === "string" && typeof d.meta === "string") {
    if (url) S.push({ who: "system", key: "title_meta", text: "ثبت عنوان سئو و توضیح متا روی سایت (با دکمه «به‌روزرسانی خودکار سایت»)", state: d.applied_at ? "done" : "click" });
    else if (kind === "landing") S.push({ who: "system", key: "landing", text: "ساخت صفحه به‌صورت مقاله پیش‌نویس (منتشرنشده) روی سایت (با دکمه «به‌روزرسانی خودکار سایت»)", state: "click" });
    else h("ساخت صفحه جدید در سایت با عنوان، توضیح و آدرس پیش‌نویس");
  }
  const sec = len(d.add_sections) + len(d.sections) + len(d.update);
  if (canApplyBody({ kind, url, draft: d })) {
    const parts = [sec ? `${faNum(sec)} بخش` : "", len(d.faq) ? `${faNum(len(d.faq))} پرسش متداول` : "", len(d.internal_links) ? `${faNum(len(d.internal_links))} لینک داخلی` : ""].filter(Boolean).join("، ");
    S.push({ who: "system", key: "body", text: `اضافه کردن ${parts} به ${/\/product\//.test(url) ? "توضیحات محصول" : "متن مقاله"} (با دکمه «به‌روزرسانی خودکار سایت»)`, state: d.body_applied_at ? "done" : "click" });
    if (len(d.checklist)) h(`بررسی نهایی صفحه طبق چک‌لیست (${faNum(len(d.checklist))} مورد)`);
    return S;
  }
  if (kind === "landing" && !url) return S;
  if (d.h1) h("تغییر تیتر اصلی (H1) صفحه");
  if (sec) h(`اضافه یا بازنویسی ${faNum(sec)} بخش از متن صفحه طبق «ساختار تیترها»`);
  if (len(d.faq)) h(`اضافه کردن ${faNum(len(d.faq))} پرسش متداول به صفحه`);
  if (len(d.internal_links)) h(`گذاشتن ${faNum(len(d.internal_links))} لینک داخلی`);
  if (len(d.redirects)) S.push({ who: "system", key: "redirects", text: `ساخت ${faNum(len(d.redirects))} ریدایرکت ۳۰۱ (با دکمه «به‌روزرسانی خودکار سایت»؛ نیاز به API ریدایرکت در سایت)`, state: d.redirects_applied_at ? "done" : "click" });
  if (len(d.steps)) h(`انجام ${faNum(len(d.steps))} قدم یکی‌سازی صفحه‌ها`);
  if (len(d.checklist)) h(`بررسی چک‌لیست (${faNum(len(d.checklist))} مورد)`);
  if (kind === "social") {
    S.push({ who: "system", text: "ارسال کار به گروه تلگرام تیم (با دکمه «ارسال به تلگرام تیم»)", state: "click" });
    h("ساخت و انتشار پست/ریل در اینستاگرام");
  }
  return S;
}

export function workOf(a: Pick<Action, "kind" | "url" | "draft" | "status"> & Partial<Pick<Action, "target" | "baseline">> & { project_id?: string }): Work {
  const d = a.draft;
  let steps: WorkStep[];
  if ((a.kind === "article" || a.kind === "landing") && typeof d.content_id === "number") {
    const st = contentStatuses([d.content_id])[0] || "";
    steps = [
      { who: "system", text: "نوشتن مقاله", state: ["queued", "writing"].includes(st) ? "running" : "done" },
      { who: "human", text: "بازبینی و تأیید مقاله در تب «محتوا»", state: ["queued", "writing", "review"].includes(st) ? "todo" : "done" },
      { who: "system", text: "ارسال پیش‌نویس (منتشرنشده) به سایت", state: st === "approved" ? "running" : ["drafted", "published"].includes(st) ? "done" : "todo" },
      { who: "human", text: "افزودن عکس و انتشار مقاله در سایت", state: st === "published" ? "done" : "todo" },
    ];
  } else if (a.kind === "plan_week") {
    const sts = contentStatuses(Array.isArray(d.content_ids) ? (d.content_ids as number[]) : []);
    const writing = sts.filter((s) => s === "queued" || s === "writing").length;
    const review = sts.filter((s) => s === "review").length;
    steps = [
      { who: "system", text: `نوشتن ${faNum(sts.length)} محتوای هفته${writing ? ` (${faNum(writing)} مانده)` : ""}`, state: writing ? "running" : "done" },
      { who: "human", text: `بازبینی و تأیید محتواها در تب «محتوا»${review ? ` (${faNum(review)} منتظر)` : ""}`, state: writing || review ? "todo" : "done" },
      { who: "human", text: "ساخت و انتشار پست‌ها در اینستاگرام", state: "todo" },
    ];
  } else if (a.kind === "campaign" && typeof d.campaign_id === "number") {
    const ok = !!approval(d.campaign_id);
    steps = [
      { who: "system", text: "ساخت کمپین و برنامه کامل", state: "done" },
      { who: "human", text: "بررسی و «تأیید و ارسال به تلگرام» در تب «کمپین‌ها»", state: ok ? "done" : "todo" },
      { who: "human", text: "اجرای کمپین طبق برنامه توسط تیم", state: "todo" },
    ];
  } else if (a.kind === "fix_issues") {
    const open = a.project_id ? q<{ code: string; url: string }>("SELECT code, url FROM issues WHERE project_id=? AND status='open'", a.project_id) : [];
    const auto = open.filter((i) => canAutoFix(i.code, i.url || "")).length;
    steps = [];
    if (auto) steps.push({ who: "system", key: "issues", text: `رفع خودکار ${faNum(auto)} مشکل فنی (با دکمه «به‌روزرسانی خودکار سایت»)`, state: "click" });
    else if (d.issues_fixed_at) steps.push({ who: "system", key: "issues", text: "رفع خودکار مشکل‌های فنی قابل‌رفع", state: "done" });
    if (open.length - auto > 0) steps.push({ who: "human", text: `رفع ${faNum(open.length - auto)} مشکل فنی دیگر توسط برنامه‌نویس سایت (تب «سلامت فنی»)`, state: "todo" });
    if (!steps.length) steps.push({ who: "system", text: "مشکل فنی بازی نمانده", state: "done" });
  } else if (a.kind === "review_content") {
    steps = [{ who: "human", text: "بازبینی و تأیید محتوا در تب «محتوا»", state: "todo" }];
  } else {
    steps = draftSteps(a.kind, a.url, d);
  }
  if (d.human_done_at) steps = steps.map((s) => (s.who === "human" ? { ...s, state: "done" } : s));
  if (a.status !== "doing") steps = steps.map((s) => ({ ...s, state: "done" }));
  const open = steps.filter((s) => s.state !== "done");
  const owner: Work["owner"] = open.some((s) => s.state === "running") ? "system"
    : open.some((s) => s.state === "click") ? "click"
    : open.length ? "human" : "done";
  return { owner, steps, problem: problemOf({ kind: a.kind, url: a.url, target: a.target || "", baseline: a.baseline ?? null }) };
}
