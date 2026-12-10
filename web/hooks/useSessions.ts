"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import api, { ApiError } from "@/lib/api";

export interface UserSession {
  id: string;
  user_id: string;
  device_id: string;
  ip: string;
  user_agent: string;
  created_at: string;
  updated_at: string;
  is_current?: boolean;
}

export function useSessions() {
  return useQuery({
    queryKey: ["sessions"],
    queryFn: async (): Promise<UserSession[]> => {
      const { data } = await api.get("/auth/sessions");
      const raw = data?.data?.sessions ?? data?.data ?? data ?? [];
      return Array.isArray(raw) ? raw : [];
    },
  });
}

export function useRevokeSession() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (sessionId: string) => {
      const { data } = await api.delete(`/auth/sessions/${sessionId}`);
      return data;
    },
    onMutate: async (sessionId) => {
      await queryClient.cancelQueries({ queryKey: ["sessions"] });
      const prev = queryClient.getQueryData<UserSession[]>(["sessions"]);

      queryClient.setQueryData<UserSession[]>(["sessions"], (old = []) =>
        old.filter((s) => s.id !== sessionId),
      );

      return { prev };
    },
    onSuccess: () => {
      toast.success("Device logged out");
    },
    onError: (err: ApiError, _id, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(["sessions"], ctx.prev);
      toast.error(err.message || "Failed to revoke session");
    },
  });
}

export function useRevokeOtherSessions() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      const { data } = await api.delete("/auth/sessions");
      return data;
    },
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ["sessions"] });
      const prev = queryClient.getQueryData<UserSession[]>(["sessions"]);

      queryClient.setQueryData<UserSession[]>(["sessions"], (old = []) =>
        old.filter((s) => s.is_current),
      );

      return { prev };
    },
    onSuccess: () => {
      toast.success("Logged out from all other devices");
      queryClient.invalidateQueries({ queryKey: ["sessions"] });
    },
    onError: (err: ApiError, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(["sessions"], ctx.prev);
      toast.error(err.message || "Failed to log out other devices");
    },
  });
}