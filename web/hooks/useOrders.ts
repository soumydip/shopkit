import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import api, { ApiError } from "@/lib/api";
import { useMe } from "@/hooks/useAuth";
import { Order, PaymentMethod, ShippingAddress } from "@/types/payment.types";

export function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve(false);
      return;
    }
    if ((window as unknown as Record<string, unknown>).Razorpay) {
      resolve(true);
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

export interface PlaceOrderPayload {
  shipping_address: ShippingAddress;
  payment_method: PaymentMethod;
}

export function usePlaceOrder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: PlaceOrderPayload) => {
      const { data } = await api.post("/orders/checkout", payload);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cart"] });
      queryClient.invalidateQueries({ queryKey: ["orders"] });
    },
    onError: (err: ApiError) => {
      toast.error(err.message || "Failed to place order");
    },
  });
}

export function useCreatePaymentOrder() {
  return useMutation({
    mutationFn: async (orderId: string) => {
      const { data } = await api.post("/payments/create-order", {
        order_id: orderId,
      });
      return data;
    },
    onError: (err: ApiError) => {
      toast.error(err.message || "Failed to initiate payment");
    },
  });
}

export function useVerifyRazorpayPayment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: {
      order_id: string;
      razorpay_order_id: string;
      razorpay_payment_id: string;
      razorpay_signature: string;
    }) => {
      const { data } = await api.post("/payments/verify", payload);
      return data;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["cart"] });
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      queryClient.invalidateQueries({
        queryKey: ["order", variables.order_id],
      });
    },
    onError: (err: ApiError) => {
      toast.error(err.message || "Payment verification failed");
    },
  });
}

export function useMyOrders() {
  const { data: user } = useMe();

  return useQuery({
    queryKey: ["orders"],
    enabled: Boolean(user),
    queryFn: async () => {
      const { data } = await api.get("/orders");
      const raw = data?.data?.orders ?? data?.data ?? [];
      return (Array.isArray(raw) ? raw : []) as Order[];
    },
  });
}

export function useOrderDetails(orderId: string) {
  const { data: user } = useMe();

  return useQuery({
    queryKey: ["order", orderId],
    enabled: Boolean(user && orderId),
    queryFn: async () => {
      const { data } = await api.get(`/orders/${orderId}`);
      const orderObj = data?.data?.order ?? data?.data ?? data;
      return orderObj as Order;
    },
  });
}

export function useCancelOrder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      orderId,
      reason = "Cancelled by customer",
    }: {
      orderId: string;
      reason?: string;
    }) => {
      const { data } = await api.post(`/orders/${orderId}/cancel`, { reason });
      return data;
    },
    onSuccess: (_data, { orderId }) => {
      toast.success("Order cancelled successfully");
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      queryClient.invalidateQueries({ queryKey: ["order", orderId] });
    },
    onError: (err: ApiError) => {
      toast.error(err.message || "Failed to cancel order");
    },
  });
}
