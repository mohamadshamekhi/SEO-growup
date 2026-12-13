"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/client/api";
import { faNum } from "@/lib/intl/fa";
import { formatJalaliDateTime } from "@/lib/intl/jalali";
import { DraftView } from "@/components/DraftView";
import { PRIORITY_FA, TASK_STATUS_FA, type TaskBrief, type TaskStatus, type Priority } from "@/lib/task-flow-labels";

type Task = { id: number; title: string; status: TaskStatus; priority: Priority; due: string; assigned_by: string; review_note: string; brief: TaskBrief; assignee: string };
type Comment = { id: number; user_name: string; body: string; ts: number };

const STATUS_CHIP: Record<TaskStatus, string> = { todo: "", doing: "info", review: "warn", done: "good" };
const fa = (s: string) => s.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);

export function TaskClient({ task: init, draft, url, comments: initC, isAssignee, canReview, members, defaultDue }: {
  task: Task; draft: Record<string, unknown> | null; url: string; comments: Comment[]; isAssignee: boolean; canReview: boolean;
  members: { id: number; name: string }[]; defaultDue: string;
}) {
  const [who, setWho] = useState("");
  const [due, setDue] = useState(defaultDue);
  const [prio, setPrio] = useState<Priority>(init.priority || "normal");
  const router = useRouter();
  const [t, setT] = useState(init);
  const [cs, setCs] = useState(initC);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [comment, setComment] = useState("");
  const canWork = (isAssignee || canReview) && t.status !== "done";
  const doneSteps = t.brief.steps.filter((s) => s.done).length;

  async function step(body: Record<string, unknown>, key: string) {
    setBusy(key); setErr("");
    try {
      const n = await api<{ status: TaskStatus; review_note: string; briefObj: TaskBrief; due: string; priority: Priority; assigned_by: string }>(`/api/tasks/${t.id}/step`, { method: "POST", body });
      setT((x) => ({ ...x, status: n.status, review_note: n.review_note, brief: n.briefObj, due: n.due, priority: n.priority, assigned_by: n.assigned_by, assignee: body.op === "assign" ? members.find((m) => m.id === Number(body.user_id))?.name || x.assignee : x.assignee }));
      if (body.op === "assign") setWho("");
      if (body.op === "reject") setNote("");
      router.refresh();
    } catch (e) { setErr(e instanceof ApiError ? e.message : "خطا"); } finally { setBusy(""); }
  }

  async function addComment(e: React.FormEvent) {
    e.preventDefault();
    if (!comment.trim()) return;
    setBusy("c"); setErr("");
    try {
      await api(`/api/tasks/${t.id}/comments`, { method: "POST", body: { body: comment } });
      setCs((x) => [...x, { id: Date.now(), user_name: "شما", body: comment, ts: Date.now() / 1000 }]);
      setComment("");
    } catch (e) { setErr(e instanceof ApiError ? e.message : "خطا"); } finally { setBusy(""); }
  }

  return (
    <div className="task-page">
      <div className="panel">
        <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <span className={`chip ${STATUS_CHIP[t.status]}`}>{TASK_STATUS_FA[t.status]}</span>
          <span className={`chip ${t.priority === "urgent" ? "bad" : ""}`}>اولویت: {PRIORITY_FA[t.priority]}</span>
          <span className="chip">مهلت: {t.due ? fa(t.due) : "ندارد"}</span>
          <span className="muted small">مسئول: {t.assignee || "—"} · اساین توسط: {t.assigned_by || "—"}</span>
        </div>
        {url && <p className="ltr mono small seo-url" style={{ marginTop: 8 }}>{decodeURIComponent(url)}</p>}
      </div>

      {canReview && t.status !== "done" && (
        <div className="panel row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <strong className="small">{t.assignee ? "تغییر مسئول" : "اساین به"}</strong>
          <select aria-label="مسئول" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">انتخاب نفر...</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <input className="ltr" style={{ width: 110 }} aria-label="مهلت (شمسی)" value={due} onChange={(e) => setDue(e.target.value)} />
          <select aria-label="اولویت" value={prio} onChange={(e) => setPrio(e.target.value as Priority)}>
            {(Object.entries(PRIORITY_FA) as [Priority, string][]).map(([k, l]) => <option key={k} value={k}>اولویت {l}</option>)}
          </select>
          <button type="button" className="btn primary sm" disabled={!!busy || !who} onClick={() => step({ op: "assign", user_id: Number(who), due: due.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))), priority: prio }, "assign")}>
            {busy === "assign" ? "در حال ارسال..." : "اساین و اطلاع در تلگرام"}
          </button>
        </div>
      )}
      {t.review_note && t.status !== "done" && <div className="panel work-problem" role="alert"><strong>برگشت برای اصلاح: </strong>{t.review_note}</div>}
      {err && <div className="err" role="alert">{err}</div>}

      {t.brief.problem && <div className="panel"><h2 className="small-h">مشکل چیست</h2><p className="work-problem">{t.brief.problem}</p></div>}

      <div className="panel">
        <h2 className="small-h">چک‌لیست کار ({faNum(doneSteps)} از {faNum(t.brief.steps.length)})</h2>
        <ul className="task-steps">
          {t.brief.steps.map((s, i) => (
            <li key={i}>
              <label>
                <input type="checkbox" checked={s.done} disabled={!canWork || !!busy} onChange={(e) => step({ op: "check", i, done: e.target.checked }, `s${i}`)} />
                <span className={s.done ? "work-done" : ""}>{s.text}</span>
              </label>
            </li>
          ))}
        </ul>
        <h2 className="small-h" style={{ marginTop: 12 }}>معیار پذیرش (قبل از تحویل چک کنید)</h2>
        <ul className="task-accept">{t.brief.acceptance.map((x, i) => <li key={i}>{x}</li>)}</ul>
        <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: "wrap" }}>
          {canWork && t.status === "todo" && <button type="button" className="btn" disabled={!!busy} onClick={() => step({ op: "start" }, "start")}>شروع کردم</button>}
          {canWork && (t.status === "todo" || t.status === "doing") && (
            <button type="button" className="btn primary" disabled={!!busy || doneSteps < t.brief.steps.length} title={doneSteps < t.brief.steps.length ? "اول همه مراحل چک‌لیست را تیک بزنید" : ""} onClick={() => step({ op: "submit" }, "submit")}>
              {busy === "submit" ? "در حال تحویل..." : "تحویل برای بررسی"}
            </button>
          )}
        </div>
        {canReview && t.status === "review" && (
          <div className="review-box">
            <strong>بررسی کار</strong>
            <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: "wrap" }}>
              <button type="button" className="btn primary" disabled={!!busy} onClick={() => step({ op: "approve" }, "approve")}>{busy === "approve" ? "..." : "تأیید و بستن کار"}</button>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="چه چیزی باید اصلاح شود" aria-label="توضیح اصلاح" style={{ flex: 1, minWidth: 220 }} />
              <button type="button" className="btn" disabled={!!busy || !note.trim()} onClick={() => step({ op: "reject", note }, "reject")}>برگرداندن برای اصلاح</button>
            </div>
          </div>
        )}
      </div>

      {draft && <div className="panel"><h2 className="small-h">متن آماده (همین را استفاده کنید)</h2><DraftView draft={draft} /></div>}

      <div className="panel">
        <h2 className="small-h">گفتگو و گزارش کار</h2>
        {!cs.length && <p className="muted small">هنوز پیامی نیست. نتیجه کار، لینک یا سؤال را اینجا بنویسید.</p>}
        <ul className="task-comments">
          {cs.map((c) => <li key={c.id}><strong>{c.user_name}</strong> <span className="muted small">{formatJalaliDateTime(c.ts * 1000)}</span><p>{c.body}</p></li>)}
        </ul>
        {(isAssignee || canReview) && (
          <form onSubmit={addComment} className="row" style={{ gap: 8 }}>
            <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="پیام یا گزارش" aria-label="پیام" style={{ flex: 1 }} />
            <button type="submit" className="btn" disabled={busy === "c" || !comment.trim()}>ارسال</button>
          </form>
        )}
      </div>
    </div>
  );
}
