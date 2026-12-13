import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { currentUser } from "@/lib/server/current-user";
import { role } from "@/lib/auth";
import { project } from "@/lib/projects";
import Icon from "@/components/Icon";
import ProjectNavItem from "@/components/ProjectNav";
import NavGroup from "@/components/NavGroup";

// Replaces server.py's access() check for everything under /api/projects/:id/* — here it
// gates everything under /p/:projectId/* in one place instead of per-route, since the whole
// subtree needs the same "any role, else 404" rule (not 403 — hides the project's existence).
const TOP: [string, string, string][] = [
  ["today", "امروز چه کنم", "play"],
  ["dash", "داشبورد", "grid"],
];
// Grouped, collapsible sections (components/NavGroup.tsx); the group holding the current page opens itself.
const GROUPS: { id: string; label: string; items: [string, string, string][] }[] = [
  { id: "seo", label: "سئو و فنی", items: [
    ["issues", "سلامت فنی", "alert"],
    ["fixes", "اصلاحات متنی", "check"],
    ["pages", "صفحات", "file"],
    ["gsc", "سرچ کنسول", "search"],
    ["kwgap", "کلمات", "search"],
    ["uptime", "آپتایم", "activity"],
  ] },
  { id: "growth", label: "محتوا و بازاریابی", items: [
    ["content", "محتوا", "trend"],
    ["campaigns", "کمپین‌ها", "send"],
    ["offsite", "بیرون سایت", "link"],
    ["opps", "فرصت‌ها", "bulb"],
  ] },
  { id: "sales", label: "فروش و رقبا", items: [
    ["catalog", "محصولات", "file"],
    ["funnel", "فروش", "dollar"],
    ["watches", "پایش رقبا", "search"],
  ] },
  { id: "work", label: "کارها و گزارش‌ها", items: [
    ["tasks", "کارها", "check"],
    ["activity", "فعالیت و کارها", "play"],
    ["reports", "گزارش هفتگی", "file"],
    ["schedule", "زمان‌بندی", "clock"],
  ] },
];
const ADMIN_NAV: [string, string, string][] = [
  ["connections", "اتصال‌ها", "link"],
  ["members", "اعضا", "users"],
  ["settings", "تنظیمات", "gear"],
];

export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ projectId: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { projectId } = await params;
  const p = project(projectId);
  const myRole = p ? role(user, projectId) : null;
  if (!p || !myRole) notFound();
  const isAdmin = myRole === "admin";

  return (
    <div className="app">
      <aside className="side">
        <div className="brand">
          <span className="brand-mark"><Icon name="trend" /></span>
          Growth Hub
        </div>
        <Link className="nav-item" href="/">
          <Icon name="grid" /><span className="grow">همه پروژه‌ها</span>
        </Link>
        <div className="side-label"><span>{p.name}</span></div>
        {TOP.map(([key, label, ic]) => (
          <ProjectNavItem key={key} href={`/p/${projectId}/${key}`} icon={ic} label={label} />
        ))}
        {GROUPS.map((g) => (
          <NavGroup key={g.id} id={g.id} label={g.label} items={g.items.map(([key, label, icon]) => ({ href: `/p/${projectId}/${key}`, label, icon }))} />
        ))}
        {isAdmin && (
          <NavGroup id="admin" label="مدیریت" items={[
            ...ADMIN_NAV.map(([key, label, icon]) => ({ href: `/p/${projectId}/${key}`, label, icon })),
            { href: "/settings", label: "تنظیمات کلی پنل", icon: "gear" },
          ]} />
        )}
      </aside>
      <div className="content">
        <main>{children}</main>
      </div>
    </div>
  );
}
