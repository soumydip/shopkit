"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Search,
  ArrowRight,
  ShoppingBag,
  ShoppingCart,
  X,
  Layers,
  LayoutGrid,
  ChevronDown,
  Menu,
  Loader2,
  SlidersHorizontal,
  ArrowUpDown,
  Check,
  RotateCcw,
} from "lucide-react";
import { ProductCard } from "@/components/products/ProductCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useMounted } from "@/hooks/useMounted";
import { useCategories } from "@/hooks/useSeller";
import {
  useBrands,
  useInfiniteProducts,
  type ProductSortOption,
} from "@/hooks/useFontPage";
import { useCart } from "@/hooks/useCart";
import { formatPrice } from "@/lib/price";
import { cn } from "@/lib/utils";

type SortKey = "default" | "popularity" | "price-asc" | "price-desc" | "name";

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "default", label: "Newest Arrivals" },
  { value: "popularity", label: "Popularity" },
  { value: "price-asc", label: "Price: Low to High" },
  { value: "price-desc", label: "Price: High to Low" },
  { value: "name", label: "Name: A–Z" },
];

export default function LandingPage() {
  const mounted = useMounted();
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const [inStockOnly, setInStockOnly] = useState<boolean>(false);
  const [searchInput, setSearchInput] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");
  const [sort, setSort] = useState<SortKey>("default");

  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const handleSelectCategory = (catId: string) => {
    setSelectedCategory(catId);
    setSelectedBrands([]);
  };

  const toggleBrand = (brandName: string) => {
    setSelectedBrands((prev) =>
      prev.includes(brandName)
        ? prev.filter((b) => b !== brandName)
        : [...prev, brandName],
    );
  };

  const apiSortBy: ProductSortOption = (() => {
    if (sort === "popularity") return "popularity";
    if (sort === "price-asc") return "price_asc";
    if (sort === "price-desc") return "price_desc";
    return "newest";
  })();

  const { data: categories = [], isLoading: loadingCategories } =
    useCategories();
  const { data: brands = [], isLoading: loadingBrands } = useBrands(
    selectedCategory || undefined,
  );

  const {
    data: productPages,
    isLoading: loadingProducts,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteProducts({
    categoryId: selectedCategory || undefined,
    brands: selectedBrands,
    search: debouncedSearch,
    inStock: inStockOnly,
    sortBy: apiSortBy,
    limit: 12,
  });

  const { data: cart } = useCart();

  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!sentinel || !hasNextPage || isFetchingNextPage) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          fetchNextPage();
        }
      },
      { rootMargin: "250px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const products = (() => {
    const raw = productPages?.pages.flatMap((page) => page.products) ?? [];
    const seen = new Set<string>();
    return raw.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  })();

  const { rootCategories, activeRootId, activeSubcategories } = (() => {
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const roots = categories.filter(
      (c) => !c.parent_id || !catMap.has(c.parent_id),
    );

    if (!selectedCategory) {
      return {
        rootCategories: roots,
        activeRootId: "",
        activeSubcategories: [],
      };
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
  })();

  const categoryGroups = rootCategories.map((root) => ({
    root,
    children: categories.filter((c) => c.parent_id === root.id),
  }));

  const sortedProducts =
    sort === "name"
      ? [...products].sort((a, b) => a.name.localeCompare(b.name))
      : products;

  const activeCategoryName = categories.find(
    (c) => c.id === selectedCategory,
  )?.name;

  const activeFilterCount = selectedBrands.length + (inStockOnly ? 1 : 0);

  const resetFilters = () => {
    setSelectedCategory("");
    setSelectedBrands([]);
    setInStockOnly(false);
    setSearchInput("");
    setSort("default");
  };

  const resetBrandAndStock = () => {
    setSelectedBrands([]);
    setInStockOnly(false);
  };

  const showCategoriesLoading = !mounted || loadingCategories;
  const showProductsLoading = !mounted || loadingProducts;
  const hasAnyActiveState = Boolean(
    selectedCategory ||
    selectedBrands.length > 0 ||
    inStockOnly ||
    searchInput ||
    sort !== "default",
  );
  const cartCount = cart?.totalItems ?? 0;

  const headingTitle = (() => {
    if (debouncedSearch) return "Search Results";
    if (selectedBrands.length === 1) {
      return `${selectedBrands[0]}${activeCategoryName ? ` in ${activeCategoryName}` : ""}`;
    }
    if (selectedBrands.length > 1) {
      return `${selectedBrands.length} Brands${activeCategoryName ? ` in ${activeCategoryName}` : ""}`;
    }
    return activeCategoryName ?? "All Products";
  })();

  const filterButtonLabel = (() => {
    if (selectedBrands.length === 1) return selectedBrands[0];
    if (selectedBrands.length > 1) return `${selectedBrands.length} Brands`;
    return "Filter";
  })();

  return (
    <div className="bg-background">
      {/* Sticky Header: Category Menu + Search + Quick Category Strip */}
      <div className="sticky top-0 z-20 border-b bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/70">
        <div className="container mx-auto px-4 pt-3">
          <div className="flex items-center gap-3">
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
                  onClick={() => handleSelectCategory("")}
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
                        onClick={() => handleSelectCategory(root.id)}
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
                          onClick={() => handleSelectCategory(sub.id)}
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

          {/* Quick category strip */}
          <div className="flex gap-3 overflow-x-auto py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:gap-5">
            <button
              type="button"
              onClick={() => handleSelectCategory("")}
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
                      onClick={() => handleSelectCategory(cat.id)}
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
        {/* Subcategories Strip */}
        {!showCategoriesLoading && activeSubcategories.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border bg-muted/30 px-3.5 py-2.5">
            <span className="mr-1 flex items-center gap-1 text-xs font-semibold text-muted-foreground">
              <Layers className="h-3.5 w-3.5 text-primary" />
              Subcategories:
            </span>

            <Button
              variant={
                selectedCategory === activeRootId ? "secondary" : "ghost"
              }
              size="sm"
              className="h-7 rounded-full text-xs"
              onClick={() => handleSelectCategory(activeRootId)}
            >
              All
            </Button>

            {activeSubcategories.map((sub) => (
              <Button
                key={sub.id}
                variant={selectedCategory === sub.id ? "default" : "outline"}
                size="sm"
                className="h-7 rounded-full text-xs"
                onClick={() => handleSelectCategory(sub.id)}
              >
                {sub.name}
              </Button>
            ))}
          </div>
        )}

        {/* Main Products Section */}
        <section id="products" className="mt-6 scroll-mt-32">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold tracking-tight">
                {headingTitle}
              </h2>
              <span className="text-sm text-muted-foreground">
                {showProductsLoading
                  ? ""
                  : `(${sortedProducts.length}${hasNextPage ? "+" : ""})`}
              </span>
              {hasAnyActiveState && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="text-xs text-primary hover:underline"
                >
                  Clear all
                </button>
              )}
            </div>

            {/* Right Controls: Multi-Brand & Stock Filter + Default Visible Sort By */}
            <div className="flex flex-wrap items-center gap-2.5">
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-9 gap-2 rounded-lg font-medium"
                    />
                  }
                >
                  <SlidersHorizontal className="h-4 w-4 text-primary" />
                  <span className="max-w-32 truncate">{filterButtonLabel}</span>
                  {activeFilterCount > 0 && (
                    <Badge className="ml-0.5 h-5 min-w-5 rounded-full px-1.5 text-[11px]">
                      {activeFilterCount}
                    </Badge>
                  )}
                  <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                </DropdownMenuTrigger>

                <DropdownMenuContent
                  align="end"
                  className="max-h-[65vh] w-68 overflow-y-auto p-1.5"
                >
                  <div className="flex items-center justify-between px-2 py-1.5">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Availability
                    </span>
                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={resetBrandAndStock}
                        className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reset
                      </button>
                    )}
                  </div>

                  <DropdownMenuItem
                    onClick={(e) => {
                      e.preventDefault();
                      setInStockOnly((prev) => !prev);
                    }}
                    className={cn(
                      "flex items-center justify-between text-sm",
                      inStockOnly && "bg-accent font-medium text-primary",
                    )}
                  >
                    <span>In Stock Only</span>
                    {inStockOnly && <Check className="h-4 w-4" />}
                  </DropdownMenuItem>

                  <DropdownMenuSeparator />

                  <div className="px-2 py-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Brands {activeCategoryName ? `(${activeCategoryName})` : ""}
                  </div>

                  <DropdownMenuItem
                    onClick={(e) => {
                      e.preventDefault();
                      setSelectedBrands([]);
                    }}
                    className={cn(
                      "flex items-center justify-between text-sm",
                      selectedBrands.length === 0 &&
                        "bg-accent font-medium text-primary",
                    )}
                  >
                    <span>All Brands</span>
                    {selectedBrands.length === 0 && (
                      <Check className="h-4 w-4" />
                    )}
                  </DropdownMenuItem>

                  {loadingBrands ? (
                    <div className="space-y-1.5 p-2">
                      <Skeleton className="h-5 w-full" />
                      <Skeleton className="h-5 w-4/5" />
                    </div>
                  ) : brands.length === 0 ? (
                    <div className="px-2 py-1.5 text-xs text-muted-foreground">
                      No brands available
                    </div>
                  ) : (
                    brands.map((brand) => {
                      const isChecked = selectedBrands.includes(brand.name);
                      return (
                        <DropdownMenuItem
                          key={brand.name}
                          onClick={(e) => {
                            e.preventDefault();
                            toggleBrand(brand.name);
                          }}
                          className={cn(
                            "flex items-center justify-between gap-2 text-sm",
                            isChecked && "bg-accent font-medium text-primary",
                          )}
                        >
                          <span className="flex items-center gap-2 truncate">
                            <span
                              className={cn(
                                "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                                isChecked
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-muted-foreground/40",
                              )}
                            >
                              {isChecked && <Check className="h-3 w-3" />}
                            </span>
                            <span className="truncate">{brand.name}</span>
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground">
                            ({brand.count})
                          </span>
                        </DropdownMenuItem>
                      );
                    })
                  )}
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Always Visible Sort By Select */}
              <label className="flex h-9 items-center gap-1.5 rounded-lg border bg-background px-2.5 text-sm text-muted-foreground">
                <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-primary" />
                <span className="hidden text-xs font-medium sm:inline">
                  Sort:
                </span>
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as SortKey)}
                  aria-label="Sort products"
                  className="cursor-pointer bg-transparent text-sm font-medium text-foreground focus:outline-none"
                >
                  {SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {/* Active Brand & Availability Pills */}
          {activeFilterCount > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {selectedBrands.map((brandName) => (
                <Badge
                  key={brandName}
                  variant="secondary"
                  className="gap-1.5 py-1 pl-2.5 pr-1.5"
                >
                  {brandName}
                  <button
                    type="button"
                    onClick={() => toggleBrand(brandName)}
                    className="rounded-full p-0.5 hover:bg-muted"
                    aria-label={`Remove ${brandName}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}

              {inStockOnly && (
                <Badge
                  variant="secondary"
                  className="gap-1.5 py-1 pl-2.5 pr-1.5"
                >
                  In Stock Only
                  <button
                    type="button"
                    onClick={() => setInStockOnly(false)}
                    className="rounded-full p-0.5 hover:bg-muted"
                    aria-label="Clear availability"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              )}
            </div>
          )}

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
                <h3 className="mt-4 text-lg font-semibold">
                  No products found
                </h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Try clearing your search or selecting a different filter.
                </p>
                {hasAnyActiveState && (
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
              <>
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                  {sortedProducts.map((product) => (
                    <ProductCard key={product.id} product={product} />
                  ))}
                </div>

                {/* Infinite Scroll Sentinel & Loading State */}
                <div
                  ref={loadMoreRef}
                  className="mt-8 flex flex-col items-center justify-center py-4"
                >
                  {isFetchingNextPage ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin text-primary" />
                      Loading more products...
                    </div>
                  ) : hasNextPage ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => fetchNextPage()}
                    >
                      Load More
                    </Button>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      You have reached the end of the catalog.
                    </p>
                  )}
                </div>
              </>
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
