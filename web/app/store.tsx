"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, Backpack, LayoutGrid, Minus, Plus, Rows3, Search, Trash2 } from "lucide-react";
import { BagButton, Drawer, FieldFooter, Masthead } from "./field";
import { FeatureHero, FieldNotes, FieldStory, KitFinder, Manifesto, Perks, SHADE, StoreInfo } from "./expedition";
import { type Gear, gearImage, gearUrl, price, uniqueGear } from "./gear";
import { Blob, Lbl, Tear } from "./ui";

type Bag = Record<number, number>;
type Add = (product: Gear, quantity: number) => void;

function ProductCard({ variants, bag, add, index }: { variants: Gear[]; bag: Bag; add: Add; index: number }) {
  const [id, setId] = useState(variants[0].variant_id);
  const p = variants.find(v => v.variant_id === id) ?? variants[0];
  const remaining = p.available - (bag[p.variant_id] ?? 0);
  return <article className="card" data-rise style={{ ["--tint" as string]: SHADE[index % SHADE.length] }}>
    <a className="card__img" href={gearUrl(p)} aria-label={"View " + p.name}><img loading="lazy" src={gearImage(p)} alt={p.name}/>
      <span className="card__n">{String(index + 1).padStart(2, "0")}</span><span className="card__go"><ArrowUpRight size={18}/></span></a>
    <div className="card__body"><span className="chip chip--ink"><i/>{p.category}</span>
      <h3><a href={gearUrl(p)}>{p.name}</a></h3>
      <div className="variant-pills">{variants.map(v => <button key={v.variant_id} aria-pressed={v.variant_id === p.variant_id} onClick={() => setId(v.variant_id)}>{v.label}</button>)}</div>
      <div className="card__buy"><strong>{price(p)}</strong>
        <Blob theme="dark" size="sm" disabled={remaining <= 0} onClick={() => add(p, 1)} label={"Add " + p.name + " to bag"}>
          {p.available === 0 ? "Sold out" : remaining <= 0 ? "In bag" : "Add to bag"} <Plus size={14}/></Blob></div>
    </div>
  </article>;
}

function GearShelf({ products, add, bag, initialCategory, home }: { products: Gear[]; add: Add; bag: Bag; initialCategory: string; home: boolean }) {
  const [category, setCategory] = useState(initialCategory);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("featured");
  const [grid, setGrid] = useState(!home);
  const rail = useRef<HTMLDivElement>(null);
  const visible = uniqueGear(products).filter(p => (category === "All gear" || category === p.category) &&
    (p.name + " " + p.category + " " + p.description).toLowerCase().includes(query.trim().toLowerCase()));
  if (sort !== "featured") visible.sort((a, b) => sort === "low" ? a.price_cents - b.price_cents : b.price_cents - a.price_cents);
  useEffect(() => { rail.current?.scrollTo({ left: 0, behavior: "instant" }); }, [category, query, sort, grid]);
  function scroll(direction: number) {
    const el = rail.current;
    if (el) el.scrollBy({ left: direction * (el.firstElementChild?.getBoundingClientRect().width ?? el.clientWidth) + direction * 20, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }
  return <section id="collection" className={"shelf" + (home ? "" : " shelf--page")}><div className="shell">
    <div className="shelf__head"><div><Lbl>The equipment catalog</Lbl>
      {home ? <h2 className="ttl">On the <span className="scr">shelf.</span></h2> : <h1 className="ttl">Shop the <span className="scr">gear.</span></h1>}</div>
      <label className="shop-search"><Search size={18}/><input aria-label="Search products" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find your gear"/></label></div>
    <div className="catalog-tools"><div className="filter-list">{["All gear", ...new Set(products.map(p => p.category))].map(c =>
      <button key={c} aria-pressed={category === c} onClick={() => setCategory(c)}>{c}</button>)}</div>
      <div className="shelf__opts"><select aria-label="Sort products" value={sort} onChange={e => setSort(e.target.value)}><option value="featured">Featured</option><option value="low">Price: low to high</option><option value="high">Price: high to low</option></select>
        <button className="sq-icon" aria-label={grid ? "Show scrolling shelf" : "Show grid"} onClick={() => setGrid(v => !v)}>{grid ? <Rows3 size={16}/> : <LayoutGrid size={16}/>}</button></div></div>
    <div ref={rail} className={"supply-shelf " + (grid ? "as-grid" : "as-rail")} data-lenis-prevent-horizontal>{visible.map((p, i) =>
      <ProductCard key={p.id} index={i} variants={products.filter(v => v.id === p.id)} bag={bag} add={add}/>)}</div>
    {!visible.length && <p className="txt">No gear matches your search. <button className="link-btn" onClick={() => { setQuery(""); setCategory("All gear"); }}>Clear filters</button></p>}
    <div className="shelf__foot"><small>{visible.length} {visible.length === 1 ? "item" : "items"}</small>{!grid && <div>
      <button className="sq-icon" aria-label="Scroll gear left" onClick={() => scroll(-1)}><ArrowLeft size={16}/></button>
      <button className="sq-icon" aria-label="Scroll gear right" onClick={() => scroll(1)}><ArrowRight size={16}/></button></div>}</div>
  </div></section>;
}

function ProductDetail({ product, products, bag, add }: { product: Gear; products: Gear[]; bag: Bag; add: Add }) {
  const [variant, setVariant] = useState(product.variant_id);
  const [quantity, setQuantity] = useState(1);
  const p = products.find(v => v.variant_id === variant) ?? product;
  const remaining = Math.max(0, p.available - (bag[p.variant_id] ?? 0));
  const units = Math.min(quantity, remaining);
  const gear = uniqueGear(products);
  const index = gear.findIndex(v => v.id === p.id);
  return <><section className="detail"><div className="shell">
    <div className="detail__route"><a href="/shop"><ArrowLeft size={16}/> Shop all gear</a><a href={gearUrl(gear[(index + 1) % gear.length])}>Next item <ArrowRight size={16}/></a></div>
    <div className="detail__spread"><div className="detail__portrait" data-rise><img src={gearImage(p)} alt={p.name}/><span className="detail__sku">{p.sku} / {p.category}</span></div>
      <div className="detail__buy"><Lbl>{p.category}</Lbl><h1 className="ttl">{p.name}</h1><p className="txt">{p.description}</p>
        <strong className="detail__price">{price(p)}</strong>
        <fieldset><legend>Choose {p.category === "Footwear" ? "size" : "variant"}</legend><div className="variant-pills">{products.filter(v => v.id === p.id).map(v =>
          <button key={v.variant_id} aria-pressed={variant === v.variant_id} onClick={() => { setVariant(v.variant_id); setQuantity(1); }}>{v.label}</button>)}</div></fieldset>
        <small className="detail__stock">{p.available ? p.available + " available" : "Sold out"}{bag[p.variant_id] ? " · " + bag[p.variant_id] + " in your bag" : ""}</small>
        <div className="order-controls"><div className="stepper"><button aria-label="Decrease quantity" disabled={units <= 1} onClick={() => setQuantity(units - 1)}><Minus size={15}/></button><output>{units}</output>
          <button aria-label="Increase quantity" disabled={units >= remaining} onClick={() => setQuantity(units + 1)}><Plus size={15}/></button></div>
          <Blob size="lg" disabled={units < 1} onClick={() => add(p, units)}>Add to bag</Blob></div>
        <details><summary>Size exchanges<span aria-hidden="true">+</span></summary><p>Eligible orders can be exchanged for an available size of the same product at the original price. Open your order or ask the field desk.</p></details>
        <a className="detail__ask" href="/support">Ask about this item <ArrowUpRight size={16}/></a></div></div>
  </div></section>
    <section className="also"><Tear edge="top" color="#0d0d0d" seed={91}/><div className="shell"><Lbl>Keep exploring</Lbl><h2 className="ttl">Also on <span className="scr">the trail.</span></h2><div className="also__grid">{[1, 2, 3].slice(0, gear.length - 1).map(offset => {
      const next = gear[(index + offset) % gear.length];
      return <a key={next.id} href={gearUrl(next)} data-rise><img loading="lazy" src={gearImage(next)} alt=""/><span>{next.name}<small>{price(next)}</small></span><ArrowUpRight size={18}/></a>;
    })}</div></div></section></>;
}

export default function Store({ products, view, id, initialBag = false, initialCategory = "All gear" }: { products: Gear[]; view: "home" | "shop" | "product"; id?: number; initialBag?: boolean; initialCategory?: string }) {
  const [bag, setBag] = useState<Bag>({});
  const [ready, setReady] = useState(false);
  const [showBag, setShowBag] = useState(initialBag);
  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("field-trail-bag") ?? "{}");
      const restored: Bag = {};
      for (const p of products) if (Number.isInteger(stored?.[p.variant_id]) && stored[p.variant_id] > 0) restored[p.variant_id] = Math.min(stored[p.variant_id], p.available);
      setBag(restored);
    } catch { /* Storage is optional. */ }
    setReady(true);
  }, [products]);
  useEffect(() => { if (ready) try { localStorage.setItem("field-trail-bag", JSON.stringify(bag)); } catch { /* Keep the bag in memory. */ } }, [bag, ready]);
  const add: Add = (p, quantity) => { setBag(old => ({ ...old, [p.variant_id]: Math.min(p.available, (old[p.variant_id] ?? 0) + quantity) })); setShowBag(true); };
  const lines = products.filter(p => bag[p.variant_id] > 0);
  const count = lines.reduce((n, p) => n + bag[p.variant_id], 0);
  const total = lines.reduce((n, p) => n + p.price_cents * bag[p.variant_id], 0);
  const catalog = uniqueGear(products);
  const units = products.reduce((n, p) => n + p.available, 0);
  const product = products.find(p => p.id === id);
  return <><Masthead><BagButton count={count} open={() => setShowBag(true)}/></Masthead>
    <main className={"page page--" + view}>
      {view === "home" && <><FeatureHero gear={catalog} units={units}/><Manifesto/><Perks/><FieldStory/></>}
      {view === "product" && product ? <ProductDetail key={id} product={product} products={products} bag={bag} add={add}/> :
        <GearShelf products={products} bag={bag} add={add} initialCategory={initialCategory} home={view === "home"}/>}
      {view === "home" && <FieldNotes/>}
      {view !== "product" && <><KitFinder gear={catalog} add={add}/><StoreInfo/></>}
    </main><FieldFooter/>
    {showBag && <Drawer title="Shopping bag" close={() => setShowBag(false)}>
      <h2 className="drawer__title">Your bag <span className="scr">({count})</span></h2>
      {!count && <div className="empty-bag"><Backpack size={50}/><p>Your bag is empty.</p><Blob theme="dark" href="/shop">Explore the gear <ArrowRight size={16}/></Blob></div>}
      {lines.map(p => <div className="bag-line" key={p.variant_id}><a href={gearUrl(p)}><img src={gearImage(p)} alt={p.name}/></a><div><h3>{p.name}</h3><small>{p.label} · {price(p)}</small>
        <div className="stepper"><button aria-label={"Decrease " + p.name} onClick={() => setBag(old => ({ ...old, [p.variant_id]: Math.max(0, old[p.variant_id] - 1) }))}><Minus size={14}/></button><output>{bag[p.variant_id]}</output>
          <button aria-label={"Increase " + p.name} disabled={bag[p.variant_id] >= p.available} onClick={() => setBag(old => ({ ...old, [p.variant_id]: Math.min(p.available, old[p.variant_id] + 1) }))}><Plus size={14}/></button></div></div>
        <button className="remove-line" aria-label={"Remove " + p.name} onClick={() => setBag(old => ({ ...old, [p.variant_id]: 0 }))}><Trash2 size={16}/></button></div>)}
      {count > 0 && <div className="bag-checkout"><p>Subtotal <strong>{price({ ...lines[0], price_cents: total })}</strong></p>
        <Blob size="lg" href="/account">Review order <ArrowRight size={18}/></Blob><button className="link-btn" onClick={() => setShowBag(false)}>Continue exploring</button></div>}
    </Drawer>}</>;
}
