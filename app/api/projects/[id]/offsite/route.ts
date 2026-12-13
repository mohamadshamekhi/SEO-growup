// Off-site growth tab: listing channels, off-site articles (outreach) and AI-search checks.
// One POST with an `action`, like the other small tabs. Checks run as the "offsite" job.
import { NextRequest, NextResponse } from "next/server";
import { requireProjectAccess } from "@/lib/access";
import { logActivity } from "@/lib/activity";
import { enqueue } from "@/lib/jobs/queues";
import { project } from "@/lib/projects";
import { overview, setState } from "@/lib/offsite/channels";
import * as outreach from "@/lib/offsite/outreach";
import * as ai from "@/lib/offsite/ai-search";
import { createTask } from "@/lib/task-flow";
import { runLocal } from "@/lib/offsite/local";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: pid } = await params;
  const gate = requireProjectAccess(req, pid, "view");
  if ("response" in gate) return gate.response;
  const p = project(pid)!;
  return NextResponse.json({
    channels: overview(pid), outreach: outreach.list(pid), ai: { readiness: ai.readiness(pid), checks: ai.checks(pid), summary: ai.summary(pid), prompts: ai.prompts(p) },
  });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: pid } = await params;
  const gate = requireProjectAccess(req, pid, "edit");
  if ("response" in gate) return gate.response;
  const p = project(pid)!;
  const b = await req.json().catch(() => ({}));
  const id = Number(b.id) || 0;
  try {
    let out: unknown;
    switch (b.action) {
      case "check": out = { queued: enqueue({ project: pid, kind: "offsite", user: gate.user.name }) }; break;
      case "channel": out = setState(pid, String(b.channel), b); break;
      case "draft": out = await outreach.draft(p, String(b.platform), String(b.topic || ""), String(b.target_url || "")); break;
      case "edit": out = outreach.edit(pid, id, b); break;
      case "assign": out = outreach.assign(pid, id, Number(b.assignee_id), gate.user.name); break;
      case "published": out = await outreach.published(p, id, String(b.url || "")); break;
      case "verify": out = await outreach.verify(p, id); break;
      case "remove": outreach.remove(pid, id); out = { ok: true }; break;
      case "ai_record": out = { id: ai.record(pid, b, gate.user.name), summary: ai.summary(pid) }; break;
      case "local_check": out = await runLocal(p); break;
      case "task": {
        const steps = (Array.isArray(b.steps) ? b.steps : []).map((x: unknown) => ({ text: String(x).slice(0, 300), done: false })).slice(0, 10);
        if (!String(b.title || "").trim() || !steps.length) throw new Error("عنوان و مراحل کار لازم است");
        out = { id: createTask(pid, gate.user.name, String(b.title), {
          problem: String(b.problem || "").slice(0, 600), steps,
          acceptance: (Array.isArray(b.acceptance) ? b.acceptance : []).map((x: unknown) => String(x).slice(0, 300)).slice(0, 6),
        }, String(b.ref || "").slice(0, 300)) };
        break;
      }
      case "ai_remove": ai.removeCheck(pid, id); out = { ok: true, summary: ai.summary(pid) }; break;
      default: return NextResponse.json({ error: "عملیات ناشناخته" }, { status: 400 });
    }
    logActivity(pid, gate.user.name, "POST", req.nextUrl.pathname);
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
