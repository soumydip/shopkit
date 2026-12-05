"use client";

import { useMemo } from "react";
import { LayoutGrid, ChevronRight, FolderTree, Layers, X } from "lucide-react";
import {
  getCategoryAndDescendantIds,
  getCategoryTrail,
} from "@/hooks/useFontPage";
import { Category, Product } from "@/types/product.types";
import { cn } from "@/lib/utils";

interface CategoryFilterBarProps {
  categories: Category[];
  products: Product[];
  selectedCategoryId: string | null;
  onSelectCategory: (categoryId: string | null) => void;
}

export function CategoryFilterBar({
  categories,
  products,
  selectedCategoryId,
  onSelectCategory,
}: CategoryFilterBarProps) {
  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>();
    categories.forEach((c) => map.set(c.id, c));
    return map;
  }, [categories]);

  const rootCategories = useMemo(
    () =>
      categories.filter((c) => !c.parent_id || !categoryMap.has(c.parent_id)),
    [categories, categoryMap],
  );

  const activeTrail = useMemo(
    () => getCategoryTrail(categories, selectedCategoryId),
    [categories, selectedCategoryId],
  );

  const activeRootId = activeTrail[0]?.id ?? null;

  const productCountByCategory = useMemo(() => {
    const counts = new Map<string, number>();
    for (const cat of categories) {
      const branchIds = getCategoryAndDescendantIds(categories, cat.id);
      if (!branchIds) continue;
      const count = products.filter((p) => branchIds.has(p.category_id)).length;
      counts.set(cat.id, count);
    }
    return counts;
  }, [categories, products]);

  const activeRootSubcategories = useMemo(() => {
    if (!activeRootId) return [];
    return categories.filter((c) => c.parent_id === activeRootId);
  }, [categories, activeRootId]);

  const activeDeepSubcategories = useMemo(() => {
    if (!selectedCategoryId || selectedCategoryId === activeRootId) return [];
    return categories.filter((c) => c.parent_id === selectedCategoryId);
  }, [categories, selectedCategoryId, activeRootId]);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => onSelectCategory(null)}
          className={cn(
            "flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition-all",
            selectedCategoryId === null
              ? "border-primary bg-primary text-primary-foreground shadow-xs"
              : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground",
          )}
        >
          <LayoutGrid className="h-3.5 w-3.5" />
          All Products
          <span
            className={cn(
              "rounded-full px-1.5 py-0.5 text-[10px]",
              selectedCategoryId === null
                ? "bg-primary-foreground/20 text-primary-foreground"
                : "bg-muted text-muted-foreground",
            )}
          >
            {products.length}
          </span>
        </button>

        {rootCategories.map((cat) => {
          const isSelected = activeRootId === cat.id;
          const thumb = cat.image ?? cat.image_url;
          const count = productCountByCategory.get(cat.id) ?? 0;

          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => onSelectCategory(cat.id)}
              className={cn(
                "flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all",
                isSelected
                  ? "border-primary bg-primary text-primary-foreground shadow-xs"
                  : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground",
              )}
            >
              {thumb ? (
                <img
                  src={thumb}
                  alt={cat.name}
                  className="h-5 w-5 rounded-full object-cover"
                />
              ) : (
                <FolderTree className="h-3.5 w-3.5 opacity-75" />
              )}
              <span>{cat.name}</span>
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10px]",
                  isSelected
                    ? "bg-primary-foreground/20 text-primary-foreground"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {activeRootId && activeRootSubcategories.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-muted/30 px-3.5 py-2.5">
          <span className="mr-1 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            <Layers className="h-3.5 w-3.5 text-primary" />
            Subcategories:
          </span>

          <button
            type="button"
            onClick={() => onSelectCategory(activeRootId)}
            className={cn(
              "rounded-lg px-3 py-1 text-xs font-medium transition-colors",
              selectedCategoryId === activeRootId
                ? "bg-primary text-primary-foreground shadow-xs"
                : "bg-background text-muted-foreground hover:text-foreground",
            )}
          >
            All {activeTrail[0]?.name}
          </button>

          {activeRootSubcategories.map((sub) => {
            const isSubActive =
              selectedCategoryId === sub.id ||
              activeTrail.some((t) => t.id === sub.id);
            const subCount = productCountByCategory.get(sub.id) ?? 0;

            return (
              <button
                key={sub.id}
                type="button"
                onClick={() => onSelectCategory(sub.id)}
                className={cn(
                  "flex items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-medium transition-colors",
                  isSubActive
                    ? "border-primary bg-primary/10 font-semibold text-primary"
                    : "border-transparent bg-background text-muted-foreground hover:border-border hover:text-foreground",
                )}
              >
                <span>{sub.name}</span>
                <span className="text-[10px] opacity-75">({subCount})</span>
              </button>
            );
          })}
        </div>
      )}

      {activeDeepSubcategories.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pl-2">
          <span className="text-[11px] font-medium text-muted-foreground">
            More in {activeTrail[activeTrail.length - 1]?.name}:
          </span>
          {activeDeepSubcategories.map((deepSub) => (
            <button
              key={deepSub.id}
              type="button"
              onClick={() => onSelectCategory(deepSub.id)}
              className="rounded-full border bg-background px-2.5 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary hover:text-primary"
            >
              {deepSub.name}
            </button>
          ))}
        </div>
      )}

      {activeTrail.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs">
          <div className="flex flex-wrap items-center gap-1 text-muted-foreground">
            <button
              type="button"
              onClick={() => onSelectCategory(null)}
              className="hover:text-foreground hover:underline"
            >
              All
            </button>
            {activeTrail.map((item, idx) => {
              const isLast = idx === activeTrail.length - 1;
              return (
                <span key={item.id} className="flex items-center gap-1">
                  <ChevronRight className="h-3.5 w-3.5" />
                  <button
                    type="button"
                    onClick={() => onSelectCategory(item.id)}
                    className={cn(
                      isLast
                        ? "font-semibold text-foreground"
                        : "hover:text-foreground hover:underline",
                    )}
                  >
                    {item.name}
                  </button>
                </span>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onSelectCategory(null)}
            className="inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-destructive"
          >
            <X className="h-3.5 w-3.5" />
            Clear Filter
          </button>
        </div>
      )}
    </div>
  );
}
