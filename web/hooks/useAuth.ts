const authKeys = { me: ["auth", "me"] as const };
import api, { ApiResponse, type ApiError } from "@/lib/api";
import { useAuthStore } from "@/store/auth.store";
import { LoginInput, RegisterInput, User } from "@/types/auth.types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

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

export function useLogin() {
  const qc = useQueryClient();
  return useMutation<unknown, ApiError, LoginInput>({
    mutationFn: (body) => api.post("/auth/login", body),
    onSuccess: () => qc.invalidateQueries({ queryKey: authKeys.me }),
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
