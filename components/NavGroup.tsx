"use client";
import { useId, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import ProjectNavItem from "./ProjectNav";

export type NavLink = { href: string; label: string; icon: string };
const KEY = "nav-open";

function stored(): string[] {
  try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; }
}

/** Collapsible sidebar section. Starts closed unless it holds the current page or the user left it open. */
export default function NavGroup({ id, label, items }: { id: string; label: string; items: NavLink[] }) {
  const pathname = usePathname();
  const active = items.some((i) => pathname === i.href || pathname.startsWith(i.href + "/"));
  // Remembered choice from localStorage (false during SSR), overridden by a click in this session.
  const remembered = useSyncExternalStore(() => () => {}, () => stored().includes(id), () => false);
  const [clicked, setClicked] = useState<boolean | null>(null);
  const open = clicked ?? (active || remembered);
  const panel = useId();

  function toggle() {
    const next = !open;
    setClicked(next);
    const s = new Set(stored());
    if (next) s.add(id); else s.delete(id);
    try { localStorage.setItem(KEY, JSON.stringify([...s])); } catch { /* storage off */ }
  }

  return (
    <div className="nav-group" data-open={open || undefined}>
      <button type="button" className="nav-group-head" aria-expanded={open} aria-controls={panel} onClick={toggle}>
        <span className="grow">{label}</span>
        {!open && active && <span className="nav-group-dot" aria-hidden="true" />}
        <svg className="nav-group-chev" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <div id={panel} className="nav-group-body" hidden={!open}>
        {items.map((i) => <ProjectNavItem key={i.href} href={i.href} icon={i.icon} label={i.label} />)}
      </div>
    </div>
  );
}
