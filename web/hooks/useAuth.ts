import api, { ApiResponse, type ApiError } from "@/lib/api";
import { useAuthStore } from "@/store/auth.store";
import { LoginInput, RegisterInput, User } from "@/types/auth.types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

const authKeys = { me: ["auth", "me"] as const };

export function useMe() {
  return useQuery<User | null, ApiError>({
    queryKey: authKeys.me,
    queryFn: async () => {
      try {
        const res = await api.get<ApiResponse<User>>("/auth/me");
        useAuthStore.getState().setUser(res.data.data);
        return res.data.data;
      } catch (e) {
        if ((e as ApiError).status === 401) {
          useAuthStore.getState().logout();
          return null;
        }
        throw e;
      }
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

export interface LoginResponseData {
  requires_2fa?: boolean;
  mfa_token?: string;
  user?: unknown;
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation<LoginResponseData, ApiError, LoginInput>({
    mutationFn: async (body) => {
      const res = await api.post("/auth/login", body);
      return res?.data?.data ?? res?.data ?? res;
    },
    onSuccess: (data) => {
      if (!data?.requires_2fa) {
        qc.invalidateQueries({ queryKey: authKeys.me });
      }
    },
  });
}

export function useVerifyMFALogin() {
  const qc = useQueryClient();
  return useMutation<unknown, ApiError, { mfa_token: string; code: string }>({
    mutationFn: async (body) => {
      const res = await api.post("/auth/2fa/verify-login", body);
      return res?.data?.data ?? res?.data ?? res;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: authKeys.me });
    },
  });
}
export function useRegister() {
  const qc = useQueryClient();
  return useMutation<unknown, ApiError, RegisterInput>({
    mutationFn: (body) => api.post("/auth/register", body),
    onSuccess: () => qc.invalidateQueries({ queryKey: authKeys.me }),
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation<unknown, ApiError>({
    mutationFn: () => api.post("/auth/logout"),
    onSettled: () => {
      useAuthStore.getState().logout();
      qc.clear();
      qc.setQueryData(authKeys.me, null);
    },
  });
}

export function useSendOtp() {
  return useMutation<unknown, ApiError, { email: string }>({
    mutationFn: (body) => api.post("/otp/send-register", body),
    onError: (err) => {
      toast.error(err.message || "Failed to send OTP");
    },
    onSuccess: () => {
      toast.success("OTP sent to your email");
    },
  });
}

export function useVerifyOtp() {
  return useMutation<unknown, ApiError, { email: string; otp: string }>({
    mutationFn: (body) => api.post("/otp/verify-register", body),
    onError: (err) => {
      toast.error(err.message || "Failed to verify OTP");
    },
    onSuccess: () => {
      toast.success("OTP verified successfully");
    },
  });
}

export function useSendEmailChangeOtp() {
  return useMutation<unknown, ApiError, { email: string }>({
    mutationFn: (body) => api.post("/otp/send-email-change", body),
    onError: (err) => {
      toast.error(err.message || "Failed to send verification OTP");
    },
    onSuccess: () => {
      toast.success("OTP sent to your new email address");
    },
  });
}

export function useVerifyEmailChangeOtp() {
  return useMutation<unknown, ApiError, { email: string; otp: string }>({
    mutationFn: (body) => api.post("/otp/verify-email-change", body),
    onError: (err) => {
      toast.error(err.message || "Invalid or expired OTP");
    },
    onSuccess: () => {
      toast.success("New email verified! Updating your account...");
    },
  });
}

export function useChangeEmail() {
  const qc = useQueryClient();
  return useMutation<
    unknown,
    ApiError,
    { email: string; new_email: string } & StepUpFields
  >({
    mutationFn: (body) => api.put("/auth/change-email", body),
    onSuccess: (_, variables) => {
      const currentUser = useAuthStore.getState().user;
      if (currentUser) {
        useAuthStore.getState().setUser({
          ...currentUser,
          email: variables.new_email,
          is_email_verified: true,
          updated_at: new Date().toISOString(),
        });
      }
      qc.invalidateQueries({ queryKey: authKeys.me });
      toast.success("Email address updated successfully");
    },
    onError: (err) => {
      toast.error(err.message || "Failed to update email address");
    },
  });
}

export function useUpdateAvatar() {
  const qc = useQueryClient();
  return useMutation<string, ApiError, File>({
    mutationFn: async (file) => {
      const formData = new FormData();
      formData.append("avatar", file);

      const res = await api.patch<ApiResponse<{ avatarUrl: string }>>(
        "/auth/update-avatar",
        formData,
        {
          headers: { "Content-Type": "multipart/form-data" },
        },
      );
      return res.data.data.avatarUrl;
    },
    onSuccess: (newAvatarUrl) => {
      const currentUser = useAuthStore.getState().user;
      if (currentUser && newAvatarUrl) {
        useAuthStore.getState().setUser({
          ...currentUser,
          profile_picture: newAvatarUrl,
        });
      }
      qc.invalidateQueries({ queryKey: authKeys.me });
      toast.success("Profile picture updated!");
    },
    onError: (err) => {
      toast.error(err.message || "Failed to upload profile picture");
    },
  });
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation<
    Partial<User> | undefined,
    ApiError,
    { name: string; phone: string | null }
  >({
    mutationFn: async (body) => {
      const res = await api.patch<ApiResponse<Partial<User>>>(
        "/auth/update-profile",
        body,
      );
      return res.data?.data;
    },
    onSuccess: (updatedUser, variables) => {
      const currentUser = useAuthStore.getState().user;
      if (currentUser) {
        useAuthStore.getState().setUser({
          ...currentUser,
          name: updatedUser?.name ?? variables.name,
          phone: updatedUser?.phone ?? variables.phone,
          updated_at: updatedUser?.updated_at ?? new Date().toISOString(),
        });
      }
      qc.invalidateQueries({ queryKey: authKeys.me });
      toast.success("Profile updated successfully");
    },
    onError: (err) => {
      toast.error(err.message || "Failed to update profile details");
    },
  });
}

export function useChangePassword() {
  return useMutation<
    unknown,
    ApiError,
    { current_password: string; new_password: string }
  >({
    mutationFn: (body) => api.put("/auth/change-password", body),
    onSuccess: () => {
      toast.success("Password updated successfully");
    },
    onError: (err) => {
      toast.error(err.message || "Failed to update password");
    },
  });
}

export interface StepUpFields {
  mfa_code?: string;
  passkey_challenge_id?: string;
  passkey_assertion?: unknown;
}

export function useSendResetPasswordOtp() {
  return useMutation<unknown, ApiError, { email: string }>({
    mutationFn: async ({ email }) => {
      const res = await api.post<ApiResponse<unknown>>(
        "/otp/send-reset-password",
        { email },
      );
      return res.data;
    },
    onSuccess: () => {
      toast.success("Reset OTP sent to your email");
    },
    onError: (err) => {
      toast.error(err.message || "Failed to send OTP");
    },
  });
}

export function useVerifyResetPasswordOtp() {
  return useMutation<unknown, ApiError, { email: string; otp: string }>({
    mutationFn: async ({ email, otp }) => {
      const res = await api.post<ApiResponse<unknown>>(
        "/otp/verify-reset-password",
        { email, otp },
      );
      return res.data;
    },
    onSuccess: () => {
      toast.success("Email verified");
    },
    onError: (err) => {
      toast.error(err.message || "Invalid or expired OTP");
    },
  });
}

export function useResetPassword() {
  return useMutation<
    unknown,
    ApiError,
    { email: string; password: string } & StepUpFields
  >({
    mutationFn: async (payload) => {
      const res = await api.post<ApiResponse<unknown>>(
        "/auth/reset-password",
        payload,
      );
      return res.data;
    },
    onSuccess: () => {
      toast.success("Password reset successfully! Please sign in.");
    },
    onError: (err) => {
      toast.error(err.message || "Failed to reset password");
    },
  });
}
