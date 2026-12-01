import { notFound } from "next/navigation";
import Store from "./store";
import type { Gear } from "./gear";
export default async function CatalogPage({view, id, category, bag = false}: {view: "home" | "shop" | "product"; id?: number; category?: string; bag?: boolean}) {
  let products: Gear[];
  try {
    const response = await fetch(`${process.env.SUPPORT_API_URL ?? "http://127.0.0.1:8000"}/products`, {cache:"no-store",signal:AbortSignal.timeout(5000)});
    if (!response.ok) throw new Error("Catalog unavailable");
    products = await response.json();
  } catch {
    return <main className="unavailable"><h1>Field &amp; Trail</h1><p>The catalog is temporarily unavailable.</p><a href="/">Try again</a></main>;
  }
  if (view === "product" && !products.some(p => p.id === id)) notFound();
  return <Store products={products} view={view} id={id} initialBag={bag} initialCategory={products.some(p=>p.category===category)?category:"All gear"}/>;
}
