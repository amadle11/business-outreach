"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, ICONS } from "./icons";

export { Icon, ICONS };

type Counts = { today: number; pipeline: number; calls: number };

export default function Nav({ counts, live }: { counts: Counts; live: boolean }) {
  const path = usePathname();
  const items = [
    { href: "/", label: "Today", icon: ICONS.today, n: counts.today, hot: true },
    { href: "/pipeline", label: "Pipeline", icon: ICONS.pipeline, n: counts.pipeline, hot: false },
    { href: "/calls", label: "Calls", icon: ICONS.calls, n: counts.calls, hot: false },
    { href: "/settings", label: "Settings", icon: ICONS.settings, n: 0, hot: false },
  ];
  const on = (h: string) =>
    h === "/" ? path === "/" : h === "/pipeline" ? path.startsWith("/pipeline") || path.startsWith("/leads") : path.startsWith(h);
  return (
    <>
      <header className="topbar">
        <div className="topbar-in">
          <Link href="/" className="brand">
            <span className="mark">A</span>
            <span>Anthony Builds</span>
          </Link>
          <nav className="mainnav">
            {items.map((it) => (
              <Link key={it.href} href={it.href} className={on(it.href) ? "on" : ""}>
                {it.label}
                {it.n > 0 && <span className={it.hot ? "badge hot" : "badge"}>{it.n}</span>}
              </Link>
            ))}
          </nav>
          <div className="topbar-right">
            <Link href="/settings#sending" className={live ? "modepill live" : "modepill"} title="Change in Settings">
              <i />
              {live ? "Live" : "Practice mode"}
            </Link>
          </div>
        </div>
      </header>
      <nav className="tabbar">
        {items.map((it) => (
          <Link key={it.href} href={it.href} className={on(it.href) ? "on" : ""}>
            <Icon d={it.icon} size={21} />
            {it.label}
            {it.n > 0 && <span className={it.hot ? "badge hot" : "badge"}>{it.n}</span>}
          </Link>
        ))}
      </nav>
    </>
  );
}

export function PageHead({ title, sub, children }: { title: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="pagehead">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="row gap wrap">{children}</div>}
    </div>
  );
}
