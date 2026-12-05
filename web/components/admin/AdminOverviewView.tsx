"use client";

import Link from "next/link";
import {
  IndianRupee,
  ShoppingBag,
  Package,
  FolderTree,
  ArrowRight,
  Plus,
} from "lucide-react";
import { useMounted } from "@/hooks/useMounted";
import {
  useAdminCategories,
  useAdminOrders,
  useAdminProducts,
} from "@/hooks/admin/useAdmin";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export function AdminOverviewView() {
  const mounted = useMounted();
  const { data: categories, isLoading: loadingCats } = useAdminCategories();
  const { data: orders, isLoading: loadingOrders } = useAdminOrders();
  const { data: products, isLoading: loadingProds } = useAdminProducts();

  if (!mounted || loadingCats || loadingOrders || loadingProds) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-60" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-72 rounded-xl" />
      </div>
    );
  }

  const orderList = orders ?? [];
  const productList = products ?? [];
  const categoryList = categories ?? [];

  const totalRevenue = orderList
    .filter((o) => o.status.toLowerCase() !== "cancelled")
    .reduce((sum, o) => sum + Number(o.total_amount ?? 0), 0);

  const pendingOrdersCount = orderList.filter((o) =>
    ["pending", "confirmed", "processing"].includes(o.status.toLowerCase()),
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Platform Overview
          </h1>
          <p className="text-sm text-muted-foreground">
            Monitor store revenue, categories, products, and all customer orders
          </p>
        </div>

        <Link
          href="/admin/categories"
          className={cn(buttonVariants(), "gap-1.5")}
        >
          <Plus className="h-4 w-4" />
          Manage Categories
        </Link>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Gross Revenue
              </p>
              <p className="mt-1 text-2xl font-bold">
                ₹{totalRevenue.toLocaleString("en-IN")}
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
                Total Orders ({pendingOrdersCount} active)
              </p>
              <p className="mt-1 text-2xl font-bold">{orderList.length}</p>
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
                Total Products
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
                Categories
              </p>
              <p className="mt-1 text-2xl font-bold">{categoryList.length}</p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-purple-500/10 text-purple-600">
              <FolderTree className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Recent Orders & Categories Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <CardTitle className="text-base">Recent Platform Orders</CardTitle>
            <Link
              href="/admin/orders"
              className={cn(
                buttonVariants({ variant: "ghost", size: "sm" }),
                "gap-1 text-xs",
              )}
            >
              View All <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-3">
            {orderList.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No orders placed yet.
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
                      <span className="uppercase">{order.payment_method}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <Badge variant="outline" className="uppercase text-[10px]">
                      {order.status}
                    </Badge>
                    <span className="font-bold">
                      ₹{Number(order.total_amount).toLocaleString("en-IN")}
                    </span>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <CardTitle className="text-base">Store Categories</CardTitle>
            <Link
              href="/admin/categories"
              className={cn(
                buttonVariants({ variant: "ghost", size: "sm" }),
                "gap-1 text-xs",
              )}
            >
              Edit Categories <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {categoryList.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No categories created yet.
              </p>
            ) : (
              categoryList.slice(0, 6).map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between rounded-lg border p-3 text-sm"
                >
                  <div>
                    <p className="font-medium">{cat.name}</p>
                    <p className="text-xs text-muted-foreground">/{cat.slug}</p>
                  </div>
                  <Badge variant="secondary">Active</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
