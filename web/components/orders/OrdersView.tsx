"use client";

import { useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import {
  Clock,
  CreditCard,
  Loader2,
  Package,
  RefreshCw,
  XCircle,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
} from "lucide-react";
import {
  useCancelOrder,
  useMyOrders,
  useRetryRazorpayPayment,
} from "@/hooks/useOrders";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Order } from "@/types/payment.types";

const MAX_ONLINE_PAYMENT_INR = 500000; // ₹5,00,000 Razorpay limit

function getMinutesLeft(createdAt: string): number {
  const createdTime = new Date(createdAt).getTime();
  const expiresAt = createdTime + 30 * 60 * 1000;
  const diffMs = expiresAt - Date.now();
  return Math.max(0, Math.ceil(diffMs / 60000));
}

function PaymentBadge({ order }: { order: Order }) {
  if (order.payment_method.toLowerCase() === "cod") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
        Cash on Delivery
      </span>
    );
  }

  switch (order.payment_status.toLowerCase()) {
    case "paid":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Paid
        </span>
      );
    case "failed":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
          <AlertTriangle className="h-3.5 w-3.5" />
          Payment Failed
        </span>
      );
    case "expired":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
          <Clock className="h-3.5 w-3.5" />
          Payment Expired
        </span>
      );
    case "refund_pending":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-purple-100 px-2.5 py-0.5 text-xs font-semibold text-purple-700">
          Refund Pending
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
          <RefreshCw className="h-3 w-3 animate-spin" />
          Awaiting Payment
        </span>
      );
  }
}

export default function CustomerOrdersPage() {
  const queryClient = useQueryClient();
  const { data: orders, isLoading, isError, refetch } = useMyOrders();
  const { mutate: cancelOrder, isPending: isCancelling } = useCancelOrder();
  const { mutate: retryPayment, isPending: isPaying } =
    useRetryRazorpayPayment();

  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [cancelledIds, setCancelledIds] = useState<string[]>([]);

  const handleCancel = (orderId: string) => {
    const confirmed = window.confirm(
      "Are you sure you want to cancel this order? Reserved items will be returned to stock.",
    );
    if (!confirmed) return;

    setActiveOrderId(orderId);
    cancelOrder(orderId, {
      onSuccess: () => {
        setCancelledIds((prev) =>
          prev.includes(orderId) ? prev : [...prev, orderId],
        );
        void queryClient.invalidateQueries({ queryKey: ["orders"] });
        void queryClient.invalidateQueries({ queryKey: ["my-orders"] });
        void queryClient.invalidateQueries({ queryKey: ["products"] });
        void refetch();
      },
      onSettled: () => setActiveOrderId(null),
    });
  };

  const handleRetryPay = (order: Order) => {
    if (Number(order.total_amount) > MAX_ONLINE_PAYMENT_INR) return;
    setActiveOrderId(order.id);
    retryPayment(order, {
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: ["orders"] });
        void queryClient.invalidateQueries({ queryKey: ["my-orders"] });
        void refetch();
      },
      onSettled: () => setActiveOrderId(null),
    });
  };

  if (isLoading) {
    return (
      <div className="mx-auto flex min-h-[50vh] max-w-4xl items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 text-center">
        <p className="text-sm text-destructive">
          Failed to load your orders. Please refresh the page.
        </p>
      </div>
    );
  }

  const orderList = orders ?? [];

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My Orders</h1>
          <p className="text-sm text-muted-foreground">
            Track order status, complete pending payments, or manage
            cancellations
          </p>
        </div>
        <Link href="/">
          <Button variant="outline" size="sm">
            Continue Shopping
          </Button>
        </Link>
      </div>

      {orderList.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-14 text-center">
            <Package className="h-10 w-10 text-muted-foreground" />
            <h2 className="mt-3 text-base font-semibold">No orders yet</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              When you place an order, it will appear here with live updates.
            </p>
            <Link href="/" className="mt-4">
              <Button size="sm">Browse Products</Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {orderList.map((order) => {
            const isLocallyCancelled = cancelledIds.includes(order.id);
            const effectiveStatus = isLocallyCancelled
              ? "cancelled"
              : order.status;
            const normalizedStatus = effectiveStatus.trim().toLowerCase();
            const normalizedPayStatus = order.payment_status
              .trim()
              .toLowerCase();
            const normalizedMethod = order.payment_method.trim().toLowerCase();
            const exceedsOnlineLimit =
              Number(order.total_amount) > MAX_ONLINE_PAYMENT_INR;

            const isOnlineUnpaid =
              !isLocallyCancelled &&
              normalizedMethod !== "cod" &&
              normalizedStatus === "pending" &&
              (normalizedPayStatus === "pending" ||
                normalizedPayStatus === "failed");

            // Only pending or confirmed orders can be cancelled; hidden once shipped, delivered, or cancelled
            const canCancel =
              !isLocallyCancelled &&
              (normalizedStatus === "pending" ||
                normalizedStatus === "confirmed");

            const minutesLeft = isOnlineUnpaid
              ? getMinutesLeft(order.created_at)
              : 0;

            const isThisBusy = activeOrderId === order.id;

            return (
              <Card key={order.id} className="overflow-hidden">
                <CardHeader className="flex flex-col gap-3 border-b bg-muted/30 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/orders/${order.id}`}
                        className="font-mono text-sm font-bold hover:text-primary hover:underline"
                      >
                        #
                        {order.order_number ??
                          order.id.slice(0, 8).toUpperCase()}
                      </Link>
                      <span className="rounded-md border bg-background px-2 py-0.5 text-xs font-semibold capitalize">
                        {effectiveStatus}
                      </span>
                      <PaymentBadge order={order} />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Placed on{" "}
                      {new Date(order.created_at).toLocaleString("en-IN", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </p>
                  </div>

                  <div className="text-left sm:text-right">
                    <p className="text-xs text-muted-foreground">
                      Total Amount
                    </p>
                    <p className="text-lg font-bold">
                      ₹{Number(order.total_amount).toLocaleString("en-IN")}
                    </p>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4 p-5">
                  {isOnlineUnpaid && (
                    <div className="flex flex-col justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/80 p-3.5 text-amber-950 sm:flex-row sm:items-center">
                      <div className="flex items-start gap-2.5 text-xs">
                        <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                        <div>
                          <p className="font-semibold">
                            {exceedsOnlineLimit
                              ? "Online payment is limited to ₹5,00,000 (5L) per order"
                              : minutesLeft > 0
                                ? `Complete payment within ${minutesLeft} min to keep your items reserved`
                                : "Reservation window closing soon — auto-cancelling unpaid order"}
                          </p>
                          <p className="mt-0.5 text-amber-800/90">
                            {exceedsOnlineLimit
                              ? "Please cancel this order and place a new order using Cash on Delivery (COD)."
                              : "Already paid? Status updates automatically within a few seconds."}
                          </p>
                        </div>
                      </div>

                      <div
                        title={
                          exceedsOnlineLimit
                            ? "Only ₹5,00,000 (5L) limit allowed for online payment"
                            : undefined
                        }
                        className="shrink-0"
                      >
                        <Button
                          size="sm"
                          className="shrink-0 gap-1.5"
                          disabled={
                            exceedsOnlineLimit || (isPaying && isThisBusy)
                          }
                          onClick={() => handleRetryPay(order)}
                        >
                          {isPaying && isThisBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <CreditCard className="h-3.5 w-3.5" />
                          )}
                          {exceedsOnlineLimit
                            ? "5L Limit Exceeded"
                            : normalizedPayStatus === "failed"
                              ? "Retry Payment"
                              : "Pay Now"}
                        </Button>
                      </div>
                    </div>
                  )}

                  {order.items && order.items.length > 0 && (
                    <div className="divide-y rounded-lg border">
                      {order.items.map((item) => {
                        const unitPrice = Number(
                          item.unit_price ?? item.price ?? 0,
                        );
                        const lineTotal = Number(
                          item.total_price ?? unitPrice * item.quantity,
                        );
                        const imgSrc = item.product_image ?? item.image;

                        return (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-3 p-3 text-sm"
                          >
                            <div className="flex items-center gap-3">
                              {imgSrc ? (
                                <img
                                  src={imgSrc}
                                  alt={item.product_name}
                                  className="h-11 w-11 rounded-md border object-cover"
                                />
                              ) : (
                                <div className="flex h-11 w-11 items-center justify-center rounded-md border bg-muted">
                                  <Package className="h-4 w-4 text-muted-foreground" />
                                </div>
                              )}
                              <div>
                                <p className="font-medium">
                                  {item.product_name}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  Qty: {item.quantity} × ₹
                                  {unitPrice.toLocaleString("en-IN")}
                                </p>
                              </div>
                            </div>
                            <span className="font-semibold">
                              ₹{lineTotal.toLocaleString("en-IN")}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* ফুটার অ্যাকশন বাটন */}
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <Link href={`/orders/${order.id}`}>
                      <Button variant="ghost" size="sm" className="gap-1.5">
                        <ExternalLink className="h-3.5 w-3.5" />
                        View Details
                      </Button>
                    </Link>

                    {canCancel && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        disabled={isCancelling && isThisBusy}
                        onClick={() => handleCancel(order.id)}
                      >
                        {isCancelling && isThisBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" />
                        )}
                        Cancel Order
                      </Button>
                    )}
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