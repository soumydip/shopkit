"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShoppingBag,
  Trash2,
  Minus,
  Plus,
  ArrowRight,
  ShieldCheck,
  Tag,
} from "lucide-react";
import {
  useCart,
  useUpdateCartItem,
  useRemoveCartItem,
  useClearCart,
} from "@/hooks/useCart";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";

export function CartView() {
  const router = useRouter();
  const { data: cart, isLoading } = useCart();
  const { mutate: updateItem } = useUpdateCartItem();
  const { mutate: removeItem, isPending: isRemoving } = useRemoveCartItem();
  const { mutate: clearCart, isPending: isClearing } = useClearCart();

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-8">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-32 w-full rounded-xl" />
            ))}
          </div>
          <div className="lg:col-span-4">
            <Skeleton className="h-72 w-full rounded-xl" />
          </div>
        </div>
      </div>
    );
  }

  const items = cart?.items ?? [];

  if (items.length === 0) {
    return (
      <div className="flex min-h-[55vh] flex-col items-center justify-center rounded-2xl border border-dashed bg-muted/20 px-4 py-16 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary">
          <ShoppingBag className="h-8 w-8" />
        </div>
        <h1 className="mt-5 text-2xl font-bold tracking-tight">
          Your cart is empty
        </h1>
        <p className="mt-2 max-w-sm text-sm text-muted-foreground">
          Looks like you haven&apos;t added anything to your cart yet. Explore
          our latest deals and start shopping!
        </p>
        <Button
          size="lg"
          className="mt-6 gap-2"
          onClick={() => router.push("/")}
        >
          Continue Shopping
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Shopping Cart
          </h1>
          <p className="text-sm text-muted-foreground">
            {cart?.totalItems} {cart?.totalItems === 1 ? "item" : "items"} in
            your cart
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          className="gap-2 text-destructive hover:bg-destructive/10 hover:text-destructive"
          disabled={isClearing}
          onClick={() => clearCart()}
        >
          <Trash2 className="h-4 w-4" />
          Clear Cart
        </Button>
      </div>

      {/* 2-Column Cart Grid */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        {/* Left: Cart Items List */}
        <div className="space-y-4 lg:col-span-8">
          {items.map((item) => {
            const hasDiscount =
              item.discount_price !== null &&
              item.discount_price !== undefined &&
              item.discount_price < item.price;

            const unitPrice = hasDiscount ? item.discount_price! : item.price;
            const discountPercent = hasDiscount
              ? Math.round(
                  ((item.price - item.discount_price!) / item.price) * 100,
                )
              : 0;
            const maxQty = Math.min(item.stock, 10);

            return (
              <Card key={item.id} className="overflow-hidden">
                <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
                  {/* Thumbnail */}
                  <Link
                    href={`/products/${item.slug}`}
                    className="h-24 w-24 shrink-0 overflow-hidden rounded-lg border bg-muted"
                  >
                    <img
                      src={item.image}
                      alt={item.name}
                      className="h-full w-full object-cover transition-transform hover:scale-105"
                    />
                  </Link>

                  {/* Product Info */}
                  <div className="flex-1 space-y-1.5">
                    <Link
                      href={`/products/${item.slug}`}
                      className="line-clamp-1 font-semibold hover:text-primary"
                    >
                      {item.name}
                    </Link>

                    {/* Price Row */}
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="text-lg font-bold">
                        ₹{(unitPrice * item.quantity).toLocaleString("en-IN")}
                      </span>
                      {hasDiscount && (
                        <>
                          <span className="text-xs text-muted-foreground line-through">
                            ₹
                            {(item.price * item.quantity).toLocaleString(
                              "en-IN",
                            )}
                          </span>
                          <span className="text-xs font-semibold text-emerald-600">
                            {discountPercent}% off
                          </span>
                        </>
                      )}
                    </div>

                    {item.quantity > 1 && (
                      <p className="text-xs text-muted-foreground">
                        ₹{unitPrice.toLocaleString("en-IN")} each
                      </p>
                    )}
                  </div>

                  {/* Quantity Stepper & Remove */}
                  <div className="flex items-center justify-between gap-4 sm:flex-col sm:items-end">
                    <div className="flex items-center rounded-lg border bg-background">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 rounded-r-none"
                        onClick={() => {
                          if (item.quantity <= 1) {
                            removeItem(item.id);
                          } else {
                            updateItem({
                              itemId: item.id,
                              delta: -1,
                            });
                          }
                        }}
                        aria-label="Decrease quantity"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </Button>

                      <span className="w-9 text-center text-sm font-semibold">
                        {item.quantity}
                      </span>

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 rounded-l-none"
                        disabled={item.quantity >= maxQty}
                        onClick={() =>
                          updateItem({
                            itemId: item.id,
                            delta: 1,
                          })
                        }
                        aria-label="Increase quantity"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </Button>
                    </div>

                    <button
                      type="button"
                      disabled={isRemoving}
                      onClick={() => removeItem(item.id)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-destructive disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        <Card className="lg:sticky lg:top-24 lg:col-span-4">
          <CardHeader className="pb-3">
            <CardTitle className="text-base uppercase tracking-wider text-muted-foreground">
              Price Details
            </CardTitle>
          </CardHeader>

          <CardContent className="space-y-3 text-sm">
            <div className="flex justify-between">
              <span>Price ({cart?.totalItems} items)</span>
              <span>₹{cart?.originalTotal.toLocaleString("en-IN")}</span>
            </div>

            {cart && cart.totalDiscount > 0 && (
              <div className="flex justify-between text-emerald-600">
                <span>Discount</span>
                <span>− ₹{cart.totalDiscount.toLocaleString("en-IN")}</span>
              </div>
            )}

            <div className="flex justify-between">
              <span>Delivery Charges</span>
              <span className="font-medium text-emerald-600">FREE</span>
            </div>

            <Separator className="my-2" />

            <div className="flex justify-between text-base font-bold">
              <span>Total Amount</span>
              <span>₹{cart?.finalTotal.toLocaleString("en-IN")}</span>
            </div>

            {cart && cart.totalDiscount > 0 && (
              <div className="flex items-center gap-1.5 rounded-lg bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-600">
                <Tag className="h-3.5 w-3.5 shrink-0" />
                <span>
                  You will save ₹{cart.totalDiscount.toLocaleString("en-IN")} on
                  this order
                </span>
              </div>
            )}
          </CardContent>

          <CardFooter className="flex-col gap-3 pt-2">
            <Button
              size="lg"
              className="w-full gap-2 font-semibold"
              onClick={() => router.push("/checkout")}
            >
              Proceed to Checkout
              <ArrowRight className="h-4 w-4" />
            </Button>

            <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Safe and Secure Payments
            </p>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
