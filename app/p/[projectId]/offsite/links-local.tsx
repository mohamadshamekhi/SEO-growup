"use client";
// «بک‌لینک‌ها» and «سئوی محلی» tabs of the off-site page. Each problem can become a task with a
// written brief; the task page then assigns it to a person (Telegram notice, checklist, review).
import { useState } from "react";
import { useRouter } from "next/navigation";
import { faNum } from "@/lib/intl/fa";
import { formatJalali, formatJalaliDateTime } from "@/lib/intl/jalali";
import type { LocalReport } from "@/lib/offsite/local";

type BL = { target: string; source: string; anchor: string; first_seen: number; last_seen: number; lost_at: number | null };
export type BacklinksView = {
  sync: { at: number; links: number; added: number; lost: number; domains: number } | null; hasKey: boolean;
  total: number; domains: { domain: string; links: number; targets: number }[]; fresh: BL[]; lost: BL[]; topTargets: { url: string; n: number }[];
};
type Post = <T>(key: string, body: Record<string, unknown>) => Promise<T | null>;
const dec = (u: string) => { try { return decodeURIComponent(u); } catch { return u; } };

function useTask(projectId: string, post: Post) {
  const router = useRouter();
  return async (key: string, body: { title: string; problem: string; steps: string[]; acceptance: string[]; ref?: string }) => {
    const r = await post<{ id: number }>(key, { action: "task", ...body });
    if (r) router.push(`/p/${projectId}/tasks/${r.id}`);
  };
}

export function BacklinksTab({ projectId, canEdit, data, post, busy }: { projectId: string; canEdit: boolean; data: BacklinksView; post: Post; busy: string | null }) {
  const makeTask = useTask(projectId, post);
  if (!data.hasKey) return <div className="empty-state"><h2>منبع بک‌لینک وصل نیست</h2><p>بک‌لینک‌ها از Bing Webmaster Tools خوانده می‌شوند (گوگل برای گزارش لینک API ندارد). در تب «اتصال‌ها» کلید API بینگ را وارد کنید؛ بعد «بررسی دوباره» را بزنید.</p></div>;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="kpis">
        <div className="kpi"><div className="kpi-l">لینک فعال</div><div className="kpi-x">{faNum(data.total)}</div></div>
        <div className="kpi"><div className="kpi-l">سایت‌های لینک‌دهنده</div><div className="kpi-x">{faNum(data.domains.length)}</div></div>
        <div className="kpi"><div className="kpi-l">لینک تازه (۷ روز)</div><div className="kpi-x">{faNum(data.fresh.length)}</div></div>
        <div className="kpi"><div className="kpi-l">لینک ازدست‌رفته</div><div className="kpi-x">{faNum(data.lost.length)}</div></div>
      </div>
      <p className="muted small">منبع: Bing Webmaster (نمونه‌ای از لینک‌ها، نه همه). آخرین به‌روزرسانی: {data.sync ? formatJalaliDateTime(data.sync.at * 1000) : "هنوز انجام نشده — «بررسی دوباره» را بزنید"}</p>

      {data.lost.length > 0 && (
        <div className="panel">
          <h2 className="small-h">لینک‌های ازدست‌رفته (برگرداندنشان ارزان‌ترین بک‌لینک است)</h2>
          <table className="table"><thead><tr><th>صفحه لینک‌دهنده</th><th>به صفحه ما</th><th>از دست رفته</th><th></th></tr></thead><tbody>
            {data.lost.map((l) => (
              <tr key={l.source + l.target}>
                <td className="ltr small"><a href={l.source} target="_blank" rel="noopener noreferrer">{dec(l.source).slice(0, 70)}</a></td>
                <td className="ltr small">{dec(l.target).replace(/^https?:\/\/[^/]+/, "").slice(0, 50)}</td>
                <td className="small">{l.lost_at ? formatJalali(l.lost_at * 1000) : ""}</td>
                <td>{canEdit && <button type="button" className="btn sm" disabled={!!busy} onClick={() => makeTask(`lt:${l.source}`, {
                  title: `برگرداندن بک‌لینک از ${new URL(l.source).hostname}`,
                  problem: `صفحه ${dec(l.source)} قبلاً به ${dec(l.target)} لینک می‌داد و دیگر نمی‌دهد. هر بک‌لینک ازدست‌رفته اعتبار صفحه ما در گوگل را کم می‌کند.`,
                  steps: ["صفحه لینک‌دهنده را باز کنید و ببینید لینک حذف شده، صفحه پاک شده یا آدرس ما عوض شده", "اگر آدرس ما عوض شده، از مدیر سایت ریدایرکت ۳۰۱ بخواهید", "اگر لینک حذف شده، به صاحب سایت پیام بدهید و آدرس درست را بفرستید", "نتیجه را در کامنت همین کار بنویسید"],
                  acceptance: ["لینک دوباره روی صفحه لینک‌دهنده هست یا دلیل ازدست‌رفتنش ثبت شده"],
                })}>ساخت کار</button>}</td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}

      <div className="panel">
        <h2 className="small-h">سایت‌هایی که به ما لینک می‌دهند</h2>
        {!data.domains.length ? <p className="muted">هنوز لینکی ثبت نشده.</p> : (
          <table className="table"><thead><tr><th>سایت</th><th>تعداد لینک</th><th>صفحه‌های ما</th></tr></thead><tbody>
            {data.domains.map((d) => <tr key={d.domain}><td className="ltr">{d.domain}</td><td>{faNum(d.links)}</td><td>{faNum(d.targets)}</td></tr>)}
          </tbody></table>
        )}
      </div>

      {data.fresh.length > 0 && (
        <div className="panel">
          <h2 className="small-h">لینک‌های تازه این هفته</h2>
          <ul className="task-comments">{data.fresh.map((l) => <li key={l.source + l.target}><a className="ltr small" href={l.source} target="_blank" rel="noopener noreferrer">{dec(l.source).slice(0, 80)}</a> <span className="muted small">«{l.anchor || "بدون متن"}» → {dec(l.target).replace(/^https?:\/\/[^/]+/, "")}</span></li>)}</ul>
        </div>
      )}

      {data.topTargets.length > 0 && (
        <div className="panel">
          <h2 className="small-h">صفحه‌های ما با بیشترین بک‌لینک</h2>
          <ul className="task-comments">{data.topTargets.map((t) => <li key={t.url}><span className="ltr small">{dec(t.url).replace(/^https?:\/\/[^/]+/, "") || "/"}</span> <span className="muted small">· {faNum(t.n)} لینک</span></li>)}</ul>
        </div>
      )}
    </div>
  );
}

export function LocalTab({ projectId, canEdit, report: init, post, busy }: { projectId: string; canEdit: boolean; report: LocalReport | null; post: Post; busy: string | null }) {
  const [rep, setRep] = useState(init);
  const makeTask = useTask(projectId, post);
  async function check() { const r = await post<LocalReport>("local", { action: "local_check" }); if (r) setRep(r); }
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        {rep && <span className={`chip ${rep.score >= 85 ? "good" : rep.score >= 60 ? "warn" : "bad"}`}>آمادگی سئوی محلی: {faNum(rep.score)} از ۱۰۰</span>}
        {canEdit && <button type="button" className="btn sm" disabled={!!busy} onClick={check}>{busy === "local" ? "در حال بررسی..." : "بررسی همین حالا"}</button>}
        {rep && <span className="muted small">آخرین بررسی: {formatJalaliDateTime(rep.at * 1000)}</span>}
      </div>
      <p className="muted small">کسی که «موبایل فروشی نزدیک من» یا «موبایل ساری» جستجو می‌کند، نتیجه را از نقشه‌ها و اطلاعات کسب‌وکار می‌بیند. این بررسی اطلاعات کسب‌وکار در صفحه اصلی سایت را با چیزی که گوگل برای جستجوی محلی لازم دارد مقایسه می‌کند. ثبت در گوگل‌مپ، نشان و بلد در تب «کانال‌ها» است.</p>
      {!rep ? <div className="empty-state"><h2>هنوز بررسی نشده</h2><p>«بررسی همین حالا» را بزنید.</p></div> : (
        <div className="panel">
          <table className="table"><thead><tr><th>مورد</th><th>وضعیت</th><th>جزئیات</th><th></th></tr></thead><tbody>
            {rep.checks.map((c) => (
              <tr key={c.id}>
                <td>{c.label}</td>
                <td><span className={`chip ${c.ok ? "good" : "warn"}`}>{c.ok ? "درست" : "کم است"}</span></td>
                <td className="small">{c.ok ? c.detail : <><span>{c.detail}</span><br /><span className="muted">راه‌حل: {c.fix}</span></>}</td>
                <td>{!c.ok && canEdit && <button type="button" className="btn sm" disabled={!!busy} onClick={() => makeTask(`lc:${c.id}`, {
                  title: `سئوی محلی: ${c.label}`,
                  problem: `اطلاعات «${c.label}» در صفحه اصلی سایت ${c.detail === "ندارد" ? "نیست" : "کامل نیست"}؛ گوگل برای نشان دادن فروشگاه در جستجوهای محلی (مثل «موبایل ساری») به آن نیاز دارد.`,
                  steps: [c.fix, "بعد از اعمال روی سایت، در تب «حضور بیرون سایت» → «سئوی محلی» دکمه «بررسی همین حالا» را بزنید تا سبز شود"],
                  acceptance: [`مورد «${c.label}» در بررسی سئوی محلی «درست» نشان داده شود`, "همین اطلاعات در گوگل‌مپ، نشان و بلد هم یکسان باشد"],
                })}>ساخت کار</button>}</td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}
    </div>
  );
}
