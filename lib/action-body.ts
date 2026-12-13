// «به‌روزرسانی خودکار سایت» / «اول پیش‌نمایش متن» on an in-progress SEO action: the draft's new sections, FAQ and internal links
// are merged into the live article body. Two explicit steps, never automatic:
//   prepare → AI merges, guards check it, stored as a pending kw_refresh fix (preview shown)
//   apply   → the human confirms, the fix goes through adapters.applyFixes (history + rollback);
//             the adapter refuses if the article changed since prepare (base_hash).
import crypto from "node:crypto";
import { one, run, now } from "./db";
import { askAI, AIGatewayError } from "./ai";
import * as adapters from "./adapters";
import { upsertFix } from "./fix-upsert";
import { get, applyTitleMeta, type Action } from "./growth-actions";
import { canApplyBody } from "./action-work";

export { canApplyBody };
import type { ProjectRow } from "./projects";

const IMG = /<img\b[^>]*>/gi;
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const words = (h: string) => text(h).split(" ").filter(Boolean).length;

/** Rejects a merged body that loses content, images or links, or adds code or prices. */
export function checkBody(old: string, merged: string): void {
  const imgs = old.match(IMG) || [];
  for (let i = 1; i <= imgs.length; i++) {
    if (merged.split(`{{IMG${i}}}`).length - 1 !== 1) throw new Error("یکی از عکس‌های مقاله در متن جدید جا افتاده؛ دوباره «به‌روزرسانی خودکار سایت» را بزنید.");
  }
  if (/<script|<iframe|<style|\bon\w+\s*=|javascript:/i.test(merged)) throw new Error("متن جدید کد اجرایی دارد؛ ثبت نمی‌شود.");
  for (const m of old.matchAll(/<a\b[^>]*href="([^"]+)"/g)) {
    if (!merged.includes(`"${m[1]}"`)) throw new Error(`یک لینک موجود مقاله در متن جدید حذف شده (${decodeURIComponent(m[1]).slice(0, 60)})؛ ثبت نمی‌شود.`);
  }
  if (words(merged) < words(old)) throw new Error("متن جدید از مقاله فعلی کوتاه‌تر شده؛ ثبت نمی‌شود.");
  if (/تومان|ریال/.test(text(merged)) && !/تومان|ریال/.test(text(old))) throw new Error("متن جدید قیمت اضافه کرده؛ ثبت نمی‌شود.");
}

function prompt(a: Action, body: string): string {
  const d = a.draft;
  const add = { h1: d.h1, add_sections: d.add_sections ?? d.sections, update: d.update, faq: d.faq, internal_links: d.internal_links };
  return [
    "تو ویرایشگر سئوی یک فروشگاه موبایل هستی. متن HTML فعلی مقاله و تغییرات پیشنهادی را می‌گیری و متن کامل جدید مقاله را برمی‌گردانی.",
    "قوانین سخت:",
    "- همه متن فعلی مقاله بماند (می‌توانی جمله‌ها را کمی روان‌تر کنی ولی چیزی حذف نکن). مقاله نباید کوتاه‌تر شود.",
    "- هر {{IMGn}} دقیقاً یک بار و نزدیک همان جای قبلی بماند. همه لینک‌های <a> فعلی با همان href بمانند.",
    "- بخش‌های پیشنهادی را با <h2>/<h3> و <p>/<ul><li> در جای منطقی اضافه کن؛ پرسش‌های متداول را آخر مقاله زیر <h2>پرسش‌های متداول</h2> با <h3> برای هر سؤال و <p> برای جواب بگذار.",
    "- لینک‌های داخلی پیشنهادی را فقط با همان url داده‌شده و به‌صورت <a href=\"url\">anchor</a> داخل متن مرتبط بگذار. هیچ لینک دیگری نساز.",
    "- <h1> در متن نگذار (عنوان مقاله جداست). قیمت، موجودی، گارانتی یا آمار تازه نساز. script/style/iframe ممنوع.",
    "- فقط HTML نهایی متن مقاله را برگردان؛ بدون توضیح و بدون ```.",
    `کلمه هدف: ${a.target || a.title}`,
    `تغییرات پیشنهادی (JSON): ${JSON.stringify(add)}`,
    `متن فعلی مقاله:\n${body}`,
  ].join("\n");
}

type ArticleApi = { articleBody(url: string): Promise<{ id: string; title: string; body: string }> };

export async function prepareBody(project: ProjectRow, actionId: number): Promise<{ fix_id: number; html: string; words: [number, number] }> {
  const a = get(actionId);
  if (!a || (a as unknown as { project_id: string }).project_id !== project.id) throw new Error("کار پیدا نشد");
  if (!canApplyBody(a)) throw new Error("این کار تغییری برای متن مقاله ندارد یا صفحه‌اش مقاله نیست.");
  const cfg = adapters.config(project.id);
  if (!cfg || !(adapters.WRITABLE[cfg.type] || []).includes("kw_refresh")) throw new Error("نوشتن متن مقاله روی این سایت پشتیبانی نمی‌شود.");
  const api = adapters.client(project.id) as unknown as ArticleApi;
  if (typeof api.articleBody !== "function") throw new Error("نوشتن متن مقاله روی این سایت پشتیبانی نمی‌شود.");
  const art = await api.articleBody(a.url);
  if (!art.body) throw new Error("متن فعلی مقاله از سایت خوانده نشد.");
  const imgs = art.body.match(IMG) || [];
  let n = 0;
  const masked = art.body.replace(IMG, () => `{{IMG${++n}}}`);
  let out: string;
  try {
    out = (await askAI(prompt(a, masked))).trim().replace(/^```(?:html)?\s*/i, "").replace(/\s*```$/, "");
  } catch (e) {
    throw new Error(e instanceof AIGatewayError ? `سرویس هوش مصنوعی در دسترس نیست: ${e.message}` : "متن جدید ساخته نشد؛ دوباره امتحان کنید.");
  }
  checkBody(art.body, out);
  const html = out.replace(/\{\{IMG(\d+)\}\}/g, (_m, i) => imgs[Number(i) - 1]);
  const fixId = upsertFix(project.id, a.url, "kw_refresh", art.body, html, `اقدام رشد #${actionId}: بخش‌ها، پرسش‌های متداول و لینک‌های داخلی`, "pending", sha(art.body));
  return { fix_id: fixId, html, words: [words(art.body), words(html)] };
}

export async function applyBody(project: ProjectRow, user: string, actionId: number, fixId: number): Promise<Action> {
  const a = get(actionId);
  if (!a || (a as unknown as { project_id: string }).project_id !== project.id) throw new Error("کار پیدا نشد");
  const f = one<{ project_id: string; url: string; type: string; status: string }>("SELECT project_id,url,type,status FROM fixes WHERE id=?", fixId);
  if (!f || f.project_id !== project.id || f.type !== "kw_refresh" || f.url !== a.url) throw new Error("پیش‌نمایش پیدا نشد؛ دوباره «به‌روزرسانی خودکار سایت» را بزنید.");
  run("UPDATE fixes SET status='approved', apply_error='', updated=? WHERE id=?", now(), fixId);
  await adapters.applyFixes(project, [fixId], user);
  const st = one<{ status: string; apply_error: string }>("SELECT status, apply_error FROM fixes WHERE id=?", fixId)!;
  if (st.status !== "done") throw new Error(st.apply_error || "ثبت روی سایت ناموفق بود");
  run("UPDATE growth_actions SET draft=json_set(draft,'$.body_applied_at',?), updated=? WHERE id=?", now(), now(), actionId);
  return get(actionId)!;
}

/** «به‌روزرسانی خودکار سایت»: one click runs every pending system step on the live site —
 * title/meta, then the article body — without a preview. Each step keeps its own guards and
 * history/rollback; a failed step is reported and the others still run. */
export async function autoUpdate(project: ProjectRow, user: string, actionId: number): Promise<{ action: Action; done: string[]; failed: string[] }> {
  const a = get(actionId);
  if (!a || (a as unknown as { project_id: string }).project_id !== project.id) throw new Error("کار پیدا نشد");
  if (a.status !== "doing") throw new Error("این کار دیگر در حال انجام نیست.");
  const done: string[] = [], failed: string[] = [];
  const d = a.draft;
  if (a.url && typeof d.title === "string" && typeof d.meta === "string" && !d.applied_at) {
    try { await applyTitleMeta(project, user, actionId); done.push("عنوان و توضیح"); } catch (e) { failed.push(`عنوان و توضیح: ${(e as Error).message}`); }
  }
  if (canApplyBody(a) && !d.body_applied_at) {
    try {
      const pre = await prepareBody(project, actionId);
      await applyBody(project, user, actionId, pre.fix_id);
      done.push("متن مقاله");
    } catch (e) { failed.push(`متن مقاله: ${(e as Error).message}`); }
  }
  if (!done.length && !failed.length) throw new Error("کار خودکاری برای این مورد نمانده؛ بقیه کار با نیروی متخصص است.");
  return { action: get(actionId)!, done, failed };
}
