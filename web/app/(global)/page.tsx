"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Search,
  Sparkles,
  ArrowRight,
  ShoppingBag,
  ShoppingCart,
  X,
  Layers,
  ArrowUpDown,
  Truck,
  ShieldCheck,
  RotateCcw,
} from "lucide-react";
import { ProductCard } from "@/components/products/ProductCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useMounted } from "@/hooks/useMounted";
import { useCategories } from "@/hooks/useSeller";
import { useProducts } from "@/hooks/useFontPage";
import { useCart } from "@/hooks/useCart";
import { formatPrice, getPricing } from "@/lib/price";

type SortKey = "default" | "price-asc" | "price-desc" | "name";

const TRUST = [
  { icon: Truck, title: "Fast Delivery", desc: "দ্রুত ও ট্র্যাকযোগ্য ডেলিভারি" },
  { icon: ShieldCheck, title: "Secure Payment", desc: "নিরাপদ চেকআউট" },
  { icon: RotateCcw, title: "Easy Returns", desc: "ঝামেলাহীন রিটার্ন" },
];

export default function LandingPage() {
  const mounted = useMounted();
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [searchInput, setSearchInput] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");
  const [sort, setSort] = useState<SortKey>("default");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const { data: categories = [], isLoading: loadingCategories } =
    useCategories();
  const { data: products = [], isLoading: loadingProducts } = useProducts({
    categoryId: selectedCategory || undefined,
    search: debouncedSearch,
  });
  const { data: cart } = useCart();

  // প্যারেন্ট এবং সাব-ক্যাটাগরি আলাদা করা
  const { rootCategories, activeRootId, activeSubcategories } = useMemo(() => {
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const roots = categories.filter(
      (c) => !c.parent_id || !catMap.has(c.parent_id),
    );

    if (!selectedCategory) {
      return { rootCategories: roots, activeRootId: "", activeSubcategories: [] };
    }

    const current = catMap.get(selectedCategory);
    const rootId =
      current?.parent_id && catMap.has(current.parent_id)
        ? current.parent_id
        : selectedCategory;

    return {
      rootCategories: roots,
      activeRootId: rootId,
      activeSubcategories: categories.filter((c) => c.parent_id === rootId),
    };
  }, [categories, selectedCategory]);

  const sortedProducts = useMemo(() => {
    const list = [...products];
    const price = (p: (typeof list)[number]) => getPricing(p).finalPrice;
    if (sort === "price-asc") list.sort((a, b) => price(a) - price(b));
    if (sort === "price-desc") list.sort((a, b) => price(b) - price(a));
    if (sort === "name") list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [products, sort]);

  const activeCategoryName = useMemo(
    () => categories.find((c) => c.id === selectedCategory)?.name,
    [categories, selectedCategory],
  );

  const scrollToProducts = () =>
    document.getElementById("products")?.scrollIntoView({ behavior: "smooth" });

  const resetFilters = () => {
    setSelectedCategory("");
    setSearchInput("");
    setSort("default");
  };

  const showCategoriesLoading = !mounted || loadingCategories;
  const showProductsLoading = !mounted || loadingProducts;
  const hasFilters = Boolean(selectedCategory || searchInput);
  const cartCount = cart?.totalItems ?? 0;

  return (
    <div className="bg-background">
      {/* Hero */}
      <section className="relative overflow-hidden border-b bg-gradient-to-b from-muted/60 to-background">
        <div className="pointer-events-none absolute inset-x-0 top-0 mx-auto h-64 max-w-3xl rounded-full bg-primary/10 blur-3xl" />
        <div className="container relative mx-auto px-4 py-16 md:py-24">
          <div className="mx-auto max-w-3xl text-center">
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border bg-background px-3.5 py-1.5 text-xs font-medium shadow-sm">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              <span>New Season Arrivals &amp; Exclusive Deals</span>
            </div>

            <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl md:text-6xl">
              Everything you need, <br className="hidden sm:inline" />
              delivered <span className="text-primary">fast &amp; fresh.</span>
            </h1>

            <p className="mx-auto mt-5 max-w-xl text-base text-muted-foreground sm:text-lg">
              Explore curated electronics, fashion, and everyday essentials with
              instant checkout and real-time order tracking.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Button size="lg" className="gap-2" onClick={scrollToProducts}>
                Explore Products
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>

            <div className="mx-auto mt-12 grid max-w-3xl grid-cols-1 gap-3 text-sm sm:grid-cols-3">
              {TRUST.map(({ icon: Icon, title, desc }) => (
                <div
                  key={title}
                  className="flex items-center gap-3 rounded-xl border bg-background/70 p-3 text-left backdrop-blur"
                >
                  <Icon className="h-5 w-5 shrink-0 text-primary" />
                  <div>
                    <p className="font-medium">{title}</p>
                    <p className="text-xs text-muted-foreground">{desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Products */}
      <section
        id="products"
        className="container mx-auto scroll-mt-4 px-4 py-12 pb-28"
      >
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">
              {activeCategoryName ?? "Featured Products"}
            </h2>
            <p className="text-sm text-muted-foreground">
              Browse our latest collection across categories
            </p>
          </div>

          <div className="relative w-full md:w-80">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="text"
              placeholder="Search products..."
              className="pl-9 pr-9"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput("")}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Sticky category bar */}
        <div className="sticky top-0 z-20 -mx-4 mt-6 border-b bg-background/80 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/60">
          <div className="flex items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <Button
              variant={selectedCategory === "" ? "default" : "outline"}
              size="sm"
              className="rounded-full"
              onClick={() => setSelectedCategory("")}
            >
              All Products
            </Button>

            {showCategoriesLoading
              ? Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-8 w-24 rounded-full" />
                ))
              : rootCategories.map((cat) => (
                  <Button
                    key={cat.id}
                    variant={activeRootId === cat.id ? "default" : "outline"}
                    size="sm"
                    className="whitespace-nowrap rounded-full"
                    onClick={() => setSelectedCategory(cat.id)}
                  >
                    {cat.name}
                  </Button>
                ))}
          </div>
        </div>

        {/* Subcategories */}
        {!showCategoriesLoading && activeSubcategories.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border bg-muted/30 px-3.5 py-2.5">
            <span className="mr-1 flex items-center gap-1 text-xs font-semibold text-muted-foreground">
              <Layers className="h-3.5 w-3.5 text-primary" />
              Subcategories:
            </span>

            <Button
              variant={selectedCategory === activeRootId ? "secondary" : "ghost"}
              size="sm"
              className="h-7 rounded-full text-xs"
              onClick={() => setSelectedCategory(activeRootId)}
            >
              All
            </Button>

            {activeSubcategories.map((sub) => (
              <Button
                key={sub.id}
                variant={selectedCategory === sub.id ? "default" : "outline"}
                size="sm"
                className="h-7 rounded-full text-xs"
                onClick={() => setSelectedCategory(sub.id)}
              >
                {sub.name}
              </Button>
            ))}
          </div>
        )}

        {/* Result count + sort */}
        <div className="mt-4 flex items-center justify-between gap-3 text-sm text-muted-foreground">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              {showProductsLoading
                ? "Loading..."
                : `${sortedProducts.length} products`}
            </span>
            {debouncedSearch && (
              <span className="rounded-full border bg-muted/50 px-2.5 py-0.5 text-xs">
                “{debouncedSearch}”
              </span>
            )}
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs text-primary hover:underline"
              >
                Clear all
              </button>
            )}
          </div>

          <label className="flex items-center gap-2">
            <ArrowUpDown className="h-4 w-4" />
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
              className="rounded-md border bg-background px-2 py-1 text-sm text-foreground"
            >
              <option value="default">Relevance</option>
              <option value="price-asc">Price: Low to High</option>
              <option value="price-desc">Price: High to Low</option>
              <option value="name">Name: A–Z</option>
            </select>
          </label>
        </div>

        {/* Grid */}
        <div className="mt-6">
          {showProductsLoading ? (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="space-y-3 rounded-xl border p-4">
                  <Skeleton className="aspect-square w-full rounded-lg" />
                  <Skeleton className="h-4 w-1/3" />
                  <Skeleton className="h-5 w-3/4" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-9 w-full" />
                </div>
              ))}
            </div>
          ) : sortedProducts.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed py-16 text-center">
              <ShoppingBag className="h-10 w-10 text-muted-foreground" />
              <h3 className="mt-4 text-lg font-semibold">No products found</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Try clearing your search or selecting a different category.
              </p>
              {hasFilters && (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={resetFilters}
                >
                  Reset Filters
                </Button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {sortedProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Floating cart bar */}
      {mounted && cartCount > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-4">
          <Link
            href="/cart"
            className="pointer-events-auto flex w-full max-w-md items-center justify-between gap-4 rounded-full bg-foreground px-5 py-3 text-background shadow-xl transition hover:opacity-90"
          >
            <span className="flex items-center gap-2 text-sm font-medium">
              <ShoppingCart className="h-4 w-4" />
              {cartCount} {cartCount > 1 ? "items" : "item"}
              <span className="opacity-60">·</span>
              {formatPrice(cart?.finalTotal ?? 0)}
            </span>
            <span className="flex items-center gap-1 text-sm font-semibold">
              View Cart
              <ArrowRight className="h-4 w-4" />
            </span>
          </Link>
        </div>
      )}
    </div>
  );
}