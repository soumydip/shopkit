"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ChevronRight,
  Minus,
  Plus,
  ShoppingCart,
  Zap,
  CheckCircle2,
  PackageX,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { useMounted } from "@/hooks/useMounted";
import {
  useCategories,
  useProductBySlug,
  getCategoryTrail,
} from "@/hooks/useFontPage";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAddToCart } from "@/hooks/useCart";

export function ProductDetailsView({ slug }: { slug: string }) {
  const mounted = useMounted();
  const router = useRouter();

  const { data: product, isLoading, isError } = useProductBySlug(slug);
  const { data: categories = [] } = useCategories();
  const { mutateAsync: addToCart, isPending: isAdding } = useAddToCart();

  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [quantity, setQuantity] = useState(1);

  const categoryTrail = product?.category_id
    ? getCategoryTrail(categories, product.category_id)
    : [];

  if (!mounted || isLoading) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <Skeleton className="aspect-square w-full rounded-xl" />
          </div>
          <div className="space-y-4 lg:col-span-7">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-8 w-3/4" />
            <Skeleton className="h-10 w-48" />
            <Skeleton className="h-24 w-full" />
            <div className="flex gap-3 pt-4">
              <Skeleton className="h-12 flex-1" />
              <Skeleton className="h-12 flex-1" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (isError || !product) {
    return (
      <div className="container mx-auto flex min-h-[60vh] flex-col items-center justify-center px-4 py-16 text-center">
        <PackageX className="h-12 w-12 text-muted-foreground" />
        <h1 className="mt-4 text-2xl font-bold">Product Not Found</h1>
        <p className="mt-1.5 max-w-md text-sm text-muted-foreground">
          The product you are looking for may have been removed or the link is
          incorrect.
        </p>
        <Link href="/" className={cn(buttonVariants(), "mt-6 gap-1.5")}>
          <ArrowLeft className="h-4 w-4" />
          Back to Storefront
        </Link>
      </div>
    );
  }

  const images =
    product.images && product.images.length > 0
      ? product.images
      : ["https://placehold.co/600x600/f4f4f5/71717a?text=Shopkit"];

  const activeImage = images[selectedImageIdx] ?? images[0];

  const hasDiscount =
    typeof product.discount_price === "number" &&
    product.discount_price > 0 &&
    product.discount_price < product.price;

  const finalPrice = hasDiscount ? product.discount_price! : product.price;
  const discountPercent = hasDiscount
    ? Math.round(((product.price - finalPrice) / product.price) * 100)
    : 0;

  const isOutOfStock = product.stock <= 0;
  const maxQty = Math.max(1, Math.min(product.stock, 10));
  const attributeEntries = Object.entries(product.attributes ?? {}).filter(
    ([k, v]) => k.trim() && String(v).trim(),
  );

  const handleAddToCart = async () => {
    await addToCart({ productId: product.id, quantity });
  };

  const handleBuyNow = async () => {
    try {
      await addToCart({ productId: product.id, quantity });
      router.push("/checkout");
    } catch {
      // Error toast hook theke handle kora hoyeche
    }
  };

  return (
    <div className="container mx-auto px-4 py-8">
      {/* Breadcrumb Navigation */}
      <nav className="mb-6 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <Link href="/" className="hover:text-foreground hover:underline">
          Home
        </Link>
        {categoryTrail.map((cat) => (
          <span key={cat.id} className="flex items-center gap-1.5">
            <ChevronRight className="h-3.5 w-3.5" />
            <span className="font-medium text-foreground">{cat.name}</span>
          </span>
        ))}
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="truncate max-w-[220px]">{product.name}</span>
      </nav>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left: Product Image Gallery */}
        <div className="space-y-3 lg:col-span-5">
          <div className="relative aspect-square overflow-hidden rounded-2xl border bg-muted/20">
            <img
              src={activeImage}
              alt={product.name}
              className="h-full w-full object-cover"
            />
            {hasDiscount && (
              <Badge className="absolute left-3 top-3 bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-600">
                {discountPercent}% OFF
              </Badge>
            )}
          </div>

          {images.length > 1 && (
            <div className="flex gap-2.5 overflow-x-auto pb-1">
              {images.map((imgUrl, idx) => (
                <button
                  key={`${imgUrl}-${idx}`}
                  type="button"
                  onClick={() => setSelectedImageIdx(idx)}
                  className={cn(
                    "relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border-2 transition-all",
                    selectedImageIdx === idx
                      ? "border-primary ring-2 ring-primary/20"
                      : "border-transparent opacity-70 hover:opacity-100",
                  )}
                >
                  <img
                    src={imgUrl}
                    alt={`${product.name} thumbnail ${idx + 1}`}
                    className="h-full w-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right: Product Info, Pricing & Actions */}
        <div className="space-y-6 lg:col-span-7">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {product.sku && (
                <Badge variant="outline" className="font-mono text-[11px]">
                  SKU: {product.sku}
                </Badge>
              )}
              {isOutOfStock ? (
                <Badge variant="destructive">Out of Stock</Badge>
              ) : (
                <Badge
                  variant="secondary"
                  className="gap-1 text-emerald-700 dark:text-emerald-400"
                >
                  <CheckCircle2 className="h-3 w-3" />
                  In Stock ({product.stock} available)
                </Badge>
              )}
            </div>

            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {product.name}
            </h1>
          </div>

          {/* Pricing Block */}
          <div className="rounded-xl border bg-muted/20 p-4">
            <div className="flex flex-wrap items-baseline gap-3">
              <span className="text-3xl font-extrabold">
                ₹{finalPrice.toLocaleString("en-IN")}
              </span>
              {hasDiscount && (
                <>
                  <span className="text-base text-muted-foreground line-through">
                    ₹{product.price.toLocaleString("en-IN")}
                  </span>
                  <span className="text-sm font-semibold text-emerald-600">
                    You save ₹
                    {(product.price - finalPrice).toLocaleString("en-IN")}
                  </span>
                </>
              )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Inclusive of all taxes
            </p>
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <h2 className="text-sm font-semibold">About this item</h2>
            <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
              {product.description}
            </p>
          </div>

          {/* Quantity & Action Buttons */}
          {!isOutOfStock && (
            <div className="space-y-4 pt-2">
              <div className="flex items-center gap-3">
                <span className="text-sm font-medium">Quantity:</span>
                <div className="inline-flex items-center rounded-lg border bg-background">
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    disabled={quantity <= 1}
                    className="flex h-9 w-9 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="w-10 text-center text-sm font-semibold">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                    disabled={quantity >= maxQty}
                    className="flex h-9 w-9 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row">
                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  disabled={isAdding}
                  onClick={handleAddToCart}
                  className="h-12 flex-1 gap-2 font-semibold"
                >
                  <ShoppingCart className="h-4 w-4" />
                  {isAdding ? "Adding to Cart..." : "Add to Cart"}
                </Button>

                <Button
                  type="button"
                  size="lg"
                  disabled={isAdding}
                  onClick={handleBuyNow}
                  className="h-12 flex-1 gap-2 font-semibold"
                >
                  <Zap className="h-4 w-4" />
                  Buy Now
                </Button>
              </div>
            </div>
          )}

          {/* Service Highlights */}
          <div className="grid grid-cols-1 gap-3 border-t pt-4 sm:grid-cols-2">
            <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
              <Truck className="h-4 w-4 shrink-0 text-primary" />
              <span>Fast dispatch &amp; live order tracking</span>
            </div>
            <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
              <ShieldCheck className="h-4 w-4 shrink-0 text-primary" />
              <span>Secure Razorpay &amp; Cash on Delivery</span>
            </div>
          </div>

          {/* Specifications Table */}
          {attributeEntries.length > 0 && (
            <Card>
              <CardContent className="p-4">
                <h3 className="mb-3 text-sm font-semibold">Specifications</h3>
                <div className="divide-y rounded-lg border text-xs">
                  {attributeEntries.map(([key, value]) => (
                    <div
                      key={key}
                      className="grid grid-cols-3 gap-2 px-3.5 py-2.5"
                    >
                      <span className="font-medium capitalize text-muted-foreground">
                        {key}
                      </span>
                      <span className="col-span-2 font-semibold text-foreground">
                        {String(value)}
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
