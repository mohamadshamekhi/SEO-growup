// Pure text building for the nightly reminder (lib/reminders.ts does the I/O). Kept free of
// db/network imports so it can be unit-tested directly.

export type PendingArticle = { title: string; slug: string; days: number };
export type PendingTask = { title: string; assignee: string; due: string; overdue: boolean };
export type Pending = { unpublished: PendingArticle[]; review: PendingArticle[]; tasks: PendingTask[] };

const PER_MESSAGE = 4; // header + 4 + "و N مورد دیگر" + footer = 7 lines; tgSend adds the mention line -> the group's 8-line limit
const IG = /اینستا|instagram|ریلز|\breel|استوری|\bstory|کپشن|هشتگ|\big[_ ]/i;

export function isInstagram(...texts: string[]): boolean {
  return texts.some((t) => IG.test(t || ""));
}

/** Jalali date as YYYY/MM/DD — the same format tasks store their due date in. */
export function jalaliStr([y, m, d]: [number, number, number]): string {
  return `${y}/${String(m).padStart(2, "0")}/${String(d).padStart(2, "0")}`;
}

function ago(days: number): string {
  return days < 1 ? "امروز" : `${Math.floor(days)} روز`;
}

function list<T>(items: T[], line: (x: T) => string): string[] {
  const out = items.slice(0, PER_MESSAGE).map((x) => "- " + line(x));
  if (items.length > PER_MESSAGE) out.push(`و ${items.length - PER_MESSAGE} مورد دیگر`);
  return out;
}

/** One message per category that has something pending; empty when everything is done. */
export function buildMessages(p: Pending, today: string): string[] {
  const msgs: string[] = [];
  if (p.unpublished.length) {
    msgs.push([
      `یادآوری پایان روز ${today}: این مقاله‌ها روی سایت پیش‌نویس مانده‌اند و هنوز منتشر نشده‌اند.`,
      ...list(p.unpublished, (a) => `${a.title} (slug: ${a.slug}) - ${ago(a.days)} از ارسال`),
      "کار: متن و کاور را بازبینی و مقاله را در سایت منتشر کن.",
    ].join("\n"));
  }
  if (p.review.length) {
    msgs.push([
      `یادآوری پایان روز ${today}: این مقاله‌ها نوشته شده‌اند ولی هنوز بازبینی نشده‌اند.`,
      ...list(p.review, (a) => `${a.title} - ${ago(a.days)} در انتظار`),
      "کار: در پنل بازبینی و تأیید یا رد شوند.",
    ].join("\n"));
  }
  if (p.tasks.length) {
    msgs.push([
      `یادآوری پایان روز ${today}: این کارهای سایت هنوز انجام نشده‌اند.`,
      ...list(p.tasks, (t) => `${t.title}${t.assignee ? ` - مسئول: ${t.assignee}` : ""}${t.due ? ` - مهلت: ${t.due}${t.overdue ? " (گذشته)" : ""}` : ""}`),
      "کار: انجام بده و در پنل وضعیت را «انجام شد» بزن.",
    ].join("\n"));
  }
  return msgs;
}
