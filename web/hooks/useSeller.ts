import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import api, { ApiError } from "@/lib/api";
import { useMe } from "@/hooks/useAuth";
import { Category, Product } from "@/types/product.types";
import { Order } from "@/types/checkout.types";
export interface CompressedImageResult {
  file: File;
  originalSize: number;
  compressedSize: number;
}

export async function compressImageWithStats(
  file: File,
  maxDimension = 1400,
  quality = 0.82,
): Promise<CompressedImageResult> {
  const originalSize = file.size; 

  if (!file.type.startsWith("image/") || file.size < 200 * 1024) {
    return { file, originalSize, compressedSize: originalSize };
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);

      let { width, height } = img;
      if (width > maxDimension || height > maxDimension) {
        if (width > height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve({ file, originalSize, compressedSize: originalSize });
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve({ file, originalSize, compressedSize: originalSize });
            return;
          }
          const baseName = file.name.replace(/\.[^.]+$/, "");
          const compressedFile = new File([blob], `${baseName}.webp`, {
            type: "image/webp",
          });
          resolve({
            file: compressedFile,
            originalSize,
            compressedSize: compressedFile.size,
          });
        },
        "image/webp",
        quality,
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ file, originalSize, compressedSize: originalSize });
    };

    img.src = objectUrl;
  });
}

export async function uploadSingleImage(file: File): Promise<string> {
  const formData = new FormData();
  formData.append("images", file);

  const { data } = await api.post("/manage/upload?type=product", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });

  const raw =
    data?.data?.urls ??
    data?.data?.images ??
    data?.urls ??
    data?.images ??
    data?.data ??
    [];

  if (Array.isArray(raw) && raw.length > 0) {
    const first = raw[0];
    return typeof first === "string"
      ? first
      : String((first as Record<string, unknown>)?.url ?? "");
  }

  throw new Error("Server did not return image URL");
}

export async function deleteUploadedImage(url: string): Promise<void> {
  if (!url) return;
  try {
    await api.delete("/manage/upload", { data: { url } });
  } catch {
    
  }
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

export function useSellerProducts() {
  const { data: user } = useMe();

  return useQuery({
    queryKey: ["seller-products", user?.id],
    enabled: Boolean(user),
    queryFn: async () => {
      const { data } = await api.get("/products");
      const raw = data?.data?.products ?? data?.data ?? [];
      const list = (Array.isArray(raw) ? raw : []) as Product[];

      if (user?.role?.toLowerCase() === "admin") {
        return list;
      }
      return list.filter((p) => !p.seller_id || p.seller_id === user?.id);
    },
  });
}

export function useProductById(productId: string) {
  return useQuery({
    queryKey: ["product-id", productId],
    enabled: Boolean(productId),
    queryFn: async () => {
      const { data } = await api.get(`/products/${productId}`);
      const prod = data?.data?.product ?? data?.data ?? data;
      return prod as Product;
    },
  });
}

export interface ProductPayload {
  name: string;
  sku: string;
  category_id: string;
  price: number;
  discount_price?: number | null;
  stock: number;
  description: string;
  attributes: Record<string, string>;
  images: string[];
}

export function useCreateProduct() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: ProductPayload) => {
      const body = {
        name: payload.name,
        sku: payload.sku,
        category_id: payload.category_id,
        price: payload.price,
        ...(payload.discount_price && payload.discount_price > 0
          ? { discount_price: payload.discount_price }
          : {}),
        stock: payload.stock,
        description: payload.description,
        attributes: payload.attributes,
        images: payload.images,
      };

      const { data } = await api.post("/manage/products", body);
      return data;
    },
    onSuccess: () => {
      toast.success("Product created successfully!");
      queryClient.invalidateQueries({ queryKey: ["seller-products"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (err: ApiError) => {
      toast.error(err.message || "Failed to create product");
    },
  });
}

export function useUpdateProduct() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      productId,
      payload,
    }: {
      productId: string;
      payload: ProductPayload;
    }) => {
      const body = {
        name: payload.name,
        sku: payload.sku,
        category_id: payload.category_id,
        price: payload.price,
        discount_price:
          payload.discount_price && payload.discount_price > 0
            ? payload.discount_price
            : null,
        stock: payload.stock,
        description: payload.description,
        attributes: payload.attributes,
        images: payload.images,
      };

      const { data } = await api.put(`/manage/products/${productId}`, body);
      return data;
    },
    onSuccess: (_data, { productId }) => {
      toast.success("Product updated successfully!");
      queryClient.invalidateQueries({ queryKey: ["seller-products"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["product-id", productId] });
    },
    onError: (err: ApiError) => {
      toast.error(err.message || "Failed to update product");
    },
  });
}

export function useDeleteProduct() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (productId: string) => {
      const { data } = await api.delete(`/manage/products/${productId}`);
      return data;
    },
    onSuccess: () => {
      toast.success("Product deleted");
      queryClient.invalidateQueries({ queryKey: ["seller-products"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (err: ApiError) => {
      toast.error(err.message || "Failed to delete product");
    },
  });
}

export function useSellerOrders() {
  const { data: user } = useMe();
  const role = user?.role?.toLowerCase();

  return useQuery({
    queryKey: ["seller-orders", role],
    enabled: Boolean(user),
    queryFn: async () => {
      const endpoint = role === "admin" ? "/admin/orders" : "/manage/orders";
      try {
        const { data } = await api.get(endpoint);
        const raw = data?.data?.orders ?? data?.data ?? [];
        return (Array.isArray(raw) ? raw : []) as Order[];
      } catch (err) {
        const apiErr = err as ApiError;
        if (apiErr?.status === 404 || apiErr?.status === 403) {
          return [] as Order[];
        }
        throw err;
      }
    },
  });
}

export function useUpdateSellerOrderStatus() {
  const queryClient = useQueryClient();
  const { data: user } = useMe();
  const role = user?.role?.toLowerCase();

  return useMutation({
    mutationFn: async ({
      orderId,
      status,
    }: {
      orderId: string;
      status: string;
    }) => {
      const endpoint =
        role === "admin"
          ? `/admin/orders/${orderId}/status`
          : `/manage/orders/${orderId}/status`;

      const { data } = await api.patch(endpoint, { status });
      return data;
    },
    onSuccess: (_data, { orderId, status }) => {
      toast.success(`Order updated to ${status.toUpperCase()}`);
      queryClient.invalidateQueries({ queryKey: ["seller-orders"] });
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      queryClient.invalidateQueries({ queryKey: ["order", orderId] });
    },
    onError: (err: ApiError) => {
      toast.error(err.message || "Failed to update order status");
    },
  });
}
