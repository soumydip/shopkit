"use client";

import {
  useSellerOrders,
  useUpdateSellerOrderStatus,
} from "@/hooks/useSeller";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const STATUS_OPTIONS = [
  "pending",
  "confirmed",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
];

export default function SellerOrdersPage() {
  const { data: orders, isLoading } = useSellerOrders();
  const { mutate: updateStatus, isPending } = useUpdateSellerOrderStatus();

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  const orderList = orders ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Customer Orders</h1>
        <p className="text-sm text-muted-foreground">
          Update shipping status as you pack and dispatch orders
        </p>
      </div>

      {orderList.length === 0 ? (
        <Card>
          <CardContent className="py-14 text-center text-sm text-muted-foreground">
            No orders available yet.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {orderList.map((order) => (
            <Card key={order.id}>
              <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold">
                      #{order.order_number ?? order.id.slice(0, 8).toUpperCase()}
                    </span>
                    <Badge variant="secondary" className="uppercase">
                      {order.payment_method} • {order.payment_status}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Customer: {order.shipping_address?.full_name} (
                    {order.shipping_address?.city})
                  </p>
                  <p className="text-sm font-bold">
                    ₹{Number(order.total_amount).toLocaleString("en-IN")}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={order.status.toLowerCase()}
                    disabled={isPending}
                    onChange={(e) =>
                      updateStatus({
                        orderId: order.id,
                        status: e.target.value,
                      })
                    }
                    className="h-9 rounded-md border border-input bg-background px-3 text-xs font-semibold capitalize shadow-xs focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    {STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st.charAt(0).toUpperCase() + st.slice(1)}
                      </option>
                    ))}
                  </select>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}