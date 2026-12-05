export function buildProductHref(product: {
  id: string;
  name: string;
  slug?: string;
}): string {
  const baseSlug = (product.slug || product.name || "product")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return `/products/${baseSlug}--${product.id}`;
}

export function extractProductId(slugParam: string): string {
  if (slugParam.includes("--")) {
    return slugParam.split("--").pop() || slugParam;
  }
  return slugParam;
}
