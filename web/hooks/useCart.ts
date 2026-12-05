import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import api, { ApiError } from "@/lib/api";
import { useMe } from "@/hooks/useAuth";
import { CartItem, CartSummary } from "@/types/checkout.types";
import { Product } from "@/types/product.types";

const debounceTimers: Record<string, ReturnType<typeof setTimeout>> = {};
const pendingDeltas: Record<string, number> = {};

function normalizeCartItems(rawData: unknown): CartItem[] {
  const payload = rawData as Record<string, unknown> | undefined;
  const dataObj = (payload?.data as Record<string, unknown>) ?? payload;
  const cartObj = (dataObj?.cart as Record<string, unknown>) ?? dataObj;

  const rawList = Array.isArray(cartObj)
    ? cartObj
    : Array.isArray(cartObj?.items)
      ? cartObj.items
      : [];

  return rawList.map((entry: Record<string, unknown>) => {
    const product = (entry.product as Record<string, unknown>) ?? {};
    const images = (entry.images ?? product.images) as string[] | undefined;

    return {
      id: String(entry.id ?? entry.item_id ?? entry.product_id ?? ""),
      product_id: String(entry.product_id ?? product.id ?? ""),
      name: String(
        entry.product_name ?? entry.name ?? product.name ?? "Product",
      ),
      slug: String(entry.slug ?? product.slug ?? entry.product_id ?? ""),
      price: Number(entry.price ?? product.price ?? 0),
      discount_price:
        (entry.discount_price ?? product.discount_price) !== null &&
        (entry.discount_price ?? product.discount_price) !== undefined
          ? Number(entry.discount_price ?? product.discount_price)
          : null,
      stock: Number(entry.stock ?? product.stock ?? 99),
      image:
        images && images.length > 0
          ? images[0]
          : String(
              entry.image ??
                product.image ??
                "https://placehold.co/300x300/f4f4f5/71717a?text=Shopkit",
            ),
      quantity: Number(entry.quantity ?? 1),
    };
  });
}

function calculateCartSummary(items: CartItem[]): CartSummary {
  let totalItems = 0;
  let originalTotal = 0;
  let finalTotal = 0;

  for (const item of items) {
    const hasDiscount =
      item.discount_price !== null &&
      item.discount_price !== undefined &&
      item.discount_price < item.price;

    const unitFinal = hasDiscount ? item.discount_price! : item.price;

    totalItems += item.quantity;
    originalTotal += item.price * item.quantity;
    finalTotal += unitFinal * item.quantity;
  }

  return {
    items,
    totalItems,
    originalTotal,
    totalDiscount: originalTotal - finalTotal,
    finalTotal,
  };
}

export function useCart() {
  const { data: user } = useMe();

  return useQuery({
    queryKey: ["cart"],
    enabled: Boolean(user),
    queryFn: async (): Promise<CartSummary> => {
      const { data } = await api.get("/cart");
      const items = normalizeCartItems(data);
      return calculateCartSummary(items);
    },
  });
}

export function useAddToCart() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      productId,
      quantity = 1,
    }: {
      productId: string;
      quantity?: number;
      product?: Product;
    }) => {
      const { data } = await api.post("/cart/items", {
        product_id: productId,
        quantity,
      });
      return data;
    },
    onMutate: async ({ productId, quantity = 1, product }) => {
      await queryClient.cancelQueries({ queryKey: ["cart"] });
      const previousCart = queryClient.getQueryData<CartSummary>(["cart"]);

      queryClient.setQueryData<CartSummary>(["cart"], (old) => {
        const currentItems = old?.items ?? [];
        const existingIndex = currentItems.findIndex(
          (item) => item.product_id === productId,
        );

        let nextItems: CartItem[];

        if (existingIndex > -1) {
          nextItems = currentItems.map((item, idx) =>
            idx === existingIndex
              ? { ...item, quantity: item.quantity + quantity }
              : item,
          );
        } else {
          const newItem: CartItem = {
            id: `temp-${productId}`,
            product_id: productId,
            name: product?.name ?? "Product",
            slug: product?.slug ?? productId,
            price: product?.price ?? 0,
            discount_price: product?.discount_price ?? null,
            stock: product?.stock ?? 99,
            image:
              product?.images && product.images.length > 0
                ? product.images[0]
                : "https://placehold.co/300x300/f4f4f5/71717a?text=Shopkit",
            quantity,
          };
          nextItems = [...currentItems, newItem];
        }

        return calculateCartSummary(nextItems);
      });

      return { previousCart };
    },
    onSuccess: (responseData, { productId }) => {
      const payload = responseData as Record<string, unknown> | undefined;
      const dataObj = (payload?.data as Record<string, unknown>) ?? payload;
      const itemObj = (dataObj?.item as Record<string, unknown>) ?? dataObj;
      const realId = itemObj?.id ? String(itemObj.id) : null;

      if (realId) {
        queryClient.setQueryData<CartSummary>(["cart"], (old) => {
          if (!old) return old;
          const updated = old.items.map((item) =>
            item.product_id === productId && item.id.startsWith("temp-")
              ? { ...item, id: realId }
              : item,
          );
          return calculateCartSummary(updated);
        });
      } else {
        queryClient.invalidateQueries({ queryKey: ["cart"] });
      }
    },
    onError: (err: ApiError, _vars, context) => {
      if (context?.previousCart) {
        queryClient.setQueryData(["cart"], context.previousCart);
      }
      toast.error(err.message || "Failed to add to cart");
    },
  });
}

export function useUpdateCartItem() {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: async ({
      itemId,
      delta,
    }: {
      itemId: string;
      delta: number;
    }) => {
      const { data } = await api.patch(`/cart/items/${itemId}`, { delta });
      return data;
    },
    onError: (err: ApiError) => {
      toast.error(err.message || "Failed to update quantity");
      queryClient.invalidateQueries({ queryKey: ["cart"] });
    },
  });

  const mutate = ({ itemId, delta }: { itemId: string; delta: number }) => {
    queryClient.setQueryData<CartSummary>(["cart"], (old) => {
      if (!old) return old;
      const updatedItems = old.items.map((item) =>
        item.id === itemId
          ? { ...item, quantity: Math.max(1, item.quantity + delta) }
          : item,
      );
      return calculateCartSummary(updatedItems);
    });

    pendingDeltas[itemId] = (pendingDeltas[itemId] ?? 0) + delta;

    if (debounceTimers[itemId]) {
      clearTimeout(debounceTimers[itemId]);
    }

    debounceTimers[itemId] = setTimeout(() => {
      const batchedDelta = pendingDeltas[itemId] ?? 0;
      delete pendingDeltas[itemId];
      delete debounceTimers[itemId];

      if (batchedDelta === 0) return;
      mutation.mutate({ itemId, delta: batchedDelta });
    }, 300);
  };

  return {
    mutate,
    isPending: mutation.isPending,
  };
}

export function useRemoveCartItem() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (itemId: string) => {
      if (debounceTimers[itemId]) {
        clearTimeout(debounceTimers[itemId]);
        delete debounceTimers[itemId];
        delete pendingDeltas[itemId];
      }
      const { data } = await api.delete(`/cart/items/${itemId}`);
      return data;
    },
    onMutate: async (itemId: string) => {
      await queryClient.cancelQueries({ queryKey: ["cart"] });
      const previousCart = queryClient.getQueryData<CartSummary>(["cart"]);

      queryClient.setQueryData<CartSummary>(["cart"], (old) => {
        if (!old) return old;
        const filtered = old.items.filter((item) => item.id !== itemId);
        return calculateCartSummary(filtered);
      });

      return { previousCart };
    },
    onError: (err: ApiError, _itemId, context) => {
      if (context?.previousCart) {
        queryClient.setQueryData(["cart"], context.previousCart);
      }
      toast.error(err.message || "Failed to remove item");
    },
  });
}

export function useClearCart() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      const { data } = await api.delete("/cart");
      return data;
    },
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ["cart"] });
      const previousCart = queryClient.getQueryData<CartSummary>(["cart"]);
      queryClient.setQueryData<CartSummary>(["cart"], calculateCartSummary([]));
      return { previousCart };
    },
    onSuccess: () => {
      toast.success("Cart cleared");
    },
    onError: (err: ApiError, _vars, context) => {
      if (context?.previousCart) {
        queryClient.setQueryData(["cart"], context.previousCart);
      }
      toast.error(err.message || "Failed to clear cart");
    },
  });
}
