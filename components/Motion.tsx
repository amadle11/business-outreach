"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * App-wide motion: Lenis smooth scrolling on computers, GSAP page entrances and number count-ups,
 * and a cursor spotlight on cards. Everything is optional: if a library fails to load, or the person
 * prefers reduced motion, the page just renders normally.
 */
export default function Motion() {
  const path = usePathname();

  // Smooth scrolling (computers only) + cursor spotlight, set up once.
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fine = window.matchMedia("(pointer: fine)").matches;
    let lenis: { raf: (t: number) => void; destroy: () => void } | null = null;
    let raf = 0;
    if (!reduce && fine) {
      import("lenis")
        .then(({ default: Lenis }) => {
          lenis = new Lenis({ lerp: 0.12, wheelMultiplier: 1 });
          const loop = (t: number) => {
            lenis?.raf(t);
            raf = requestAnimationFrame(loop);
          };
          raf = requestAnimationFrame(loop);
        })
        .catch(() => {});
    }
    const spot = (e: PointerEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(".card, .todo, .lead");
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${e.clientX - r.left}px`);
      el.style.setProperty("--my", `${e.clientY - r.top}px`);
    };
    if (fine) window.addEventListener("pointermove", spot, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      lenis?.destroy();
      window.removeEventListener("pointermove", spot);
    };
  }, []);

  // Page entrance + count-ups on every navigation.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let ctx: { revert: () => void } | null = null;
    import("gsap")
      .then(({ gsap }) => {
        ctx = gsap.context(() => {
          const blocks = gsap.utils.toArray<HTMLElement>(".page > *, .page > .stack > *, .page .split > .stack > *").slice(0, 14);
          gsap.from(blocks, { y: 14, opacity: 0, duration: 0.55, ease: "power3.out", stagger: 0.045, clearProps: "all" });
          for (const el of gsap.utils.toArray<HTMLElement>("[data-count]")) {
            const end = Number(el.dataset.count);
            if (!Number.isFinite(end) || end <= 0) continue;
            const o = { v: 0 };
            gsap.to(o, { v: end, duration: 0.9, ease: "power2.out", onUpdate: () => (el.textContent = String(Math.round(o.v))) });
          }
        });
      })
      .catch(() => {});
    return () => ctx?.revert();
  }, [path]);

  return null;
}
