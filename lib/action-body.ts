// «به‌روزرسانی خودکار سایت» / «اول پیش‌نمایش متن» on an in-progress SEO action: the draft's new sections, FAQ and internal links
// are merged into the live article body. Two explicit steps, never automatic:
//   prepare → AI merges, guards check it, stored as a pending kw_refresh fix (preview shown)
//   apply   → the human confirms, the fix goes through adapters.applyFixes (history + rollback);
//             the adapter refuses if the article changed since prepare (base_hash).
import crypto from "node:crypto";
import { one, q, run, now } from "./db";
import { askAI, AIGatewayError } from "./ai";
import * as adapters from "./adapters";
import { upsertFix } from "./fix-upsert";
import { get, applyTitleMeta, type Action } from "./growth-actions";
import { add as addContent, articleBrief } from "./content";
import { autoFixIssue, canAutoFix } from "./issue-autofix";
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

function prompt(a: Action, body: string, what = "مقاله"): string {
  const d = a.draft;
  const add = { h1: d.h1, add_sections: d.add_sections ?? d.sections, update: d.update, faq: d.faq, internal_links: d.internal_links };
  return [
    `تو ویرایشگر سئوی یک فروشگاه موبایل هستی. متن HTML فعلی ${what} و تغییرات پیشنهادی را می‌گیری و متن کامل جدید ${what} را برمی‌گردانی.`,
    "قوانین سخت:",
    `- همه متن فعلی ${what} بماند (می‌توانی جمله‌ها را کمی روان‌تر کنی ولی چیزی حذف نکن). ${what} نباید کوتاه‌تر شود.`,
    "- هر {{IMGn}} دقیقاً یک بار و نزدیک همان جای قبلی بماند. همه لینک‌های <a> فعلی با همان href بمانند.",
    `- بخش‌های پیشنهادی را با <h2>/<h3> و <p>/<ul><li> در جای منطقی اضافه کن؛ پرسش‌های متداول را آخر ${what} زیر <h2>پرسش‌های متداول</h2> با <h3> برای هر سؤال و <p> برای جواب بگذار.`,
    "- لینک‌های داخلی پیشنهادی را فقط با همان url داده‌شده و به‌صورت <a href=\"url\">anchor</a> داخل متن مرتبط بگذار. هیچ لینک دیگری نساز.",
    `- <h1> در متن نگذار (عنوان ${what} جداست). قیمت، موجودی، گارانتی یا آمار تازه نساز. script/style/iframe ممنوع.`,
    `- فقط HTML نهایی متن ${what} را برگردان؛ بدون توضیح و بدون \`\`\`.`,
    `کلمه هدف: ${a.target || a.title}`,
    `تغییرات پیشنهادی (JSON): ${JSON.stringify(add)}`,
    `متن فعلی ${what}:\n${body}`,
  ].join("\n");
}

type ArticleApi = { articleBody(url: string): Promise<{ id: string; title: string; body: string }>; product?(url: string): Promise<Record<string, unknown>> };

const isProduct = (url: string) => /\/product\//.test(url);

export async function prepareBody(project: ProjectRow, actionId: number, opts: { skipFaq?: boolean } = {}): Promise<{ fix_id: number; html: string; words: [number, number] }> {
  const a = get(actionId);
  if (!a || (a as unknown as { project_id: string }).project_id !== project.id) throw new Error("کار پیدا نشد");
  if (opts.skipFaq) a.draft = { ...a.draft, faq: [] };
  if (!canApplyBody(a)) throw new Error("این کار تغییری برای متن مقاله ندارد یا صفحه‌اش مقاله نیست.");
  const cfg = adapters.config(project.id);
  const product = isProduct(a.url);
  const fixType = product ? "cro_description" : "kw_refresh";
  if (!cfg || !(adapters.WRITABLE[cfg.type] || []).includes(fixType)) throw new Error("نوشتن این متن روی این سایت پشتیبانی نمی‌شود.");
  const api = adapters.client(project.id) as unknown as ArticleApi;
  const art = product
    ? { body: String(((typeof api.product === "function" ? await api.product(a.url) : {}) as Record<string, unknown>).description || "") }
    : typeof api.articleBody === "function" ? await api.articleBody(a.url) : { body: "" };
  if (!art.body) throw new Error(product ? "توضیحات فعلی محصول از سایت خوانده نشد." : "متن فعلی مقاله از سایت خوانده نشد.");
  const imgs = art.body.match(IMG) || [];
  let n = 0;
  const masked = art.body.replace(IMG, () => `{{IMG${++n}}}`);
  let out: string;
  try {
    out = (await askAI(prompt(a, masked, product ? "توضیحات محصول" : "مقاله"))).trim().replace(/^```(?:html)?\s*/i, "").replace(/\s*```$/, "");
  } catch (e) {
    throw new Error(e instanceof AIGatewayError ? `سرویس هوش مصنوعی در دسترس نیست: ${e.message}` : "متن جدید ساخته نشد؛ دوباره امتحان کنید.");
  }
  checkBody(art.body, out);
  const html = out.replace(/\{\{IMG(\d+)\}\}/g, (_m, i) => imgs[Number(i) - 1]);
  const fixId = upsertFix(project.id, a.url, fixType, art.body, html, `اقدام رشد #${actionId}: بخش‌ها، پرسش‌های متداول و لینک‌های داخلی`, "pending", sha(art.body));
  return { fix_id: fixId, html, words: [words(art.body), words(html)] };
}

export async function applyBody(project: ProjectRow, user: string, actionId: number, fixId: number): Promise<Action> {
  const a = get(actionId);
  if (!a || (a as unknown as { project_id: string }).project_id !== project.id) throw new Error("کار پیدا نشد");
  const f = one<{ project_id: string; url: string; type: string; status: string }>("SELECT project_id,url,type,status FROM fixes WHERE id=?", fixId);
  if (!f || f.project_id !== project.id || !["kw_refresh", "cro_description"].includes(f.type) || f.url !== a.url) throw new Error("پیش‌نمایش پیدا نشد؛ دوباره «به‌روزرسانی خودکار سایت» را بزنید.");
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
  // Product FAQ goes into the product's own FAQ field: the storefront renders it as FAQPage schema (rich result).
  let faqDone = false;
  if (isProduct(a.url) && Array.isArray(d.faq) && d.faq.length && !d.faq_applied_at) {
    const items = (d.faq as { q?: string; a?: string; question?: string; answer?: string }[])
      .map((x) => ({ question: String(x.q || x.question || "").trim(), answer: String(x.a || x.answer || "").trim() }))
      .filter((x) => x.question.length >= 8 && x.question.length <= 160 && x.answer.length >= 15 && x.answer.length <= 400 && !/تومان|ریال/.test(x.answer));
    if (items.length) {
      try {
        const fid = upsertFix(project.id, a.url, "kw_faq", "", JSON.stringify(items), `اقدام رشد #${actionId}: پرسش‌های متداول محصول (اسکیما FAQPage)`, "approved");
        await adapters.applyFixes(project, [fid], user);
        const st = one<{ status: string; apply_error: string }>("SELECT status, apply_error FROM fixes WHERE id=?", fid)!;
        if (st.status !== "done") throw new Error(st.apply_error || "ثبت نشد");
        run("UPDATE growth_actions SET draft=json_set(draft,'$.faq_applied_at',?), updated=? WHERE id=?", now(), now(), actionId);
        done.push(`${items.length} پرسش متداول محصول (با اسکیمای گوگل)`);
        faqDone = true;
      } catch { /* product already has its own FAQ: they go into the description below instead */ }
    }
  }
  if (canApplyBody(faqDone ? { ...a, draft: { ...d, faq: [] } } : a) && !d.body_applied_at) {
    try {
      const pre = await prepareBody(project, actionId, { skipFaq: faqDone });
      await applyBody(project, user, actionId, pre.fix_id);
      done.push(isProduct(a.url) ? "توضیحات محصول" : "متن مقاله");
    } catch (e) { failed.push(`${isProduct(a.url) ? "توضیحات محصول" : "متن مقاله"}: ${(e as Error).message}`); }
  }
  if (a.kind === "landing" && !a.url && typeof d.content_id !== "number") {
    const topic = String(d.h1 || a.target || a.title).slice(0, 200);
    const notes = `این صفحه پاسخ کامل جستجوی «${a.target || topic}» است. ساختار پیشنهادی (از همین استفاده کن): ${JSON.stringify({ title: d.title, meta: d.meta, slug: d.slug, intro: d.intro, sections: d.sections, faq: d.faq, internal_links: d.internal_links, products: d.products }).slice(0, 3500)}`;
    const cid = Number(addContent(project.id, "article", topic, articleBrief(project, topic, a.target, notes)));
    run("UPDATE growth_actions SET draft=json_set(draft,'$.content_id',?), updated=? WHERE id=?", cid, now(), actionId);
    done.push("صفحه جدید در صف نوشتن (به‌صورت مقاله پیش‌نویس روی سایت می‌رود)");
  }
  if (a.kind === "merge" && Array.isArray(d.redirects) && d.redirects.length && !d.redirects_applied_at) {
    const api = adapters.client(project.id) as unknown as { createRedirect?: (from: string, to: string) => Promise<void> };
    if (typeof api.createRedirect !== "function") failed.push("ریدایرکت: روی این سایت پشتیبانی نمی‌شود");
    else {
      let ok = 0;
      for (const r of d.redirects as { from?: string; to?: string }[]) {
        if (!r.from || !r.to) continue;
        try { await api.createRedirect(r.from, r.to); ok++; } catch (e) { failed.push(`ریدایرکت ${decodeURIComponent(r.from).slice(0, 60)}: ${(e as Error).message}`); break; }
      }
      if (ok) { done.push(`${ok} ریدایرکت ۳۰۱`); run("UPDATE growth_actions SET draft=json_set(draft,'$.redirects_applied_at',?), updated=? WHERE id=?", now(), now(), actionId); }
    }
  }
  if (a.kind === "fix_issues") {
    const open = q<{ id: number; code: string; url: string }>("SELECT id, code, url FROM issues WHERE project_id=? AND status='open' ORDER BY severity='critical' DESC, id LIMIT 300", project.id)
      .filter((i) => canAutoFix(i.code, i.url || "")).slice(0, 25);
    let ok = 0, bad = 0;
    for (const i of open) {
      try { const r = await autoFixIssue(project, user, i.id); if (r.ok) ok++; else bad++; } catch { bad++; }
    }
    if (open.length) run("UPDATE growth_actions SET draft=json_set(draft,'$.issues_fixed_at',?), updated=? WHERE id=?", now(), now(), actionId);
    if (ok) done.push(`${ok} مشکل فنی`);
    if (bad) failed.push(`${bad} مشکل فنی خودکار رفع نشد (جزئیات در تب «سلامت فنی»)`);
  }
  if (!done.length && !failed.length) throw new Error("کار خودکاری برای این مورد نمانده؛ بقیه کار با نیروی متخصص است.");
  return { action: get(actionId)!, done, failed };
}
