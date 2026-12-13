"use client";
import { useState } from "react";
import { api, ApiError } from "@/lib/client/api";

type Rule = { match: string; level: "high" | "low" };
const LEVEL: Record<Rule["level"], string> = { high: "سود زیاد", low: "سود کم" };

/** Bulk profit levels by a word in the product name or brand, so hundreds of products don't need setting one by one. */
export function MarginRules({ projectId, initial, canEdit }: { projectId: string; initial: Rule[]; canEdit: boolean }) {
  const [rules, setRules] = useState(initial);
  const [match, setMatch] = useState("");
  const [level, setLevel] = useState<Rule["level"]>("high");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function save(next: Rule[]) {
    setBusy(true); setErr("");
    try {
      const r = await api<{ rules: Rule[] }>(`/api/projects/${projectId}/funnel`, { method: "POST", body: { action: "margin_rules", rules: next } });
      setRules(r.rules);
      setMatch("");
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "خطا");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: 8 }}>
      <p className="muted small" style={{ margin: 0 }}>
        هر محصولی که این کلمه در نام یا برندش باشد این سطح سود را می‌گیرد (مگر برای خودش جدا تنظیم شده باشد). محصولات پرسود در استوری روزانه، پیشنهادها و کلمه‌ها جلوتر می‌آیند.
      </p>
      {err && <div className="err" role="alert">{err}</div>}
      {rules.length > 0 && (
        <div className="row">
          {rules.map((r) => (
            <span key={r.match} className={`chip ${r.level === "high" ? "ok" : "warn"}`}>
              «{r.match}»: {LEVEL[r.level]}
              {canEdit && (
                <button type="button" className="chip-x" aria-label={`حذف قانون ${r.match}`} disabled={busy} onClick={() => save(rules.filter((x) => x.match !== r.match))}>×</button>
              )}
            </span>
          ))}
        </div>
      )}
      {canEdit && (
        <div className="row">
          <label className="sr-only" htmlFor="mr-match">کلمه در نام یا برند</label>
          <input id="mr-match" type="text" placeholder="مثلاً: قاب، Anker، محافظ لنز" value={match} onChange={(e) => setMatch(e.target.value)} />
          <label className="sr-only" htmlFor="mr-level">سطح سود</label>
          <select id="mr-level" value={level} onChange={(e) => setLevel(e.target.value as Rule["level"])}>
            <option value="high">سود زیاد</option>
            <option value="low">سود کم</option>
          </select>
          <button type="button" className="btn sm" disabled={busy || match.trim().length < 2} onClick={() => save([...rules, { match: match.trim(), level }])}>افزودن</button>
        </div>
      )}
    </div>
  );
}
