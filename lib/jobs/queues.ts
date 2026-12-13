// In-memory job queues, replacing Python's three `queue.Queue()` objects + `threading.Lock`.
// Node is single-threaded, so a real lock is unnecessary here — plain arrays plus async
// worker loops give the same three-lane separation (general / writes / competitor reads)
// without needing Redis or a queue library.
//
// IMPORTANT: this module's mutable state lives on `globalThis`, not as a plain module-level
// `const`. Next.js's Route Handlers run through its own bundled module graph, separate from
// the one server.ts's plain `tsx`-executed imports resolve to — so a normal module-level
// singleton silently ends up as two different objects, and API routes would never see jobs
// the scheduler/workers (started from server.ts) actually ran. Verified by hand: a plain
// module-level `state` showed 0 history entries from a route handler right after server.ts's
// own import of the same file pushed one. `globalThis` is the one thing both module
// instances actually share within the same OS process.
//
// Every job kind dispatches to a real, ported module now (uptime/audit/catalog/gsc/speed/
// watch/kwgap/prices/report/apply/undo/index/articles/recheck) — an unknown kind still
// records a real `runs` row with status='error' rather than faking success.
import { autoDiscover } from "../rivals";
import { afterIndexCheck, bingKey } from "../indexing-auto";
import { measure as measureActions } from "../growth-actions";
import { run, one, q, now as dbNow } from "../db";
import { project } from "../projects";
import { ping } from "../tools";
import { pull as gscPull } from "../gsc";
import { pull as gaPull, saveError as gaSaveError } from "../ga";
import { runSpeed } from "../pagespeed";
import { audit, saveAudit } from "../crawl";
import { runKwgap } from "../kwgap";
import { applyFixes } from "../adapters";
import { runCatalog } from "../catalog";
import { undoBatch, watch as policyWatch } from "../policy";
import { dropFailed, track as trackKeywords } from "../keywords";
import { check as checkPrices } from "../prices";
import { autoWrite, autoWriteFixes, planWeek, weekPlanned } from "../content";
import { notify, processQueue, tgConfig, tgSend } from "../publisher";
import { runIndex, runWatches, runReport } from "../extras";
import { syncArticles, refreshIdeas, autoQueue } from "../planner";
import { runReminders } from "../reminders";
import { syncBacklinks } from "../backlinks";
import { runLocal } from "../offsite/local";
import { runStories } from "../stories";
import { weeklyMessage } from "../weekly-message";
import { runRoadmap } from "../roadmap";
import { jalaliToday } from "../planner";
import { jalaliStr } from "../reminder-messages";
import { runChecks as offsiteChecks } from "../offsite/channels";
import { runReadiness } from "../offsite/ai-search";
import { recheckAll } from "../offsite/outreach";

export type Job = { project: string; kind: string; auto?: boolean; ids?: number[]; user?: string; [k: string]: unknown };

export type Lane = "jobs" | "writeJobs" | "readJobs";

export type RunningSlot = (Job & { started: number; done: number; total: number; message: string }) | null;

type GlobalJobState = {
  lanes: Record<Lane, Job[]>;
  state: { current: RunningSlot; writing: RunningSlot; reading: RunningSlot; queued: Job[]; history: (Job & { finished: number; status: string })[] };
  workersStarted: Set<Lane>;
};

const g = globalThis as unknown as { __growthHubJobs?: GlobalJobState };

if (!g.__growthHubJobs) {
  g.__growthHubJobs = {
    lanes: { jobs: [], writeJobs: [], readJobs: [] },
    state: { current: null, writing: null, reading: null, queued: [], history: [] },
    workersStarted: new Set(),
  };
}

const shared = g.__growthHubJobs;
export const state = shared.state;
const lanes = shared.lanes;

const HISTORY_MAX = 30;

function laneFor(kind: string): Lane {
  if (kind === "apply" || kind === "undo" || kind === "write_content" || kind === "write_fixes" || kind === "content") return "writeJobs";
  if (kind === "kwgap") return "readJobs";
  return "jobs";
}

export function enqueue(job: Job): boolean {
  // Dedupe against anything already queued for the same (project, kind) — same spirit as
  // server.py's enqueue(), without the lock since nothing else can interleave here.
  if (state.queued.some((j) => j.project === job.project && j.kind === job.kind)) return false;
  state.queued.push(job);
  lanes[laneFor(job.kind)].push(job);
  return true;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runJob(job: Job, rid: number | bigint, progress: (done: number, total: number, message: string) => void): Promise<{ status: "ok" | "error"; summary?: unknown; error?: string }> {
  if (job.kind === "uptime") {
    const p = project(job.project);
    if (!p) return { status: "error", error: "پروژه پیدا نشد" };
    const r = await ping(p);
    return { status: "ok", summary: r };
  }
  if (job.kind === "gsc") {
    const p = project(job.project);
    if (!p) return { status: "error", error: "پروژه پیدا نشد" };
    try {
      const r = await gscPull(p);
      trackKeywords(p.id);
      // growth.measure()/funnel.measure_tests()/oos_propose() that the Python scheduler
      // also runs after a GSC pull are Phase 5e — not run here yet, so policy.watch() below
      // currently only sees whatever `impact`/`experiments` rows already exist (from the
      // Python app's own prior runs), not fresh ones from this pull.
      // GA is optional; a GSC-only pull still counts as ok — but keep GA's error visible (Connections page / Sales banner).
      try { await gaPull(p); } catch (e) { gaSaveError(p.id, String((e as Error).message || e)); }
      // Fresh Search Console numbers: score growth actions published 14+ days ago.
      try { measureActions(p.id); } catch (e) { console.error("[growth.measure]", e); }
      try {
        // ga.trackingAlerts()/funnel.paidOosAlerts() would normally be sent here too
        // (Telegram, via hub/publisher.py — Phase 5e); logged instead of silently dropped.
        const alerts = await policyWatch(p);
        for (const text of alerts) console.log(`[alert:${p.id}]`, text);
      } catch (e) { console.error("[policy.watch]", e); }
      return { status: "ok", summary: r };
    } catch (e) {
      return { status: "error", error: String((e as Error).message || e).slice(0, 500) };
    }
  }
  if (job.kind === "audit") {
    const p = project(job.project);
    if (!p) return { status: "error", error: "پروژه پیدا نشد" };
    try {
      const result = await audit(p, (k) => progress(k.done ?? 0, k.total ?? 0, k.message ?? ""), !!job.only_open);
      saveAudit(job.project, Number(rid), result);
      run("UPDATE runs SET score=? WHERE id=?", result.score, rid);
      return { status: "ok", summary: result.summary };
    } catch (e) {
      return { status: "error", error: String((e as Error).message || e).slice(0, 500) };
    }
  }
  if (job.kind === "catalog") {
    const p = project(job.project);
    if (!p) return { status: "error", error: "پروژه پیدا نشد" };
    try {
      const r = await runCatalog(p, progress);
      return { status: "ok", summary: r };
    } catch (e) {
      return { status: "error", error: String((e as Error).message || e).slice(0, 500) };
    }
  }
  if (job.kind === "undo") {
    const r = await undoBatch(job.project, (job.ids as number[]) || [], progress);
    return { status: "ok", summary: r };
  }
  if (job.kind === "apply") {
    const p = project(job.project);
    if (!p) return { status: "error", error: "پروژه پیدا نشد" };
    try {
      const r = await applyFixes(p, (job.ids as number[]) || [], (job.user as string) || "", progress);
      return { status: "ok", summary: r };
    } catch (e) {
      return { status: "error", error: String((e as Error).message || e).slice(0, 500) };
    }
  }
  if (job.kind === "kwgap") {
    const p = project(job.project);
    if (!p) return { status: "error", error: "پروژه پیدا نشد" };
    try {
      const r = await runKwgap(p, progress);
      dropFailed(p.id, r.failed);
      return { status: "ok", summary: r };
    } catch (e) {
      return { status: "error", error: String((e as Error).message || e).slice(0, 500) };
    }
  }
  if (job.kind === "prices") {
    const p = project(job.project);
    if (!p) return { status: "error", error: "پروژه پیدا نشد" };
    try {
      const r = await checkPrices(p, progress);
      return { status: "ok", summary: r };
    } catch (e) {
      return { status: "error", error: String((e as Error).message || e).slice(0, 500) };
    }
  }
  if (job.kind === "content") {
    // Scheduled content pipeline: plan next week's posts once (from Thursday on), write what's
    // queued with AI, push article drafts to the site UNPUBLISHED, and send the team its
    // ready-to-post tasks on Telegram (capped per run). Nothing is published on the site.
    const p = project(job.project);
    if (!p) return { status: "error", error: "پروژه پیدا نشد" };
    const steps: string[] = [];
    try {
      const dow = new Date().getDay(); // Thu=4, Fri=5, Sat=6
      if ((dow === 4 || dow === 5) && !weekPlanned(p.id)) steps.push(`برنامه هفته: ${planWeek(p).length} پست`);
      progress(0, 3, "انتخاب موضوع مقاله");
      const aq = await autoQueue(p);
      if (aq.queued) steps.push(`موضوع جدید در صف: ${aq.queued}`);
      else if (aq.no_ideas) steps.push("ایده‌ای برای مقاله نبود (کلمات هدف، Search Console یا کاتالوگ را بررسی کنید)");
      progress(1, 3, "نوشتن محتوای در صف");
      const w = await autoWrite(p.id, undefined, Number(job.limit) || 4);
      steps.push(`نوشته شد: ${w.written}${w.errors.length ? ` (خطا: ${w.errors.join("؛ ").slice(0, 200)})` : ""}`);
      progress(2, 3, "ثبت پیش‌نویس و ارسال تلگرام");
      const q2 = await processQueue(p);
      steps.push(`پیش‌نویس روی سایت: ${q2.drafted}، پیام تلگرام: ${q2.messages}`);
      return { status: w.errors.length && !w.written && !q2.drafted ? "error" : "ok", summary: { steps }, error: w.errors.length ? w.errors.join("؛ ").slice(0, 500) : undefined };
    } catch (e) {
      return { status: "error", error: String((e as Error).message || e).slice(0, 500), summary: { steps } };
    }
  }
  if (job.kind === "write_content") {
    try {
      const r = await autoWrite(job.project, undefined, Number(job.limit) || 5);
      return { status: r.errors.length && !r.written ? "error" : "ok", summary: r, error: r.errors.join("؛ ").slice(0, 500) || undefined };
    } catch (e) {
      return { status: "error", error: String((e as Error).message || e).slice(0, 500) };
    }
  }
  if (job.kind === "write_fixes") {
    try {
      const r = await autoWriteFixes(job.project, Number(job.limit) || 10);
      return { status: r.errors.length && !r.written ? "error" : "ok", summary: r, error: r.errors.join("؛ ").slice(0, 500) || undefined };
    } catch (e) {
      return { status: "error", error: String((e as Error).message || e).slice(0, 500) };
    }
  }
  if (job.kind === "speed") {
    const p = project(job.project);
    if (!p) return { status: "error", error: "پروژه پیدا نشد" };
    try {
      const r = await runSpeed(p, progress);
      return { status: "ok", summary: r };
    } catch (e) {
      return { status: "error", error: String((e as Error).message || e).slice(0, 500) };
    }
  }
  if (job.kind === "recheck") {
    // Same crawl, but only_open=true — rereads just the pages that already have an open
    // issue instead of the whole site. Recorded under its own kind so "last recheck" and
    // "last full audit" don't get mixed up in schedule.ts's lastTimes().
    const p = project(job.project);
    if (!p) return { status: "error", error: "پروژه پیدا نشد" };
    try {
      const result = await audit(p, (k) => progress(k.done ?? 0, k.total ?? 0, k.message ?? ""), true);
      const fixed = saveAudit(job.project, Number(rid), result);
      return { status: "ok", summary: { ...result.summary, fixed } };
    } catch (e) {
      return { status: "error", error: String((e as Error).message || e).slice(0, 500) };
    }
  }
  if (job.kind === "index") {
    const p = project(job.project);
    if (!p) return { status: "error", error: "پروژه پیدا نشد" };
    try {
      const r = await runIndex(p, progress, !!job.only_open);
      // Then: resubmit sitemap if changed, IndexNow for changed URLs, Telegram not-indexed report.
      const auto = job.only_open ? [] : await afterIndexCheck(p);
      return { status: "ok", summary: { ...r, auto } };
    } catch (e) {
      return { status: "error", error: String((e as Error).message || e).slice(0, 500) };
    }
  }
  if (job.kind === "watch") {
    const p = project(job.project);
    if (!p) return { status: "error", error: "پروژه پیدا نشد" };
    try {
      // Find rival sites/pages first so new important pages get watched without anyone adding them.
      let auto: Awaited<ReturnType<typeof autoDiscover>> | null = null;
      try { auto = await autoDiscover(p); } catch (e) { console.error("[watch.autoDiscover]", e); }
      const r = { ...(await runWatches(p, progress)), auto };
      return { status: "ok", summary: r };
    } catch (e) {
      return { status: "error", error: String((e as Error).message || e).slice(0, 500) };
    }
  }
  if (job.kind === "articles") {
    const p = project(job.project);
    if (!p) return { status: "error", error: "پروژه پیدا نشد" };
    try {
      const synced = await syncArticles(p);
      const ideas = refreshIdeas(p);
      return { status: "ok", summary: { ...synced, ...ideas } };
    } catch (e) {
      return { status: "error", error: String((e as Error).message || e).slice(0, 500) };
    }
  }
  if (job.kind === "report") {
    const p = project(job.project);
    if (!p) return { status: "error", error: "پروژه پیدا نشد" };
    try {
      const prev = one<{ data: string }>("SELECT data FROM reports WHERE project_id=? ORDER BY id DESC LIMIT 1", p.id);
      const r = runReport(p);
      const sent = await notify(p, "reports", weeklyMessage(p, r, prev ? JSON.parse(prev.data) : {}, dbNow()));
      return { status: "ok", summary: { ...r, telegram: sent } };
    } catch (e) {
      return { status: "error", error: String((e as Error).message || e).slice(0, 500) };
    }
  }
  if (job.kind === "stories") {
    const p = project(job.project);
    if (!p) return { status: "error", error: "پروژه پیدا نشد" };
    try {
      return { status: "ok", summary: await runStories(p) };
    } catch (e) {
      return { status: "error", error: String((e as Error).message || e).slice(0, 500) };
    }
  }
  if (job.kind === "roadmap") {
    const p = project(job.project);
    if (!p) return { status: "error", error: "پروژه پیدا نشد" };
    if (!tgConfig(p.id)) return { status: "ok", summary: { sent: false, skipped: "تلگرام این پروژه تنظیم نشده" } };
    try {
      return { status: "ok", summary: await runRoadmap(p, (t) => tgSend(p.id, t), jalaliStr(jalaliToday(dbNow()))) };
    } catch (e) {
      return { status: "error", error: String((e as Error).message || e).slice(0, 500) };
    }
  }
  if (job.kind === "offsite") {
    const p = project(job.project);
    if (!p) return { status: "error", error: "پروژه پیدا نشد" };
    try {
      const c = await offsiteChecks(p);
      const r = await runReadiness(p);
      const l = await recheckAll(p);
      let backlinks: unknown = "بدون کلید بینگ";
      if (bingKey(p.id)) { try { backlinks = await syncBacklinks(p); } catch (e) { backlinks = String((e as Error).message).slice(0, 120); } }
      let local: unknown;
      try { local = (await runLocal(p)).score; } catch (e) { local = String((e as Error).message).slice(0, 120); }
      const ok = Object.entries(c).filter(([k, v]) => k !== "at" && typeof v === "object" && v.ok).length;
      return { status: "ok", summary: { checks_ok: ok, ai_blocked: r.robots.blocked.length, llms: r.llms.ok, links_checked: l.checked, links_live: l.live, backlinks, local } };
    } catch (e) {
      return { status: "error", error: String((e as Error).message || e).slice(0, 500) };
    }
  }
  if (job.kind === "reminders") {
    const p = project(job.project);
    if (!p) return { status: "error", error: "پروژه پیدا نشد" };
    try {
      return { status: "ok", summary: await runReminders(p) };
    } catch (e) {
      return { status: "error", error: String((e as Error).message || e).slice(0, 500) };
    }
  }
  void progress;
  return { status: "error", error: `نوع کار ناشناخته: ${job.kind}` };
}

/** The queue lives in memory: a restart (every deploy) kills whatever was running and leaves its
 * run row at 'running' forever. Since the scheduler counts the attempt's start time, that job then
 * waited a full interval (24h+) before trying again — audit/catalog/kwgap stayed empty for days.
 * Called once at boot, before the workers: close those rows as interrupted and queue them again. */
export function recoverInterrupted(): { project: string; kind: string }[] {
  const rows = q<{ id: number; project_id: string; kind: string }>("SELECT id, project_id, kind FROM runs WHERE finished_at IS NULL");
  if (!rows.length) return [];
  run("UPDATE runs SET finished_at=?, status='error', error=? WHERE finished_at IS NULL", Date.now() / 1000, "با ری‌استارت سرور (دیپلوی) نیمه‌کاره ماند؛ دوباره در صف قرار گرفت");
  const again: { project: string; kind: string }[] = [];
  for (const r of rows) {
    if (r.kind === "uptime" || again.some((x) => x.project === r.project_id && x.kind === r.kind)) continue;
    if (!project(r.project_id)) continue;
    if (enqueue({ project: r.project_id, kind: r.kind, auto: true })) again.push({ project: r.project_id, kind: r.kind });
  }
  return again;
}

export async function startWorker(lane: Lane, slot: "current" | "writing" | "reading") {
  // Guard against starting the same lane's loop twice — e.g. if server.ts's module ever got
  // re-evaluated (shouldn't happen under tsx, but globalThis-backed state makes this safe
  // to assert rather than silently run two competing consumers of the same lane).
  if (shared.workersStarted.has(lane)) return;
  shared.workersStarted.add(lane);
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const job = lanes[lane].shift();
    if (!job) { await sleep(500); continue; }
    state.queued = state.queued.filter((j) => j !== job);
    const started = Date.now() / 1000;
    state[slot] = { ...job, started, done: 0, total: 0, message: "" };
    const rid = run("INSERT INTO runs(project_id, kind, started_at, status) VALUES (?,?,?, 'running')", job.project, job.kind, started).lastInsertRowid;
    try {
      const result = await runJob(job, rid, (done, total, message) => {
        if (state[slot]) state[slot] = { ...(state[slot] as Job & { started: number }), done, total, message };
      });
      run("UPDATE runs SET finished_at=?, status=?, summary=?, error=? WHERE id=?",
        Date.now() / 1000, result.status, JSON.stringify(result.summary ?? {}), result.error ?? "", rid);
      state.history.unshift({ ...(state[slot] as Job), finished: Date.now() / 1000, status: result.status });
    } catch (e) {
      run("UPDATE runs SET finished_at=?, status='error', error=? WHERE id=?", Date.now() / 1000, String((e as Error).message || e).slice(0, 500), rid);
      state.history.unshift({ ...(state[slot] as Job), finished: Date.now() / 1000, status: "error" });
    } finally {
      if (state.history.length > HISTORY_MAX) state.history.length = HISTORY_MAX;
      state[slot] = null;
    }
  }
}

export function lastRun(pid: string, kind: string, okOnly = false) {
  return one(`SELECT * FROM runs WHERE project_id=? AND kind=? ${okOnly ? "AND status='ok'" : ""} ORDER BY id DESC LIMIT 1`, pid, kind);
}
