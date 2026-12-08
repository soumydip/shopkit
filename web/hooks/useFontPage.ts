import {
  useQuery,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import api, { ApiError } from "@/lib/api";
import { Category, Product } from "@/types/product.types";

export interface CursorPaginationMeta {
  limit: number;
  next_cursor?: string;
  has_more: boolean;
}

export interface ProductsPageResponse {
  products: Product[];
  pagination: CursorPaginationMeta;
}

export type ProductSortOption =
  | "newest"
  | "popularity"
  | "price_asc"
  | "price_desc";

export interface InfiniteProductsParams {
  categoryId?: string;
  brand?: string;
  search?: string;
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  sortBy?: ProductSortOption;
  limit?: number;
}
export interface BrandFacet {
  name: string;
  count: number;
}

export interface InfiniteProductsParams {
  categoryId?: string;
  brands?: string[];
  search?: string;
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  sortBy?: ProductSortOption;
  limit?: number;
}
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
  const res = await fetchProductsPage({ limit: 50 });
  return res.products;
};

export function useStorefrontProducts() {
  return useQuery({ queryKey: ["products"], queryFn: fetchProducts });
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

export function useBrands(categoryId?: string) {
  return useQuery({
    queryKey: ["brands", categoryId || "all"],
    queryFn: async () => {
      const { data } = await api.get("/products/brands", {
        params: {
          category_id: categoryId || undefined,
        },
      });
      const raw = data?.data?.brands ?? [];
      return (Array.isArray(raw) ? raw : []) as BrandFacet[];
    },
  });
}

const fetchProductsPage = async (
  params: InfiniteProductsParams & { cursor?: string },
): Promise<ProductsPageResponse> => {
  const brandParam =
    params.brands && params.brands.length > 0
      ? params.brands.join(",")
      : undefined;

  const { data } = await api.get("/products", {
    params: {
      cursor: params.cursor || undefined,
      limit: params.limit ?? 12,
      category_id: params.categoryId || undefined,
      brand: brandParam,
      search: params.search?.trim() || undefined,
      min_price:
        params.minPrice && params.minPrice > 0 ? params.minPrice : undefined,
      max_price:
        params.maxPrice && params.maxPrice > 0 ? params.maxPrice : undefined,
      in_stock: params.inStock ? true : undefined,
      sort_by: params.sortBy || undefined,
    },
  });

  const payload = data?.data ?? {};
  const products = Array.isArray(payload.products) ? payload.products : [];
  const pagination: CursorPaginationMeta = {
    limit: payload.pagination?.limit ?? params.limit ?? 12,
    next_cursor: payload.pagination?.next_cursor || undefined,
    has_more: Boolean(payload.pagination?.has_more),
  };

  return { products, pagination };
};

export function useInfiniteProducts(params: InfiniteProductsParams = {}) {
  const normalizedBrands = [...(params.brands ?? [])].sort();

  return useInfiniteQuery({
    queryKey: [
      "products",
      "infinite",
      {
        categoryId: params.categoryId || "",
        brands: normalizedBrands.join(","),
        search: params.search?.trim() || "",
        minPrice: params.minPrice || 0,
        maxPrice: params.maxPrice || 0,
        inStock: Boolean(params.inStock),
        sortBy: params.sortBy || "newest",
        limit: params.limit ?? 12,
      },
    ],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      fetchProductsPage({
        ...params,
        brands: normalizedBrands,
        cursor: pageParam,
      }),
    getNextPageParam: (lastPage) =>
      lastPage.pagination.has_more
        ? lastPage.pagination.next_cursor
        : undefined,
  });
}
