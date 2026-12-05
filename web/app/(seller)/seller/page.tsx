"use client";

import Link from "next/link";
import {
  Package,
  AlertTriangle,
  ShoppingBag,
  IndianRupee,
  Plus,
  ArrowRight,
} from "lucide-react";
import { useMounted } from "@/hooks/useMounted";
import { useSellerProducts, useSellerOrders } from "@/hooks/useSeller";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export default function SellerOverviewPage() {
  const mounted = useMounted();
  const { data: products, isLoading: loadingProducts } = useSellerProducts();
  const { data: orders, isLoading: loadingOrders } = useSellerOrders();

  if (!mounted || loadingProducts || loadingOrders) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-56" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-72 rounded-xl" />
      </div>
    );
  }

  const productList = products ?? [];
  const orderList = orders ?? [];

  const lowStockProducts = productList.filter((p) => p.stock <= 5);
  const activeOrders = orderList.filter((o) =>
    ["pending", "confirmed", "processing", "shipped"].includes(
      o.status.toLowerCase(),
    ),
  );
  const totalSales = orderList
    .filter((o) => o.status.toLowerCase() !== "cancelled")
    .reduce((sum, o) => sum + Number(o.total_amount ?? 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Seller Overview
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage your catalog, inventory, and customer orders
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

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Total Sales
              </p>
              <p className="mt-1 text-2xl font-bold">
                ₹{totalSales.toLocaleString("en-IN")}
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600">
              <IndianRupee className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Active Orders
              </p>
              <p className="mt-1 text-2xl font-bold">{activeOrders.length}</p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-500/10 text-blue-600">
              <ShoppingBag className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Listed Products
              </p>
              <p className="mt-1 text-2xl font-bold">{productList.length}</p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Package className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Low Stock (&le;5)
              </p>
              <p className="mt-1 text-2xl font-bold">
                {lowStockProducts.length}
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-500/10 text-amber-600">
              <AlertTriangle className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <CardTitle className="text-base">Low Stock Alerts</CardTitle>
            <Link
              href="/seller/products"
              className={cn(
                buttonVariants({ variant: "ghost", size: "sm" }),
                "gap-1 text-xs",
              )}
            >
              All Products <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-3">
            {lowStockProducts.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                All products have healthy inventory levels.
              </p>
            ) : (
              lowStockProducts.slice(0, 5).map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between rounded-lg border p-3 text-sm"
                >
                  <div className="min-w-0 pr-3">
                    <p className="truncate font-medium">{item.name}</p>
                    <p className="text-xs text-muted-foreground">
                      SKU: {item.sku ?? "N/A"}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="rounded bg-destructive/10 px-2 py-0.5 text-xs font-bold text-destructive">
                      {item.stock} left
                    </span>
                    <Link
                      href={`/seller/products/${item.id}/edit`}
                      className={buttonVariants({
                        variant: "outline",
                        size: "sm",
                      })}
                    >
                      Restock
                    </Link>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <CardTitle className="text-base">Recent Orders</CardTitle>
            <Link
              href="/seller/orders"
              className={cn(
                buttonVariants({ variant: "ghost", size: "sm" }),
                "gap-1 text-xs",
              )}
            >
              Manage All <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-3">
            {orderList.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No orders received yet.
              </p>
            ) : (
              orderList.slice(0, 5).map((order) => (
                <div
                  key={order.id}
                  className="flex items-center justify-between rounded-lg border p-3 text-sm"
                >
                  <div>
                    <p className="font-mono text-xs font-bold">
                      #
                      {order.order_number ?? order.id.slice(0, 8).toUpperCase()}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {order.shipping_address?.full_name ?? "Customer"} •{" "}
                      <span className="uppercase">{order.status}</span>
                    </p>
                  </div>
                  <p className="font-bold">
                    ₹{Number(order.total_amount).toLocaleString("en-IN")}
                  </p>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
