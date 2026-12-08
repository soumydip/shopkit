"use client";

import React from "react";
import { useMutation } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import api from "@/lib/api";

interface LoginWithGoogleProps {
  label?: string;
  className?: string;
}

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  cancelled: "Google login cenceled.",
  invalid_state: "Session expired, Please try again.",
  blocked: "Your account blocked by admin.",
  disabled: "Your account disabled.",
  email_not_verified: "Your Google email not verified.",
  link_failed: "This email was not verified before registering.",
  failed: "Google login failed, please try again.",
};

export default function LoginWithGoogle({
  label = "Continue with Google",
  className = "",
}: LoginWithGoogleProps) {
  const searchParams = useSearchParams();
  const callbackErrorCode = searchParams.get("error");
  const callbackErrorMsg = callbackErrorCode
    ? OAUTH_ERROR_MESSAGES[callbackErrorCode] || "Google authentication failed."
    : null;

  const googleLoginMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post("/auth/OAuth/google");
      const authUrl: string | undefined = res.data?.data?.url || res.data?.url;

      if (!authUrl) {
        throw new Error("Google login URL not found in the response.");
      }
      return authUrl;
    },
    onSuccess: (authUrl) => {
      window.location.assign(authUrl);
    },
  });

  const errorMessage =
    (googleLoginMutation.error as Error)?.message || callbackErrorMsg;

  return (
    <div className="w-full space-y-2">
      <button
        type="button"
        onClick={() => googleLoginMutation.mutate()}
        disabled={googleLoginMutation.isPending}
        className={`flex w-full items-center justify-center gap-3 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 shadow-sm transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
      >
        {googleLoginMutation.isPending ? (
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-gray-300 border-t-gray-700" />
        ) : (
          <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              fill="#4285F4"
            />
            <path
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              fill="#34A853"
            />
            <path
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              fill="#FBBC05"
            />
            <path
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              fill="#EA4335"
            />
          </svg>
        )}
        <span>
          {googleLoginMutation.isPending ? "Redirecting to Google..." : label}
        </span>
      </button>

      {errorMessage && (
        <p className="rounded-md bg-red-50 px-3 py-2 text-center text-xs font-medium text-red-600">
          {errorMessage}
        </p>
      )}
    </div>
  );
}
