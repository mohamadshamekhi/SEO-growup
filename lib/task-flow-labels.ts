// Client-safe labels/types for the task flow (task-flow.ts itself touches the DB).
export type Priority = "urgent" | "normal" | "low";
export const PRIORITY_FA: Record<Priority, string> = { urgent: "فوری", normal: "معمولی", low: "کم" };
export type TaskStatus = "todo" | "doing" | "review" | "done";
export const TASK_STATUS_FA: Record<TaskStatus, string> = { todo: "برای انجام", doing: "در حال انجام", review: "منتظر بررسی", done: "انجام و تأیید شد" };
export type TaskBrief = { problem: string; steps: { text: string; done: boolean }[]; acceptance: string[] };
