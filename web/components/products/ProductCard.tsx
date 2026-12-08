"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ImageOff, Loader2, Minus, Plus, ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAddToCart, useCart } from "@/hooks/useCart";
import { formatPrice, getPricing } from "@/lib/price";
import type { Product } from "@/types/product.types";

export function ProductCard({ product }: { product: Product }) {
  const [qty, setQty] = useState(1);
  const { data: cart } = useCart();
  const { mutate, isPending } = useAddToCart();

  const inCart =
    cart?.items.find((i) => i.product_id === product.id)?.quantity ?? 0;
  const outOfStock = product.stock <= 0;
  const remaining = Math.max(product.stock - inCart, 0);
  const canAdd = !outOfStock && remaining > 0;
  const lowStock = !outOfStock && product.stock <= 5;
  const { hasDiscount, finalPrice, percentOff } = getPricing(product);
  const image = product.images?.[0];

  const safeQty = Math.min(qty, Math.max(remaining, 1));

  const handleAdd = () => {
    if (!canAdd) return;
    const quantity = safeQty;

    mutate(
      { productId: product.id, quantity, product },
      {
        onSuccess: () =>
          toast.success(
            quantity > 1 ? `${quantity} add to cart` : "Added to cart",
          ),
      },
    );
    setQty(1);
  };

  return (
    <div className="group flex flex-col overflow-hidden rounded-xl border bg-card transition duration-200 hover:-translate-y-0.5 hover:shadow-lg">
      <Link
        href={`/products/${product.slug}`}
        className="relative block aspect-square overflow-hidden bg-muted"
      >
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image}
            alt={product.name}
            loading="lazy"
            className={`h-full w-full object-cover transition duration-300 group-hover:scale-105 ${
              outOfStock ? "opacity-50 grayscale" : ""
            }`}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-muted-foreground">
            <ImageOff className="h-8 w-8" />
          </div>
        )}

        <div className="absolute left-2 top-2 flex flex-col gap-1">
          {hasDiscount && (
            <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">
              {percentOff}% OFF
            </span>
          )}
          {outOfStock && (
            <span className="rounded-full bg-destructive px-2.5 py-0.5 text-xs font-medium text-destructive-foreground">
              Out of stock
            </span>
          )}
        </div>

        {inCart > 0 && (
          <span className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-foreground px-2.5 py-0.5 text-xs font-medium text-background">
            <ShoppingCart className="h-3 w-3" />
            {inCart} in cart
          </span>
        )}
      </Link>

      <div className="flex flex-1 flex-col gap-1 p-4">
        <Link
          href={`/products/${product.slug}`}
          className="line-clamp-1 font-semibold hover:text-primary"
        >
          {product.name}
        </Link>
        <p className="line-clamp-2 min-h-[2.5rem] text-sm text-muted-foreground">
          {product.description}
        </p>

        <div className="mt-auto pt-3">
          <div className="mb-1 flex items-baseline gap-2">
            <span className="text-lg font-bold">{formatPrice(finalPrice)}</span>
            {hasDiscount && (
              <span className="text-sm text-muted-foreground line-through">
                {formatPrice(product.price)}
              </span>
            )}
          </div>

          <p className="mb-3 h-4 text-xs text-orange-600">
            {lowStock ? `Only ${product.stock} items left` : ""}
          </p>

          <div className="flex items-center gap-2">
            <div className="flex h-10 shrink-0 items-center rounded-md border bg-muted/40">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-10 w-8 rounded-r-none"
                disabled={!canAdd || safeQty <= 1}
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                aria-label="Decrease quantity"
              >
                <Minus className="h-3.5 w-3.5" />
              </Button>

              <span className="min-w-6 text-center text-sm font-semibold tabular-nums">
                {safeQty}
              </span>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-10 w-8 rounded-l-none"
                disabled={!canAdd || safeQty >= remaining}
                onClick={() => setQty((q) => Math.min(remaining, q + 1))}
                aria-label="Increase quantity"
              >
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </div>

            <Button
              className="h-10 min-w-0 flex-1 gap-2"
              disabled={!canAdd || isPending}
              onClick={handleAdd}
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShoppingCart className="h-4 w-4" />
              )}
              <span className="truncate">
                {outOfStock
                  ? "Unavailable"
                  : !canAdd
                    ? "Max in cart"
                    : "Add to Cart"}
              </span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
