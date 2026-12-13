// Professional hand-off for the human part of an action: assign with a due date and priority,
// a written brief (the problem in plain words, a step checklist, acceptance criteria), then
// todo → doing → review → done. Every hand-off point is announced in the team's Telegram group
// with the right person mentioned and a direct link to the task page.
import { one, q, run, now } from "./db";
import { role, type User } from "./auth";
import { get as getAction, type Action, type Kind } from "./growth-actions";
import { tgConfig, tgSendHtml } from "./publisher";
import { mentionHtml } from "./action-assign";
import { faNum } from "./intl/fa";
import type { ProjectRow } from "./projects";

import { PRIORITY_FA, type Priority, type TaskStatus, type TaskBrief } from "./task-flow-labels";
export { PRIORITY_FA, TASK_STATUS_FA, type Priority, type TaskStatus, type TaskBrief } from "./task-flow-labels";
export type TaskRow = {
  id: number; project_id: string; title: string; ref: string; assignee_id: number | null; due: string; status: TaskStatus;
  priority: Priority; brief: string; action_id: number | null; assigned_by: string; review_note: string; done_at: number | null;
  created_by: string; created: number; updated: number;
};

const DATE_RE = /^\d{4}\/\d{2}\/\d{2}$/;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const ACCEPT: Partial<Record<Kind, string[]>> = {
  optimize: ["تغییرات روی صفحه زنده سایت دیده می‌شود", "از متن آماده همین کار استفاده شده، نه متن دلخواه", "قیمت، موجودی یا ادعای تأییدنشده اضافه نشده"],
  refresh: ["بخش‌های قدیمی به‌روز شده و روی صفحه زنده دیده می‌شود", "قیمت، موجودی یا ادعای تأییدنشده اضافه نشده"],
  merge: ["باز کردن هر آدرس قدیمی با ریدایرکت ۳۰۱ به صفحه اصلی می‌رود", "لینک‌های داخلی به آدرس‌های قدیمی اصلاح شده"],
  landing: ["صفحه با همان عنوان و آدرس پیش‌نویس منتشر شده", "عکس و محصولات مرتبط روی صفحه هست"],
  article: ["عکس شاخص و عکس‌های داخل متن اضافه شده", "مقاله منتشر شده و در سایت باز می‌شود"],
  social: ["پست با همان کپشن آماده منتشر شده", "لینک پست در کامنت همین کار گذاشته شده"],
  plan_week: ["همه پست‌های هفته طبق برنامه منتشر شده"],
  campaign: ["کارهای روند اجرای کمپین طبق تاریخ انجام شده", "نتیجه هر مرحله در کامنت همین کار گزارش شده"],
  fix_issues: ["مشکل‌ها رفع شده و در ممیزی بعدی دیده نمی‌شوند"],
  review_content: ["محتوا بازبینی و تأیید یا رد شده"],
};

export function briefFor(a: Action): TaskBrief {
  const steps = a.work.steps.filter((s) => s.who === "human" && s.state !== "done").map((s) => ({ text: s.text, done: false }));
  return {
    problem: a.work.problem,
    steps: steps.length ? steps : [{ text: "انجام کار طبق متن آماده و گزارش نتیجه در کامنت", done: false }],
    acceptance: ACCEPT[a.kind] || ["کار طبق متن آماده انجام شده و نتیجه در کامنت گزارش شده"],
  };
}

export function getTask(id: number): (TaskRow & { briefObj: TaskBrief }) | null {
  const t = one<TaskRow>("SELECT * FROM tasks WHERE id=?", id);
  if (!t) return null;
  let b: TaskBrief;
  try { b = { problem: "", steps: [], acceptance: [], ...JSON.parse(t.brief || "{}") }; } catch { b = { problem: "", steps: [], acceptance: [] }; }
  return { ...t, status: (t.status || "todo") as TaskStatus, priority: (t.priority || "normal") as Priority, briefObj: b };
}

const taskLink = (base: string, pid: string, id: number) => `${base.replace(/\/+$/, "")}/p/${encodeURIComponent(pid)}/tasks/${id}`;

function userByName(name: string): User | undefined {
  return one<User>("SELECT * FROM users WHERE name=? AND active=1", name);
}

async function announce(p: ProjectRow, lines: string[]) {
  if (!tgConfig(p.id)) throw new Error("تلگرام این پروژه تنظیم نشده (تب اتصال‌ها)");
  await tgSendHtml(p.id, lines.filter(Boolean).join("\n"));
}

export type AssignOpts = { due?: string; priority?: Priority };

/** Assigns the action's human work to a member: one task, written brief, Telegram notice. Nothing is saved if Telegram refuses. */
export async function assignTask(p: ProjectRow, actionId: number, userId: number, by: string, opts: AssignOpts, baseUrl: string) {
  const a = getAction(actionId);
  if (!a || (a as unknown as { project_id: string }).project_id !== p.id) throw new Error("کار پیدا نشد");
  const u = one<User>("SELECT * FROM users WHERE id=? AND active=1", userId);
  if (!u || !role(u, p.id)) throw new Error("این کاربر عضو پروژه نیست");
  const due = String(opts.due || "").trim();
  if (due && !DATE_RE.test(due)) throw new Error("مهلت را مثل ۱۴۰۵/۰۹/۲۵ وارد کنید");
  const priority: Priority = opts.priority && opts.priority in PRIORITY_FA ? opts.priority : "normal";
  const brief = briefFor(a);
  const t = now();
  let taskId = a.task_id && one<{ id: number }>("SELECT id FROM tasks WHERE id=?", a.task_id) ? Number(a.task_id) : 0;
  const ref = `/p/${p.id}/today?a=${actionId}`;
  const fa = (x: string) => x.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
  const prev = taskId ? one<TaskRow>("SELECT * FROM tasks WHERE id=?", taskId) : undefined;
  if (taskId) {
    run("UPDATE tasks SET assignee_id=?, due=?, priority=?, brief=?, action_id=?, assigned_by=?, status='todo', review_note='', done_at=NULL, ref=?, updated=? WHERE id=?",
      u.id, due, priority, JSON.stringify(brief), actionId, by, ref, t, taskId);
  } else {
    taskId = Number(run("INSERT INTO tasks(project_id,title,ref,assignee_id,due,status,priority,brief,action_id,assigned_by,created_by,created,updated) VALUES (?,?,?,?,?,'todo',?,?,?,?,?,?,?)",
      p.id, a.title.slice(0, 300), ref, u.id, due, priority, JSON.stringify(brief), actionId, by, by, t, t).lastInsertRowid);
  }
  try {
    await announce(p, [
      `${mentionHtml(u.name, u.telegram_chat)} یک کار به شما اساین شد (${esc(p.name)})`,
      `کار: ${esc(a.title)}`,
      `مهلت: ${due ? fa(due) : "ندارد"} · اولویت: ${PRIORITY_FA[priority]}`,
      brief.problem ? `مشکل: ${esc(brief.problem)}` : "",
      `کار شما: ${esc(brief.steps.map((s, i) => `${faNum(i + 1)}) ${s.text}`).join(" "))}`,
      `از طرف: ${esc(by)}`,
      `شرح کامل، چک‌لیست و متن آماده: ${esc(taskLink(baseUrl, p.id, taskId))}`,
    ]);
  } catch (e) {
    // Telegram refused: undo, so nothing is half-assigned.
    if (prev) run("UPDATE tasks SET assignee_id=?, due=?, priority=?, brief=?, action_id=?, assigned_by=?, status=?, review_note=?, done_at=?, ref=?, updated=? WHERE id=?",
      prev.assignee_id, prev.due, prev.priority, prev.brief, prev.action_id, prev.assigned_by, prev.status, prev.review_note, prev.done_at, prev.ref, prev.updated, taskId);
    else run("DELETE FROM tasks WHERE id=?", taskId);
    throw e;
  }
  run("UPDATE growth_actions SET task_id=? WHERE id=?", taskId, actionId);
  const assignee = { id: u.id, name: u.name, by, at: t, due, priority, task_id: taskId };
  run("UPDATE growth_actions SET draft=json_set(draft,'$.assignee',json(?)), updated=? WHERE id=?", JSON.stringify(assignee), t, actionId);
  return assignee;
}

export type TaskOp = { op: "start" } | { op: "check"; i: number; done: boolean } | { op: "submit" } | { op: "approve" } | { op: "reject"; note: string };

/** One step of the task's life. `canReview`: the caller may approve/reject (editor/admin). */
export async function taskStep(p: ProjectRow, taskId: number, user: User, canReview: boolean, o: TaskOp, baseUrl: string) {
  const t = getTask(taskId);
  if (!t || t.project_id !== p.id) throw new Error("کار پیدا نشد");
  const mine = t.assignee_id === user.id;
  const b = t.briefObj;
  const link = taskLink(baseUrl, p.id, t.id);
  const ts = now();
  const assignee = t.assignee_id ? one<User>("SELECT * FROM users WHERE id=?", t.assignee_id) : undefined;
  if (o.op === "start" || o.op === "check" || o.op === "submit") {
    if (!mine && !canReview) throw new Error("فقط مسئول این کار می‌تواند وضعیتش را عوض کند");
    if (t.status === "done") throw new Error("این کار تأیید و بسته شده");
  }
  if (o.op === "start") {
    run("UPDATE tasks SET status='doing', updated=? WHERE id=?", ts, t.id);
  } else if (o.op === "check") {
    if (!b.steps[o.i]) throw new Error("مرحله پیدا نشد");
    b.steps[o.i].done = !!o.done;
    run("UPDATE tasks SET brief=?, status=CASE WHEN status='todo' THEN 'doing' ELSE status END, updated=? WHERE id=?", JSON.stringify(b), ts, t.id);
  } else if (o.op === "submit") {
    const left = b.steps.filter((s) => !s.done).length;
    if (left) throw new Error(`هنوز ${faNum(left)} مرحله از چک‌لیست تیک نخورده`);
    const reviewer = userByName(t.assigned_by);
    await announce(p, [
      `${reviewer ? mentionHtml(reviewer.name, reviewer.telegram_chat) : esc(t.assigned_by || "مدیر پروژه")} کار «${esc(t.title)}» را ${esc(user.name)} انجام داد و برای بررسی تحویل داد.`,
      `بررسی و تأیید یا برگرداندن: ${esc(link)}`,
    ]);
    run("UPDATE tasks SET status='review', updated=? WHERE id=?", ts, t.id);
  } else if (o.op === "approve" || o.op === "reject") {
    if (!canReview) throw new Error("فقط مدیر یا ویرایشگر پروژه می‌تواند بررسی کند");
    if (t.status !== "review") throw new Error("این کار هنوز برای بررسی تحویل نشده");
    if (o.op === "approve") {
      await announce(p, [
        `${assignee ? mentionHtml(assignee.name, assignee.telegram_chat) : ""} کار «${esc(t.title)}» توسط ${esc(user.name)} تأیید شد. ممنون.`,
        `لینک کار: ${esc(link)}`,
      ]);
      run("UPDATE tasks SET status='done', done_at=?, review_note='', updated=? WHERE id=?", ts, ts, t.id);
      if (t.action_id) run("UPDATE growth_actions SET draft=json_set(draft,'$.human_done_at',?), updated=? WHERE id=?", ts, ts, t.action_id);
    } else {
      const note = String(o.note || "").trim().slice(0, 1000);
      if (!note) throw new Error("بنویسید چه چیزی باید اصلاح شود");
      await announce(p, [
        `${assignee ? mentionHtml(assignee.name, assignee.telegram_chat) : ""} کار «${esc(t.title)}» برای اصلاح برگشت.`,
        `اصلاح لازم: ${esc(note)}`,
        `لینک کار: ${esc(link)}`,
      ]);
      run("UPDATE tasks SET status='doing', review_note=?, updated=? WHERE id=?", note, ts, t.id);
      run("INSERT INTO comments(task_id,user_name,body,ts) VALUES (?,?,?,?)", t.id, user.name, `برگشت برای اصلاح: ${note}`, ts);
    }
  }
  return getTask(t.id)!;
}

export function comments(taskId: number) {
  return q<{ id: number; user_name: string; body: string; ts: number }>("SELECT id, user_name, body, ts FROM comments WHERE task_id=? ORDER BY id", taskId);
}

/** A task that doesn't come from an action (local SEO item, lost backlink, ...): title + written brief. */
export function createTask(pid: string, by: string, title: string, brief: TaskBrief, ref = ""): number {
  const t = now();
  return Number(run("INSERT INTO tasks(project_id,title,ref,assignee_id,due,status,priority,brief,assigned_by,created_by,created,updated) VALUES (?,?,?,NULL,'','todo','normal',?,?,?,?,?)",
    pid, title.slice(0, 300), ref, JSON.stringify(brief), by, by, t, t).lastInsertRowid);
}

/** Assign (or re-assign) any task from its own page; same Telegram notice and rollback as assignTask. */
export async function assignExisting(p: ProjectRow, taskId: number, userId: number, by: string, opts: AssignOpts, baseUrl: string) {
  const t = getTask(taskId);
  if (!t || t.project_id !== p.id) throw new Error("کار پیدا نشد");
  if (t.action_id) {
    const r = await assignTask(p, t.action_id, userId, by, opts, baseUrl);
    return getTask(r.task_id)!;
  }
  const u = one<User>("SELECT * FROM users WHERE id=? AND active=1", userId);
  if (!u || !role(u, p.id)) throw new Error("این کاربر عضو پروژه نیست");
  const due = String(opts.due || "").trim();
  if (due && !DATE_RE.test(due)) throw new Error("مهلت را مثل ۱۴۰۵/۰۹/۲۵ وارد کنید");
  const priority: Priority = opts.priority && opts.priority in PRIORITY_FA ? opts.priority : "normal";
  const fa = (x: string) => x.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
  const b = t.briefObj;
  await announce(p, [
    `${mentionHtml(u.name, u.telegram_chat)} یک کار به شما اساین شد (${esc(p.name)})`,
    `کار: ${esc(t.title)}`,
    `مهلت: ${due ? fa(due) : "ندارد"} · اولویت: ${PRIORITY_FA[priority]}`,
    b.problem ? `مشکل: ${esc(b.problem)}` : "",
    b.steps.length ? `کار شما: ${esc(b.steps.map((s, i) => `${faNum(i + 1)}) ${s.text}`).join(" "))}` : "",
    `از طرف: ${esc(by)}`,
    `شرح کامل و چک‌لیست: ${esc(taskLink(baseUrl, p.id, t.id))}`,
  ]);
  run("UPDATE tasks SET assignee_id=?, due=?, priority=?, assigned_by=?, status='todo', review_note='', done_at=NULL, updated=? WHERE id=?", u.id, due, priority, by, now(), t.id);
  return getTask(t.id)!;
}
