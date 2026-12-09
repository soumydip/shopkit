"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Order, PaymentMethod } from "@/types/payment.types";
import { CartSummary } from "@/types/checkout.types";
import api from "@/lib/api";
import { useRealtimeStatus } from "@/providers/RealtimeProvider";

const ONE_HOUR_MS = 60 * 60 * 1000;
const MAX_ONLINE_PAYMENT_INR = 500000;

const EMPTY_CART_SUMMARY: CartSummary = {
  items: [],
  totalItems: 0,
  originalTotal: 0,
  totalDiscount: 0,
  finalTotal: 0,
};

function isAwaitingRecentOnlinePayment(
  order: Order,
  now = Date.now(),
): boolean {
  const createdAtMs = new Date(order.created_at).getTime();
  const isWithinOneHour =
    Number.isFinite(createdAtMs) && now - createdAtMs < ONE_HOUR_MS;

  return (
    isWithinOneHour &&
    order.payment_method.toLowerCase() !== "cod" &&
    order.payment_status.toLowerCase() === "pending" &&
    order.status.toLowerCase() === "pending"
  );
}

export interface PlaceOrderPayload {
  payment_method: PaymentMethod | string;
  shipping_address?: Record<string, unknown> | string;
  address_id?: string;
  coupon_code?: string;
  notes?: string;
  [key: string]: unknown;
}

export interface CreateRazorpayOrderResponse {
  data: CreateRazorpayOrderResponse;
  payment_id: string;
  order_id: string;
  order_number: string;
  razorpay_order_id: string;
  razorpay_key_id: string;
  amount: number;
  amount_in_paise: number;
  currency: string;
}

export interface VerifyRazorpayPaymentPayload {
  order_id: string;
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export type CancelOrderInput = string | { orderId: string; reason?: string };

export function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve(false);
      return;
    }
    if ((window as unknown as { Razorpay?: unknown }).Razorpay) {
      resolve(true);
      return;
    }
    const existingScript = document.querySelector(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]',
    );
    if (existingScript) {
      existingScript.addEventListener("load", () => resolve(true));
      existingScript.addEventListener("error", () => resolve(false));
      return;
    }

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export function usePlaceOrder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: PlaceOrderPayload) => {
      const { data } = await api.post("/orders/checkout", payload);
      return (data?.data?.order ?? data?.data ?? data) as Order;
    },
    onSuccess: (newOrder) => {
      // আপনার useCart() হুক ["cart"] কী-তে CartSummary অবজেক্ট রাখে
      queryClient.setQueryData<CartSummary>(["cart"], EMPTY_CART_SUMMARY);

      if (newOrder?.id) {
        queryClient.setQueryData<Order[]>(["orders"], (old = []) =>
          old.some((o) => o.id === newOrder.id) ? old : [newOrder, ...old],
        );
      }
    },
  });
}

export function useCreatePaymentOrder() {
  return useMutation({
    mutationFn: async (input: string | { order_id: string }) => {
      const orderId = typeof input === "string" ? input : input.order_id;
      const { data } = await api.post("/payments/create-order", {
        order_id: orderId,
      });
      return (data?.data ?? data) as CreateRazorpayOrderResponse;
    },
  });
}

export function useVerifyRazorpayPayment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: VerifyRazorpayPaymentPayload) => {
      const { data } = await api.post("/payments/verify", payload);
      return data?.data ?? data;
    },
    onSuccess: (_data, variables) => {
      // ইন-প্লেস ক্যাশ আপডেট (কোনো GET রিকোয়েস্ট ছাড়াই)
      queryClient.setQueryData<Order[]>(["orders"], (old = []) =>
        old.map((o) =>
          o.id === variables.order_id
            ? { ...o, payment_status: "paid", status: "confirmed" }
            : o,
        ),
      );
      queryClient.setQueryData<Order>(["order", variables.order_id], (old) =>
        old ? { ...old, payment_status: "paid", status: "confirmed" } : old,
      );
    },
  });
}

export function useMyOrders() {
  const { isConnected } = useRealtimeStatus();

  return useQuery({
    queryKey: ["orders"],
    queryFn: async () => {
      const { data } = await api.get("/orders");
      return (data?.data?.orders ?? data?.data ?? []) as Order[];
    },
    // SSE কানেক্টেড থাকলে পোলিং বন্ধ; শুধু SSE ডিসকানেক্টেড থাকলে ফলব্যাক হিসেবে পোলিং চলবে
    refetchInterval: (query) => {
      if (isConnected) return false;
      const orders = query.state.data ?? [];
      const now = Date.now();
      return orders.some((order) => isAwaitingRecentOnlinePayment(order, now))
        ? 5000
        : false;
    },
  });
}

export function useOrderDetails(orderId?: string | null) {
  const { isConnected } = useRealtimeStatus();

  return useQuery({
    queryKey: ["order", orderId],
    enabled: Boolean(orderId),
    queryFn: async () => {
      const { data } = await api.get(`/orders/${orderId}`);
      return (data?.data?.order ?? data?.data ?? data) as Order;
    },
    refetchInterval: (query) => {
      if (isConnected) return false;
      const order = query.state.data;
      if (!order) return false;
      return isAwaitingRecentOnlinePayment(order) ? 5000 : false;
    },
  });
}

export function useCancelOrder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: CancelOrderInput) => {
      const orderId = typeof input === "string" ? input : input.orderId;
      const reason = typeof input === "string" ? undefined : input.reason;

      const { data } = await api.post(
        `/orders/${orderId}/cancel`,
        reason ? { reason } : {},
      );
      return data;
    },
    onMutate: async (input) => {
      const orderId = typeof input === "string" ? input : input.orderId;
      await queryClient.cancelQueries({ queryKey: ["orders"] });
      await queryClient.cancelQueries({ queryKey: ["order", orderId] });

      const prevOrders = queryClient.getQueryData<Order[]>(["orders"]);
      const prevOrder = queryClient.getQueryData<Order>(["order", orderId]);

      queryClient.setQueryData<Order[]>(["orders"], (old = []) =>
        old.map((o) => (o.id === orderId ? { ...o, status: "cancelled" } : o)),
      );
      queryClient.setQueryData<Order>(["order", orderId], (old) =>
        old ? { ...old, status: "cancelled" } : old,
      );

      return { prevOrders, prevOrder, orderId };
    },
    onSuccess: () => {
      toast.success("Order cancelled and stock restored");
    },
    onError: (err: unknown, _input, ctx) => {
      if (ctx?.prevOrders) queryClient.setQueryData(["orders"], ctx.prevOrders);
      if (ctx?.prevOrder) {
        queryClient.setQueryData(["order", ctx.orderId], ctx.prevOrder);
      }
      const message =
        (err as { response?: { data?: { message?: string } } })?.response?.data
          ?.message ?? "Failed to cancel order";
      toast.error(message);
    },
  });
}

export function useRetryRazorpayPayment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (order: Order) => {
      if (Number(order.total_amount) > MAX_ONLINE_PAYMENT_INR) {
        throw new Error(
          "Online payment is limited to ₹5,00,000 (5L) per order.",
        );
      }

      const loaded = await loadRazorpayScript();
      const RazorpayConstructor = (
        window as unknown as {
          Razorpay?: new (options: Record<string, unknown>) => {
            open: () => void;
          };
        }
      ).Razorpay;

      if (!loaded || !RazorpayConstructor) {
        throw new Error("Razorpay SDK failed to load. Check your connection.");
      }

      const { data } = await api.post("/payments/create-order", {
        order_id: order.id,
      });
      const rzpData = (data?.data ?? data) as CreateRazorpayOrderResponse;

      return new Promise<void>((resolve, reject) => {
        const options = {
          key: rzpData.razorpay_key_id,
          amount: rzpData.amount_in_paise,
          currency: rzpData.currency || "INR",
          name: "Shopkit",
          description: `Order #${rzpData.order_number}`,
          order_id: rzpData.razorpay_order_id,
          handler: async (response: {
            razorpay_order_id: string;
            razorpay_payment_id: string;
            razorpay_signature: string;
          }) => {
            try {
              await api.post("/payments/verify", {
                order_id: order.id,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              });
              toast.success("Payment verified! Order confirmed.");
              queryClient.setQueryData<Order[]>(["orders"], (old = []) =>
                old.map((o) =>
                  o.id === order.id
                    ? { ...o, payment_status: "paid", status: "confirmed" }
                    : o,
                ),
              );
              queryClient.setQueryData<Order>(["order", order.id], (old) =>
                old
                  ? { ...old, payment_status: "paid", status: "confirmed" }
                  : old,
              );
              resolve();
            } catch (verifyErr) {
              toast.error(
                "Payment captured, syncing status via webhook shortly...",
              );
              reject(verifyErr);
            }
          },
          modal: {
            ondismiss: () => {
              toast.info("Payment window closed. You can retry anytime.");
              resolve();
            },
          },
          theme: {
            color: "#0f172a",
          },
        };

        const rzp = new RazorpayConstructor(options);
        rzp.open();
      });
    },
    onError: (err: unknown) => {
      const message =
        (
          err as {
            response?: { data?: { message?: string } };
            message?: string;
          }
        )?.response?.data?.message ??
        (err as { message?: string })?.message ??
        "Could not initiate payment";
      toast.error(message);
    },
  });
}
