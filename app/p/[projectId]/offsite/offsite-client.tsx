"use client";
import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { api, ApiError } from "@/lib/client/api";
import { faNum } from "@/lib/intl/fa";
import { formatJalaliDateTime } from "@/lib/intl/jalali";

type ChState = { status: "todo" | "doing" | "done" | "skip"; profile_url: string; note: string; updated: number };
type ChRow = { id: string; name: string; group: string; impact: string; why: string; url: string; steps: string[]; optional?: string; state: ChState; checks: { id: string; ok: boolean; detail: string }[] };
type Channels = { rows: ChRow[]; checked_at: number | null; done: number; total: number };
type Out = {
  id: number; platform: string; topic: string; target_url: string; title: string; body: string; assignee_id: number | null; assignee: string | null;
  status: string; published_url: string; link_ok: number | null; nofollow: number | null; checked: number | null; error: string; created: number;
};
type Platform = { name: string; kind: string; words: string; url: string };
type Ok = { ok: boolean; detail: string };
type Readiness = { at: number; robots: Ok & { blocked: string[] }; llms: Ok; org_schema: Ok; faq_schema: Ok } | null;
type Check = { id: number; prompt: string; engine: string; mentioned: number; competitors: string; user_name: string; ts: number };
type Summary = { asked: number; mentioned: number; engines: { id: string; name: string; asked: number; mentioned: number }[]; rivals: { name: string; n: number }[] };

import { BacklinksTab, LocalTab, type BacklinksView } from "./links-local";
import type { LocalReport } from "@/lib/offsite/local";
const TABS: [string, string][] = [["channels", "کانال‌ها"], ["outreach", "مقاله در سایت‌های دیگر"], ["backlinks", "بک‌لینک‌ها"], ["local", "سئوی محلی"], ["ai", "هوش مصنوعی"]];
const CH_STATUS: Record<ChState["status"], string> = { todo: "انجام نشده", doing: "در حال انجام", done: "انجام شد", skip: "لازم نیست" };
const OUT_CHIP: Record<string, string> = { draft: "", assigned: "info", published: "warn", live: "ok", no_link: "danger" };

export function OffsiteClient(props: {
  projectId: string; domain: string; canEdit: boolean; initialTab: string; users: { id: number; name: string }[];
  channels: Channels; outreach: Out[]; platforms: Record<string, Platform>; statusFa: Record<string, string>; targets: { url: string; label: string }[];
  readiness: Readiness; checks: Check[]; summary: Summary; prompts: string[]; engines: Record<string, string>; llms: string;
  backlinks: BacklinksView; local: LocalReport | null;
}) {
  const { projectId, canEdit } = props;
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [tab, setTab] = useState(TABS.some(([k]) => k === props.initialTab) ? props.initialTab : "channels");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  function go(t: string) {
    setTab(t); setErr(""); setMsg("");
    const u = new URLSearchParams(sp.toString()); u.set("tab", t);
    router.replace(`${pathname}?${u}`, { scroll: false });
  }
  async function post<T>(key: string, body: Record<string, unknown>): Promise<T | null> {
    setBusy(key); setErr(""); setMsg("");
    try {
      return await api<T>(`/api/projects/${projectId}/offsite`, { method: "POST", body });
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "خطا");
      return null;
    } finally {
      setBusy(null);
    }
  }
  async function runCheck() {
    const r = await post<{ queued: boolean }>("check", { action: "check" });
    if (r) setMsg(r.queued ? "بررسی در صف اجرا قرار گرفت؛ نتیجه چند دقیقه بعد با تازه کردن صفحه دیده می‌شود." : "این بررسی همین الان در صف است.");
  }

  return (
    <div>
      <div className="ptabs" role="tablist" aria-label="بخش‌ها">
        {TABS.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className="ptab" onClick={() => go(k)}>
            {l} <span className="count">{faNum(k === "channels" ? props.channels.done : k === "outreach" ? props.outreach.length : k === "backlinks" ? props.backlinks.total : k === "local" ? (props.local?.checks.filter((c) => !c.ok).length ?? 0) : props.checks.length)}</span>
          </button>
        ))}
      </div>
      {err && <div className="err" role="alert">{err}</div>}
      {msg && <div className="guide-note" role="status">{msg}</div>}
      {canEdit && (
        <div className="row" style={{ margin: "10px 0" }}>
          <button type="button" className="btn" disabled={busy === "check"} onClick={runCheck}>{busy === "check" ? "در حال افزودن…" : "بررسی دوباره"}</button>
          <span className="muted">آخرین بررسی: {props.channels.checked_at ? formatJalaliDateTime(props.channels.checked_at) : "هنوز انجام نشده"}</span>
        </div>
      )}
      {tab === "channels" && <ChannelsTab {...props} post={post} busy={busy} />}
      {tab === "outreach" && <OutreachTab {...props} post={post} busy={busy} />}
      {tab === "backlinks" && <BacklinksTab projectId={projectId} canEdit={canEdit} data={props.backlinks} post={post} busy={busy} />}
      {tab === "local" && <LocalTab projectId={projectId} canEdit={canEdit} report={props.local} post={post} busy={busy} />}
      {tab === "ai" && <AiTab {...props} post={post} busy={busy} />}
    </div>
  );
}

type Post = <T>(key: string, body: Record<string, unknown>) => Promise<T | null>;

function ChannelsTab({ channels, canEdit, post, busy }: { channels: Channels; canEdit: boolean; post: Post; busy: string | null }) {
  const [rows, setRows] = useState(channels.rows);
  const [open, setOpen] = useState<string | null>(null);
  const [link, setLink] = useState<Record<string, string>>({});
  async function save(id: string, b: Partial<ChState>) {
    const r = await post<ChState>(`ch:${id}`, { action: "channel", channel: id, ...b });
    if (r) setRows((prev) => prev.map((x) => (x.id === id ? { ...x, state: r } : x)));
  }
  const done = rows.filter((r) => r.state.status === "done").length;
  const total = rows.filter((r) => r.state.status !== "skip").length;
  return (
    <>
      <p className="muted">{faNum(done)} از {faNum(total)} کانال انجام شده</p>
      <div className="grid">
        {rows.map((c) => {
          const ready = c.checks.every((x) => x.ok);
          return (
            <div key={c.id} className="card">
              <div className="card-head">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <strong>{c.name}</strong>
                  <div className="row" style={{ marginTop: 4 }}>
                    <span className="chip">{c.group}</span>
                    <span className={`chip ${c.impact === "زیاد" ? "ok" : c.impact === "متوسط" ? "info" : ""}`}>اثر {c.impact}</span>
                    <span className={`chip ${c.state.status === "done" ? "ok" : c.state.status === "doing" ? "warn" : ""}`}>{CH_STATUS[c.state.status]}</span>
                  </div>
                </div>
              </div>
              <p style={{ margin: 0 }}>{c.why}</p>
              {c.optional && <p className="muted" style={{ margin: 0 }}>{c.optional}</p>}
              {c.checks.length > 0 && (
                <ul style={{ margin: 0, paddingInlineStart: 0, listStyle: "none", display: "grid", gap: 4 }} aria-label="پیش‌نیازها">
                  {c.checks.map((x) => (
                    <li key={x.id} className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                      <span className={`dot ${x.ok ? "ok" : "bad"}`} style={{ marginTop: 7 }} aria-hidden="true" />
                      <span><span className="sr-only">{x.ok ? "آماده: " : "آماده نیست: "}</span>{x.detail}</span>
                    </li>
                  ))}
                </ul>
              )}
              <button type="button" className="btn sm" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}>
                {open === c.id ? "بستن راهنما" : "راهنمای قدم‌به‌قدم"}
              </button>
              {open === c.id && (
                <ol style={{ margin: 0, paddingInlineStart: 20, display: "grid", gap: 6 }}>
                  {c.steps.map((s, i) => <li key={i}>{s}</li>)}
                </ol>
              )}
              {c.state.profile_url && <a href={c.state.profile_url} target="_blank" rel="noreferrer">صفحه فروشگاه در {c.name}</a>}
              <div className="card-foot">
                {c.url && <a className="btn sm" href={c.url} target="_blank" rel="noreferrer">رفتن به {c.name}</a>}
                {canEdit && (
                  <label className="row" style={{ gap: 4 }}>
                    <span className="sr-only">وضعیت {c.name}</span>
                    <select value={c.state.status} disabled={busy === `ch:${c.id}`} onChange={(e) => save(c.id, { status: e.target.value as ChState["status"] })}>
                      {Object.entries(CH_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  </label>
                )}
                {!ready && c.state.status !== "done" && <span className="chip warn">پیش‌نیاز ناقص</span>}
              </div>
              {canEdit && c.state.status === "done" && !c.state.profile_url && (
                <div className="row">
                  <input type="url" dir="ltr" aria-label={`لینک صفحه فروشگاه در ${c.name}`} placeholder="https://…" value={link[c.id] || ""} onChange={(e) => setLink({ ...link, [c.id]: e.target.value })} />
                  <button type="button" className="btn sm" disabled={!link[c.id] || busy === `ch:${c.id}`} onClick={() => save(c.id, { profile_url: link[c.id] })}>ثبت لینک</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

function OutreachTab(props: {
  outreach: Out[]; platforms: Record<string, Platform>; statusFa: Record<string, string>; targets: { url: string; label: string }[];
  users: { id: number; name: string }[]; canEdit: boolean; post: Post; busy: string | null;
}) {
  const { platforms, statusFa, canEdit, post, busy } = props;
  const [rows, setRows] = useState(props.outreach);
  const [platform, setPlatform] = useState(Object.keys(platforms)[0]);
  const [topic, setTopic] = useState("");
  const [target, setTarget] = useState(props.targets[0]?.url || "");
  const [open, setOpen] = useState<number | null>(null);
  const [pub, setPub] = useState<Record<number, string>>({});
  const [copied, setCopied] = useState<number | null>(null);

  const put = (o: Out) => setRows((prev) => (prev.some((x) => x.id === o.id) ? prev.map((x) => (x.id === o.id ? o : x)) : [o, ...prev]));
  async function draft() {
    const r = await post<Out>("draft", { action: "draft", platform, topic, target_url: target });
    if (r) { put(r); setTopic(""); setOpen(r.id); }
  }
  async function act(o: Out, action: string, extra: Record<string, unknown> = {}) {
    const r = await post<Out>(`${action}:${o.id}`, { action, id: o.id, ...extra });
    if (r) put(r);
  }
  async function remove(o: Out) {
    if (await post(`remove:${o.id}`, { action: "remove", id: o.id })) setRows((prev) => prev.filter((x) => x.id !== o.id));
  }
  async function copy(o: Out) {
    await navigator.clipboard.writeText(`${o.title}\n\n${o.body}`).catch(() => {});
    setCopied(o.id); setTimeout(() => setCopied(null), 2000);
  }
  const live = rows.filter((r) => r.status === "live").length;

  return (
    <>
      <p className="muted">
        برای هر پلتفرم یک متن تازه (نه کپی متن سایت) با یک لینک طبیعی به صفحه‌ای از سایت نوشته می‌شود. به یک نفر سپرده می‌شود، و بعد از انتشار، لینک واقعی در آن صفحه بررسی می‌شود. {faNum(live)} لینک تأییدشده.
      </p>
      {canEdit && (
        <div className="card" style={{ marginBottom: 14 }}>
          <strong>متن تازه</strong>
          <div className="form-grid" style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
            <div className="field">
              <label htmlFor="of-pl">پلتفرم</label>
              <select id="of-pl" value={platform} onChange={(e) => setPlatform(e.target.value)}>
                {Object.entries(platforms).map(([k, p]) => <option key={k} value={k}>{p.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="of-tg">صفحه مقصد لینک</label>
              <select id="of-tg" value={target} onChange={(e) => setTarget(e.target.value)}>
                {props.targets.map((t) => <option key={t.url} value={t.url}>{t.label}</option>)}
              </select>
              {!props.targets.length && <span className="hint">کاتالوگ هنوز خوانده نشده؛ کار «کاتالوگ محصولات» را اجرا کنید.</span>}
            </div>
            <div className="field">
              <label htmlFor="of-tp">موضوع</label>
              <input id="of-tp" type="text" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="مثلاً: چطور گلس مناسب گوشی را انتخاب کنیم" />
            </div>
          </div>
          <div className="row">
            <button type="button" className="btn primary" disabled={busy === "draft" || topic.trim().length < 4 || !target} onClick={draft}>
              {busy === "draft" ? "در حال نوشتن… (تا یک دقیقه)" : "نوشتن با هوش مصنوعی"}
            </button>
          </div>
        </div>
      )}
      {!rows.length ? <div className="empty">هنوز متنی ساخته نشده.</div> : (
        <div style={{ display: "grid", gap: 10 }}>
          {rows.map((o) => (
            <div key={o.id} className="card">
              <div className="card-head">
                <button type="button" className="card-title" aria-expanded={open === o.id} onClick={() => setOpen(open === o.id ? null : o.id)}>
                  <strong>{o.title}</strong>
                  <small>{platforms[o.platform]?.name || o.platform} · {o.topic} · {formatJalaliDateTime(o.created)}</small>
                </button>
                <span className={`chip ${OUT_CHIP[o.status] || ""}`}>{statusFa[o.status] || o.status}</span>
                {o.status === "live" && o.nofollow ? <span className="chip warn">nofollow</span> : null}
              </div>
              {o.error && <div className="err" role="alert">{o.error}</div>}
              {open === o.id && (
                <>
                  <p className="muted" style={{ margin: 0 }}>لینک به: <a href={o.target_url} target="_blank" rel="noreferrer" dir="ltr">{o.target_url}</a></p>
                  <pre style={{ whiteSpace: "pre-wrap", margin: 0, fontFamily: "inherit", background: "var(--surface-2)", padding: 12, borderRadius: 8, maxHeight: 420, overflow: "auto" }}>{o.body}</pre>
                </>
              )}
              {o.published_url && <a href={o.published_url} target="_blank" rel="noreferrer" dir="ltr">{o.published_url}</a>}
              <div className="card-foot">
                <button type="button" className="btn sm" onClick={() => copy(o)}>{copied === o.id ? "کپی شد" : "کپی متن"}</button>
                {canEdit && (
                  <label className="row" style={{ gap: 4 }}>
                    <span className="muted">مسئول:</span>
                    <select value={o.assignee_id ?? ""} disabled={busy === `assign:${o.id}`} onChange={(e) => e.target.value && act(o, "assign", { assignee_id: Number(e.target.value) })}>
                      <option value="">انتخاب کنید</option>
                      {props.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                  </label>
                )}
                {canEdit && o.published_url && (
                  <button type="button" className="btn sm" disabled={busy === `verify:${o.id}`} onClick={() => act(o, "verify")}>{busy === `verify:${o.id}` ? "در حال بررسی…" : "بررسی لینک"}</button>
                )}
                {canEdit && <button type="button" className="btn sm danger" disabled={busy === `remove:${o.id}`} onClick={() => remove(o)}>حذف</button>}
              </div>
              {canEdit && o.status !== "live" && (
                <div className="row">
                  <input type="url" dir="ltr" aria-label="لینک صفحه منتشرشده" placeholder="لینک صفحه منتشرشده https://…" value={pub[o.id] ?? ""} onChange={(e) => setPub({ ...pub, [o.id]: e.target.value })} />
                  <button type="button" className="btn sm" disabled={!pub[o.id] || busy === `published:${o.id}`} onClick={() => act(o, "published", { url: pub[o.id] })}>
                    {busy === `published:${o.id}` ? "در حال بررسی…" : "ثبت و بررسی لینک"}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function AiTab(props: {
  readiness: Readiness; checks: Check[]; summary: Summary; prompts: string[]; engines: Record<string, string>; llms: string; domain: string;
  canEdit: boolean; post: Post; busy: string | null;
}) {
  const { readiness: rd, engines, canEdit, post, busy } = props;
  const [checks, setChecks] = useState(props.checks);
  const [sum, setSum] = useState(props.summary);
  const [prompt, setPrompt] = useState(props.prompts[0] || "");
  const [engine, setEngine] = useState(Object.keys(engines)[0]);
  const [mentioned, setMentioned] = useState(false);
  const [comps, setComps] = useState("");
  const [copied, setCopied] = useState(false);

  async function save() {
    const r = await post<{ id: number; summary: Summary }>("ai_record", { action: "ai_record", prompt, engine, mentioned, competitors: comps });
    if (r) {
      setChecks([{ id: r.id, prompt, engine, mentioned: mentioned ? 1 : 0, competitors: comps.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean).join("، "), user_name: "", ts: Date.now() / 1000 }, ...checks]);
      setSum(r.summary); setMentioned(false); setComps("");
    }
  }
  async function del(id: number) {
    const r = await post<{ summary: Summary }>(`ai_remove:${id}`, { action: "ai_remove", id });
    if (r) { setChecks((prev) => prev.filter((x) => x.id !== id)); setSum(r.summary); }
  }
  const items: [string, Ok | undefined][] = [["دسترسی ربات‌های هوش مصنوعی (robots.txt)", rd?.robots], ["فایل llms.txt", rd?.llms], ["داده ساخت‌یافته فروشگاه", rd?.org_schema], ["داده ساخت‌یافته سؤالات متداول", rd?.faq_schema]];

  return (
    <>
      <h2 style={{ fontSize: 16 }}>آیا هوش مصنوعی سایت را می‌خواند؟</h2>
      {!rd ? <div className="empty">هنوز بررسی نشده؛ «بررسی دوباره» را بزنید.</div> : (
        <ul style={{ listStyle: "none", padding: 0, display: "grid", gap: 6 }}>
          {items.map(([l, x]) => (
            <li key={l} className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
              <span className={`dot ${x?.ok ? "ok" : "bad"}`} style={{ marginTop: 7 }} aria-hidden="true" />
              <span><strong>{l}:</strong> {x?.detail}</span>
            </li>
          ))}
        </ul>
      )}
      <details style={{ margin: "8px 0 20px" }}>
        <summary>متن آماده llms.txt (برای تیم فرانت، در آدرس {props.domain}/llms.txt)</summary>
        <div className="row" style={{ margin: "8px 0" }}>
          <button type="button" className="btn sm" onClick={async () => { await navigator.clipboard.writeText(props.llms).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? "کپی شد" : "کپی"}</button>
        </div>
        <pre dir="auto" style={{ whiteSpace: "pre-wrap", background: "var(--surface-2)", padding: 12, borderRadius: 8, maxHeight: 360, overflow: "auto" }}>{props.llms}</pre>
      </details>

      <h2 style={{ fontSize: 16 }}>آیا هوش مصنوعی فروشگاه را پیشنهاد می‌دهد؟</h2>
      <div className="stats">
        <div className="stat"><b>{faNum(sum.asked)}</b><span>سؤال ثبت‌شده (۹۰ روز)</span></div>
        <div className={`stat ${sum.asked && sum.mentioned / sum.asked >= 0.3 ? "ok" : "warn"}`}><b>{sum.asked ? `${faNum(Math.round((sum.mentioned / sum.asked) * 100))}٪` : "—"}</b><span>دفعاتی که فروشگاه نام برده شد</span></div>
        {sum.engines.map((e) => <div key={e.id} className="stat"><b>{faNum(e.mentioned)}/{faNum(e.asked)}</b><span>{e.name}</span></div>)}
      </div>
      {sum.rivals.length > 0 && (
        <p>رقبایی که هوش مصنوعی بیشتر نام برده: {sum.rivals.map((r) => <span key={r.name} className="chip" style={{ marginInlineEnd: 4 }}>{r.name} ({faNum(r.n)})</span>)}</p>
      )}
      {canEdit && (
        <div className="card" style={{ marginBottom: 14 }}>
          <strong>ثبت نتیجه یک سؤال</strong>
          <p className="muted" style={{ margin: 0 }}>سؤال را در دستیار هوش مصنوعی بپرسید و ببینید فروشگاه نام برده می‌شود یا نه. سؤال‌های پیشنهادی از جستجوهای واقعی سرچ کنسول ساخته شده‌اند.</p>
          <div className="field">
            <label htmlFor="ai-q">سؤال</label>
            <input id="ai-q" type="text" list="ai-prompts" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
            <datalist id="ai-prompts">{props.prompts.map((p) => <option key={p} value={p} />)}</datalist>
          </div>
          <div className="row">
            <label className="row" style={{ gap: 4 }}>
              <span>دستیار:</span>
              <select value={engine} onChange={(e) => setEngine(e.target.value)}>{Object.entries(engines).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </label>
            <label className="row" style={{ gap: 4 }}>
              <input type="checkbox" checked={mentioned} onChange={(e) => setMentioned(e.target.checked)} />
              <span>فروشگاه نام برده شد</span>
            </label>
          </div>
          <div className="field">
            <label htmlFor="ai-c">فروشگاه‌هایی که به‌جایش نام برد (با کاما جدا کنید)</label>
            <input id="ai-c" type="text" value={comps} onChange={(e) => setComps(e.target.value)} />
          </div>
          <div className="row"><button type="button" className="btn primary" disabled={busy === "ai_record" || prompt.trim().length < 4} onClick={save}>ثبت</button></div>
        </div>
      )}
      {!checks.length ? <div className="empty">هنوز نتیجه‌ای ثبت نشده.</div> : (
        <div className="table-wrap">
          <table className="seo-table">
            <thead><tr><th>سؤال</th><th>دستیار</th><th>نام فروشگاه</th><th>رقبا</th><th>تاریخ</th>{canEdit && <th><span className="sr-only">حذف</span></th>}</tr></thead>
            <tbody>
              {checks.map((c) => (
                <tr key={c.id}>
                  <td>{c.prompt}</td><td>{engines[c.engine] || c.engine}</td>
                  <td><span className={`chip ${c.mentioned ? "ok" : "danger"}`}>{c.mentioned ? "آمد" : "نیامد"}</span></td>
                  <td>{c.competitors || "—"}</td><td>{formatJalaliDateTime(c.ts)}</td>
                  {canEdit && <td><button type="button" className="btn sm danger" disabled={busy === `ai_remove:${c.id}`} onClick={() => del(c.id)}>حذف</button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
