"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { useMounted } from "@/hooks/useMounted";
import {
  useAdminOrders,
  useAdminUpdateOrderStatus,
} from "@/hooks/admin/useAdmin";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const STATUS_FILTERS = [
  "all",
  "pending",
  "confirmed",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
];

export function AdminOrdersView() {
  const mounted = useMounted();
  const { data: orders, isLoading } = useAdminOrders();
  const { mutate: updateStatus, isPending } = useAdminUpdateOrderStatus();
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");

  if (!mounted || isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    );
  }

  const filtered = (orders ?? []).filter((o) => {
    const matchesStatus =
      statusFilter === "all" || o.status.toLowerCase() === statusFilter;
    const query = search.toLowerCase();
    const matchesQuery =
      (o.order_number ?? o.id).toLowerCase().includes(query) ||
      (o.shipping_address?.full_name ?? "").toLowerCase().includes(query);
    return matchesStatus && matchesQuery;
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">All Orders</h1>
        <p className="text-sm text-muted-foreground">
          {filtered.length} orders matching current filter
        </p>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-full px-3 py-1 text-xs font-semibold capitalize transition-colors ${
                statusFilter === st
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order # or buyer..."
            className="pl-9"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="py-14 text-center text-sm text-muted-foreground">
            No orders found.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((order) => (
            <Card key={order.id}>
              <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold">
                      #
                      {order.order_number ?? order.id.slice(0, 8).toUpperCase()}
                    </span>
                    <Badge variant="secondary" className="uppercase">
                      {order.payment_method} • {order.payment_status}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Customer: {order.shipping_address?.full_name} (
                    {order.shipping_address?.phone},{" "}
                    {order.shipping_address?.city})
                  </p>
                  <p className="text-sm font-bold">
                    ₹{Number(order.total_amount).toLocaleString("en-IN")}
                  </p>
                </div>

                <select
                  value={order.status.toLowerCase()}
                  disabled={isPending}
                  onChange={(e) =>
                    updateStatus({
                      orderId: order.id,
                      status: e.target.value,
                    })
                  }
                  className="h-9 rounded-lg border border-input bg-background px-3 text-xs font-semibold capitalize outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {STATUS_FILTERS.filter((s) => s !== "all").map((st) => (
                    <option key={st} value={st}>
                      {st.charAt(0).toUpperCase() + st.slice(1)}
                    </option>
                  ))}
                </select>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
