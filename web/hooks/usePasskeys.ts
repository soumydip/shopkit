/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  startRegistration,
  startAuthentication,
  browserSupportsWebAuthn,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import api, { type ApiError, type ApiResponse } from "@/lib/api";
import { toast } from "sonner";

export interface PasskeyItem {
  id: string;
  device_name: string;
  created_at: string;
  last_used_at?: string | null;
}

export const passkeyKeys = {
  list: ["auth", "passkeys"] as const,
};

export function usePasskeys() {
  return useQuery<PasskeyItem[], ApiError>({
    queryKey: passkeyKeys.list,
    queryFn: async () => {
      const res =
        await api.get<ApiResponse<{ passkeys: PasskeyItem[] }>>(
          "/auth/passkeys",
        );
      return res.data.data?.passkeys ?? [];
    },
  });
}

export function useRegisterPasskey() {
  const qc = useQueryClient();
  return useMutation<PasskeyItem, ApiError, { deviceName?: string }>({
    mutationFn: async ({ deviceName }) => {
      if (!browserSupportsWebAuthn()) {
        throw {
          status: null,
          message: "Your browser or device does not support Passkeys.",
        } satisfies ApiError;
      }

      const beginRes = await api.post<
        ApiResponse<
          | { publicKey: PublicKeyCredentialCreationOptionsJSON }
          | PublicKeyCredentialCreationOptionsJSON
        >
      >("/auth/passkeys/register/begin", {});

      const rawOptions = beginRes.data.data;
      const optionsJSON =
        "publicKey" in rawOptions ? rawOptions.publicKey : rawOptions;

      let attestation;
      try {
        attestation = await startRegistration({ optionsJSON });
      } catch (err) {
        throw {
          status: null,
          message:
            err instanceof Error
              ? err.message
              : "Passkey registration was cancelled.",
        } satisfies ApiError;
      }

      const finishRes = await api.post<ApiResponse<PasskeyItem>>(
        "/auth/passkeys/register/finish",
        attestation,
        {
          headers: {
            "X-Passkey-Name": deviceName?.trim() || "My Passkey",
          },
        },
      );

      return finishRes.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: passkeyKeys.list });
    },
  });
}

export function useDeletePasskey() {
  const qc = useQueryClient();
  return useMutation<unknown, ApiError, { id: string } & StepUpPayload>({
    mutationFn: async ({ id, ...stepUp }) => {
      const res = await api.delete(`/auth/passkeys/${id}`, {
        data: stepUp,
      });
      return res.data;
    },
    onSuccess: (_, variables) => {
      qc.setQueryData<PasskeyItem[]>(passkeyKeys.list, (old) =>
        old ? old.filter((pk) => pk.id !== variables.id) : [],
      );
      qc.invalidateQueries({ queryKey: passkeyKeys.list });
      toast.success("Passkey removed successfully");
    },
    onError: (err) => {
      toast.error(err.message || "Failed to remove passkey");
    },
  });
}

export function usePasskeyLogin() {
  const qc = useQueryClient();
  return useMutation<unknown, ApiError, void>({
    mutationFn: async () => {
      if (!browserSupportsWebAuthn()) {
        throw {
          status: null,
          message: "Your browser or device does not support Passkeys.",
        } satisfies ApiError;
      }

      const beginRes = await api.post<
        ApiResponse<{
          challenge_id: string;
          options:
            | { publicKey: PublicKeyCredentialRequestOptionsJSON }
            | PublicKeyCredentialRequestOptionsJSON;
        }>
      >("/auth/passkeys/login/begin", {});

      const { challenge_id, options } = beginRes.data.data;
      const optionsJSON = "publicKey" in options ? options.publicKey : options;

      let assertion;
      try {
        assertion = await startAuthentication({ optionsJSON });
      } catch (err) {
        throw {
          status: null,
          message:
            err instanceof Error
              ? err.message
              : "Passkey sign-in was cancelled.",
        } satisfies ApiError;
      }

      const finishRes = await api.post<ApiResponse<{ user: unknown }>>(
        "/auth/passkeys/login/finish",
        assertion,
        {
          headers: {
            "X-Passkey-Challenge": challenge_id,
          },
        },
      );

      return finishRes.data.data;
    },
    onSuccess: (data: any) => {
      if (data?.user) {
        qc.setQueryData(["auth", "me"], data.user);
      }
      qc.invalidateQueries({ queryKey: ["auth", "me"] });
    },
  });
}

export interface StepUpMethods {
  requires_step_up: boolean;
  has_totp: boolean;
  has_passkey: boolean;
}

export interface StepUpPayload {
  mfa_code?: string;
  passkey_challenge_id?: string;
  passkey_assertion?: unknown;
}

export function useCheckStepUpMethods() {
  return useMutation<StepUpMethods, ApiError, { email: string }>({
    mutationFn: async ({ email }) => {
      const res = await api.post<ApiResponse<StepUpMethods>>(
        "/auth/step-up/methods",
        { email },
      );
      return res.data.data;
    },
  });
}

export function useStepUpPasskey() {
  return useMutation<
    { passkey_challenge_id: string; passkey_assertion: unknown },
    ApiError,
    { email?: string; isProtected?: boolean }
  >({
    mutationFn: async ({ email, isProtected }) => {
      if (!browserSupportsWebAuthn()) {
        throw {
          status: null,
          message: "Your browser or device does not support Passkeys.",
        } satisfies ApiError;
      }

      const url = isProtected
        ? "/auth/step-up/protected/passkey/begin"
        : "/auth/step-up/passkey/begin";

      const beginRes = await api.post<
        ApiResponse<{
          challenge_id: string;
          options:
            | { publicKey: PublicKeyCredentialRequestOptionsJSON }
            | PublicKeyCredentialRequestOptionsJSON;
        }>
      >(url, isProtected ? {} : { email });

      const { challenge_id, options } = beginRes.data.data;
      const optionsJSON = "publicKey" in options ? options.publicKey : options;

      let assertion;
      try {
        assertion = await startAuthentication({ optionsJSON });
      } catch (err) {
        throw {
          status: null,
          message:
            err instanceof Error
              ? err.message
              : "Passkey verification was cancelled.",
        } satisfies ApiError;
      }

      return {
        passkey_challenge_id: challenge_id,
        passkey_assertion: assertion,
      };
    },
  });
}
