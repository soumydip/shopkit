"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  ShoppingCart,
  Zap,
  CheckCircle2,
  PackageX,
  ShieldCheck,
  Truck,
  RotateCcw,
  Loader2,
  ImageOff,
  Sparkles,
} from "lucide-react";
import { ProductCard } from "@/components/products/ProductCard";
import { useMounted } from "@/hooks/useMounted";
import {
  useCategories,
  useProductBySlug,
  useInfiniteProducts,
  getCategoryTrail,
} from "@/hooks/useFontPage";
import { useAddToCart, useCart } from "@/hooks/useCart";
import { formatPrice, getPricing } from "@/lib/price";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const HIGHLIGHTS = [
  { icon: Truck, title: "Fast Dispatch", desc: "Live order tracking" },
  {
    icon: ShieldCheck,
    title: "Secure Payment",
    desc: "Razorpay and Cash on Delivery",
  },
  { icon: RotateCcw, title: "Easy Returns", desc: "Simple return process" },
];

export function ProductDetailsView({ slug }: { slug: string }) {
  const mounted = useMounted();
  const router = useRouter();

  const { data: product, isLoading, isError } = useProductBySlug(slug);
  const { data: categories = [] } = useCategories();
  const { data: cart } = useCart();
  const { mutateAsync: addToCart, isPending: isAdding } = useAddToCart();

  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const loadMoreSimilarRef = useRef<HTMLDivElement | null>(null);

  // Fetch products from the same category using cursor-based infinite query
  const {
    data: similarPages,
    isLoading: loadingSimilar,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteProducts({
    categoryId: product?.category_id || undefined,
    limit: 8,
  });

  // Trigger next page fetch when scrolling down to the similar products section
  useEffect(() => {
    const sentinel = loadMoreSimilarRef.current;
    if (
      !sentinel ||
      !hasNextPage ||
      isFetchingNextPage ||
      !product?.category_id
    ) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          fetchNextPage();
        }
      },
      { rootMargin: "200px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, product?.category_id]);

  // Exclude the currently viewed product and deduplicate items
  // Exclude the currently viewed product and deduplicate items
  const similarProducts = (() => {
    if (!product?.category_id) return [];
    const raw = similarPages?.pages.flatMap((page) => page.products) ?? [];
    const seen = new Set<string>([product.id]);
    return raw.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  })();
  const categoryTrail = product?.category_id
    ? getCategoryTrail(categories, product.category_id)
    : [];

  /* ---------------- Loading ---------------- */
  if (!mounted || isLoading) {
    return (
      <div className="container mx-auto px-4 py-8">
        <Skeleton className="mb-6 h-4 w-64" />
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <Skeleton className="aspect-square w-full rounded-2xl" />
          </div>
          <div className="space-y-4 lg:col-span-6">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-9 w-3/4" />
            <Skeleton className="h-24 w-full rounded-xl" />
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

  /* ---------------- Not found ---------------- */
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

  /* ---------------- Derived values ---------------- */
  const images = product.images?.filter(Boolean) ?? [];
  const hasImages = images.length > 0;
  const activeImage = hasImages
    ? (images[selectedImageIdx] ?? images[0])
    : null;

  const { hasDiscount, finalPrice, percentOff } = getPricing(product);
  const savings = product.price - finalPrice;

  const inCart =
    cart?.items.find((i) => i.product_id === product.id)?.quantity ?? 0;
  const isOutOfStock = product.stock <= 0;
  const remaining = Math.max(product.stock - inCart, 0);
  const canAdd = !isOutOfStock && remaining > 0;
  const maxQty = Math.max(1, Math.min(remaining, 10));
  const safeQty = Math.min(quantity, maxQty);
  const lowStock = !isOutOfStock && product.stock <= 5;

  const attributeEntries = Object.entries(product.attributes ?? {}).filter(
    ([k, v]) => k.trim() && String(v).trim(),
  );
  const longDescription = (product.description ?? "").length > 280;

  const goPrev = () =>
    setSelectedImageIdx((i) => (i - 1 + images.length) % images.length);
  const goNext = () => setSelectedImageIdx((i) => (i + 1) % images.length);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setZoom({
      x: ((e.clientX - rect.left) / rect.width) * 100,
      y: ((e.clientY - rect.top) / rect.height) * 100,
    });
  };

  const addCurrent = async (): Promise<boolean> => {
    if (!canAdd) return true;
    try {
      await addToCart({ productId: product.id, quantity: safeQty, product });
      toast.success(
        safeQty > 1 ? `${safeQty} items added to cart` : "Item added to cart",
      );
      setQuantity(1);
      return true;
    } catch {
      return false;
    }
  };

  const handleAddToCart = async () => {
    await addCurrent();
  };

  const handleBuyNow = async () => {
    if (await addCurrent()) router.push("/checkout");
  };

  const renderAddButtons = (compact = false) => (
    <div
      className={cn("flex gap-3", compact ? "flex-1" : "flex-col sm:flex-row")}
    >
      <Button
        type="button"
        size="lg"
        variant="outline"
        disabled={!canAdd || isAdding}
        onClick={handleAddToCart}
        className="h-12 flex-1 gap-2 font-semibold"
      >
        {isAdding ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <ShoppingCart className="h-4 w-4" />
        )}
        {!canAdd ? "Max in cart" : "Add to Cart"}
      </Button>

      <Button
        type="button"
        size="lg"
        disabled={isAdding || (!canAdd && inCart === 0)}
        onClick={handleBuyNow}
        className="h-12 flex-1 gap-2 font-semibold"
      >
        <Zap className="h-4 w-4" />
        Buy Now
      </Button>
    </div>
  );

  return (
    <div className="container mx-auto px-4 py-6 pb-28 lg:py-8 lg:pb-12">
      {/* Breadcrumb */}
      <nav className="mb-5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <Link href="/" className="hover:text-foreground hover:underline">
          Home
        </Link>
        {categoryTrail.map((cat) => (
          <span key={cat.id} className="flex items-center gap-1.5">
            <ChevronRight className="h-3.5 w-3.5" />
            <span>{cat.name}</span>
          </span>
        ))}
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="max-w-[220px] truncate font-medium text-foreground">
          {product.name}
        </span>
      </nav>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-10">
        {/* ---------- Left: Gallery ---------- */}
        <div className="lg:col-span-6">
          <div className="flex flex-col gap-3 lg:sticky lg:top-24 lg:flex-row-reverse">
            {/* Main image */}
            <div
              className="group relative aspect-square flex-1 cursor-zoom-in overflow-hidden rounded-2xl border bg-muted/20"
              onMouseMove={handleMouseMove}
              onMouseLeave={() => setZoom(null)}
            >
              {activeImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={activeImage}
                  alt={product.name}
                  className="h-full w-full object-cover transition-transform duration-150 ease-out"
                  style={{
                    transform: zoom ? "scale(1.8)" : "scale(1)",
                    transformOrigin: zoom ? `${zoom.x}% ${zoom.y}%` : "center",
                  }}
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-muted-foreground">
                  <ImageOff className="h-10 w-10" />
                  <span className="text-xs">No image available</span>
                </div>
              )}

              {hasDiscount && (
                <Badge className="absolute left-3 top-3 bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-600">
                  {percentOff}% OFF
                </Badge>
              )}

              {images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={goPrev}
                    aria-label="Previous image"
                    className="absolute left-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border bg-background/90 opacity-100 shadow transition hover:bg-background lg:opacity-0 lg:group-hover:opacity-100"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={goNext}
                    aria-label="Next image"
                    className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border bg-background/90 opacity-100 shadow transition hover:bg-background lg:opacity-0 lg:group-hover:opacity-100"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                  <span className="absolute bottom-3 right-3 rounded-full bg-background/80 px-2.5 py-0.5 text-xs font-medium backdrop-blur">
                    {selectedImageIdx + 1} / {images.length}
                  </span>
                </>
              )}
            </div>

            {images.length > 1 && (
              <div className="flex gap-2.5 overflow-x-auto pb-1 lg:max-h-[520px] lg:flex-col lg:overflow-y-auto lg:overflow-x-visible lg:pb-0 lg:pr-1">
                {images.map((imgUrl, idx) => (
                  <button
                    key={`${imgUrl}-${idx}`}
                    type="button"
                    onClick={() => setSelectedImageIdx(idx)}
                    aria-label={`Show image ${idx + 1}`}
                    className={cn(
                      "relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border-2 transition-all",
                      selectedImageIdx === idx
                        ? "border-primary ring-2 ring-primary/20"
                        : "border-transparent opacity-70 hover:opacity-100",
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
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
        </div>

        {/* ---------- Right: Info ---------- */}
        <div className="space-y-6 lg:col-span-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {isOutOfStock ? (
                <Badge variant="destructive">Out of Stock</Badge>
              ) : (
                <Badge
                  variant="secondary"
                  className="gap-1 text-emerald-700 dark:text-emerald-400"
                >
                  <CheckCircle2 className="h-3 w-3" />
                  In Stock
                </Badge>
              )}
              {lowStock && (
                <Badge
                  variant="outline"
                  className="border-orange-300 text-orange-600"
                >
                  Only {product.stock} left
                </Badge>
              )}
              {product.sku && (
                <Badge variant="outline" className="font-mono text-[11px]">
                  SKU: {product.sku}
                </Badge>
              )}
            </div>

            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {product.name}
            </h1>
          </div>

          {/* Price */}
          <div className="rounded-xl border bg-muted/20 p-4">
            <div className="flex flex-wrap items-baseline gap-3">
              <span className="text-3xl font-extrabold">
                {formatPrice(finalPrice)}
              </span>
              {hasDiscount && (
                <>
                  <span className="text-base text-muted-foreground line-through">
                    {formatPrice(product.price)}
                  </span>
                  <span className="rounded-md bg-emerald-600/10 px-2 py-0.5 text-sm font-semibold text-emerald-600">
                    {percentOff}% off
                  </span>
                </>
              )}
            </div>
            {hasDiscount && (
              <p className="mt-1 text-sm font-medium text-emerald-600">
                You save {formatPrice(savings)}
              </p>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              Inclusive of all taxes
            </p>
          </div>

          {inCart > 0 && (
            <div className="flex items-center justify-between rounded-lg border border-primary/30 bg-primary/5 px-3.5 py-2.5 text-sm">
              <span className="flex items-center gap-2">
                <ShoppingCart className="h-4 w-4 text-primary" />
                In cart: <strong>{inCart}</strong> item{inCart > 1 ? "s" : ""}
              </span>
              <Link
                href="/cart"
                className="font-medium text-primary hover:underline"
              >
                View Cart
              </Link>
            </div>
          )}

          {/* Quantity + Buttons */}
          {!isOutOfStock && (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <span className="text-sm font-medium">Quantity</span>
                <div className="inline-flex items-center rounded-lg border bg-background">
                  <button
                    type="button"
                    onClick={() => setQuantity(Math.max(1, safeQty - 1))}
                    disabled={!canAdd || safeQty <= 1}
                    aria-label="Decrease quantity"
                    className="flex h-10 w-10 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="w-10 text-center text-sm font-semibold tabular-nums">
                    {safeQty}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuantity(Math.min(maxQty, safeQty + 1))}
                    disabled={!canAdd || safeQty >= maxQty}
                    aria-label="Increase quantity"
                    className="flex h-10 w-10 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
                {safeQty >= maxQty && canAdd && (
                  <span className="text-xs text-muted-foreground">
                    Maximum {maxQty} items
                  </span>
                )}
              </div>

              <div className="hidden lg:block">{renderAddButtons()}</div>
            </div>
          )}

          {/* Highlights */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {HIGHLIGHTS.map(({ icon: Icon, title, desc }) => (
              <div
                key={title}
                className="flex items-start gap-2.5 rounded-xl border p-3"
              >
                <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div>
                  <p className="text-xs font-semibold">{title}</p>
                  <p className="text-xs text-muted-foreground">{desc}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <h2 className="text-sm font-semibold">About this item</h2>
            <p
              className={cn(
                "whitespace-pre-line text-sm leading-relaxed text-muted-foreground",
                !expanded && longDescription && "line-clamp-5",
              )}
            >
              {product.description}
            </p>
            {longDescription && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="text-xs font-medium text-primary hover:underline"
              >
                {expanded ? "Show less" : "Read more"}
              </button>
            )}
          </div>

          {/* Specifications */}
          {attributeEntries.length > 0 && (
            <Card>
              <CardContent className="p-4">
                <h3 className="mb-3 text-sm font-semibold">Specifications</h3>
                <div className="divide-y overflow-hidden rounded-lg border text-xs">
                  {attributeEntries.map(([key, value], i) => (
                    <div
                      key={key}
                      className={cn(
                        "grid grid-cols-3 gap-2 px-3.5 py-2.5",
                        i % 2 === 0 && "bg-muted/30",
                      )}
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

      {/* ---------- Similar Products in Same Category ---------- */}
      {(loadingSimilar || similarProducts.length > 0) && (
        <section className="mt-14 border-t pt-10">
          <div className="mb-5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary" />
              <h2 className="text-xl font-bold tracking-tight">
                Similar Products
                {product.category_id ? ` in ${product.category_name}` : ""}
              </h2>
            </div>
          </div>

          {loadingSimilar ? (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="space-y-3 rounded-xl border p-4">
                  <Skeleton className="aspect-square w-full rounded-lg" />
                  <Skeleton className="h-4 w-1/3" />
                  <Skeleton className="h-5 w-3/4" />
                  <Skeleton className="h-9 w-full" />
                </div>
              ))}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {similarProducts.map((item) => (
                  <ProductCard key={item.id} product={item} />
                ))}
              </div>

              <div
                ref={loadMoreSimilarRef}
                className="mt-8 flex justify-center py-2"
              >
                {isFetchingNextPage ? (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin text-primary" />
                    Loading more similar products...
                  </div>
                ) : hasNextPage ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => fetchNextPage()}
                  >
                    Show More
                  </Button>
                ) : null}
              </div>
            </>
          )}
        </section>
      )}

      {!isOutOfStock && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 px-4 py-3 backdrop-blur lg:hidden">
          <div className="mx-auto flex max-w-xl items-center gap-3">
            <div className="shrink-0">
              <p className="text-lg font-extrabold leading-tight">
                {formatPrice(finalPrice * safeQty)}
              </p>
              {hasDiscount && (
                <p className="text-[11px] text-emerald-600">
                  Save {formatPrice(savings * safeQty)}
                </p>
              )}
            </div>
            {renderAddButtons(true)}
          </div>
        </div>
      )}
    </div>
  );
}
