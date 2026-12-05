import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import api, { ApiError } from "@/lib/api";
import { useMe } from "@/hooks/useAuth";
import { compressImageWithStats } from "@/hooks/useSeller";
import { Category, Product } from "@/types/product.types";
import { Order } from "@/types/checkout.types";

export function useAdminCategories() {
  const { data: user } = useMe();

  return useQuery({
    queryKey: ["admin-categories"],
    enabled: user?.role?.toLowerCase() === "admin",
    queryFn: async () => {
      const { data } = await api.get("/admin/categories");
      const raw = data?.data?.categories ?? data?.data ?? [];
      return (Array.isArray(raw) ? raw : []) as Category[];
    },
  });
}

export async function uploadCategoryImage(file: File): Promise<string> {
  const { file: compressed } = await compressImageWithStats(file, 800, 0.85);
  const formData = new FormData();
  formData.append("images", compressed);

  const { data } = await api.post("/manage/upload?type=category", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });

  const raw =
    data?.data?.urls ?? data?.data?.images ?? data?.urls ?? data?.images ?? [];

  if (Array.isArray(raw) && raw.length > 0) {
    return typeof raw[0] === "string"
      ? raw[0]
      : String((raw[0] as Record<string, unknown>)?.url ?? "");
  }

  throw new Error("Failed to get uploaded category image URL");
}

export interface CategoryPayload {
  name: string;
  parent_id?: string | null;
  description?: string;
  image?: string;
}

export function useCreateCategory() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: CategoryPayload) => {
      const body = {
        name: payload.name,
        ...(payload.parent_id ? { parent_id: payload.parent_id } : {}),
        ...(payload.description ? { description: payload.description } : {}),
        ...(payload.image
          ? { image: payload.image, image_url: payload.image }
          : {}),
      };
      const { data } = await api.post("/admin/categories", body);
      return data;
    },
    onSuccess: () => {
      toast.success("Category created successfully!");
      queryClient.invalidateQueries({ queryKey: ["admin-categories"] });
      queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
    onError: (err: ApiError) => {
      toast.error(err.message || "Failed to create category");
    },
  });
}

export function useUpdateCategory() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      payload,
    }: {
      id: string;
      payload: CategoryPayload;
    }) => {
      const body = {
        name: payload.name,
        parent_id: payload.parent_id ? payload.parent_id : null,
        description: payload.description ?? "",
        image: payload.image ?? "",
        image_url: payload.image ?? "",
      };
      const { data } = await api.put(`/admin/categories/${id}`, body);
      return data;
    },
    onSuccess: () => {
      toast.success("Category updated successfully!");
      queryClient.invalidateQueries({ queryKey: ["admin-categories"] });
      queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
    onError: (err: ApiError) => {
      toast.error(err.message || "Failed to update category");
    },
  });
}

export function useDeleteCategory() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.delete(`/admin/categories/${id}`);
      return data;
    },
    onSuccess: () => {
      toast.success("Category deleted");
      queryClient.invalidateQueries({ queryKey: ["admin-categories"] });
      queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
    onError: (err: ApiError) => {
      toast.error(err.message || "Failed to delete category");
    },
  });
}

export function useAdminOrders() {
  const { data: user } = useMe();

  return useQuery({
    queryKey: ["admin-orders"],
    enabled: user?.role?.toLowerCase() === "admin",
    queryFn: async () => {
      const { data } = await api.get("/admin/orders");
      const raw = data?.data?.orders ?? data?.data ?? [];
      return (Array.isArray(raw) ? raw : []) as Order[];
    },
  });
}

export function useAdminUpdateOrderStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      orderId,
      status,
    }: {
      orderId: string;
      status: string;
    }) => {
      const { data } = await api.patch(`/admin/orders/${orderId}/status`, {
        status,
      });
      return data;
    },
    onSuccess: (_data, { orderId, status }) => {
      toast.success(`Order marked as ${status.toUpperCase()}`);
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
      queryClient.invalidateQueries({ queryKey: ["seller-orders"] });
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      queryClient.invalidateQueries({ queryKey: ["order", orderId] });
    },
    onError: (err: ApiError) => {
      toast.error(err.message || "Failed to update order status");
    },
  });
}

export function useAdminProducts() {
  const { data: user } = useMe();

  return useQuery({
    queryKey: ["admin-products"],
    enabled: user?.role?.toLowerCase() === "admin",
    queryFn: async () => {
      const { data } = await api.get("/products");
      const raw = data?.data?.products ?? data?.data ?? [];
      return (Array.isArray(raw) ? raw : []) as Product[];
    },
  });
}
