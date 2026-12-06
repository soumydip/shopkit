import axios, { AxiosError } from "axios";

export interface ApiError {
  status: number | null;
  message: string;
  data?: unknown;
}

export interface ApiResponse<T> {
  ok: boolean;
  message: string;
  data: T;
}
type ForbiddenHandler = () => void;
let onForbidden: ForbiddenHandler | null = null;
let lastForbiddenAt = 0;
export function setForbiddenHandler(fn: ForbiddenHandler | null) {
  onForbidden = fn;
}

const baseURL = process.env.NEXT_PUBLIC_API_BASE_URL;

if (!baseURL && process.env.NODE_ENV === "production") {
  throw new Error("NEXT_PUBLIC_API_BASE_URL is not set");
}

function getDeviceId(): string {
  if (typeof window === "undefined") return "";

  const KEY = "shopkit_device_id";
  let deviceId = localStorage.getItem(KEY);

  if (!deviceId) {
    deviceId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `web-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
    localStorage.setItem(KEY, deviceId);
  }

  return deviceId;
}

const api = axios.create({
  baseURL: baseURL || "http://localhost:8080/api/v1",
  headers: { "Content-Type": "application/json" },
  timeout: 30000,
  withCredentials: true,
});

api.interceptors.request.use(
  (config) => {
    const deviceId = getDeviceId();
    if (deviceId) {
      config.headers["X-Device-ID"] = deviceId;
    }
    return config;
  },
  (error) => Promise.reject(error),
);

// Response Interceptor
api.interceptors.response.use(
  (response) => response,
  (error: AxiosError<{ message?: string }>) => {
    const apiError: ApiError = {
      status: error.response?.status ?? null,
      message:
        error.response?.data?.message ||
        (error.request
          ? "No response received from the server"
          : error.message),
      data: error.response?.data,
    };

    if (apiError.status === 401 && typeof window !== "undefined") {
      const path = window.location.pathname;
      const isPublicAuthPage =
        path.startsWith("/login") || path.startsWith("/register");
      const isAuthCheck = error.config?.url?.includes("/auth/me");

      if (!isPublicAuthPage && !isAuthCheck) {
        window.location.href = "/login";
      }
    }

    if (apiError.status === 403 && typeof window !== "undefined") {
      const isMeCall = error.config?.url?.includes("/auth/me");
      const now = Date.now();
      if (!isMeCall && now - lastForbiddenAt > 3000) {
        lastForbiddenAt = now;
        onForbidden?.();
      }
    }

    return Promise.reject(apiError);
  },
);

export default api;
