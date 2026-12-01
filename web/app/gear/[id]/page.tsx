import CatalogPage from "../../catalog-page";
export default async function GearPage({params}: {params: Promise<{id: string}>}) {
  return <CatalogPage view="product" id={Number((await params).id)}/>;
}
