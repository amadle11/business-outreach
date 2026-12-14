"use client";

import { useEffect } from "react";

/**
 * Restrained motion for the sample homepages:
 *  - on load: the hero photo settles in, the name rises into place, then the details fade up
 *  - while scrolling: the hero photo drifts slightly (parallax), photos further down are unveiled
 *    with a short wipe as they come into view, the rating line rises in, the top bar gains a shadow
 *  - on phones: the Call / Directions bar slides up once the hero has played
 * Lenis smooth scrolling on computers. If GSAP or Lenis fail to load, or the visitor prefers
 * reduced motion, everything simply shows.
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
          const tl = gsap.timeline({ defaults: { ease: "power3.out" }, onComplete: ready });
          tl.fromTo("[data-hero-img]", { scale: 1.08 }, { scale: 1, duration: 1.6, ease: "power2.out" }, 0)
            .fromTo("[data-hero-line]", { yPercent: 40, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 1.1 }, 0.15)
            .fromTo("[data-hero-fade]", { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.8, stagger: 0.07 }, 0.45)
            .fromTo("[data-mbar]", { yPercent: 140, y: 0 }, { yPercent: 0, y: 0, duration: 0.7, ease: "back.out(1.4)" }, 0.9);

          // Gentle drift on the hero photo while it scrolls away.
          const hero = document.querySelector<HTMLElement>("[data-hero-img]");
          if (hero)
            gsap.to(hero, {
              yPercent: 8,
              ease: "none",
              scrollTrigger: { trigger: hero.parentElement, start: "top top", end: "bottom top", scrub: true },
            });

          // Photos below the fold open with a short wipe as they arrive.
          gsap.utils.toArray<HTMLElement>("[data-reveal-img]").forEach((fig, i) => {
            const img = fig.querySelector("img");
            const st = { trigger: fig, start: "top 85%", once: true };
            gsap.fromTo(fig, { clipPath: "inset(14% 0% 14% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)", duration: 1.1, ease: "power3.inOut", delay: (i % 3) * 0.08, scrollTrigger: st });
            if (img) gsap.fromTo(img, { scale: 1.14 }, { scale: 1, duration: 1.4, ease: "power3.out", delay: (i % 3) * 0.08, scrollTrigger: st });
          });

          // The rating line rises in once.
          gsap.utils.toArray<HTMLElement>("[data-reveal-text]").forEach((el) => {
            gsap.fromTo(el, { y: 28, opacity: 0 }, { y: 0, opacity: 1, duration: 0.9, ease: "power3.out", scrollTrigger: { trigger: el, start: "top 85%", once: true } });
          });

          // Shadow under the top bar once the page has moved.
          const top = document.querySelector("[data-top]");
          if (top)
            ScrollTrigger.create({ start: 12, onToggle: (self) => top.classList.toggle("is-scrolled", self.isActive) });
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
