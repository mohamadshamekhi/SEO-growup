import { NextRequest, NextResponse } from "next/server";
import { requireProjectAccess } from "@/lib/access";
import { one } from "@/lib/db";
import { project } from "@/lib/projects";
import { taskStep, assignExisting, type TaskOp } from "@/lib/task-flow";
import { logActivity } from "@/lib/activity";

export const dynamic = "force-dynamic";

/** start | check {i, done} | submit (assignee) · approve | reject {note} (editor/admin). Viewers may move only their own task. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = one<{ project_id: string }>("SELECT project_id FROM tasks WHERE id=?", Number(id));
  if (!t) return NextResponse.json({ error: "پیدا نشد" }, { status: 404 });
  const gate = requireProjectAccess(req, t.project_id, "view");
  if ("response" in gate) return gate.response;
  const p = project(t.project_id);
  if (!p) return NextResponse.json({ error: "پروژه پیدا نشد" }, { status: 404 });
  const body = await req.json().catch(() => ({})) as TaskOp | { op: "assign"; user_id: number; due?: string; priority?: "urgent" | "normal" | "low" };
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host;
  const proto = (req.headers.get("x-forwarded-proto") || req.nextUrl.protocol.replace(":", "")).split(",")[0].trim();
  try {
    const base = process.env.HUB_PUBLIC_URL || `${proto}://${host}`;
    const canReview = gate.role === "admin" || gate.role === "editor";
    if (body.op === "assign" && !canReview) return NextResponse.json({ error: "شما اجازه این کار را ندارید" }, { status: 403 });
    const task = body.op === "assign"
      ? await assignExisting(p, Number(id), Number(body.user_id), gate.user.name, { due: body.due, priority: body.priority }, base)
      : await taskStep(p, Number(id), gate.user, canReview, body, base);
    logActivity(t.project_id, gate.user.name, "POST", `${req.nextUrl.pathname}#${body.op}`);
    return NextResponse.json(task);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message || "خطا" }, { status: 400 });
  }
}
