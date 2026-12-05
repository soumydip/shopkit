import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import api, { ApiError } from "@/lib/api";
import { Category, Product } from "@/types/product.types";


export function useCategories() {
  return useQuery({
    queryKey: ["categories"],
    queryFn: async () => {
      const { data } = await api.get("/categories");
      const raw = data?.data?.categories ?? data?.data ?? [];
      return (Array.isArray(raw) ? raw : []) as Category[];
    },
  });
}


const fetchProducts = async (): Promise<Product[]> => {
  const { data } = await api.get("/products");
  const raw = data?.data?.products ?? data?.data ?? [];
  return (Array.isArray(raw) ? raw : []) as Product[];
};

export function useStorefrontProducts() {
  return useQuery({ queryKey: ["products"], queryFn: fetchProducts });
}

export interface UseProductsParams {
  categoryId?: string;
  search?: string;
}

export function useProducts({ categoryId, search }: UseProductsParams = {}) {
  const { data: categories = [] } = useCategories();

  return useQuery({
    queryKey: ["products"],
    queryFn: fetchProducts,
    select: (allProducts) => {
      const allowedCategoryIds = getCategoryAndDescendantIds(
        categories,
        categoryId ?? null,
      );
      const q = (search ?? "").trim().toLowerCase();

      return allProducts.filter((product) => {
        if (
          allowedCategoryIds &&
          !allowedCategoryIds.has(product.category_id)
        ) {
          return false;
        }
        if (q) {
          const hit =
            product.name.toLowerCase().includes(q) ||
            (product.description ?? "").toLowerCase().includes(q) ||
            (product.sku ?? "").toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      });
    },
  });
}

export function useProductBySlug(slug: string) {
  return useQuery({
    queryKey: ["product-slug", slug],
    enabled: Boolean(slug),
    queryFn: async () => {
      const { data } = await api.get(`/products/${encodeURIComponent(slug)}`);
      const prod = data?.data?.product ?? data?.data ?? data;
      return prod as Product;
    },
  });
}

const CART_KEY = ["cart", "items"] as const;

export interface CartItem {
  product_id: string;
  quantity: number;
}

export function useCartItems() {
  return useQuery({
    queryKey: CART_KEY,
    retry: false,
    staleTime: 30_000,
    queryFn: async () => {
      const { data } = await api.get("/cart");
      const raw = data?.data?.cart?.items ?? data?.data?.items ?? [];
      return (Array.isArray(raw) ? raw : []) as CartItem[];
    },
  });
}

export function useChangeCartQty() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async (v: {
      productId: string;
      delta: 1 | -1;
      nextQty: number;
    }) => {
      if (v.nextQty <= 0) {
        return (await api.delete(`/cart/items/${v.productId}`)).data;
      }
      if (v.delta > 0) {
        return (
          await api.post("/cart/items", {
            product_id: v.productId,
            quantity: 1,
          })
        ).data;
      }
      return (
        await api.patch(`/cart/items/${v.productId}`, { quantity: v.nextQty })
      ).data;
    },

    onMutate: async ({ productId, nextQty }) => {
      await qc.cancelQueries({ queryKey: CART_KEY });
      const prev = qc.getQueryData<CartItem[]>(CART_KEY);

      qc.setQueryData<CartItem[]>(CART_KEY, (old = []) => {
        const rest = old.filter((i) => i.product_id !== productId);
        return nextQty > 0
          ? [...rest, { product_id: productId, quantity: nextQty }]
          : rest;
      });
      return { prev };
    },

    onSuccess: (_d, v) => {
      if (v.delta > 0 && v.nextQty === 1)
        toast.success("Added to cart successfully");
    },

    onError: (err: ApiError, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(CART_KEY, ctx.prev);
      if (err?.status === 401) {
        toast.error("Please log in to update your cart");
        return;
      }
      toast.error(err?.message || "Cart update failed");
    },

    onSettled: () => qc.invalidateQueries({ queryKey: ["cart"] }),
  });
}

export function getCategoryAndDescendantIds(
  categories: Category[],
  selectedCategoryId: string | null,
): Set<string> | null {
  if (!selectedCategoryId) return null;

  const ids = new Set<string>([selectedCategoryId]);
  let added = true;

  while (added) {
    added = false;
    for (const cat of categories) {
      if (cat.parent_id && ids.has(cat.parent_id) && !ids.has(cat.id)) {
        ids.add(cat.id);
        added = true;
      }
    }
  }
  return ids;
}

export function getCategoryTrail(
  categories: Category[],
  selectedCategoryId: string | null,
): Category[] {
  if (!selectedCategoryId) return [];

  const map = new Map<string, Category>();
  categories.forEach((c) => map.set(c.id, c));

  const trail: Category[] = [];
  const visited = new Set<string>();
  let current = map.get(selectedCategoryId);

  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    trail.unshift(current);
    current = current.parent_id ? map.get(current.parent_id) : undefined;
  }
  return trail;
}
