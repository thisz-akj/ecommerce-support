"use client";
import { useEffect, type ReactNode, type CSSProperties, type MouseEventHandler } from "react";
import Lenis from "lenis";

/* Seeded random numbers keep server and client markup identical. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/* A hand-drawn rounded rectangle traced around its perimeter with a little wobble. */
function roughRect(x0: number, w: number, h: number, seed: number) {
  const rnd = seeded(seed), r = 14, pad = 4, pts: [number, number][] = [];
  const W = w - pad * 2, H = h - pad * 2, straightX = W - 2 * r, straightY = H - 2 * r;
  const perim = 2 * (straightX + straightY) + 2 * Math.PI * r, n = 46;
  for (let i = 0; i < n; i++) {
    let d = (i / n) * perim, x = 0, y = 0;
    const seg = [straightX, Math.PI * r / 2, straightY, Math.PI * r / 2, straightX, Math.PI * r / 2, straightY, Math.PI * r / 2];
    let k = 0; while (d > seg[k]) { d -= seg[k]; k++; }
    const a = d / r;
    switch (k) {
      case 0: x = r + d; y = 0; break;
      case 1: x = W - r + Math.sin(a) * r; y = r - Math.cos(a) * r; break;
      case 2: x = W; y = r + d; break;
      case 3: x = W - r + Math.cos(a) * r; y = H - r + Math.sin(a) * r; break;
      case 4: x = W - r - d; y = H; break;
      case 5: x = r - Math.sin(a) * r; y = H - r + Math.cos(a) * r; break;
      case 6: x = 0; y = H - r - d; break;
      default: x = r - Math.cos(a) * r; y = r - Math.sin(a) * r;
    }
    pts.push([x0 + pad + x + (rnd() - .5) * 3.2, pad + y + (rnd() - .5) * 3.2]);
  }
  const mid = (a: [number, number], b: [number, number]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2].map(v => v.toFixed(1)).join(" ");
  let p = `M${mid(pts[n - 1], pts[0])}`;
  pts.forEach((pt, i) => { p += ` Q${pt[0].toFixed(1)} ${pt[1].toFixed(1)} ${mid(pt, pts[(i + 1) % n])}`; });
  return p + "Z";
}

const SPRITE = [0, 1, 2].map(f => roughRect(f * 226, 226, 82, 11 + f * 37)).join(" ");

/** Three-frame boiling-line sprite. On hover the frames step, the fill tilts and the label wiggles. */
export function BlobBg() {
  return <span className="blob__bg" aria-hidden="true">
    <svg className="blob__svg" viewBox="0 0 678 82" preserveAspectRatio="none"><path d={SPRITE} fill="currentColor"/></svg>
  </span>;
}

type BlobProps = {
  children: ReactNode; href?: string; onClick?: MouseEventHandler; theme?: "ac" | "dark" | "cream" | "outline" | "link";
  size?: "sm" | "lg"; icon?: boolean; className?: string; label?: string; disabled?: boolean; type?: "button" | "submit"; style?: CSSProperties;
};
export function Blob({ children, href, onClick, theme = "ac", size, icon, className = "", label, disabled, type = "button", style }: BlobProps) {
  const cls = `blob blob--${theme}${size ? " blob--" + size : ""}${icon ? " blob--icon" : ""} ${className}`;
  const inner = <><BlobBg/><span className="blob__in"><span className="blob__txt">{children}</span></span></>;
  return href
    ? <a className={cls} href={href} aria-label={label} style={style}>{inner}</a>
    : <button type={type} className={cls} onClick={onClick} aria-label={label} disabled={disabled} style={style}>{inner}</button>;
}

/* Torn paper edge, drawn in the colour of the neighbouring section. */
function tearPath(seed: number) {
  const rnd = seeded(seed); let y = 60, d = "M0 132 L0 60";
  for (let x = 0; x < 1200;) {
    const step = 18 + rnd() * 22, nx = Math.min(1200, x + step);
    y = Math.max(34, Math.min(92, y + (rnd() - .5) * 26));
    const cx = x + step / 2, cy = y + (rnd() - .5) * 14;
    d += ` Q${cx.toFixed(0)} ${cy.toFixed(1)} ${nx.toFixed(0)} ${y.toFixed(1)}`; x = nx;
  }
  return d + " L1200 132 Z";
}
export function Tear({ edge = "bot", color, seed = 3 }: { edge?: "top" | "bot"; color: string; seed?: number }) {
  return <svg className={`tear tear--${edge}`} viewBox="0 0 1200 132" preserveAspectRatio="none" aria-hidden="true" style={{ color }}>
    <path d={tearPath(seed)} fill="currentColor"/>
  </svg>;
}

/** Marker-stroke label. The stroke is drawn in as it scrolls into view. */
export function Lbl({ children, tone }: { children: ReactNode; tone?: "ink" | "paper" }) {
  return <span className={"lbl" + (tone ? " lbl--" + tone : "")}>{children}</span>;
}

/** Page-wide motion: Lenis smooth scrolling and on-view drawing of labels and rise-in blocks. */
export function Motion() {
  useEffect(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let lenis: Lenis | null = null, raf = 0;
    if (!reduced) {
      lenis = new Lenis({ duration: 1.15, easing: t => Math.min(1, 1.001 - Math.pow(2, -10 * t)), prevent: node => !!node.closest("dialog, [data-lenis-prevent]") });
      (window as unknown as { __lenis?: Lenis }).__lenis = lenis;
      const loop = (t: number) => { lenis!.raf(t); raf = requestAnimationFrame(loop); };
      raf = requestAnimationFrame(loop);
    }
    const seen = new WeakSet<Element>();
    const io = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add("is-drawn"); io.unobserve(e.target); }
    }), { rootMargin: "0px 0px -12% 0px" });
    const scan = () => document.querySelectorAll(".lbl, [data-rise]").forEach(el => {
      if (seen.has(el)) return; seen.add(el);
      if (reduced) el.classList.add("is-drawn"); else io.observe(el);
    });
    scan();
    const mo = new MutationObserver(scan);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { io.disconnect(); mo.disconnect(); cancelAnimationFrame(raf); lenis?.destroy(); };
  }, []);
  return null;
}

export function lockScroll(on: boolean) {
  const lenis = (window as unknown as { __lenis?: Lenis }).__lenis;
  if (lenis) { if (on) lenis.stop(); else lenis.start(); }
}
