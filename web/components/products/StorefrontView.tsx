"use client";

import { useMemo, useState } from "react";
import { Search, SlidersHorizontal, PackageSearch } from "lucide-react";
import { useMounted } from "@/hooks/useMounted";
import { useCategories } from "@/hooks/useSeller";
import {
  useStorefrontProducts,
  getCategoryAndDescendantIds,
} from "@/hooks/useFontPage";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CategoryFilterBar } from "./CategoryFilterBar";
import { ProductCard } from "./ProductCard";

type SortOption = "default" | "price-asc" | "price-desc";

export function StorefrontView() {
  const mounted = useMounted();
  const { data: categories, isLoading: loadingCats } = useCategories();
  const { data: products, isLoading: loadingProds } = useStorefrontProducts();

  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    null,
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("default");

  const categoryList = useMemo(() => categories ?? [], [categories]);
  const productList = useMemo(() => products ?? [], [products]);

  const categoryNameMap = useMemo(() => {
    const map = new Map<string, string>();
    categoryList.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [categoryList]);

  // নির্বাচিত প্যারেন্ট বা সাব-ক্যাটাগরি, সার্চ এবং সর্টিং অনুযায়ী প্রোডাক্ট ফিল্টার করা
  const filteredProducts = useMemo(() => {
    const allowedCategoryIds = getCategoryAndDescendantIds(
      categoryList,
      selectedCategoryId,
    );
    const query = searchQuery.trim().toLowerCase();

    const filtered = productList.filter((product) => {
      if (allowedCategoryIds && !allowedCategoryIds.has(product.category_id)) {
        return false;
      }

      if (query) {
        const matchesName = product.name.toLowerCase().includes(query);
        const matchesDesc = (product.description ?? "")
          .toLowerCase()
          .includes(query);
        const matchesSku = (product.sku ?? "").toLowerCase().includes(query);
        if (!matchesName && !matchesDesc && !matchesSku) return false;
      }

      return true;
    });

    if (sortBy === "price-asc") {
      return [...filtered].sort((a, b) => {
        const priceA =
          a.discount_price && a.discount_price < a.price
            ? a.discount_price
            : a.price;
        const priceB =
          b.discount_price && b.discount_price < b.price
            ? b.discount_price
            : b.price;
        return priceA - priceB;
      });
    }

    if (sortBy === "price-desc") {
      return [...filtered].sort((a, b) => {
        const priceA =
          a.discount_price && a.discount_price < a.price
            ? a.discount_price
            : a.price;
        const priceB =
          b.discount_price && b.discount_price < b.price
            ? b.discount_price
            : b.price;
        return priceB - priceA;
      });
    }

    return filtered;
  }, [productList, categoryList, selectedCategoryId, searchQuery, sortBy]);

  if (!mounted || loadingCats || loadingProds) {
    return (
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
        <Skeleton className="h-36 w-full rounded-2xl" />
        <div className="flex gap-2 overflow-hidden">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-9 w-28 rounded-full" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-80 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
      {/* Compact Storefront Header Banner */}
      <section className="rounded-2xl border bg-gradient-to-r from-primary/10 via-primary/5 to-background p-6 sm:p-8">
        <div className="max-w-2xl space-y-2">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Explore Shopkit Catalog
          </h1>
          <p className="text-sm text-muted-foreground">
            Browse curated collections by category and subcategory, compare
            offers, and order with fast checkout.
          </p>
        </div>
      </section>

      {/* Search & Sort Controls */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 sm:max-w-md">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search products, brands, or SKU..."
            className="pl-9"
          />
        </div>

        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-muted-foreground" />
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            className="h-9 rounded-lg border border-input bg-background px-3 text-xs font-medium outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <option value="default">Sort: Featured</option>
            <option value="price-asc">Price: Low to High</option>
            <option value="price-desc">Price: High to Low</option>
          </select>
        </div>
      </div>

      {/* Hierarchical Category & Subcategory Filter Bar */}
      <CategoryFilterBar
        categories={categoryList}
        products={productList}
        selectedCategoryId={selectedCategoryId}
        onSelectCategory={setSelectedCategoryId}
      />

      {/* Results Summary */}
      <div className="flex items-center justify-between border-b pb-2.5 text-xs text-muted-foreground">
        <span>
          Showing{" "}
          <strong className="text-foreground">{filteredProducts.length}</strong>{" "}
          {filteredProducts.length === 1 ? "product" : "products"}
        </span>
      </div>

      {/* Product Grid */}
      {filteredProducts.length === 0 ? (
        <div className="flex min-h-[38vh] flex-col items-center justify-center rounded-2xl border border-dashed bg-background p-10 text-center">
          <PackageSearch className="h-10 w-10 text-muted-foreground" />
          <h3 className="mt-3 text-base font-bold">No matching products</h3>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            Try selecting a parent category, clearing your search query, or
            browsing all products.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-4"
            onClick={() => {
              setSelectedCategoryId(null);
              setSearchQuery("");
              setSortBy("default");
            }}
          >
            Reset All Filters
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {filteredProducts.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </div>
  );
}
