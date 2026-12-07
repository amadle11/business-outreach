"use client";

import { useEffect } from "react";

/**
 * Motion for the sample homepages: hero entrance, cards settling in, scroll reveals, a slow photo
 * parallax, and Lenis smooth scrolling on computers. If GSAP or Lenis fail to load, or the visitor
 * prefers reduced motion, the page simply shows everything as normal.
 */
export default function PreviewMotion() {
  useEffect(() => {
    const ready = () => document.getElementById("ps-hide")?.remove();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return ready();
    let alive = true;
    const undo: (() => void)[] = [];

    (async () => {
      try {
        const [{ gsap }, { ScrollTrigger }] = await Promise.all([import("gsap"), import("gsap/ScrollTrigger")]);
        if (!alive) return;
        gsap.registerPlugin(ScrollTrigger);
        const ctx = gsap.context(() => {
          const ease = "power3.out";
          gsap.fromTo("[data-hero] > *", { y: 28, opacity: 0 }, { y: 0, opacity: 1, duration: 1, ease, stagger: 0.08 });
          gsap.fromTo(
            "[data-card]",
            { y: 48, opacity: 0, scale: 0.96 },
            { y: 0, opacity: 1, scale: 1, duration: 1.1, ease: "expo.out", stagger: 0.1, delay: 0.25, clearProps: "transform", onComplete: ready },
          );
          gsap.utils.toArray<HTMLElement>("[data-reveal]").forEach((el) => {
            gsap.from(el, { y: 36, opacity: 0, duration: 0.9, ease, scrollTrigger: { trigger: el, start: "top 90%", once: true } });
          });
          const img = document.querySelector("[data-parallax]");
          if (img)
            gsap.to(img, { yPercent: 8, ease: "none", scrollTrigger: { trigger: img.parentElement, start: "top top", end: "bottom top", scrub: true } });
        });
        undo.push(() => ctx.revert());

        if (matchMedia("(pointer: fine)").matches) {
          const { default: Lenis } = await import("lenis");
          if (!alive) return;
          const lenis = new Lenis({ lerp: 0.11, anchors: true });
          lenis.on("scroll", ScrollTrigger.update);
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
