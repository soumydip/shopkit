import type { Product } from "@/types/product.types";

export const formatPrice = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(n);
// get pricing details from product
export function getPricing(p: Pick<Product, "price" | "discount_price">) {
  const hasDiscount =
    p.discount_price != null &&
    p.discount_price > 0 &&
    p.discount_price < p.price;
  const finalPrice = hasDiscount ? (p.discount_price as number) : p.price;
  const percentOff = hasDiscount
    ? Math.round(((p.price - finalPrice) / p.price) * 100)
    : 0;
  return { hasDiscount, finalPrice, percentOff };
}
