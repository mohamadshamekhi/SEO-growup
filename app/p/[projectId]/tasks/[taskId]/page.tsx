import { notFound } from "next/navigation";
import Link from "next/link";
import { project } from "@/lib/projects";
import { currentUser } from "@/lib/server/current-user";
import { one } from "@/lib/db";
import { role } from "@/lib/auth";
import { getTask, comments } from "@/lib/task-flow";
import { get as getAction } from "@/lib/growth-actions";
import { TaskClient } from "./task-client";
import { members } from "@/lib/action-assign";
import { jalaliYmd } from "@/lib/intl/jalali";

function dueIn(days: number): string {
  return jalaliYmd(Date.now() + days * 86400000);
}

export const dynamic = "force-dynamic";

export default async function TaskPage({ params }: { params: Promise<{ projectId: string; taskId: string }> }) {
  const { projectId, taskId } = await params;
  if (!project(projectId)) notFound();
  const t = getTask(Number(taskId));
  if (!t || t.project_id !== projectId) notFound();
  const user = await currentUser();
  const r = user ? role(user, projectId) : null;
  const a = t.action_id ? getAction(t.action_id) : null;
  const assignee = t.assignee_id ? one<{ name: string }>("SELECT name FROM users WHERE id=?", t.assignee_id)?.name || "" : "";
  const { brief, briefObj, ...task } = t;
  void brief;
  return (
    <div>
      <div className="page-head"><div className="head-title"><h1>{t.title}</h1></div></div>
      <p className="page-note"><Link href={`/p/${projectId}/tasks`}>همه کارها</Link>{a && <> · <Link href={`/p/${projectId}/today?a=${a.id}`}>کارت اصلی در «امروز چه کنم»</Link></>}</p>
      <TaskClient
        task={{ ...task, brief: briefObj, assignee }}
        draft={a ? a.draft : null}
        url={a?.url || ""}
        comments={comments(t.id)}
        isAssignee={!!user && t.assignee_id === user.id}
        canReview={r === "admin" || r === "editor"}
        members={members(projectId)}
        defaultDue={t.due || dueIn(3)}
      />
    </div>
  );
}
