// «امروز چه کنم» → in-progress card: who does each part of the action. The system does only what
// it really can (write title/meta on the site, write articles, build campaigns); everything else
// is listed as a specialist's job, so nobody waits for the system to do something it never will.
import { q } from "./db";
import { faNum } from "./intl/fa";
import { approval } from "./campaign-telegram";
import type { Action, Kind } from "./growth-actions";

export type WorkState = "running" | "click" | "todo" | "done";
export type WorkStep = { who: "system" | "human"; text: string; state: WorkState };
export type Work = { owner: "system" | "click" | "human" | "done"; steps: WorkStep[] };

const len = (v: unknown) => (Array.isArray(v) ? v.length : 0);

function contentStatuses(ids: number[]): string[] {
  if (!ids.length) return [];
  return q<{ status: string }>(`SELECT status FROM content WHERE id IN (${ids.map(() => "?").join(",")})`, ...ids).map((r) => r.status);
}

function draftSteps(kind: Kind, url: string, d: Record<string, unknown>): WorkStep[] {
  const S: WorkStep[] = [];
  const h = (text: string) => S.push({ who: "human", text, state: "todo" });
  if (typeof d.title === "string" && typeof d.meta === "string") {
    if (url) S.push({ who: "system", text: "ثبت عنوان سئو و توضیح متا روی سایت (با دکمه «ثبت عنوان و توضیح روی سایت»)", state: d.applied_at ? "done" : "click" });
    else h("ساخت صفحه جدید در سایت با عنوان، توضیح و آدرس پیش‌نویس");
  }
  if (d.h1) h("تغییر تیتر اصلی (H1) صفحه");
  const sec = len(d.add_sections) + len(d.sections) + len(d.update);
  if (sec) h(`اضافه یا بازنویسی ${faNum(sec)} بخش از متن صفحه طبق «ساختار تیترها»`);
  if (len(d.faq)) h(`اضافه کردن ${faNum(len(d.faq))} پرسش متداول به صفحه`);
  if (len(d.internal_links)) h(`گذاشتن ${faNum(len(d.internal_links))} لینک داخلی`);
  if (len(d.redirects)) h(`ساخت ${faNum(len(d.redirects))} ریدایرکت ۳۰۱`);
  if (len(d.steps)) h(`انجام ${faNum(len(d.steps))} قدم یکی‌سازی صفحه‌ها`);
  if (len(d.checklist)) h(`بررسی چک‌لیست (${faNum(len(d.checklist))} مورد)`);
  if (kind === "social") {
    S.push({ who: "system", text: "ارسال کار به گروه تلگرام تیم (با دکمه «ارسال به تلگرام تیم»)", state: "click" });
    h("ساخت و انتشار پست/ریل در اینستاگرام");
  }
  return S;
}

export function workOf(a: Pick<Action, "kind" | "url" | "draft" | "status">): Work {
  const d = a.draft;
  let steps: WorkStep[];
  if (a.kind === "article" && typeof d.content_id === "number") {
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
    steps = [{ who: "human", text: "رفع مشکلات فنی توسط برنامه‌نویس سایت (تب «سلامت فنی»)", state: "todo" }];
  } else if (a.kind === "review_content") {
    steps = [{ who: "human", text: "بازبینی و تأیید محتوا در تب «محتوا»", state: "todo" }];
  } else {
    steps = draftSteps(a.kind, a.url, d);
  }
  if (a.status !== "doing") steps = steps.map((s) => ({ ...s, state: "done" }));
  const open = steps.filter((s) => s.state !== "done");
  const owner: Work["owner"] = open.some((s) => s.state === "running") ? "system"
    : open.some((s) => s.state === "click") ? "click"
    : open.length ? "human" : "done";
  return { owner, steps };
}
