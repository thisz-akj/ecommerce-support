"use client";
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, Backpack, Compass, Flame, Footprints, Leaf, Map, MountainSnow, RefreshCw, Sun, Tent, TreePine, Check } from "lucide-react";
import { Gear, gearImage, gearUrl, price } from "./gear";
import { Blob, Lbl, Tear } from "./ui";

const reducedMotion = () => typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const css = (o: Record<string, string | number>) => o as CSSProperties;
export const SHADE = ["#3aaae0", "#e06d2d", "#c9281e", "#a89018", "#6a4d9c", "#2a8a4a", "#9a9aa0", "#e07a30"];

function bezier(x1: number, y1: number, x2: number, y2: number) {
  const bx = (t: number) => 3 * x1 * t * (1 - t) * (1 - t) + 3 * x2 * t * t * (1 - t) + t * t * t;
  const by = (t: number) => 3 * y1 * t * (1 - t) * (1 - t) + 3 * y2 * t * t * (1 - t) + t * t * t;
  return (x: number) => { let lo = 0, hi = 1, t = x; for (let i = 0; i < 22; i++) { t = (lo + hi) / 2; if (bx(t) < x) lo = t; else hi = t; } return by(t); };
}

/* ---------------------------------------------------------------- Hero */

const STICKERS = [MountainSnow, Compass, TreePine, Tent, Footprints, Leaf, Sun, Map, Flame, Backpack, TreePine, Compass, Leaf, MountainSnow];

/** Trail stickers that pop in and out at random open spots, avoiding copy and the product ring. */
function StickerField({ host }: { host: RefObject<HTMLElement | null> }) {
  const field = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const f = field.current, root = host.current;
    if (!f || !root || reducedMotion()) return;
    const items = Array.from(f.querySelectorAll<HTMLElement>(".sticker"));
    const timers: number[] = [], later = (fn: () => void, ms: number) => { timers.push(window.setTimeout(fn, ms)); };
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const slots = items.map(() => ({ left: 50, top: 50, size: 40, on: false }));
    const claim = (i: number) => {
      const wr = f.getBoundingClientRect(), W = wr.width || 1, H = wr.height || 1;
      const avoid = Array.from(root.querySelectorAll("[data-avoid], .ring-arrow, .site-nav__inner > *")).map(el => el.getBoundingClientRect())
        .concat(Array.from(root.querySelectorAll<HTMLElement>("[data-ring-item]")).filter(el => parseFloat(el.style.opacity || "1") > .3).map(el => el.getBoundingClientRect()))
        .concat(Array.from(document.querySelectorAll(".site-nav__inner > *")).map(el => el.getBoundingClientRect()))
        .filter(r => r.width && r.height).map(r => ({ x0: r.left - wr.left, y0: r.top - wr.top, x1: r.right - wr.left, y1: r.bottom - wr.top }));
      const scale = W < 768 ? .72 : 1, size = rnd(34, 62), GAP = 28;
      for (let t = 0; t < 80; t++) {
        const left = rnd(3, 97), top = rnd(4, 95), x = left / 100 * W, y = top / 100 * H, half = size * scale * .8 + 5;
        if (avoid.some(r => x + half > r.x0 - GAP && x - half < r.x1 + GAP && y + half > r.y0 - GAP && y - half < r.y1 + GAP)) continue;
        if (slots.some((s, j) => j !== i && s.on && Math.abs(x - s.left / 100 * W) < (size + s.size) / 2 * scale * .9 && Math.abs(y - s.top / 100 * H) < (size + s.size) / 2 * scale * .9)) continue;
        return { left, top, size };
      }
      return null;
    };
    items.forEach((el, i) => {
      const appear = () => {
        const spot = claim(i);
        if (spot) {
          slots[i] = { ...spot, on: true };
          el.style.left = spot.left + "%"; el.style.top = spot.top + "%";
          el.style.setProperty("--br", Math.round(rnd(-50, 50)) + "deg"); el.style.setProperty("--bw", Math.round(spot.size) + "px");
          el.classList.add("is-on");
        }
        later(disappear, rnd(1800, 3000));
      };
      const disappear = () => { slots[i].on = false; el.classList.remove("is-on"); later(appear, rnd(360, 720)); };
      later(appear, i * 200 + rnd(0, 300));
    });
    return () => timers.forEach(clearTimeout);
  }, [host]);
  return <div className="bf" ref={field} aria-hidden="true"><div className="bf__sweep"/>
    {STICKERS.map((Icon, i) => <span className="sticker" key={i} style={css({ "--tint": SHADE[i % SHADE.length] })}><Icon/></span>)}</div>;
}

/** The rotating "lazy susan" product ring: three visible, eased auto-advance, drag and arrows. */
function ProductRing({ gear, onFront }: { gear: Gear[]; onFront: (k: number) => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const cap = useRef<HTMLDivElement>(null);
  const [front, setFront] = useState(0);
  const go = useRef<{ prev: () => void; next: () => void; to: (k: number) => void }>(null);
  const notify = useRef(onFront); notify.current = onFront;
  useEffect(() => {
    const st = stage.current!, items = Array.from(st.querySelectorAll<HTMLElement>("[data-ring-item]")), n = items.length;
    if (!n) return;
    const ease = bezier(.6, 0, 0, 1), MOVE = 1500, REST = 3000, rm = reducedMotion();
    let pos = 0, frontK = -1, hold = 0, raf = 0, loop = 0, dragged = false;
    let drag: { x: number; lx: number; lt: number; v: number; dx: number } | null = null;
    const render = () => {
      items.forEach((el, k) => {
        let rel = k - pos; rel = ((rel + n / 2) % n + n) % n - n / 2;
        const rc = clamp(rel, -2, 2), angle = rc / 2 * Math.PI, depth = (Math.cos(angle) + 1) / 2, bw = el.offsetWidth || 200;
        const x = rc <= -2 || rc >= 2 ? 0 : Math.sin(angle) * bw * .65, sc = .5 + .5 * depth, op = clamp((Math.min(2, n / 2) - Math.abs(rc)) * 2);
        el.style.transform = `translateX(calc(-50% + ${x.toFixed(2)}px)) translateY(${(5 * Math.max(0, 2 * depth - 1)).toFixed(2)}px) perspective(1200px) rotateY(${(Math.sin(angle) * -5).toFixed(2)}deg) scale(${sc.toFixed(4)})`;
        el.style.opacity = op.toFixed(3); el.style.pointerEvents = op > .5 ? "auto" : "none";
        (el as HTMLElement & { _zd: number })._zd = depth;
      });
      items.map((_, k) => k).sort((a, b) => (items[a] as unknown as { _zd: number })._zd - (items[b] as unknown as { _zd: number })._zd)
        .forEach((k, rank) => { items[k].style.zIndex = String(rank + 1); });
      const f = (Math.round(pos) % n + n) % n;
      if (f !== frontK) { frontK = f; setFront(f); notify.current(f); }
      if (cap.current) { const c = Math.max(0, 1 - Math.abs(pos - Math.round(pos)) * 3); cap.current.style.opacity = c.toFixed(3); cap.current.style.transform = c < 1 ? `translateY(${((1 - c) * 6).toFixed(1)}px)` : ""; }
    };
    const spinTo = (target: number, dur: number, done?: () => void) => {
      cancelAnimationFrame(raf); const from = pos;
      if (rm || from === target) { pos = target; render(); done?.(); return; }
      const t0 = performance.now();
      const tick = (now: number) => { const t = Math.min(1, (now - t0) / dur); pos = from + (target - from) * ease(t); render(); if (t < 1) raf = requestAnimationFrame(tick); else done?.(); };
      raf = requestAnimationFrame(tick);
    };
    const step = () => {
      clearTimeout(loop);
      if (rm || drag || document.hidden || Date.now() < hold) { loop = window.setTimeout(step, 500); return; }
      spinTo(Math.round(pos) + 1, MOVE, () => { loop = window.setTimeout(step, REST); });
    };
    const userSpin = (target: number) => { hold = Date.now() + 2500; clearTimeout(loop); spinTo(target, 900, () => { loop = window.setTimeout(step, 2500); }); };
    const goTo = (k: number) => { const base = Math.round(pos); let d = ((k - base) % n + n) % n; if (d > n / 2) d -= n; if (d) userSpin(base + d); };
    go.current = { prev: () => userSpin(Math.round(pos) - 1), next: () => userSpin(Math.round(pos) + 1), to: goTo };
    const clicks = items.map((el, k) => { const h = (e: MouseEvent) => { if (dragged) { e.preventDefault(); dragged = false; return; } if (k !== frontK) { e.preventDefault(); goTo(k); } }; el.addEventListener("click", h); return h; });
    const down = (e: PointerEvent) => { if ((e.target as Element).closest(".ring-arrow")) return; clearTimeout(loop); dragged = false; drag = { x: e.clientX, lx: e.clientX, lt: performance.now(), v: 0, dx: 0 }; hold = Date.now() + 2500; };
    const move = (e: PointerEvent) => {
      if (!drag) return; const dx = e.clientX - drag.x; if (Math.abs(dx) > 6) dragged = true;
      const now = performance.now(); if (now > drag.lt) { drag.v = (e.clientX - drag.lx) / (now - drag.lt); drag.lx = e.clientX; drag.lt = now; } drag.dx = dx;
    };
    const release = (e: PointerEvent) => {
      if (!drag) return; const g = drag; drag = null; hold = Date.now() + 2500; let dir = 0;
      if (dragged && e.type !== "pointercancel" && (Math.abs(g.dx) > 30 || Math.abs(g.v) > .35)) dir = (g.dx || -g.v) < 0 ? 1 : -1;
      if (dir) userSpin(Math.round(pos) + dir); else loop = window.setTimeout(step, 2500);
    };
    st.addEventListener("pointerdown", down); st.addEventListener("pointermove", move);
    const ups = ["pointerup", "pointercancel", "pointerleave"] as const; ups.forEach(t => st.addEventListener(t, release));
    const resize = () => render(); addEventListener("resize", resize);
    render(); loop = window.setTimeout(step, REST);
    return () => {
      cancelAnimationFrame(raf); clearTimeout(loop); removeEventListener("resize", resize);
      items.forEach((el, k) => el.removeEventListener("click", clicks[k]));
      st.removeEventListener("pointerdown", down); st.removeEventListener("pointermove", move); ups.forEach(t => st.removeEventListener(t, release));
    };
  }, [gear.length]);
  const f = gear[front];
  return <div className="hero__ring">
    <div className="hero__stage" ref={stage} data-hi-in style={css({ "--hd": ".1s" })} role="region" aria-roledescription="carousel" aria-label="Featured gear">
      {gear.map((g, k) => <a key={g.id} className="hero__bag" href={gearUrl(g)} data-ring-item aria-label={g.name} draggable={false}>
        <img src={gearImage(g)} alt="" draggable={false}/></a>)}
      <button type="button" className="ring-arrow ring-arrow--l" aria-label="Previous item" onClick={() => go.current?.prev()}><ArrowLeft/></button>
      <button type="button" className="ring-arrow ring-arrow--r" aria-label="Next item" onClick={() => go.current?.next()}><ArrowRight/></button>
    </div>
    {f && <div className="hero__cap" ref={cap} data-avoid aria-live="polite">
      <div className="hero__row" data-hi-in style={css({ "--hd": ".3s" })}><span className="hero__rank">#{front + 1}</span><span className="hero__name">{f.name}</span></div>
      <div className="hero__row hero__row--meta" data-hi-in style={css({ "--hd": ".36s" })}><span className="hero__meta">{f.category} · {f.description.split(".")[0]}</span>
        <a className="hero__from" href={gearUrl(f)}>From {price(f)} <ArrowRight size={14}/></a></div>
    </div>}
  </div>;
}

export function FeatureHero({ gear, units }: { gear: Gear[]; units: number }) {
  const root = useRef<HTMLElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { const t = requestAnimationFrame(() => setReady(true)); return () => cancelAnimationFrame(t); }, []);
  const tint = (k: number) => root.current?.style.setProperty("--bean-sh", SHADE[k % SHADE.length]);
  return <section className={"hero" + (ready ? "" : " is-intro")} ref={root}>
    <StickerField host={root}/>
    <div className="hero__grid">
      <div className="hero__copy" data-avoid>
        <div className="hero__tags" data-hi-in style={css({ "--hd": ".05s" })}><Lbl tone="paper">Trail-tested</Lbl><Lbl tone="paper">Free size swaps</Lbl></div>
        <h1 className="hero__title" data-hi-in style={css({ "--hd": ".12s" })}><span className="hero__script">Pack light…</span><br/>go further.</h1>
        <p className="hero__text" data-hi-in style={css({ "--hd": ".16s" })}>Packs, trail shoes and small essentials for people who take the long way home. No hype, no markup games, no gear that quits halfway up the hill.</p>
        <div className="hero__ctas" data-hi-in style={css({ "--hd": ".2s" })}>
          <Blob theme="dark" size="lg" href="/shop">Shop the gear</Blob>
          <Blob theme="outline" size="lg" href="#field-guide">Field guide <ArrowUpRight size={18}/></Blob></div>
        <div className="hero__proof" data-hi-in style={css({ "--hd": ".28s" })}>
          <div className="proof"><div className="proof__score">{units}</div><div><div className="proof__icons"><Backpack size={16}/><Footprints size={16}/><Sun size={16}/></div>
            <div className="proof__txt">units on the shelf, packed &amp; ready to ship</div></div></div>
          <ul className="hero__props"><li><span className="hero__ico"><RefreshCw size={16}/></span>Same-price size exchanges</li></ul>
        </div>
      </div>
      <ProductRing gear={gear} onFront={tint}/>
    </div>
    <Tear edge="bot" color="#0d0d0d" seed={7}/>
  </section>;
}

/* ---------------------------------------------------------------- Manifesto */

type Tok = string | { mk: string } | { hl: string } | { x: string; p: string };
const MANIFESTO: Tok[] = [
  "Built for the ones who take the long way home. We're done with gear that quits halfway up the hill and checkouts that hide the real cost, so we pack",
  { mk: "honest," }, { mk: "trail-tested kit" }, "made to last, without the", { x: "hype", p: "," }, "the", { x: "markup", p: "," }, "or the", { x: "fine print", p: "." },
  { hl: "Now go get a little lost." }
];

export function Manifesto() {
  const sec = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = sec.current!, text = el.querySelector<HTMLElement>(".mani__text")!;
    const words = Array.from(text.querySelectorAll<HTMLElement>(".w"));
    type Cover = { el: HTMLElement; x: number; w: number; before: number };
    const marks = Array.from(text.querySelectorAll<HTMLElement>(".mk")).map(m => {
      const ws = m.querySelectorAll(".w");
      return { el: m, first: words.indexOf(ws[0] as HTMLElement), last: words.indexOf(ws[ws.length - 1] as HTMLElement), covers: [] as Cover[], total: 0, shown: -1 };
    });
    if (reducedMotion()) { words.forEach(w => { w.style.opacity = "1"; w.style.setProperty("--xp", "1"); }); return; }
    const measure = () => {
      const base = text.getBoundingClientRect();
      marks.forEach(m => {
        m.covers.forEach(c => c.el.remove()); let acc = 0;
        m.covers = Array.from(m.el.getClientRects()).map(r => {
          const c = document.createElement("i"); c.className = "mk__cov"; text.appendChild(c);
          const cv = { el: c, x: r.left - base.left - 3, w: r.width + 6, before: acc };
          acc += cv.w; c.style.top = (r.top - base.top - 3) + "px"; c.style.height = (r.height + 6) + "px"; return cv;
        });
        m.total = acc; m.shown = -1;
      });
    };
    const scrub = (m: typeof marks[number], f: number) => {
      if (Math.abs(f - m.shown) < .001) return; m.shown = f; const L = f * m.total;
      m.covers.forEach(c => { const rev = clamp(L - c.before, 0, c.w); c.el.style.left = (c.x + rev) + "px"; c.el.style.width = Math.max(0, c.w - rev) + "px"; });
    };
    let raf = 0;
    const frame = () => {
      raf = 0; const r = el.getBoundingClientRect(), H = innerHeight;
      const lit = clamp(-r.top / Math.max(1, r.height - H) * 1.15) * words.length;
      words.forEach((w, i) => {
        w.style.opacity = (.14 + .86 * clamp(lit - i)).toFixed(3);
        if (w.classList.contains("w--x")) w.style.setProperty("--xp", clamp((lit - i - .15) / .85).toFixed(3));
      });
      marks.forEach(m => scrub(m, clamp((lit - m.first) / Math.max(1, m.last + 1 - m.first))));
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
    const relayout = () => { measure(); kick(); };
    relayout(); document.fonts?.ready.then(relayout);
    addEventListener("scroll", kick, { passive: true }); addEventListener("resize", relayout);
    return () => { removeEventListener("scroll", kick); removeEventListener("resize", relayout); cancelAnimationFrame(raf); marks.forEach(m => m.covers.forEach(c => c.el.remove())); };
  }, []);
  const words = (s: string, cls = "w") => s.split(" ").filter(Boolean).flatMap((w, i) => [<span key={i} className={cls}>{w}</span>, " "]);
  return <section className="mani" ref={sec}><div className="mani__pin"><div className="shell">
    <Lbl>Who we pack for</Lbl>
    <p className="mani__text">{MANIFESTO.map((t, i) => typeof t === "string" ? <span key={i}>{words(t)}</span>
      : "mk" in t ? <span key={i}><span className="mk">{words(t.mk, "w w--s")}</span> </span>
      : "hl" in t ? <span key={i}><span className="mk mk--h">{words(t.hl)}</span> </span>
      : <span key={i}><span className="w w--x"><span className="x">{t.x}</span>{t.p}</span> </span>)}</p>
  </div></div></section>;
}

/* ---------------------------------------------------------------- Pinned horizontal scroll */

function useHScroll(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const sec = ref.current!;
    if (!matchMedia("(hover: hover) and (pointer: fine)").matches || reducedMotion()) { sec.classList.add("hs--free"); return; }
    const track = sec.querySelector<HTMLElement>("[data-hs-track]")!, bar = sec.querySelector<HTMLElement>("[data-hs-bar]"), pin = sec.querySelector<HTMLElement>(".hs__pin")!;
    const items = Array.from(sec.querySelectorAll<HTMLElement>("[data-tilt]")).map(el => ({ el, rot: 0 }));
    let dist = 0, pinH = 0, raf = 0, live = false, lastY = scrollY, vel = 0;
    const layout = () => { dist = Math.max(0, track.scrollWidth - sec.clientWidth); pinH = pin.offsetHeight; sec.style.height = (dist + pinH + innerHeight * .15) + "px"; };
    const frame = () => {
      if (live) raf = requestAnimationFrame(frame);
      const y = scrollY; vel += (y - lastY - vel) * .18; lastY = y;
      const r = sec.getBoundingClientRect(), p = clamp(-r.top / Math.max(1, r.height - pinH));
      track.style.transform = `translate3d(${(-p * dist).toFixed(1)}px,0,0)`;
      if (bar) bar.style.width = (p * 100).toFixed(1) + "%";
      const W = sec.clientWidth;
      items.forEach(it => {
        const b = it.el.getBoundingClientRect(), d = (b.left + b.width / 2 - W * .5) / W;
        const target = clamp(d * 5, -1.5, 6) + clamp(vel * .08, -3, 3);
        it.rot += (target - it.rot) * .12;
        it.el.style.transform = `translateY(${(clamp(d - .35) * 60).toFixed(1)}px) rotate(${it.rot.toFixed(2)}deg)`;
      });
    };
    const io = new IntersectionObserver(([e]) => { live = e.isIntersecting; if (live && !raf) raf = requestAnimationFrame(frame); if (!live) { cancelAnimationFrame(raf); raf = 0; } }, { rootMargin: "200px 0px" });
    layout(); io.observe(sec); frame();
    const re = () => { layout(); frame(); };
    addEventListener("resize", re); document.fonts?.ready.then(re); const t = setTimeout(re, 600);
    return () => { io.disconnect(); cancelAnimationFrame(raf); removeEventListener("resize", re); clearTimeout(t); sec.style.height = ""; };
  }, [ref]);
}

const PERKS = [
  { chip: "Exchanges", c: "#2a8a4a", img: "/field/mesa.webp", title: "Wrong size? Swap it.", text: "Eligible orders can be exchanged for another available size of the same product at the original price. Confirm it in your account or in chat.", link: "/account", cta: "Your orders" },
  { chip: "Live stock", c: "#e06d2d", img: "/field/gear-1.webp", title: "What you see is on the shelf.", text: "Availability comes straight from inventory. If it says three left, there are three left, and your bag checks again before you pay.", link: "/shop", cta: "Shop the gear" },
  { chip: "Field desk", c: "#3aaae0", img: "/field/meadow.webp", title: "A guide on the other end.", text: "Ask about sizing, policies or an order. The field desk looks up your order and can prepare a size exchange for you to confirm.", link: "/support", cta: "Ask a question" },
  { chip: "Checkout", c: "#a89018", img: "/field/gear-3.webp", title: "Prices you can trust.", text: "Totals are calculated on the server from the catalog, never from the page. Payment is verified before an order is marked paid.", link: "/account", cta: "Review your bag" },
  { chip: "Built to last", c: "#6a4d9c", img: "/field/high-country.webp", title: "Gear for the long way home.", text: "Packs with room for the layer you will reach for first, shoes with space at the toes for the walk down, and small things that earn their weight.", link: "/#field-guide", cta: "Read the guide" },
];

export function Perks() {
  const ref = useRef<HTMLElement>(null); useHScroll(ref);
  return <section className="hs apart" ref={ref}><div className="hs__pin"><Tear edge="top" color="#0d0d0d" seed={12}/>
    <div className="hs__head"><div><Lbl>Why Field &amp; Trail</Lbl><h2 className="ttl">Built to <span className="scr">outlast the trail.</span></h2></div><div className="hs__bar"><i data-hs-bar/></div></div>
    <div className="hs__track" data-hs-track>{PERKS.map((p, i) => <article className="perk" data-tilt key={p.title}>
      <div className="perk__img"><img src={p.img} alt="" loading="lazy"/></div>
      <div className="perk__card"><div className="perk__top"><span className="chip chip--ink"><i style={{ background: p.c }}/>{p.chip}</span><span className="perk__num">{String(i + 1).padStart(2, "0")} / {String(PERKS.length).padStart(2, "0")}</span></div>
        <h3 className="perk__title">{p.title}</h3><p className="perk__text">{p.text}</p>
        <a className="perk__link" href={p.link}><span>{p.cta}</span><ArrowRight size={14}/></a></div>
    </article>)}</div>
    <Tear edge="bot" color="#e06d2d" seed={31}/>
  </div></section>;
}

const CHAPTERS = [
  { year: "05:30", label: "First light", heading: "Leave early.", image: "/field/high-country.webp", category: "Bags", text: "Pack the night before. Keep the layer you'll reach for first at the top, and the heavy things close to your back." },
  { year: "08:10", label: "The climb", heading: "Find your footing.", image: "/field/mesa.webp", category: "Footwear", text: "Choose the pair that fits the ground ahead. Leave a little room at the toes for the long walk down." },
  { year: "12:40", label: "High noon", heading: "Stay out longer.", image: "/field/meadow.webp", category: "Accessories", text: "A brim for the midday sun. A watch for the last train home. A few small things make room for a longer afternoon." },
  { year: "16:15", label: "Turnaround", heading: "Take the other path.", image: "/field/gear-2.webp", category: "Bags", text: "Some days the best part of the trip is the turn you hadn't planned. Carry enough to say yes to it." },
  { year: "19:50", label: "Last train", heading: "Come home slower.", image: "/field/gear-4.webp", category: "Footwear", text: "Easy runners for the platform, the pavement and the long way round. The trip isn't over until the boots are off." },
];

export function FieldStory() {
  const ref = useRef<HTMLElement>(null); useHScroll(ref);
  return <section className="hs story" id="field-guide" ref={ref}><div className="hs__pin">
    <div className="hs__head"><div><Lbl tone="ink">Our field guide</Lbl><h2 className="ttl">A day on <span className="scr scr--paper">the trail.</span></h2></div><div className="hs__bar"><i data-hs-bar/></div></div>
    <div className="story__word" aria-hidden="true"><span>Field guide</span></div>
    <div className="hs__track" data-hs-track>{CHAPTERS.map(c => <article className="tl" data-tilt key={c.heading}>
      <div className="tl__img"><img src={c.image} alt="" loading="lazy"/></div>
      <div className="tl__body"><p className="tl__year"><span className="tl__stamp">{c.year}</span><span className="tl__label">{c.label}</span></p>
        <h3>{c.heading}</h3><p>{c.text}</p><a className="tl__link" href={"/shop?category=" + c.category}>Explore {c.category.toLowerCase()} <ArrowUpRight size={14}/></a></div>
    </article>)}</div>
  </div><Tear edge="bot" color="#0d0d0d" seed={44}/></section>;
}

/* ---------------------------------------------------------------- Field notes */

const NOTES = [
  ["Layering", "Start cold. If you're warm in the car park you'll be soaked by the first switchback."],
  ["Packing", "Heavy things close to your spine and between the shoulder blades. Your hips will thank you."],
  ["Footwear", "Try shoes on in the afternoon, when your feet are at their biggest. Leave a thumb's width at the toes."],
  ["Navigation", "Download the map before you lose signal. Then look up from it at every junction."],
  ["Sun", "A brim does more than sunscreen alone on an exposed ridge. Wear both."],
  ["Timing", "Set a turnaround time before you start and keep it, however close the top looks."],
  ["Water", "Drink before you're thirsty. Refill at every reliable source, not just the empty ones."],
  ["Weekend away", "Roll clothes, don't fold them. Shoes go in the bottom corners of the duffel."],
  ["Commute", "Laptop in the sleeve, lunch at the top, keys in the same pocket every single day."],
  ["Exchanges", "Wrong size? Same product, same price, another size. Open the order and swap it."],
];

export function FieldNotes() {
  const col = (list: string[][], down: boolean) => <div className={"revs__col" + (down ? " revs__col--down" : "")}>
    {[...list, ...list].map(([t, p], i) => <div className="rev" key={i} aria-hidden={i >= list.length}><span className="rev__tag">{t}</span><p>{p}</p><span className="rev__by">— The field desk</span></div>)}</div>;
  return <section className="revs"><Tear edge="top" color="#0d0d0d" seed={52}/><div className="shell revs__grid">
    <div className="revs__copy"><Lbl>Field notes</Lbl><h2 className="ttl">Learned the <span className="scr">hard way.</span></h2>
      <p className="txt">Small habits from long days outside. Pick one up before your next trip, or ask the field desk about anything we haven't written down yet.</p>
      <div className="revs__ctas"><Blob theme="cream" href="/support">Ask the field desk</Blob><Blob theme="outline" href="/shop">Shop the gear</Blob></div>
    </div>
    <div className="revs__cols">{col(NOTES.slice(0, 5), false)}{col(NOTES.slice(5), true)}</div>
    <div className="revs__row"><div className="revs__track">{[...NOTES, ...NOTES].map(([t, p], i) => <div className="rev" key={i} aria-hidden={i >= NOTES.length}><span className="rev__tag">{t}</span><p>{p}</p></div>)}</div></div>
  </div></section>;
}

/* ---------------------------------------------------------------- Kits */

const KITS = [
  { tag: "Day trip", big: "01", small: "day", name: "A day on the ridge", text: "A daypack for your layer and lunch, trail shoes for the climb, and a brim for the open ridge.", items: ["Alpine Daypack", "Ridge Runner", "Everyday Cap"] },
  { tag: "Most packed", big: "02", small: "nights", name: "A weekend away", text: "Room for a change of clothes, comfortable shoes for exploring town, and shades for the ride home.", items: ["Weekend Duffel", "Everyday Runner", "Summit Sunglasses"] },
  { tag: "Everyday", big: "05", small: "days a week", name: "The daily commute", text: "A pack with a laptop sleeve, a watch for the train, and an easy pair of everyday runners.", items: ["Trailhead Pack", "Field Watch", "Everyday Runner"] },
];
const FAN = [
  { rx: "-70px", ry: "40px", rr: "-6deg", hx: "-96px", hy: "-6px", hr: "-14deg", d: "0s" },
  { rx: "0px", ry: "34px", rr: "2deg", hx: "0px", hy: "-28px", hr: "3deg", d: ".05s" },
  { rx: "70px", ry: "40px", rr: "7deg", hx: "96px", hy: "-6px", hr: "13deg", d: ".1s" },
];

export function KitFinder({ gear, add }: { gear: Gear[]; add?: (p: Gear, n: number) => void }) {
  return <section className="save" id="kit-finder"><Tear edge="top" color="#141414" seed={63}/><div className="shell">
    <div className="save__head"><Lbl>Gear kits</Lbl><h2 className="ttl">Pack for <span className="scr">your trip.</span></h2>
      <p className="txt save__txt">Three ready-made kits for the trips we take most. Hover a kit to see what's inside, then add the lot to your bag in one go.</p></div>
    <div className="save__grid rc-grid">{KITS.map(k => {
      const items = k.items.map(n => gear.find(p => p.name === n)).filter((p): p is Gear => !!p);
      const total = items.reduce((s, p) => s + p.price_cents, 0);
      return <article className="rc way" key={k.name} tabIndex={-1}>
        <div className="rc__behind">{items.map((p, i) => <a key={p.id} href={gearUrl(p)} className="rc__item" aria-label={p.name}
          style={css({ "--rx": FAN[i].rx, "--ry": FAN[i].ry, "--rr": FAN[i].rr, "--hx": FAN[i].hx, "--hy": FAN[i].hy, "--hr": FAN[i].hr, "--d": FAN[i].d })}>
          <img className="rc__tile" src={gearImage(p)} alt=""/></a>)}</div>
        <div className="rc__card"><span className="lbl lbl--sm">{k.tag}</span>
          <div className="way__big">{k.big}<small>{k.small}</small></div><h3 className="way__name">{k.name}</h3>
          <p className="txt">{k.text}</p>
          <ul>{items.map(p => <li key={p.id}><a href={gearUrl(p)}>{p.name}</a><span>{price(p)}</span></li>)}</ul>
          {add && items.length ? <Blob theme={k.tag === "Most packed" ? "ac" : "dark"} onClick={() => items.forEach(p => p.available > 0 && add(p, 1))}>
            Add kit · {price({ ...items[0], price_cents: total })}</Blob>
            : <Blob theme="dark" href="/shop">Shop the gear</Blob>}
        </div>
      </article>;
    })}</div>
  </div></section>;
}

/* ---------------------------------------------------------------- Store info */

export function StoreInfo() {
  return <section className="info" id="store-info"><Tear edge="top" color="#0d0d0d" seed={71}/><div className="shell info__grid">
    <div className="info__copy"><Lbl tone="paper">Store information</Lbl><h2 className="ttl">Before <span className="scr">you go.</span></h2>
      <ul className="info__vals">{["Server-checked prices", "Same-price size swaps", "Real people on the field desk"].map(v => <li key={v}><Check size={26}/>{v}</li>)}</ul>
      <Blob theme="dark" href="/support">Ask the field desk <ArrowUpRight size={16}/></Blob></div>
    <div className="info__faq">{[
      ["How does checkout work?", "Checkout uses Razorpay in test mode. Sign in to review your bag and place a test order. No real money moves and demo orders do not ship."],
      ["Can I exchange a size?", "On an eligible order, choose an available size of the same product at the original price. Confirm the exchange in your account or through the field desk."],
      ["Where can I find my order?", "Account & orders shows your order history, payment status and confirmed exchanges."],
      ["Is stock live?", "Yes. Availability comes from inventory, and your bag is checked against stock again when you reload and before payment."],
    ].map(([q, a]) => <details key={q}><summary>{q}<span aria-hidden="true">+</span></summary><p>{a}</p></details>)}</div>
  </div><Tear edge="bot" color="#141414" seed={83}/></section>;
}
