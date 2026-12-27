"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, ICONS } from "./icons";

export { Icon, ICONS };

export default function Nav({ replies, live }: { replies: number; live: boolean }) {
  const path = usePathname();
  const items = [
    { href: "/", label: "This week", icon: ICONS.today, n: replies },
    { href: "/leads", label: "Leads", icon: ICONS.pipeline, n: 0 },
    { href: "/settings", label: "Settings", icon: ICONS.settings, n: 0 },
  ];
  const on = (h: string) => (h === "/" ? path === "/" : path.startsWith(h));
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
                {it.n > 0 && <span className="badge hot">{it.n}</span>}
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
            {it.n > 0 && <span className="badge hot">{it.n}</span>}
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
