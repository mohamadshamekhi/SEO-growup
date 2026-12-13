"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { api, ApiError } from "@/lib/client/api";
import { faNum } from "@/lib/intl/fa";
import { formatJalali } from "@/lib/intl/jalali";
import { DraftView } from "@/components/DraftView";
import type { Suggestion, Action, Kind } from "@/lib/growth-actions";
import type { Member, Assignee } from "@/lib/action-assign";

const KIND_FA: Record<Kind, string> = {
  landing: "صفحه دسته/لندینگ", article: "مقاله", optimize: "بهینه‌سازی صفحه", refresh: "به‌روزرسانی صفحه", social: "پست/ریل",
  campaign: "کمپین", fix_issues: "رفع فنی", review_content: "انتشار محتوا", plan_week: "برنامه هفته", merge: "یکی کردن صفحه‌ها",
};
const SOURCE_FA: Record<string, string> = { seo: "سئو", content: "محتوا", social: "اینستاگرام", campaign: "کمپین", competitor: "رقبا", tech: "فنی", sales: "فروش" };
const EFFORT_FA = { low: ["کم", "good"], mid: ["متوسط", "info"], high: ["زیاد", "warn"] } as const;
const STATUS_FA: Record<Action["status"], string> = { doing: "در حال انجام", published: "منتشر شد؛ منتظر نتیجه", measured: "نتیجه سنجیده شد", dismissed: "رد شده" };
const OWNER_FA = {
  system: ["سیستم در حال انجام است", "info"], click: ["آماده؛ با یک کلیک سیستم انجام می‌دهد", "good"],
  human: ["نیاز به نیروی متخصص", "warn"], done: ["کارها انجام شده؛ «منتشر شد» را بزنید", "good"],
} as const;
const STEP_FA = { running: "سیستم در حال انجام", click: "منتظر کلیک شما", todo: "باید انجام شود", done: "انجام شد" } as const;
const toLatin = (s: string) => s.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).trim();
const PRIO_FA = { urgent: "فوری", normal: "معمولی", low: "کم" } as const;
const TABS = [["todo", "پیشنهادهای امروز"], ["doing", "در حال انجام"], ["done", "منتشرشده و نتیجه"]] as const;

type Toast = { text: string; undo?: () => void } | null;

export function TodayClient({ projectId, suggestions: initS, actions: initA, canEdit, initialTab, openId, members, defaultDue }: {
  projectId: string; suggestions: Suggestion[]; actions: Action[]; canEdit: boolean; members: Member[]; defaultDue: string; initialTab: string; openId: number | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [sugs, setSugs] = useState(initS);
  const [acts, setActs] = useState(initA);
  const [tab, setTab] = useState(TABS.some(([k]) => k === initialTab) ? initialTab : "todo");
  const [source, setSource] = useState<string>("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [toast, setToast] = useState<Toast>(null);
  const [open, setOpen] = useState<number | null>(openId);
  const [pick, setPick] = useState<Record<number, string>>({});
  const [due, setDue] = useState<Record<number, string>>({});
  const [prio, setPrio] = useState<Record<number, "urgent" | "normal" | "low">>({});
  const [preview, setPreview] = useState<{ id: number; fix_id: number; html: string; words: [number, number] } | null>(null);
  const previewRef = useRef<HTMLDialogElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { if (openId) document.getElementById(`a-${openId}`)?.scrollIntoView({ block: "center" }); }, [openId]);

  function go(t: string) {
    setTab(t);
    const u = new URLSearchParams(sp.toString()); u.set("tab", t); u.delete("a");
    router.replace(`${pathname}?${u}`, { scroll: false });
  }
  function showToast(t: Toast) {
    setToast(t);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 6000);
  }
  async function call<T>(body: Record<string, unknown>): Promise<T> {
    return api<T>(`/api/projects/${projectId}/actions`, { method: "POST", body });
  }

  async function startOne(s: Suggestion) {
    setBusy(s.key); setErr("");
    try {
      const a = await call<Action>({ op: "start", suggestion: s });
      setSugs((x) => x.filter((y) => y.key !== s.key));
      setActs((x) => [a, ...x.filter((y) => y.id !== a.id)]);
      setOpen(a.id);
      showToast({ text: `«${s.title}» شروع شد و پیش‌نویسش آماده است (تب «در حال انجام»). یک کار هم در «کارها» ساخته شد.` });
    } catch (e) { setErr(e instanceof ApiError ? e.message : "خطا"); } finally { setBusy(null); }
  }

  async function dismissOne(s: Suggestion) {
    setSugs((x) => x.filter((y) => y.key !== s.key));
    try {
      await call({ op: "dismiss", suggestion: s });
      showToast({ text: `«${s.title}» رد شد.`, undo: async () => { await call({ op: "restore", key: s.key }); setSugs((x) => [s, ...x]); setToast(null); } });
    } catch (e) { setErr(e instanceof ApiError ? e.message : "خطا"); setSugs((x) => [s, ...x]); }
  }

  async function autoRun(a: Action) {
    setBusy(`${a.id}:auto`); setErr("");
    try {
      const r = await call<{ action: Action; done: string[]; failed: string[] }>({ op: "auto", id: a.id });
      setActs((x) => x.map((y) => (y.id === a.id ? r.action : y)));
      if (r.failed.length) setErr(`انجام نشد — ${r.failed.join(" | ")}`);
      if (r.done.length) showToast({ text: `روی سایت به‌روز شد: ${r.done.join(" و ")} (از تاریخچه قابل برگشت است).` });
    } catch (e) { setErr(e instanceof ApiError ? e.message : "به‌روزرسانی نشد"); } finally { setBusy(null); }
  }

  async function bodyPrepare(a: Action) {
    setBusy(`${a.id}:body`); setErr("");
    try {
      const r = await call<{ fix_id: number; html: string; words: [number, number] }>({ op: "body_prepare", id: a.id });
      setPreview({ id: a.id, ...r });
      previewRef.current?.showModal();
    } catch (e) { setErr(e instanceof ApiError ? e.message : "متن جدید ساخته نشد"); } finally { setBusy(null); }
  }

  async function bodyApply() {
    if (!preview) return;
    setBusy(`${preview.id}:body_apply`); setErr("");
    try {
      const n = await call<Action>({ op: "body_apply", id: preview.id, fix_id: preview.fix_id });
      setActs((x) => x.map((y) => (y.id === preview.id ? n : y)));
      previewRef.current?.close();
      showToast({ text: "متن مقاله روی سایت به‌روز شد (از تاریخچه قابل برگشت است)." });
    } catch (e) { setErr(e instanceof ApiError ? e.message : "ثبت نشد"); previewRef.current?.close(); } finally { setBusy(null); }
  }

  async function assign(a: Action) {
    const uid = Number(pick[a.id] || 0);
    if (!uid) { setErr("اول یک نفر را انتخاب کنید."); return; }
    setBusy(`${a.id}:assign`); setErr("");
    try {
      const r = await call<{ assignee: Assignee }>({ op: "assign", id: a.id, user_id: uid, due: toLatin(due[a.id] ?? defaultDue), priority: prio[a.id] || "normal" });
      setActs((x) => x.map((y) => (y.id === a.id ? { ...y, draft: { ...y.draft, assignee: r.assignee } } : y)));
      setPick((x) => ({ ...x, [a.id]: "" }));
      showToast({ text: `به ${r.assignee.name} اساین شد و در گروه تلگرام با لینک کار اطلاع داده شد.` });
    } catch (e) { setErr(e instanceof ApiError ? e.message : "اساین نشد"); } finally { setBusy(null); }
  }

  async function act(a: Action, op: "redraft" | "telegram" | "published" | "doing") {
    if (op === "telegram" && !confirm("این پیش‌نویس به‌عنوان کار امروز اینستاگرام به گروه تلگرام تیم فرستاده می‌شود. ادامه؟")) return;
    if (op === "published" && !confirm("تأیید می‌کنید این کار انجام و منتشر شده؟ از امروز اثرش سنجیده می‌شود و ۲ هفته بعد نتیجه را می‌بینید.")) return;
    setBusy(`${a.id}:${op}`); setErr("");
    try {
      if (op === "published" || op === "doing") {
        await call({ op: "status", id: a.id, status: op });
        setActs((x) => x.map((y) => (y.id === a.id ? { ...y, status: op === "published" ? "published" : "doing", published_at: op === "published" ? Date.now() / 1000 : null } : y)));
        showToast({ text: op === "published" ? "ثبت شد؛ نتیجه ۲ هفته بعد در تب «منتشرشده و نتیجه» می‌آید." : "به «در حال انجام» برگشت." });
      } else if (op === "redraft") {
        const n = await call<Action>({ op: "redraft", id: a.id });
        setActs((x) => x.map((y) => (y.id === a.id ? n : y)));
        showToast({ text: "پیش‌نویس تازه ساخته شد." });
      } else {
        await call({ op: "telegram", id: a.id });
        showToast({ text: "به گروه تلگرام فرستاده شد." });
      }
    } catch (e) { setErr(e instanceof ApiError ? e.message : "خطا"); } finally { setBusy(null); }
  }

  const sources = useMemo(() => [...new Set(sugs.map((s) => s.source))], [sugs]);
  const shownS = sugs.filter((s) => source === "all" || s.source === source);
  const doing = acts.filter((a) => a.status === "doing");
  const done = acts.filter((a) => a.status === "published" || a.status === "measured");
  const improved = acts.filter((a) => a.result?.verdict === "بهتر شد").length;

  return (
    <div>
      <div className="kpis seo-kpis">
        <button type="button" className={`kpi kpi-btn${tab === "todo" ? " on" : ""}`} onClick={() => go("todo")}><div className="kpi-l">پیشنهاد امروز</div><div className="kpi-x">{faNum(sugs.length)}</div><div className="muted small">{faNum(sugs.filter((s) => s.impact >= 70).length)} با اثر زیاد</div></button>
        <button type="button" className={`kpi kpi-btn${tab === "doing" ? " on" : ""}`} onClick={() => go("doing")}><div className="kpi-l">در حال انجام</div><div className="kpi-x">{faNum(doing.length)}</div><div className="muted small">پیش‌نویس آماده دارند</div></button>
        <button type="button" className={`kpi kpi-btn${tab === "done" ? " on" : ""}`} onClick={() => go("done")}><div className="kpi-l">منتشرشده</div><div className="kpi-x">{faNum(done.length)}</div><div className="muted small">{faNum(improved)} مورد نتیجه بهتر داده</div></button>
      </div>

      <div className="ptabs" role="tablist" aria-label="بخش‌ها">
        {TABS.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={`ptab${tab === k ? " on" : ""}`} onClick={() => go(k)}>
            {l} <span className="count">{faNum(k === "todo" ? sugs.length : k === "doing" ? doing.length : done.length)}</span>
          </button>
        ))}
      </div>

      {err && <div className="err" role="alert">{err}</div>}

      {tab === "todo" && (
        <>
          {sources.length > 1 && (
            <div className="seg" role="group" aria-label="منبع" style={{ display: "flex", gap: 4, flexWrap: "wrap", margin: "10px 0" }}>
              <button type="button" className={`btn sm${source === "all" ? " primary" : ""}`} aria-pressed={source === "all"} onClick={() => setSource("all")}>همه</button>
              {sources.map((s) => <button key={s} type="button" className={`btn sm${source === s ? " primary" : ""}`} aria-pressed={source === s} onClick={() => setSource(s)}>{SOURCE_FA[s] || s} <span className="count">{faNum(sugs.filter((x) => x.source === s).length)}</span></button>)}
            </div>
          )}
          {!shownS.length && <div className="empty-state"><h2>فعلاً پیشنهادی نیست</h2><p>با دریافت داده تازه سرچ کنسول، ممیزی سایت و خواندن رقبا، پیشنهادهای جدید اینجا می‌آید.</p></div>}
          <ol className="todo-list">
            {shownS.map((s, i) => (
              <li key={s.key} className="panel todo-card">
                <div className="todo-rank" aria-hidden="true">{faNum(i + 1)}</div>
                <div className="todo-body">
                  <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    <span className="chip info">{SOURCE_FA[s.source] || s.source}</span>
                    <span className="chip">{KIND_FA[s.kind]}</span>
                    <span className={`chip ${EFFORT_FA[s.effort][1]}`}>سختی: {EFFORT_FA[s.effort][0]}</span>
                  </div>
                  <h3>{s.title}</h3>
                  <p className="muted small">{s.why}</p>
                  {s.url && <p className="ltr mono small seo-url" style={{ maxWidth: "100%" }}>{decodeURIComponent(s.url)}</p>}
                  <div className="impact" title="اثر تخمینی بر اساس نمایش، فاصله تا صفحه اول، رقبا و فوریت">
                    <span className="muted small">اثر تخمینی</span>
                    <span className="impact-bar" aria-hidden="true"><span style={{ width: `${s.impact}%` }} /></span>
                    <span className="small">{faNum(s.impact)}/۱۰۰</span>
                  </div>
                </div>
                <div className="todo-acts">
                  {canEdit && (
                    <button type="button" className="btn sm primary" disabled={!!busy} aria-busy={busy === s.key} onClick={() => startOne(s)}>
                      {busy === s.key ? "در حال ساخت پیش‌نویس..." : "انجامش بده"}
                    </button>
                  )}
                  {s.link && <Link className="btn sm" href={s.link}>جزئیات</Link>}
                  {canEdit && <button type="button" className="icon-btn" aria-label={`رد کردن «${s.title}»`} title="رد کن" onClick={() => dismissOne(s)}>×</button>}
                </div>
              </li>
            ))}
          </ol>
        </>
      )}

      {(tab === "doing" || tab === "done") && (
        <div className="todo-list" style={{ marginTop: 10 }}>
          {(tab === "doing" ? doing : done).length === 0 && <div className="empty-state"><h2>{tab === "doing" ? "کاری در حال انجام نیست" : "هنوز چیزی منتشر نشده"}</h2><p>{tab === "doing" ? "از «پیشنهادهای امروز» یکی را «انجامش بده» بزنید." : "بعد از انجام هر کار، «منتشر شد» را بزنید تا اثرش سنجیده شود."}</p></div>}
          {(tab === "doing" ? doing : done).map((a) => {
            const expanded = open === a.id;
            return (
              <article key={a.id} id={`a-${a.id}`} className={`panel todo-card${openId === a.id ? " focus" : ""}`}>
                <div className="todo-body">
                  <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    <span className="chip info">{SOURCE_FA[a.source] || a.source}</span>
                    <span className="chip">{KIND_FA[a.kind]}</span>
                    <span className={`chip ${a.status === "measured" ? (a.result?.verdict === "بهتر شد" ? "good" : a.result?.verdict === "بدتر شد" ? "bad" : "") : a.status === "published" ? "info" : "warn"}`}>{a.status === "measured" ? a.result?.verdict || STATUS_FA.measured : STATUS_FA[a.status]}</span>
                    <span className="muted small">{formatJalali(a.created * 1000)}</span>
                  </div>
                  <h3>{a.title}</h3>
                  {(a.draft.assignee as Assignee | undefined)?.name && <p className="small">مسئول: <strong>{(a.draft.assignee as Assignee).name}</strong> <span className="muted">(اساین توسط {(a.draft.assignee as Assignee).by}{(a.draft.assignee as Assignee).due ? ` · مهلت ${(a.draft.assignee as Assignee).due}` : ""})</span>{(a.draft.assignee as Assignee).task_id ? <> · <Link href={`/p/${projectId}/tasks/${(a.draft.assignee as Assignee).task_id}`}>صفحه کار</Link></> : null}</p>}
                  {a.url && <p className="ltr mono small seo-url" style={{ maxWidth: "100%" }}>{decodeURIComponent(a.url)}</p>}
                  {a.status === "doing" && a.work?.problem && <p className="work-problem"><strong>مشکل چیست: </strong>{a.work.problem}</p>}
                  {a.status === "doing" && a.work?.steps.length > 0 && (
                    <div className="work-split">
                      <div className="row" style={{ gap: 6, alignItems: "center" }}>
                        <strong className="small">چه کسی انجام می‌دهد</strong>
                        <span className={`chip ${OWNER_FA[a.work.owner][1]}`}>{OWNER_FA[a.work.owner][0]}</span>
                      </div>
                      <ul>
                        {a.work.steps.map((s, i) => (
                          <li key={i} className={s.state === "done" ? "muted" : ""}>
                            <span className={`chip ${s.who === "system" ? "info" : "warn"}`}>{s.who === "system" ? "سیستم" : "نیروی متخصص"}</span>
                            <span className={s.state === "done" ? "work-done" : ""}>{s.text}</span>
                            <span className="muted small">· {STEP_FA[s.state]}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {(a.status === "published" || a.status === "measured") && a.baseline && (
                    <p className="small">
                      قبل: جایگاه {a.baseline.position != null ? faNum(a.baseline.position, 1) : "—"}، {faNum(a.baseline.impressions)} نمایش، {faNum(a.baseline.clicks)} کلیک
                      {a.result?.after && <> · بعد: جایگاه {a.result.after.position != null ? faNum(a.result.after.position, 1) : "—"}، {faNum(a.result.after.impressions)} نمایش، {faNum(a.result.after.clicks)} کلیک</>}
                      {a.status === "published" && a.published_at && <span className="muted"> · سنجش از {formatJalali((a.published_at + 14 * 86400) * 1000)}</span>}
                    </p>
                  )}
                  <button type="button" className="linkish small" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : a.id)}>{expanded ? "بستن پیش‌نویس" : "نمایش پیش‌نویس"}</button>
                  {expanded && <DraftView draft={a.draft} />}
                </div>
                {canEdit && (
                  <div className="todo-acts">
                    {a.status === "doing" && members.length > 0 && (
                      <div className="row" style={{ gap: 4, flexWrap: "wrap" }}>
                        <select aria-label={`اساین «${a.title}» به`} value={pick[a.id] || ""} onChange={(e) => setPick((x) => ({ ...x, [a.id]: e.target.value }))}>
                          <option value="">{(a.draft.assignee as Assignee | undefined)?.name ? "تغییر مسئول..." : "اساین به..."}</option>
                          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </select>
                        {pick[a.id] && (
                          <>
                            <input className="ltr" style={{ width: 110 }} aria-label="مهلت (شمسی)" placeholder="1405/09/25" value={due[a.id] ?? defaultDue} onChange={(e) => setDue((x) => ({ ...x, [a.id]: e.target.value }))} />
                            <select aria-label="اولویت" value={prio[a.id] || "normal"} onChange={(e) => setPrio((x) => ({ ...x, [a.id]: e.target.value as "urgent" | "normal" | "low" }))}>
                              {(Object.entries(PRIO_FA) as [keyof typeof PRIO_FA, string][]).map(([k, l]) => <option key={k} value={k}>اولویت {l}</option>)}
                            </select>
                          </>
                        )}
                        <button type="button" className="btn sm" disabled={!!busy || !pick[a.id]} onClick={() => assign(a)}>{busy === `${a.id}:assign` ? "در حال ارسال..." : "اساین و اطلاع در تلگرام"}</button>
                      </div>
                    )}
                    {a.status === "doing" && a.work?.steps.some((x) => !!x.key && x.state === "click") && (
                      <>
                        <button type="button" className="btn sm primary" disabled={!!busy} aria-busy={busy === `${a.id}:auto`} onClick={() => autoRun(a)}>
                          {busy === `${a.id}:auto` ? "در حال به‌روزرسانی سایت..." : "به‌روزرسانی خودکار سایت"}
                        </button>
                        {a.work.steps.some((x) => x.key === "body" && x.state === "click") && (
                          <button type="button" className="btn sm" disabled={!!busy} aria-busy={busy === `${a.id}:body`} onClick={() => bodyPrepare(a)}>
                            {busy === `${a.id}:body` ? "در حال آماده‌کردن..." : "اول پیش‌نمایش متن"}
                          </button>
                        )}
                      </>
                    )}
                    {a.status === "doing" && a.kind === "social" && <button type="button" className="btn sm" disabled={!!busy} onClick={() => act(a, "telegram")}>{busy === `${a.id}:telegram` ? "..." : "ارسال به تلگرام تیم"}</button>}
                    {a.status === "doing" && !["article", "campaign", "plan_week", "fix_issues", "review_content"].includes(a.kind) && !(a.kind === "landing" && typeof a.draft.content_id === "number") && <button type="button" className="btn sm" disabled={!!busy} onClick={() => act(a, "redraft")}>{busy === `${a.id}:redraft` ? "..." : "پیش‌نویس تازه"}</button>}
                    {a.status === "doing" && <button type="button" className="btn sm" disabled={!!busy} onClick={() => act(a, "published")}>منتشر شد</button>}
                    {a.status === "published" && <button type="button" className="btn sm" disabled={!!busy} onClick={() => act(a, "doing")}>برگرداندن</button>}
                    {typeof a.draft.content_id === "number" && <Link className="btn sm" href={`/p/${projectId}/content`}>تب محتوا</Link>}
                    {typeof a.draft.campaign_id === "number" && <Link className="btn sm" href={`/p/${projectId}/campaigns`}>تب کمپین</Link>}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <dialog ref={previewRef} className="modal wide" aria-labelledby="body-preview-title" onClose={() => setPreview(null)}>
        {preview && (
          <div>
            <h2 id="body-preview-title">پیش‌نمایش متن جدید مقاله</h2>
            <p className="muted small">
              {faNum(preview.words[0])} کلمه → {faNum(preview.words[1])} کلمه. همه متن، عکس‌ها و لینک‌های فعلی مقاله حفظ شده‌اند.
              تا «ثبت در سایت» را نزنید چیزی روی سایت تغییر نمی‌کند؛ بعد از ثبت هم از تاریخچه قابل برگشت است.
            </p>
            <iframe title="پیش‌نمایش متن مقاله" sandbox="" className="body-preview"
              srcDoc={`<!doctype html><html dir="rtl" lang="fa"><head><meta charset="utf-8"><style>body{font-family:Vazirmatn,Tahoma,sans-serif;line-height:2;padding:12px;color:#111;background:#fff}img{max-width:100%;height:auto}</style></head><body>${preview.html}</body></html>`} />
            <div className="row" style={{ gap: 8, marginTop: 10, justifyContent: "flex-end" }}>
              <button type="button" className="btn" onClick={() => previewRef.current?.close()}>انصراف</button>
              <button type="button" className="btn primary" disabled={!!busy} aria-busy={busy === `${preview.id}:body_apply`} onClick={bodyApply}>
                {busy === `${preview.id}:body_apply` ? "در حال ثبت..." : "ثبت در سایت"}
              </button>
            </div>
          </div>
        )}
      </dialog>

      {toast && (
        <div className="toast" role="status">
          <span>{toast.text}</span>
          {toast.undo && <button type="button" className="btn sm" onClick={toast.undo}>برگردان</button>}
        </div>
      )}
    </div>
  );
}
