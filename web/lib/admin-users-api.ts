import api, { type ApiResponse } from "@/lib/api";

export type Role = "customer" | "seller" | "admin";

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  is_blocked: boolean;
  lock_until?: string | null;
  order_count: number;
  total_spent: number;
  created_at: string;
}

export interface UsersPage {
  users: AdminUser[];
  next_cursor?: string;
  has_more: boolean;
}

export interface UserFilters {
  q: string;
  sortBy: "name" | "created_at" | "id";
  order: "asc" | "desc";
  role: Role | "all";
  blocked: "all" | "true" | "false";
}

export async function fetchUsers(f: UserFilters, cursor: string, limit = 20) {
  const params: Record<string, string | number> = {
    sort_by: f.sortBy,
    order: f.order,
    limit,
  };
  if (f.q.trim().length >= 3) params.q = f.q.trim();
  if (f.role !== "all") params.role = f.role;
  if (f.blocked !== "all") params.blocked = f.blocked;
  if (cursor) params.cursor = cursor;

  const res = await api.get<ApiResponse<UsersPage>>("/admin/users", { params });
  return res.data.data;
}

export const blockUser = (id: string, isBlocked: boolean) =>
  api.patch<ApiResponse<null>>(`/admin/users/${id}/block`, {
    is_blocked: isBlocked,
  });

export const lockUser = (id: string, until: string) =>
  api.patch<ApiResponse<null>>(`/admin/users/${id}/lock`, { until });

export const unlockUser = (id: string) =>
  api.delete<ApiResponse<null>>(`/admin/users/${id}/lock`);

export const updateRole = (id: string, role: Role) =>
  api.patch<ApiResponse<null>>(`/admin/users/${id}/role`, { role });
