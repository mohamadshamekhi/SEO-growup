import { NextRequest, NextResponse } from "next/server";
import { requireProjectAccess } from "@/lib/access";
import { one, run } from "@/lib/db";
import { logActivity } from "@/lib/activity";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tid = Number(id);
  const t = one<{ project_id: string; assignee_id: number | null }>("SELECT project_id, assignee_id FROM tasks WHERE id=?", tid);
  if (!t) return NextResponse.json({ error: "پیدا نشد" }, { status: 404 });

  // The assignee may comment on their own task even with view-only access (report results, ask for help).
  const gate = requireProjectAccess(req, t.project_id, "view");
  if ("response" in gate) return gate.response;
  if (gate.role === "viewer" && t.assignee_id !== gate.user.id) return NextResponse.json({ error: "شما اجازه این کار را ندارید" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const text = String(body.body || "").trim().slice(0, 2000);
  if (!text) return NextResponse.json({ error: "متن لازم است" }, { status: 400 });

  run("INSERT INTO comments(task_id,user_name,body,ts) VALUES (?,?,?,?)", tid, gate.user.name, text, Date.now() / 1000);
  logActivity(t.project_id, gate.user.name, "POST", req.nextUrl.pathname);
  return NextResponse.json({ ok: true });
}
