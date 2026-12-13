import type { CampaignPlan } from "./campaign-plan";

/** Plain-text version of the whole brief, for pasting into a doc or sending to the team. */
export function planText(name: string, p: CampaignPlan): string {
  const L: string[] = [`برنامه کمپین: ${name}`, "", "شرح کامل", p.overview, "", `چرا الان: ${p.why_now}`, `ایده محوری: ${p.big_idea}`, `پیام اصلی: ${p.key_message}`, `پیشنهاد به مشتری: ${p.offer}`, "", "مخاطب"];
  p.audience.forEach((a) => L.push(`- ${a.segment}: ${a.need} | تردید: ${a.objection}`));
  L.push("", "استوری‌لاین");
  p.storyline.forEach((x, i) => L.push(`${i + 1}. ${x.phase} (${x.when}) — ${x.title}`, `   ${x.story}`, `   حس: ${x.feeling}`));
  L.push("", "روند اجرا");
  p.timeline.forEach((t) => L.push(`${t.when} | ${t.stage} | مسئول: ${t.owner} | کانال: ${t.channels.join("، ")}`, ...t.actions.map((a) => `   - ${a}`), ...(t.deliverables.length ? [`   خروجی: ${t.deliverables.join("، ")}`] : [])));
  L.push("", "محصولات کمپین");
  p.products.forEach((x) => L.push(`- ${x.name} [${x.role}] ${decodeURIComponent(x.url)}`, `   چرا: ${x.why}`, `   زاویه تبلیغ: ${x.angle}`));
  L.push("", "محتوای آماده");
  p.content.forEach((x) => L.push(`- ${x.channel} / ${x.format} (${x.when})`, `   هوک: ${x.hook}`, `   متن: ${x.copy}`, `   دعوت به اقدام: ${x.cta}`));
  L.push("", "شاخص‌ها");
  p.kpis.forEach((k) => L.push(`- ${k.metric}: ${k.target} (${k.how})`));
  L.push("", "چک‌لیست قبل از شروع", ...p.checklist.map((c) => `- ${c}`), "", "ریسک‌ها");
  p.risks.forEach((r) => L.push(`- ${r.risk} → ${r.mitigation}`));
  return L.join("\n");
}
