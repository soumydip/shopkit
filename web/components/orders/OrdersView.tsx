"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  Package,
  ChevronRight,
  CreditCard,
  Clock,
  CheckCircle2,
  XCircle,
  Truck,
  ShoppingBag,
} from "lucide-react";
import { toast } from "sonner";
import { useMe } from "@/hooks/useAuth";
import {
  useMyOrders,
  useCreatePaymentOrder,
  useVerifyRazorpayPayment,
  loadRazorpayScript,
} from "@/hooks/useOrders";
import { Order } from "@/types/checkout.types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";

type FilterTab = "all" | "active" | "delivered" | "cancelled";

export function getOrderStatusBadge(status: string) {
  const normalized = status.toLowerCase();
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

export function OrdersView() {
  const router = useRouter();
  const { data: user } = useMe();
  const { data: orders, isLoading } = useMyOrders();
  const { mutateAsync: createPaymentOrder } = useCreatePaymentOrder();
  const { mutateAsync: verifyPayment } = useVerifyRazorpayPayment();

  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null);

  const handleRetryPayment = async (order: Order) => {
    try {
      setPayingOrderId(order.id);
      const payRes = await createPaymentOrder(order.id);
      const payData = (payRes?.data ?? payRes) as Record<string, unknown>;

      const razorpayOrderId = String(payData?.razorpay_order_id ?? "");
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
          toast.success("Payment successful! Order confirmed.");
        },
      });

      rzp.open();
    } catch {
    } finally {
      setPayingOrderId(null);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-48" />
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, idx) => (
            <Skeleton key={idx} className="h-44 w-full rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  const allOrders = orders ?? [];

  const filteredOrders = allOrders.filter((order) => {
    const st = order.status.toLowerCase();
    if (activeTab === "active") {
      return ["pending", "confirmed", "processing", "shipped"].includes(st);
    }
    if (activeTab === "delivered") return st === "delivered";
    if (activeTab === "cancelled") return st === "cancelled";
    return true;
  });

  const tabs: { key: FilterTab; label: string }[] = [
    { key: "all", label: `All (${allOrders.length})` },
    { key: "active", label: "Active" },
    { key: "delivered", label: "Delivered" },
    { key: "cancelled", label: "Cancelled" },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Filter Pills */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            My Orders
          </h1>
          <p className="text-sm text-muted-foreground">
            Track, manage, and view details of your purchases
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
                activeTab === tab.key
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Empty State */}
      {filteredOrders.length === 0 ? (
        <div className="flex min-h-[45vh] flex-col items-center justify-center rounded-2xl border border-dashed bg-muted/20 px-4 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary">
            <ShoppingBag className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-lg font-bold">No orders found</h2>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            {activeTab === "all"
              ? "You haven't placed any orders yet. Start exploring our products!"
              : `You don't have any ${activeTab} orders right now.`}
          </p>
          <Button className="mt-5" onClick={() => router.push("/")}>
            Start Shopping
          </Button>
        </div>
      ) : (
        /* Orders List */
        <div className="space-y-4">
          {filteredOrders.map((order) => {
            const items = order.items ?? [];
            const isOnlineUnpaid =
              order.payment_method.toLowerCase() !== "cod" &&
              order.payment_status.toLowerCase() !== "paid" &&
              order.status.toLowerCase() !== "cancelled";

            const formattedDate = new Date(order.created_at).toLocaleDateString(
              "en-IN",
              {
                day: "numeric",
                month: "short",
                year: "numeric",
              },
            );

            return (
              <Card
                key={order.id}
                className="overflow-hidden transition-shadow hover:shadow-md"
              >
                <CardContent className="p-0">
                  {/* Top Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 bg-muted/40 px-4 py-3 text-xs sm:px-6">
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
                      <div>
                        <span className="text-muted-foreground">
                          ORDER ID:{" "}
                        </span>
                        <span className="font-mono font-bold">
                          {order.order_number ??
                            order.id.slice(0, 8).toUpperCase()}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">
                          PLACED ON:{" "}
                        </span>
                        <span className="font-medium">{formattedDate}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">PAYMENT: </span>
                        <span className="font-semibold uppercase">
                          {order.payment_method}
                        </span>
                        <span
                          className={cn(
                            "ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase",
                            order.payment_status.toLowerCase() === "paid"
                              ? "bg-emerald-500/15 text-emerald-600"
                              : "bg-amber-500/15 text-amber-600",
                          )}
                        >
                          {order.payment_status}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {getOrderStatusBadge(order.status)}
                    </div>
                  </div>

                  <Separator />

                  {/* Middle: Product Thumbnails + Total + Actions */}
                  <div className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center sm:px-6">
                    {/* Items Preview */}
                    <div className="flex items-center gap-3 overflow-hidden">
                      {items.length > 0 ? (
                        <>
                          <div className="flex -space-x-2 overflow-hidden">
                            {items.slice(0, 3).map((item) => (
                              <Image
                                key={item.id}
                                src={
                                  item.image ??
                                  "https://placehold.co/100x100/f4f4f5/71717a?text=Item"
                                }
                                alt={item.product_name}
                                width={56}
                                height={56}
                                unoptimized
                                className="h-14 w-14 rounded-lg border-2 border-background bg-muted object-cover"
                              />
                            ))}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold">
                              {items[0].product_name}
                              {items.length > 1 &&
                                ` + ${items.length - 1} more item${items.length - 1 > 1 ? "s" : ""}`}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Total Qty:{" "}
                              {items.reduce((sum, i) => sum + i.quantity, 0)}
                            </p>
                          </div>
                        </>
                      ) : (
                        <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
                          <Package className="h-5 w-5" />
                          <span>View order items &amp; delivery details</span>
                        </div>
                      )}
                    </div>

                    {/* Right: Amount & Buttons */}
                    <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
                      <div className="text-left sm:text-right">
                        <p className="text-xs text-muted-foreground">
                          Total Amount
                        </p>
                        <p className="text-base font-bold">
                          ₹{Number(order.total_amount).toLocaleString("en-IN")}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        {isOnlineUnpaid && (
                          <Button
                            size="sm"
                            className="gap-1.5"
                            disabled={payingOrderId === order.id}
                            onClick={() => handleRetryPayment(order)}
                          >
                            <CreditCard className="h-3.5 w-3.5" />
                            {payingOrderId === order.id
                              ? "Opening..."
                              : "Pay Now"}
                          </Button>
                        )}

                        <Button variant="outline" size="sm">
                          <Link
                            href={`/orders/${order.id}`}
                            className="gap-1 font-medium"
                          >
                            View Details
                            <ChevronRight className="h-4 w-4" />
                          </Link>
                        </Button>
                      </div>
                    </div>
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
