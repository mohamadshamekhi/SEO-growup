import { NextRequest, NextResponse } from "next/server";
import { requireProjectAccess } from "@/lib/access";
import { project } from "@/lib/projects";
import { get } from "@/lib/campaigns";
import { approveAndSend } from "@/lib/campaign-telegram";
import { logActivity } from "@/lib/activity";

export const dynamic = "force-dynamic";

/** Approves the campaign and sends it to the project's Telegram group. Nothing is approved if the send fails. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = get(Number(id));
  if (!c) return NextResponse.json({ error: "پیدا نشد" }, { status: 404 });
  const gate = requireProjectAccess(req, c.project_id, "edit");
  if ("response" in gate) return gate.response;
  const p = project(c.project_id);
  if (!p) return NextResponse.json({ error: "پروژه پیدا نشد" }, { status: 404 });

  try {
    const approval = await approveAndSend(p, c.id, gate.user.name);
    logActivity(c.project_id, gate.user.name, "POST", req.nextUrl.pathname);
    return NextResponse.json({ approval });
  } catch (e) {
    return NextResponse.json({ error: `ارسال به تلگرام نشد: ${(e as Error).message || "خطا"}` }, { status: 502 });
  }
}
