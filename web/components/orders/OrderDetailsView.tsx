"use client";

import { useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  MapPin,
  CreditCard,
  Package,
  XCircle,
  CheckCircle2,
  Truck,
  Clock,
  AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";
import { useMe } from "@/hooks/useAuth";
import {
  useCancelOrder,
  useCreatePaymentOrder,
  useVerifyRazorpayPayment,
  loadRazorpayScript,
  useOrderDetails,
} from "@/hooks/useOrders";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";

const MAX_ONLINE_PAYMENT_INR = 500000; // ₹5,00,000 Razorpay limit

const TRACKING_STEPS = [
  { key: "pending", label: "Order Placed", icon: Clock },
  { key: "confirmed", label: "Confirmed", icon: CheckCircle2 },
  { key: "shipped", label: "Shipped", icon: Truck },
  { key: "delivered", label: "Delivered", icon: Package },
];

function OrderStatusBadge({ status }: { status: string }) {
  const normalized = status.trim().toLowerCase();
  switch (normalized) {
    case "confirmed":
    case "processing":
      return (
        <Badge className="gap-1 bg-blue-600/10 text-blue-600 hover:bg-blue-600/15">
          <CheckCircle2 className="h-3 w-3" />
          {status.toUpperCase()}
        </Badge>
      );
    case "shipped":
      return (
        <Badge className="gap-1 bg-purple-600/10 text-purple-600 hover:bg-purple-600/15">
          <Truck className="h-3 w-3" />
          SHIPPED
        </Badge>
      );
    case "delivered":
      return (
        <Badge className="gap-1 bg-emerald-600/10 text-emerald-600 hover:bg-emerald-600/15">
          <CheckCircle2 className="h-3 w-3" />
          DELIVERED
        </Badge>
      );
    case "cancelled":
      return (
        <Badge variant="destructive" className="gap-1">
          <XCircle className="h-3 w-3" />
          CANCELLED
        </Badge>
      );
    default:
      return (
        <Badge variant="secondary" className="gap-1">
          <Clock className="h-3 w-3" />
          {status.toUpperCase()}
        </Badge>
      );
  }
}

export function OrderDetailsView({ orderId }: { orderId: string }) {
  const queryClient = useQueryClient();
  const { data: user } = useMe();
  const { data: order, isLoading, refetch } = useOrderDetails(orderId);
  const { mutate: cancelOrder, isPending: isCancelling } = useCancelOrder();
  const { mutateAsync: createPaymentOrder, isPending: isPaying } =
    useCreatePaymentOrder();
  const { mutateAsync: verifyPayment } = useVerifyRazorpayPayment();

  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState("Changed my mind");
  const [isLocallyCancelled, setIsLocallyCancelled] = useState(false);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-28 w-full rounded-xl" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Skeleton className="h-72 rounded-xl lg:col-span-8" />
          <Skeleton className="h-72 rounded-xl lg:col-span-4" />
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="flex min-h-[45vh] flex-col items-center justify-center rounded-2xl border border-dashed p-10 text-center">
        <h2 className="text-xl font-bold">Order not found</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          The order you are looking for does not exist or could not be loaded.
        </p>
        <Button className="mt-5">
          <Link href="/orders">Back to My Orders</Link>
        </Button>
      </div>
    );
  }

  const effectiveStatus = isLocallyCancelled ? "cancelled" : order.status;
  const normalizedStatus = effectiveStatus.trim().toLowerCase();
  const isCancelled = normalizedStatus === "cancelled";

  // Only pending or confirmed orders can be cancelled; hidden once shipped, delivered, or cancelled
  const canCancel =
    !isLocallyCancelled &&
    (normalizedStatus === "pending" || normalizedStatus === "confirmed");

  const exceedsOnlineLimit = Number(order.total_amount) > MAX_ONLINE_PAYMENT_INR;
  const isOnlineUnpaid =
    !isCancelled &&
    order.payment_method.trim().toLowerCase() !== "cod" &&
    order.payment_status.trim().toLowerCase() !== "paid";

  const activeStepIndex = TRACKING_STEPS.findIndex(
    (s) =>
      s.key ===
      (normalizedStatus === "processing" ? "confirmed" : normalizedStatus),
  );

  const handleConfirmCancel = () => {
    cancelOrder(
      {
        orderId: order.id,
        reason: cancelReason.trim() || "Cancelled by customer",
      },
      {
        onSuccess: () => {
          setIsLocallyCancelled(true);
          setConfirmCancel(false);
          void queryClient.invalidateQueries({ queryKey: ["orders"] });
          void queryClient.invalidateQueries({ queryKey: ["my-orders"] });
          void queryClient.invalidateQueries({
            queryKey: ["order", order.id],
          });
          void queryClient.invalidateQueries({ queryKey: ["products"] });
          void refetch();
        },
      },
    );
  };

  const handlePayNow = async () => {
    if (exceedsOnlineLimit) return;
    try {
      const payRes = await createPaymentOrder(order.id);
      const payData = (payRes?.data ?? payRes) as unknown as Record<string, unknown>;

      const razorpayOrderId = String(
        payData?.razorpay_order_id ?? payData?.order_id ?? "",
      );
      const amountInPaise = Number(
        payData?.amount_in_paise ?? Math.round(order.total_amount * 100),
      );
      const keyId = String(
        payData?.razorpay_key_id ??
          process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ??
          "",
      );

      if (!razorpayOrderId || !keyId) {
        toast.error("Unable to initialize payment gateway");
        return;
      }

      const sdkLoaded = await loadRazorpayScript();
      if (!sdkLoaded) {
        toast.error("Failed to load Razorpay SDK");
        return;
      }

      const RazorpayConstructor = (
        window as unknown as {
          Razorpay: new (opts: unknown) => { open: () => void };
        }
      ).Razorpay;

      const rzp = new RazorpayConstructor({
        key: keyId,
        amount: amountInPaise,
        currency: String(payData?.currency ?? "INR"),
        name: "Shopkit",
        description: `Order #${order.order_number ?? order.id.slice(0, 8).toUpperCase()}`,
        order_id: razorpayOrderId,
        prefill: {
          name: order.shipping_address?.full_name ?? user?.name ?? "",
          email: user?.email ?? "",
          contact: order.shipping_address?.phone ?? "",
        },
        theme: { color: "#18181b" },
        handler: async (paymentResponse: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          await verifyPayment({
            order_id: order.id,
            razorpay_order_id: paymentResponse.razorpay_order_id,
            razorpay_payment_id: paymentResponse.razorpay_payment_id,
            razorpay_signature: paymentResponse.razorpay_signature,
          });
          toast.success("Payment verified! Order is now confirmed.");
          void queryClient.invalidateQueries({ queryKey: ["orders"] });
          void queryClient.invalidateQueries({ queryKey: ["my-orders"] });
          void refetch();
        },
      });

      rzp.open();
    } catch {}
  };

  const items = order.items ?? [];
  const addr = order.shipping_address;

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/orders"
            className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to My Orders
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">
              Order #{order.order_number ?? order.id.slice(0, 8).toUpperCase()}
            </h1>
            <OrderStatusBadge status={effectiveStatus} />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Placed on{" "}
            {new Date(order.created_at).toLocaleString("en-IN", {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </p>
        </div>

        {/* Top Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {isOnlineUnpaid && (
            <div
              title={
                exceedsOnlineLimit
                  ? "Only ₹5,00,000 (5L) limit allowed for online payment"
                  : undefined
              }
            >
              <Button
                size="sm"
                className="gap-1.5"
                disabled={exceedsOnlineLimit || isPaying}
                onClick={handlePayNow}
              >
                <CreditCard className="h-4 w-4" />
                {exceedsOnlineLimit
                  ? "5L Online Limit Exceeded"
                  : isPaying
                    ? "Opening..."
                    : "Complete Payment"}
              </Button>
            </div>
          )}

          {canCancel && !confirmCancel && (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => setConfirmCancel(true)}
            >
              <XCircle className="h-4 w-4" />
              Cancel Order
            </Button>
          )}
        </div>
      </div>

      {/* Inline Cancel Confirmation Banner */}
      {canCancel && confirmCancel && (
        <Card className="border-destructive/50 bg-destructive/5">
          <CardContent className="space-y-3 p-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
              <div>
                <p className="text-sm font-semibold text-destructive">
                  Are you sure you want to cancel this order?
                </p>
                <p className="text-xs text-muted-foreground">
                  This action cannot be undone and reserved stock will be
                  released.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Input
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Reason for cancellation (optional)"
                className="h-9 bg-background text-sm sm:max-w-sm"
              />
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isCancelling}
                  onClick={() => setConfirmCancel(false)}
                >
                  Keep Order
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={isCancelling}
                  onClick={handleConfirmCancel}
                >
                  {isCancelling ? "Cancelling..." : "Yes, Cancel Order"}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Order Progress Tracker */}
      {!isCancelled && (
        <Card>
          <CardContent className="p-6">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {TRACKING_STEPS.map((step, idx) => {
                const Icon = step.icon;
                const isCompleted = idx <= activeStepIndex;
                return (
                  <div
                    key={step.key}
                    className={cn(
                      "flex items-center gap-3 rounded-lg border p-3 transition-colors",
                      isCompleted
                        ? "border-primary/40 bg-primary/5 text-foreground"
                        : "border-border text-muted-foreground opacity-60",
                    )}
                  >
                    <div
                      className={cn(
                        "flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
                        isCompleted
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted",
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <span className="text-xs font-semibold sm:text-sm">
                      {step.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Main 2-Column Details Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left: Items Ordered */}
        <Card className="lg:col-span-8">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              Items in this Order ({items.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="divide-y">
            {items.map((item) => {
              const unitPrice = Number(item.unit_price ?? item.price ?? 0);
              const lineTotal = Number(
                item.total_price ?? unitPrice * item.quantity,
              );
              const imgUrl =
                item.product_image ??
                item.image ??
                "https://placehold.co/200x200/f4f4f5/71717a?text=Shopkit";

              return (
                <div
                  key={item.id}
                  className="flex flex-col justify-between gap-4 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center"
                >
                  <div className="flex items-start gap-3.5">
                    <img
                      src={imgUrl}
                      alt={item.product_name}
                      className="h-16 w-16 shrink-0 rounded-lg border bg-muted object-cover"
                    />
                    <div className="space-y-1">
                      {item.product_slug ? (
                        <Link
                          href={`/products/${item.product_slug}`}
                          className="font-semibold hover:text-primary"
                        >
                          {item.product_name}
                        </Link>
                      ) : (
                        <p className="font-semibold">{item.product_name}</p>
                      )}

                      {item.attributes &&
                        Object.keys(item.attributes).length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {Object.entries(item.attributes).map(([k, v]) => (
                              <span
                                key={k}
                                className="rounded bg-muted px-2 py-0.5 text-[11px] capitalize text-muted-foreground"
                              >
                                {k}: {v}
                              </span>
                            ))}
                          </div>
                        )}

                      <p className="text-xs text-muted-foreground">
                        ₹{unitPrice.toLocaleString("en-IN")} × {item.quantity}
                      </p>
                    </div>
                  </div>

                  <p className="text-sm font-bold sm:text-base">
                    ₹{lineTotal.toLocaleString("en-IN")}
                  </p>
                </div>
              );
            })}
          </CardContent>
        </Card>

        {/* Right: Shipping Address & Payment Summary */}
        <div className="space-y-6 lg:col-span-4">
          {/* Shipping Address */}
          {addr && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <MapPin className="h-4 w-4 text-primary" />
                  Delivery Address
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm text-muted-foreground">
                <p className="font-semibold text-foreground">
                  {addr.full_name}
                </p>
                <p>{addr.street}</p>
                <p>
                  {addr.city}, {addr.state} - {addr.postal_code}
                </p>
                <p>{addr.country}</p>
                <p className="pt-1 font-medium text-foreground">
                  Phone: {addr.phone}
                </p>
              </CardContent>
            </Card>
          )}

          {/* Payment Summary */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Payment Summary</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Method</span>
                <span className="font-semibold uppercase">
                  {order.payment_method}
                </span>
              </div>

              <div className="flex justify-between">
                <span className="text-muted-foreground">Payment Status</span>
                <span
                  className={cn(
                    "font-semibold uppercase",
                    order.payment_status.toLowerCase() === "paid"
                      ? "text-emerald-600"
                      : "text-amber-600",
                  )}
                >
                  {order.payment_status}
                </span>
              </div>

              <Separator className="my-2" />

              {order.subtotal !== undefined && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span>₹{Number(order.subtotal).toLocaleString("en-IN")}</span>
                </div>
              )}

              {Number(order.discount_amount ?? 0) > 0 && (
                <div className="flex justify-between text-emerald-600">
                  <span>Discount</span>
                  <span>
                    − ₹{Number(order.discount_amount).toLocaleString("en-IN")}
                  </span>
                </div>
              )}

              <div className="flex justify-between">
                <span className="text-muted-foreground">Delivery</span>
                <span className="font-medium text-emerald-600">
                  {Number(order.shipping_charge ?? 0) > 0
                    ? `₹${Number(order.shipping_charge).toLocaleString("en-IN")}`
                    : "FREE"}
                </span>
              </div>

              <Separator className="my-2" />

              <div className="flex justify-between text-base font-bold">
                <span>Total Paid / Payable</span>
                <span>
                  ₹{Number(order.total_amount).toLocaleString("en-IN")}
                </span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}