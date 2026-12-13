// «اساین» on an in-progress action («امروز چه کنم»): pick a project member, the team's Telegram
// group gets "a task was assigned to you" with that person mentioned and a direct link to the card.
// The group message is the point of this: if Telegram refuses it, nothing is assigned.
import { q } from "./db";
import { role, type User } from "./auth";
import type { ProjectRow } from "./projects";

export type Member = { id: number; name: string };
export type Assignee = { id: number; name: string; by: string; at: number; due?: string; priority?: "urgent" | "normal" | "low"; task_id?: number };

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

/** Kept for callers of the first version; the professional flow lives in task-flow.ts. */
export async function assignAction(p: ProjectRow, actionId: number, userId: number, by: string, baseUrl: string, opts: { due?: string; priority?: "urgent" | "normal" | "low" } = {}): Promise<Assignee> {
  const { assignTask } = await import("./task-flow");
  return assignTask(p, actionId, userId, by, opts, baseUrl);
}
