/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import api from "@/lib/api";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { StepUpPayload } from "@/hooks/usePasskeys";

export interface MFAStatusResponse {
  is_enabled: boolean;
  remaining_backup_codes: number;
}

export interface MFASetupResponse {
  secret: string;
  otpauth_url: string;
}

export function useMFAStatus() {
  return useQuery({
    queryKey: ["mfa-status"],
    queryFn: async (): Promise<MFAStatusResponse> => {
      const { data } = await api.get("/auth/2fa/status");
      return data?.data ?? data;
    },
  });
}

export function useSetupMFA() {
  return useMutation({
    mutationFn: async (): Promise<MFASetupResponse> => {
      const { data } = await api.post("/auth/2fa/setup");
      return data?.data ?? data;
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.message || "Failed to initialize 2FA setup.",
      );
    },
  });
}

export function useEnableMFA() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (code: string): Promise<string[]> => {
      const { data } = await api.post("/auth/2fa/enable", { code });
      return data?.data?.backup_codes ?? data?.backup_codes ?? [];
    },
    onSuccess: () => {
      toast.success("Two-factor authentication enabled!");
      queryClient.invalidateQueries({ queryKey: ["mfa-status"] });
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.message ||
          "Invalid 6-digit code. Please check your authenticator app.",
      );
    },
  });
}

export function useDisableMFA() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: string | StepUpPayload) => {
      const payload = typeof input === "string" ? { code: input } : input;
      const { data } = await api.post("/auth/2fa/disable", payload);
      return data;
    },
    onSuccess: () => {
      toast.success("Two-factor authentication has been disabled.");
      queryClient.invalidateQueries({ queryKey: ["mfa-status"] });
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.message ||
          err?.message ||
          "Verification failed. Please check your code or passkey.",
      );
    },
  });
}

export function useRegenerateBackupCodes() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: string | StepUpPayload): Promise<string[]> => {
      const payload = typeof input === "string" ? { code: input } : input;
      const { data } = await api.post(
        "/auth/2fa/backup-codes/regenerate",
        payload,
      );
      return data?.data?.backup_codes ?? data?.backup_codes ?? [];
    },
    onSuccess: () => {
      toast.success("New recovery codes generated!");
      queryClient.invalidateQueries({ queryKey: ["mfa-status"] });
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.message ||
          err?.message ||
          "Verification failed. Please check your code or passkey.",
      );
    },
  });
}