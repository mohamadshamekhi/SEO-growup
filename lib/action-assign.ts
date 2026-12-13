// «اساین» on an in-progress action («امروز چه کنم»): pick a project member, the team's Telegram
// group gets "a task was assigned to you" with that person mentioned and a direct link to the card.
// The group message is the point of this: if Telegram refuses it, nothing is assigned.
import { one, q, run, now } from "./db";
import { role, type User } from "./auth";
import { get, type Action } from "./growth-actions";
import { tgConfig, tgSendHtml } from "./publisher";
import type { ProjectRow } from "./projects";

export type Member = { id: number; name: string };
export type Assignee = { id: number; name: string; by: string; at: number };

export function members(pid: string): Member[] {
  return q<User>("SELECT * FROM users WHERE active=1 ORDER BY name").filter((u) => role(u, pid)).map((u) => ({ id: u.id, name: u.name }));
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** @username as is; a numeric Telegram user id as a clickable mention; otherwise just the name. */
export function mentionHtml(name: string, telegram: string): string {
  const t = String(telegram || "").trim();
  if (/^@[A-Za-z0-9_]{4,32}$/.test(t)) return t;
  if (/^\d{4,15}$/.test(t)) return `<a href="tg://user?id=${t}">${esc(name)}</a>`;
  return esc(name);
}

export function assignMessage(p: ProjectRow, a: Pick<Action, "title" | "work">, who: { name: string; telegram_chat: string }, by: string, link: string): string {
  const todo = a.work.steps.filter((x) => x.who === "human" && x.state !== "done").map((x) => x.text);
  return [
    `${mentionHtml(who.name, who.telegram_chat)} یک کار به شما اساین شد (${esc(p.name)})`,
    `کار: ${esc(a.title)}`,
    a.work.problem ? `مشکل: ${esc(a.work.problem)}` : "",
    todo.length ? `کاری که شما باید انجام دهید: ${esc(todo.join("، "))}` : "",
    `از طرف: ${esc(by)}`,
    `جزئیات و متن آماده: ${esc(link)}`,
  ].filter(Boolean).join("\n");
}

export async function assignAction(p: ProjectRow, actionId: number, userId: number, by: string, baseUrl: string): Promise<Assignee> {
  const a = get(actionId);
  if (!a || (a as unknown as { project_id: string }).project_id !== p.id) throw new Error("کار پیدا نشد");
  const u = one<User>("SELECT * FROM users WHERE id=? AND active=1", userId);
  if (!u || !role(u, p.id)) throw new Error("این کاربر عضو پروژه نیست");
  if (!tgConfig(p.id)) throw new Error("تلگرام این پروژه تنظیم نشده (تب اتصال‌ها)");
  const link = `${baseUrl.replace(/\/+$/, "")}/p/${encodeURIComponent(p.id)}/today?a=${actionId}`;
  await tgSendHtml(p.id, assignMessage(p, a, u, by, link));
  const as: Assignee = { id: u.id, name: u.name, by, at: now() };
  run("UPDATE growth_actions SET draft=json_set(draft,'$.assignee',json(?)), updated=? WHERE id=?", JSON.stringify(as), now(), actionId);
  if (a.task_id) run("UPDATE tasks SET assignee_id=?, updated=? WHERE id=?", u.id, now(), a.task_id);
  return as;
}
