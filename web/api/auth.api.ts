import api, { ApiResponse } from "@/lib/api";
import { User } from "@/types/auth.types";

function getDeviceHeaders() {
  if (typeof window === "undefined") return {};

  const KEY = "shopkit_device_id";
  let deviceId = localStorage.getItem(KEY);

  if (!deviceId) {
    deviceId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `web-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
    localStorage.setItem(KEY, deviceId);
  }

  return { "X-Device-ID": deviceId };
}

export const authApi = {
  register: async (payload: {
    name: string;
    email: string;
    password: string;
  }) => {
    const { data } = await api.post<ApiResponse<User>>(
      "/auth/register",
      payload,
      { headers: getDeviceHeaders() },
    );
    return data;
  },

  login: async (payload: { email: string; password: string }) => {
    const { data } = await api.post<ApiResponse<User>>("/auth/login", payload, {
      headers: getDeviceHeaders(),
    });
    return data;
  },

  getProfile: async () => {
    const { data } = await api.get<ApiResponse<User>>("/auth/me");
    return data;
  },
};
