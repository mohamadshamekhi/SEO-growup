// Local SEO check (no Google Business API: it needs Google's approval per company): reads the
// homepage's LocalBusiness/MobilePhoneStore schema and checks the facts local search ranks on —
// name, phone, full address, map position, opening hours, map profile links — and that the phone
// on the page matches the schema (one consistent NAP everywhere).
import { fetchUrl, parsePage } from "../crawl";
import { getSetting, setSetting, now } from "../db";
import type { ProjectRow } from "../projects";

export type LocalCheck = { id: string; label: string; ok: boolean; detail: string; fix: string };
export type LocalReport = { at: number; found: boolean; checks: LocalCheck[]; score: number };

const digits = (s: string) => s.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/\D/g, "").replace(/^98/, "0");
const LOCAL = /LocalBusiness|Store|MobilePhoneStore|ElectronicsStore/;

function findBusiness(node: unknown): Record<string, unknown> | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) { for (const x of node) { const f = findBusiness(x); if (f) return f; } return null; }
  const o = node as Record<string, unknown>;
  const t = ([] as unknown[]).concat(o["@type"] ?? []).map(String).join(" ");
  if (LOCAL.test(t)) return o;
  return findBusiness(o["@graph"]);
}

export function checkLocal(html: string): LocalReport {
  const page = parsePage(html);
  let biz: Record<string, unknown> | null = null;
  for (const block of page.ld) { try { biz = findBusiness(JSON.parse(block)); } catch { /* bad block is reported by the audit */ } if (biz) break; }
  const addr = (biz?.address || {}) as Record<string, unknown>;
  const geo = (biz?.geo || {}) as Record<string, unknown>;
  const sameAs = ([] as unknown[]).concat(biz?.sameAs ?? []).map(String);
  const phone = digits(String(biz?.telephone || ""));
  const pageDigits = digits(page.text.join(" ") + " " + page.a.join(" "));
  const c = (id: string, label: string, ok: boolean, detail: string, fix: string): LocalCheck => ({ id, label, ok, detail, fix });
  const checks = [
    c("schema", "اسکیمای کسب‌وکار محلی", !!biz, biz ? `نوع: ${([] as unknown[]).concat(biz["@type"]).join("، ")}` : "پیدا نشد", "در صفحه اصلی اسکیمای LocalBusiness (یا MobilePhoneStore) با نام، تلفن و آدرس اضافه شود."),
    c("name", "نام فروشگاه", !!biz?.name, String(biz?.name || "ندارد"), "نام دقیقاً مثل تابلو و پروفایل نقشه‌ها در اسکیما بیاید."),
    c("phone", "تلفن", phone.length >= 8, phone || "ندارد", "شماره ثابت فروشگاه با پیش‌شماره در اسکیما بیاید."),
    c("phone_match", "تلفن صفحه با اسکیما یکی است", !!phone && pageDigits.includes(phone.slice(-8)), phone ? (pageDigits.includes(phone.slice(-8)) ? "یکسان" : "شماره اسکیما در متن صفحه دیده نشد") : "—", "همان شماره اسکیما در فوتر سایت و همه پروفایل‌ها (گوگل، نشان، بلد) نوشته شود."),
    c("address", "آدرس کامل", !!(addr.streetAddress && addr.addressLocality), [addr.streetAddress, addr.addressLocality, addr.addressRegion].filter(Boolean).join("، ") || "ناقص", "streetAddress، addressLocality (شهر) و addressRegion (استان) پر شود."),
    c("geo", "موقعیت روی نقشه", geo.latitude != null && geo.longitude != null, geo.latitude != null ? `${geo.latitude}, ${geo.longitude}` : "ندارد", "geo با latitude/longitude دقیق مغازه اضافه شود."),
    c("hours", "ساعت کاری", !!(biz?.openingHoursSpecification || biz?.openingHours), biz?.openingHoursSpecification || biz?.openingHours ? "دارد" : "ندارد", "openingHoursSpecification با روزها و ساعت باز و بسته بودن اضافه شود."),
    c("maps", "لینک پروفایل نقشه‌ها (sameAs)", sameAs.some((u) => /google\.[a-z.]+\/maps|maps\.app\.goo|g\.page|neshan|balad/.test(u)), sameAs.filter((u) => /maps|neshan|balad|g\.page/.test(u)).join("، ") || "ندارد", "لینک پروفایل گوگل‌مپ، نشان و بلد در sameAs اسکیما بیاید."),
  ];
  return { at: now(), found: !!biz, checks, score: Math.round((checks.filter((x) => x.ok).length / checks.length) * 100) };
}

export async function runLocal(p: ProjectRow): Promise<LocalReport> {
  const r = await fetchUrl(`https://${p.domain}/`);
  if (r.status !== 200) throw new Error(`صفحه اصلی سایت باز نشد (${r.status || r.error})`);
  const rep = checkLocal(r.body);
  setSetting(`local_seo:${p.id}`, rep);
  return rep;
}

export function lastLocal(pid: string): LocalReport | null {
  return getSetting<LocalReport | null>(`local_seo:${pid}`, null);
}
