// «تأیید و ارسال به تلگرام» on a campaign card: a human approves the campaign and the whole
// brief (or the campaign summary when no plan exists yet) goes to the project's Telegram group
// — site part with the site mention, Instagram content as a separate message with the Instagram
// mention (group rule: one topic per message). No budget/sales figures go to the group. Approval is recorded per campaign in settings (no schema change), so the
// card can show it and a re-send is an explicit action, never automatic.
import { getSetting, now, setSetting } from "./db";
import { faNum } from "./intl/fa";
import { get, STATUSES, TYPES, type CampaignRow } from "./campaigns";
import { getPlan } from "./campaign-plan";
import { planText } from "./campaign-plan-text";
import { tgConfig, tgSend } from "./publisher";
import { isInstagram } from "./reminder-messages";
import type { ProjectRow } from "./projects";

export type CampaignApproval = { by: string; at: number };

const key = (id: number) => `campaign_tg:${id}`;

export function approval(id: number): CampaignApproval | null {
  return getSetting<CampaignApproval | null>(key(id), null);
}

export function approvals(ids: number[]): Record<number, CampaignApproval> {
  const out: Record<number, CampaignApproval> = {};
  for (const id of ids) { const a = approval(id); if (a) out[id] = a; }
  return out;
}

export function campaignMessages(project: ProjectRow, c: CampaignRow, by: string): { site: string; instagram: string } {
  const L = [
    `✅ کمپین تأییدشده — ${project.name}`,
    `نام: ${c.name}`,
    `نوع: ${TYPES[c.type]} · وضعیت: ${STATUSES[c.status]}`,
    `بازه: ${c.start_date || "—"} تا ${c.end_date || "—"}`,
  ];
  if (c.goal) L.push(`هدف: ${c.goal}`);
  if (c.channel) L.push(`کانال: ${c.channel}`);
  if (c.discount_percent != null) L.push(`تخفیف: ${faNum(c.discount_percent)}٪${c.discount_note ? ` — ${c.discount_note}` : ""}`);
  if (c.product_urls.length) L.push("", "محصولات:", ...c.product_urls.map((u) => `- ${safeDecode(u)}`));
  const note = c.note.replace(/^\(پیشنهاد هوش مصنوعی[^)]*\)\s*/, "");
  if (note) L.push("", `یادداشت: ${note}`);
  L.push("", `تأیید توسط: ${by}`);
  const plan = getPlan(c.id);
  const ig = plan ? plan.content.filter((x) => isInstagram(x.channel, x.format)) : [];
  if (plan) L.push("", "────────", planText(c.name, { ...plan, content: plan.content.filter((x) => !ig.includes(x)) }));
  const I = ig.length ? [`محتوای اینستاگرام کمپین «${c.name}» (${c.start_date || "—"} تا ${c.end_date || "—"})`] : [];
  ig.forEach((x) => I.push("", `${x.format} (${x.when})`, `هوک: ${x.hook}`, `متن: ${x.copy}`, `دعوت به اقدام: ${x.cta}`));
  return { site: L.join("\n"), instagram: I.join("\n") };
}

function safeDecode(u: string): string {
  try { return decodeURIComponent(u); } catch { return u; }
}

/** Sends first, records approval only after Telegram accepted it — a failed send stays unapproved. */
export async function approveAndSend(project: ProjectRow, campaignId: number, by: string): Promise<CampaignApproval> {
  if (!tgConfig(project.id)) throw new Error("تلگرام این پروژه تنظیم نشده — از تنظیمات پروژه وصلش کنید");
  const c = get(campaignId);
  if (!c) throw new Error("کمپین پیدا نشد");
  const m = campaignMessages(project, c, by);
  await tgSend(project.id, m.site);
  if (m.instagram) await tgSend(project.id, m.instagram, "instagram");
  const a = { by, at: now() };
  setSetting(key(campaignId), a);
  return a;
}
