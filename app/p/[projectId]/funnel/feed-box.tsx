"use client";
import { useState, useSyncExternalStore } from "react";
import { api, ApiError } from "@/lib/client/api";

const FILES: [string, string, string][] = [
  ["google.xml", "Google Merchant Center", "در Merchant Center: Products ← Add products ← Add from a file ← Enter a link to your file"],
  ["products.csv", "ایمالز و سایر مقایسه‌گرها", "اگر ایمالز یا سرویس دیگری لینک فایل محصولات خواست، همین لینک را بدهید"],
  ["products.json", "فرمت عمومی JSON", "برای اتصال‌های دیگر"],
];

export function FeedBox({ projectId, token: initial, canEdit }: { projectId: string; token: string; canEdit: boolean }) {
  const [token, setToken] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState("");
  const origin = useSyncExternalStore(() => () => {}, () => window.location.origin, () => "");

  async function make() {
    if (token && !window.confirm("لینک‌های قبلی از کار می‌افتند. ادامه می‌دهید؟")) return;
    setBusy(true); setErr("");
    try {
      const r = await api<{ token: string }>(`/api/projects/${projectId}/funnel`, { method: "POST", body: { action: "feed" } });
      setToken(r.token);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "خطا");
    } finally {
      setBusy(false);
    }
  }
  async function copy(u: string) {
    await navigator.clipboard.writeText(u).catch(() => {});
    setCopied(u); setTimeout(() => setCopied(""), 2000);
  }

  return (
    <div style={{ display: "grid", gap: 8 }}>
      {err && <div className="err" role="alert">{err}</div>}
      {token && FILES.map(([f, name, how]) => {
        const u = `${origin}/feed/${token}/${f}`;
        return (
          <div key={f} className="row" style={{ alignItems: "flex-start" }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <strong className="small">{name}</strong>
              <div className="mono ltr small" style={{ wordBreak: "break-all" }}>{u}</div>
              <div className="muted small">{how}</div>
            </div>
            <button type="button" className="btn sm" onClick={() => copy(u)}>{copied === u ? "کپی شد" : "کپی لینک"}</button>
          </div>
        );
      })}
      {canEdit && (
        <div className="row">
          <button type="button" className={`btn sm ${token ? "" : "primary"}`} disabled={busy} onClick={make}>
            {busy ? "در حال ساخت…" : token ? "ساخت لینک تازه (لینک قبلی باطل می‌شود)" : "ساخت لینک فید"}
          </button>
        </div>
      )}
    </div>
  );
}
