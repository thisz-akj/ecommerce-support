export type Gear = {
  id: number;
  variant_id: number;
  sku: string;
  name: string;
  category: string;
  description: string;
  image_url: string;
  label: string;
  price_cents: number;
  currency: string;
  available: number;
};

const gearNames = ["Trailhead Pack", "Alpine Daypack", "Ridge Runner", "Everyday Runner", "Field Watch", "Summit Sunglasses", "Weekend Duffel", "Everyday Cap"];

export function gearImage(product: Pick<Gear, "name" | "image_url">) {
  const index = gearNames.indexOf(product.name);
  return index < 0 ? product.image_url : `/field/gear-${index + 1}.webp`;
}

export const price = (p: Gear) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: p.currency, maximumFractionDigits: p.price_cents % 100 ? 2 : 0
}).format(p.price_cents / 100);

export const gearUrl = (p: Gear) => `/gear/${p.id}`;
export const uniqueGear = (products: Gear[]) => products.filter((p, index) => products.findIndex(item => item.id === p.id) === index);
