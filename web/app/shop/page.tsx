import CatalogPage from "../catalog-page";
export default async function Shop({searchParams}: {searchParams: Promise<{bag?: string; category?: string}>}) {
  const params = await searchParams;
  return <CatalogPage view="shop" category={params.category} bag={params.bag === "open"}/>;
}
