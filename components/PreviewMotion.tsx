"use client";

import { useEffect } from "react";

/**
 * One orchestrated moment for the sample homepages: the hero photo settles in while the name rises
 * into place, then the supporting details fade up. Lenis smooth scrolling on computers.
 * If GSAP or Lenis fail to load, or the visitor prefers reduced motion, everything just shows.
 */
export default function PreviewMotion() {
  useEffect(() => {
    const ready = () => document.getElementById("ps-hide")?.remove();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return ready();
    let alive = true;
    const undo: (() => void)[] = [];

    (async () => {
      try {
        const { gsap } = await import("gsap");
        if (!alive) return;
        const ctx = gsap.context(() => {
          const tl = gsap.timeline({ defaults: { ease: "power3.out" }, onComplete: ready });
          tl.fromTo("[data-hero-img]", { scale: 1.08 }, { scale: 1, duration: 1.6, ease: "power2.out" }, 0)
            .fromTo("[data-hero-line]", { yPercent: 40, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 1.1 }, 0.15)
            .fromTo("[data-hero-fade]", { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.8, stagger: 0.07 }, 0.45);
        });
        undo.push(() => ctx.revert());

        if (matchMedia("(pointer: fine)").matches) {
          const { default: Lenis } = await import("lenis");
          if (!alive) return;
          const lenis = new Lenis({ lerp: 0.11, anchors: true });
          const tick = (t: number) => lenis.raf(t * 1000);
          gsap.ticker.add(tick);
          gsap.ticker.lagSmoothing(0);
          undo.push(() => {
            gsap.ticker.remove(tick);
            lenis.destroy();
          });
        }
      } catch {
        ready();
      }
    })();

    return () => {
      alive = false;
      undo.forEach((f) => f());
    };
  }, []);
  return null;
}
