"use client";
import { useRef, useState, useEffect, type ReactNode } from "react";
import { ArrowUpRight, MessageCircle, MountainSnow, ShoppingBag, UserRound, X } from "lucide-react";
import { Blob, Motion, Tear, lockScroll } from "./ui";
export { gearImage } from "./gear";

/** Circular stamp logo with the store name set around the rim. */
export function Seal({ size = 96 }: { size?: number }) {
  return <svg className="seal" width={size} height={size} viewBox="0 0 120 120" aria-hidden="true">
    <defs><path id="seal-ring" d="M60 60 m-43 0 a43 43 0 1 1 86 0 a43 43 0 1 1 -86 0"/></defs>
    <circle cx="60" cy="60" r="57" fill="#1a1a1a"/><circle cx="60" cy="60" r="53" fill="#f0ede8"/>
    <circle cx="60" cy="60" r="33" fill="#1a1a1a"/>
    <text fill="#1a1a1a" fontFamily="var(--mono)" fontSize="11.5" fontWeight="500" letterSpacing="2.4"><textPath href="#seal-ring">FIELD &amp; TRAIL · OUTFITTERS · EST. 2026 ·</textPath></text>
    <path d="M38 74 L52 50 L59 60 L66 46 L82 74 Z" fill="#e06d2d"/><path d="M62 52 L66 46 L70 53 L66 51 Z" fill="#f0ede8"/>
    <text x="60" y="86" textAnchor="middle" fill="#f0ede8" fontFamily="var(--disp)" fontSize="11" letterSpacing="1.5">F&amp;T</text>
  </svg>;
}

export function Brand() {
  return <a className="field-brand" href="/" aria-label="Field and Trail home"><MountainSnow aria-hidden="true"/><span>Field &amp; Trail</span></a>;
}

export function Drawer({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden"; lockScroll(true);
    el.showModal();
    return () => { el.close(); document.body.style.overflow = overflow; lockScroll(false); previous?.focus({ preventScroll: true }); };
  }, []);
  return <dialog ref={ref} className="supply-drawer" aria-label={title} data-lenis-prevent onCancel={close} onClick={e => {
    if (e.target === ref.current) {
      const r = ref.current.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
    }
  }}>
    <div className="drawer-top"><span className="lbl lbl--ink is-drawn">{title}</span><Blob icon theme="dark" label={"Close " + title.toLowerCase()} onClick={close}><X size={18}/></Blob></div>
    {children}
  </dialog>;
}

const destinations = [
  ["Home", "/"], ["Shop the gear", "/shop"], ["Field guide", "/#field-guide"],
  ["Gear kits", "/#kit-finder"], ["Field desk", "/support"], ["Your orders", "/account"]
];

function UnderlayMenu({ open, close }: { open: boolean; close: () => void }) {
  const [path, setPath] = useState("");
  useEffect(() => setPath(location.pathname + location.hash), []);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    addEventListener("keydown", key); return () => removeEventListener("keydown", key);
  }, [open, close]);
  return <>
    <nav className="underlay" aria-label="Site menu" aria-hidden={!open} inert={!open} data-lenis-prevent>
      <div className="underlay__inner">
        <div className="underlay__top"><Blob icon theme="dark" label="Close menu" onClick={close}><X size={16}/></Blob>
          <a className="underlay__acct" href="/account" aria-label="Account and orders"><UserRound size={20}/></a></div>
        <ol className="underlay__list">{destinations.map(([label, url], i) =>
          <li key={url}><a href={url} onClick={close} className={"underlay__link" + (url === path || (url === "/" && path === "/") ? " is-current" : "")}>
            <span className="underlay__label">{label}</span><span className="underlay__num">{String(i + 1).padStart(2, "0")}</span></a></li>)}</ol>
        <div className="underlay__actions">
          <a className="underlay__hook" href="/support" onClick={close}><span><small>Field desk</small><strong>Ask a guide.</strong><em>Sizing, orders and exchanges, answered in chat.</em></span><span className="underlay__arrow"><ArrowUpRight size={20}/></span></a>
          <div className="underlay__outs"><a href="/shop?bag=open">Bag <ShoppingBag size={16}/></a><a href="/account">My account <UserRound size={16}/></a></div>
        </div>
        <div className="underlay__bottom"><div><span>Explore</span><a href="/shop?category=Bags">Bags</a><a href="/shop?category=Footwear">Footwear</a></div>
          <div><span>Help</span><a href="/support">Chat with us</a><a href="/#store-info">Store info</a></div></div>
      </div>
    </nav>
    <button className="underlay__overlay" aria-label="Close menu" tabIndex={-1} onClick={close}/>
  </>;
}

export function Masthead({ children, count }: { children?: ReactNode; count?: number }) {
  const [menu, setMenu] = useState(false);
  const [tucked, setTucked] = useState(false);
  useEffect(() => {
    let last = scrollY, ticking = false;
    const update = () => {
      ticking = false; const y = scrollY;
      if (y < Math.min(innerHeight, 600)) setTucked(false);
      else if (y > last + 6) setTucked(true);
      else if (y < last - 6) setTucked(false);
      last = y;
    };
    const on = () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } };
    addEventListener("scroll", on, { passive: true }); return () => removeEventListener("scroll", on);
  }, []);
  useEffect(() => {
    document.body.dataset.menuStatus = menu ? "open" : "closed"; lockScroll(menu);
  }, [menu]);
  return <>
    <Motion/>
    <header className={"site-nav" + (tucked && !menu ? " is-tucked" : "")}>
      <div className="site-nav__inner">
        <div className="site-nav__left"><Blob className="site-nav__menu" onClick={() => setMenu(true)} label="Open menu">
          <span className="bars" aria-hidden="true"><i/><i/><i/></span><span className="site-nav__menu-label">Menu</span></Blob></div>
        <a className="site-nav__seal" href="/" aria-label="Field and Trail home"><Seal/></a>
        <div className="site-nav__right">
          <Blob icon theme="cream" href="/support" label="Field desk chat" className="hide-sm"><MessageCircle size={20}/></Blob>
          {children ?? <span className="site-nav__cart"><Blob icon theme="cream" href="/shop?bag=open" label="Shopping bag"><ShoppingBag size={20}/></Blob>
            {!!count && <b className="site-nav__count">{count}</b>}</span>}
        </div>
      </div>
    </header>
    <UnderlayMenu open={menu} close={() => setMenu(false)}/>
  </>;
}

export function BagButton({ count, open }: { count: number; open: () => void }) {
  return <span className="site-nav__cart"><Blob icon theme="cream" onClick={open} label={`Shopping bag, ${count} items`}><ShoppingBag size={20}/></Blob>
    {count > 0 && <b className="site-nav__count">{count}</b>}</span>;
}

export function FieldFooter() {
  return <footer className="site-footer"><Tear edge="top" color="#0d0d0d" seed={21}/>
    <div className="shell site-footer__grid">
      <div className="site-footer__brand"><strong>Field &amp; Trail</strong><span className="scr">Est. 2026 · Everyday outdoors</span>
        <p>Packs, trail shoes and small essentials for taking the long way home. Same-price size exchanges on every eligible order.</p></div>
      <div><h2>Shop</h2><a href="/shop">All gear</a><a href="/shop?category=Bags">Bags</a><a href="/shop?category=Footwear">Footwear</a><a href="/shop?category=Accessories">Accessories</a></div>
      <div><h2>Explore</h2><a href="/#field-guide">Field guide</a><a href="/#kit-finder">Gear kits</a><a href="/#store-info">Store information</a></div>
      <div><h2>Help</h2><a href="/support">Field desk chat</a><a href="/account">Orders &amp; exchanges</a><a href="/account">Account</a></div>
    </div>
    <div className="shell site-footer__base"><span>© 2026 Field &amp; Trail outfitters</span><span>Demo storefront · test payments only</span></div>
  </footer>;
}
