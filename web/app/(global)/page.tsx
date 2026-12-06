"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Search,
  ArrowRight,
  ShoppingBag,
  ShoppingCart,
  X,
  Layers,
  ArrowUpDown,
  LayoutGrid,
  Flame,
  ChevronDown,
  Menu,
} from "lucide-react";
import { ProductCard } from "@/components/products/ProductCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "@/components/ui/carousel";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useMounted } from "@/hooks/useMounted";
import { useCategories } from "@/hooks/useSeller";
import { useProducts } from "@/hooks/useFontPage";
import { useCart } from "@/hooks/useCart";
import { formatPrice, getPricing } from "@/lib/price";
import { cn } from "@/lib/utils";
import type { Product } from "@/types/product.types";

type SortKey = "default" | "price-asc" | "price-desc" | "name";

/* ---------- Carousel-এর ছোট কার্ড ---------- */
function MiniProductCard({ product }: { product: Product }) {
  const { hasDiscount, finalPrice, percentOff } = getPricing(product);
  const image = product.images?.[0];

  return (
    <Link
      href={`/products/${product.slug}`}
      className="group block overflow-hidden rounded-xl border bg-card transition hover:shadow-md"
    >
      <div className="relative aspect-square overflow-hidden bg-muted">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image}
            alt={product.name}
            loading="lazy"
            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-muted-foreground">
            <ShoppingBag className="h-8 w-8" />
          </div>
        )}
        {hasDiscount && (
          <span className="absolute left-2 top-2 rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
            {percentOff}% OFF
          </span>
        )}
      </div>
      <div className="space-y-0.5 p-3">
        <p className="line-clamp-1 text-sm font-medium">{product.name}</p>
        <div className="flex items-baseline gap-1.5">
          <span className="text-sm font-bold">{formatPrice(finalPrice)}</span>
          {hasDiscount && (
            <span className="text-xs text-muted-foreground line-through">
              {formatPrice(product.price)}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}

export default function LandingPage() {
  const mounted = useMounted();
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [searchInput, setSearchInput] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");
  const [sort, setSort] = useState<SortKey>("default");

  const [carouselApi, setCarouselApi] = useState<CarouselApi>();
  const [paused, setPaused] = useState(false);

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

  // ড্রপডাউন মেনুর জন্য: প্রতিটা root-এর নিচে তার সাব-ক্যাটাগরি
  const categoryGroups = useMemo(
    () =>
      rootCategories.map((root) => ({
        root,
        children: categories.filter((c) => c.parent_id === root.id),
      })),
    [rootCategories, categories],
  );

  const sortedProducts = useMemo(() => {
    const list = [...products];
    const price = (p: Product) => getPricing(p).finalPrice;
    if (sort === "price-asc") list.sort((a, b) => price(a) - price(b));
    if (sort === "price-desc") list.sort((a, b) => price(b) - price(a));
    if (sort === "name") list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [products, sort]);

  // Carousel: সবচেয়ে বেশি ছাড়ের (স্টকে থাকা) ১০টা product
  const featured = useMemo(
    () =>
      products
        .filter((p) => p.stock > 0)
        .sort((a, b) => getPricing(b).percentOff - getPricing(a).percentOff)
        .slice(0, 10),
    [products],
  );

  // Auto-slide (hover করলে থামে)
  useEffect(() => {
    if (!carouselApi || paused) return;
    const id = setInterval(() => carouselApi.scrollNext(), 3500);
    return () => clearInterval(id);
  }, [carouselApi, paused]);

  const activeCategoryName = useMemo(
    () => categories.find((c) => c.id === selectedCategory)?.name,
    [categories, selectedCategory],
  );

  const resetFilters = () => {
    setSelectedCategory("");
    setSearchInput("");
    setSort("default");
  };

  const showCategoriesLoading = !mounted || loadingCategories;
  const showProductsLoading = !mounted || loadingProducts;
  const hasFilters = Boolean(selectedCategory || searchInput);
  const cartCount = cart?.totalItems ?? 0;
  const showCarousel =
    !showProductsLoading && !debouncedSearch && featured.length > 1;

  return (
    <div className="bg-background">
      {/* ১. ওপরের সারি: এক পাশে All Categories, অন্য পাশে Search */}
      <div className="sticky top-0 z-20 border-b bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/70">
        <div className="container mx-auto px-4 pt-3">
          <div className="flex items-center gap-3">
            {/* বাম পাশ: All Categories */}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="outline"
                    className="h-11 shrink-0 gap-2 rounded-lg"
                  />
                }
              >
                <Menu className="h-4 w-4" />
                <span className="hidden max-w-40 truncate sm:inline">
                  {activeCategoryName ?? "All Categories"}
                </span>
                <span className="sm:hidden">Categories</span>
                <ChevronDown className="h-4 w-4 opacity-60" />
              </DropdownMenuTrigger>

              <DropdownMenuContent
                align="start"
                className="max-h-[70vh] w-64 overflow-y-auto"
              >
                <DropdownMenuItem
                  onClick={() => setSelectedCategory("")}
                  className={cn(
                    "font-medium",
                    selectedCategory === "" && "bg-accent text-primary",
                  )}
                >
                  <LayoutGrid className="mr-2 h-4 w-4" />
                  All Categories
                </DropdownMenuItem>

                {showCategoriesLoading ? (
                  <div className="space-y-2 p-2">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <Skeleton key={i} className="h-6 w-full" />
                    ))}
                  </div>
                ) : (
                  categoryGroups.map(({ root, children }) => (
                    <div key={root.id}>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => setSelectedCategory(root.id)}
                        className={cn(
                          "text-xs font-semibold uppercase tracking-wide text-muted-foreground",
                          selectedCategory === root.id &&
                            "bg-accent text-primary",
                        )}
                      >
                        {root.name}
                      </DropdownMenuItem>
                      {children.map((sub) => (
                        <DropdownMenuItem
                          key={sub.id}
                          onClick={() => setSelectedCategory(sub.id)}
                          className={cn(
                            "pl-6 text-sm",
                            selectedCategory === sub.id &&
                              "bg-accent text-primary",
                          )}
                        >
                          {sub.name}
                        </DropdownMenuItem>
                      ))}
                    </div>
                  ))
                )}
              </DropdownMenuContent>
            </DropdownMenu>

            {/* ডান পাশ: Search */}
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="text"
                placeholder="Search for products, brands and more"
                className="h-11 rounded-lg bg-muted/50 pl-10 pr-10"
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

          {/* গোল আইকনের quick category strip */}
          <div className="flex gap-3 overflow-x-auto py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:gap-5">
            <button
              type="button"
              onClick={() => setSelectedCategory("")}
              className="flex w-16 shrink-0 flex-col items-center gap-1.5 sm:w-20"
            >
              <span
                className={cn(
                  "flex h-14 w-14 items-center justify-center rounded-full border bg-muted transition sm:h-16 sm:w-16",
                  selectedCategory === "" && "ring-2 ring-primary",
                )}
              >
                <LayoutGrid className="h-6 w-6 text-primary" />
              </span>
              <span
                className={cn(
                  "line-clamp-1 text-xs font-medium",
                  selectedCategory === "" && "text-primary",
                )}
              >
                All
              </span>
            </button>

            {showCategoriesLoading
              ? Array.from({ length: 6 }).map((_, i) => (
                  <div
                    key={i}
                    className="flex w-16 shrink-0 flex-col items-center gap-1.5 sm:w-20"
                  >
                    <Skeleton className="h-14 w-14 rounded-full sm:h-16 sm:w-16" />
                    <Skeleton className="h-3 w-12" />
                  </div>
                ))
              : rootCategories.map((cat) => {
                  const active = activeRootId === cat.id;
                  const img = cat.image_url || cat.image;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategory(cat.id)}
                      className="flex w-16 shrink-0 flex-col items-center gap-1.5 sm:w-20"
                    >
                      <span
                        className={cn(
                          "flex h-14 w-14 items-center justify-center overflow-hidden rounded-full border bg-muted text-lg font-semibold text-primary transition sm:h-16 sm:w-16",
                          active && "ring-2 ring-primary",
                        )}
                      >
                        {img ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={img}
                            alt={cat.name}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          cat.name.charAt(0).toUpperCase()
                        )}
                      </span>
                      <span
                        className={cn(
                          "line-clamp-1 w-full text-center text-xs font-medium",
                          active && "text-primary",
                        )}
                      >
                        {cat.name}
                      </span>
                    </button>
                  );
                })}
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 pb-28">
        {/* সাব-ক্যাটাগরি */}
        {!showCategoriesLoading && activeSubcategories.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border bg-muted/30 px-3.5 py-2.5">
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

        {/* ২. মাঝখানে Carousel */}
        {showCarousel && (
          <section className="mt-6">
            <div className="mb-3 flex items-center gap-2">
              <Flame className="h-5 w-5 text-primary" />
              <h2 className="text-lg font-bold tracking-tight">
                {activeCategoryName
                  ? `Top Deals in ${activeCategoryName}`
                  : "Deals of the Day"}
              </h2>
            </div>

            <div
              onMouseEnter={() => setPaused(true)}
              onMouseLeave={() => setPaused(false)}
            >
              <Carousel
                setApi={setCarouselApi}
                opts={{ align: "start", loop: true }}
                className="w-full"
              >
                <CarouselContent className="-ml-3">
                  {featured.map((product) => (
                    <CarouselItem
                      key={product.id}
                      className="basis-1/2 pl-3 sm:basis-1/3 md:basis-1/4 lg:basis-1/5"
                    >
                      <MiniProductCard product={product} />
                    </CarouselItem>
                  ))}
                </CarouselContent>
                <CarouselPrevious className="-left-3 hidden sm:flex" />
                <CarouselNext className="-right-3 hidden sm:flex" />
              </Carousel>
            </div>
          </section>
        )}

        {/* ৩. নিচে All Products */}
        <section id="products" className="mt-8 scroll-mt-32">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold tracking-tight">
                {debouncedSearch
                  ? "Search Results"
                  : (activeCategoryName ?? "All Products")}
              </h2>
              <span className="text-sm text-muted-foreground">
                {showProductsLoading ? "" : `(${sortedProducts.length})`}
              </span>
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

            <label className="flex items-center gap-2 text-sm text-muted-foreground">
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

          <div className="mt-4">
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
      </div>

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