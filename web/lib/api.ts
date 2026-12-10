import axios, { AxiosError } from "axios";
import { toast } from "sonner";

export interface ApiError {
  status: number | null;
  message: string;
  retryAfter?: number;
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
let lastRateLimitToastAt = 0;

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
    const status = error.response?.status ?? null;
    const retryAfterHeader = error.response?.headers?.["retry-after"];
    const parsedRetry = retryAfterHeader ? parseInt(retryAfterHeader, 10) : NaN;
    const retryAfter =
      !Number.isNaN(parsedRetry) && parsedRetry > 0 ? parsedRetry : undefined;

    let message =
      error.response?.data?.message ||
      (error.request
        ? "No response received from the server"
        : error.message);

    if (status === 429) {
      message =
        error.response?.data?.message ||
        (retryAfter
          ? `Too many requests. Please try again in ${retryAfter} seconds.`
          : "Too many requests. Please slow down and try again shortly.");
    }

    const apiError: ApiError = {
      status,
      message,
      retryAfter,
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

    // 429 Too Many Requests
    if (apiError.status === 429 && typeof window !== "undefined") {
      const now = Date.now();
      if (now - lastRateLimitToastAt > 3000) {
        lastRateLimitToastAt = now;
        toast.error(apiError.message, {
          id: "rate-limit-error",
          duration: retryAfter ? Math.min(retryAfter * 1000, 8000) : 5000,
        });
      }
    }

    return Promise.reject(apiError);
  },
);

export default api;