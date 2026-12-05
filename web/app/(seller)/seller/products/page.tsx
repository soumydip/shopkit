"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, Search, Pencil, Trash2, Package } from "lucide-react";
import { useMounted } from "@/hooks/useMounted";
import { useSellerProducts, useDeleteProduct } from "@/hooks/useSeller";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export default function SellerProductsPage() {
  const mounted = useMounted();
  const { data: products, isLoading } = useSellerProducts();
  const { mutate: deleteProduct, isPending: isDeleting } = useDeleteProduct();
  const [search, setSearch] = useState("");

  if (!mounted || isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-60" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    );
  }

  const filtered = (products ?? []).filter(
    (p) =>
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      (p.sku ?? "").toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My Products</h1>
          <p className="text-sm text-muted-foreground">
            {filtered.length} products in your catalog
          </p>
        </div>

        <Link
          href="/seller/products/new"
          className={cn(buttonVariants(), "gap-1.5")}
        >
          <Plus className="h-4 w-4" />
          Add Product
        </Link>
      </div>

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search product name or SKU..."
          className="pl-9"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="flex min-h-[40vh] flex-col items-center justify-center rounded-2xl border border-dashed bg-background p-10 text-center">
          <Package className="h-10 w-10 text-muted-foreground" />
          <h3 className="mt-3 text-base font-bold">No products found</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Add your first product to start selling on Shopkit.
          </p>
          <Link
            href="/seller/products/new"
            className={cn(buttonVariants(), "mt-4")}
          >
            Create Product
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((product) => {
            const img =
              product.images?.[0] ??
              "https://placehold.co/150x150/f4f4f5/71717a?text=Product";
            const finalPrice =
              product.discount_price && product.discount_price < product.price
                ? product.discount_price
                : product.price;

            return (
              <Card key={product.id}>
                <CardContent className="flex items-center justify-between gap-4 p-4">
                  <div className="flex items-center gap-3.5 overflow-hidden">
                    <img
                      src={img}
                      alt={product.name}
                      className="h-16 w-16 shrink-0 rounded-lg border object-cover"
                    />
                    <div className="min-w-0 space-y-1">
                      <p className="truncate font-semibold">{product.name}</p>
                      <p className="text-xs text-muted-foreground">
                        SKU: {product.sku ?? "N/A"}
                      </p>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold">
                          ₹{finalPrice.toLocaleString("en-IN")}
                        </span>
                        <Badge
                          variant={
                            product.stock === 0
                              ? "destructive"
                              : product.stock <= 5
                                ? "secondary"
                                : "outline"
                          }
                          className="text-[10px]"
                        >
                          {product.stock === 0
                            ? "Out of Stock"
                            : `${product.stock} in stock`}
                        </Badge>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <Link
                      href={`/seller/products/${product.id}/edit`}
                      className={buttonVariants({
                        variant: "outline",
                        size: "icon",
                      })}
                    >
                      <Pencil className="h-4 w-4" />
                    </Link>
                    <Button
                      variant="outline"
                      size="icon"
                      disabled={isDeleting}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Delete "${product.name}" permanently?`,
                          )
                        ) {
                          deleteProduct(product.id);
                        }
                      }}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}