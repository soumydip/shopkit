/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import api from "@/lib/api";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

export interface LinkedIdentity {
  provider: string;
  provider_user_id: string;
  created_at: string;
}

export interface ConnectedMethodsResponse {
  has_password: boolean;
  identities: LinkedIdentity[];
}

export function useConnectedIdentities() {
  return useQuery({
    queryKey: ["connected-identities"],
    queryFn: async (): Promise<ConnectedMethodsResponse> => {
      const { data } = await api.get("/auth/identities");
      return data?.data ?? data;
    },
  });
}

export function useInitiateGoogleLink() {
  return useMutation({
    mutationFn: async () => {
      const { data } = await api.get("/auth/link/google");
      const url = data?.data?.url ?? data?.url;
      if (!url) throw new Error("Failed to get Google linking URL");
      return url as string;
    },
    onSuccess: (url) => {
      window.location.href = url;
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.message ||
          "Could not start Google account linking.",
      );
    },
  });
}

export function useConfirmOAuthLink() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (linkToken: string) => {
      const { data } = await api.post("/auth/link/confirm", {
        link_token: linkToken,
      });
      return data;
    },
    onSuccess: () => {
      toast.success("Google account linked successfully!");
      queryClient.invalidateQueries({ queryKey: ["connected-identities"] });
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.message ||
          "Link confirmation expired or already linked to another account.",
      );
    },
  });
}

export function useUnlinkProvider() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (provider: string) => {
      const { data } = await api.delete(`/auth/link/${provider}`);
      return data;
    },
    onSuccess: () => {
      toast.success("Account unlinked successfully.");
      queryClient.invalidateQueries({ queryKey: ["connected-identities"] });
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.message || "Failed to unlink account.");
    },
  });
}
