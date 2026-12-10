/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import api, { type ApiError, type ApiResponse } from "@/lib/api";
import { usePasskeyLogin } from "@/hooks/usePasskeys";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useAuthStore } from "@/store/auth.store";
interface LoginResponseData {
  requires_2fa: boolean;
  mfa_token?: string;
  user?: unknown;
}

export default function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const qc = useQueryClient();
  const passkeyLogin = usePasskeyLogin();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // 2FA Step State: সরাসরি পাসওয়ার্ড লগইন থেকে এলে manualMfaToken, আর Google OAuth রিডাইরেক্ট থেকে এলে URL param
  const [manualMfaToken, setManualMfaToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const handledErrorRef = useRef<string | null>(null);

  const queryMfaToken = searchParams.get("mfa_token");
  const mfaToken = manualMfaToken ?? queryMfaToken;

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  // শুধুমাত্র external side-effect (toast) দেখানোর জন্য useEffect (কোনো setState নেই)
  useEffect(() => {
    const oauthError = searchParams.get("error");
    if (!oauthError || handledErrorRef.current === oauthError) return;

    handledErrorRef.current = oauthError;
    const errorMap: Record<string, string> = {
      cancelled: "Google sign-in was cancelled.",
      invalid_state: "Security check failed. Please try signing in again.",
      blocked: "Your account has been blocked.",
      disabled: "Your account is temporarily disabled.",
      email_not_verified: "Your Google email is not verified.",
      link_failed: "Could not link Google account.",
      failed: "Google sign-in failed. Please try again.",
    };
    toast.error(errorMap[oauthError] || "Authentication failed.");
  }, [searchParams]);

  const handleLoginSuccess = async (userData?: any) => {
    if (userData) {
      useAuthStore.getState().setUser(userData);
    }
    await qc.invalidateQueries({ queryKey: ["auth", "me"] });
    await qc.refetchQueries({ queryKey: ["auth", "me"] });
    toast.success("Signed in successfully");
    router.replace("/");
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      toast.error("Please enter both email and password");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await api.post<ApiResponse<LoginResponseData>>(
        "/auth/login",
        {
          email: cleanEmail,
          password,
        },
      );

      const data = res.data.data;

      // ইউজারের 2FA চালু থাকলে ২য় ধাপের স্ক্রিন দেখাবে
      if (data.requires_2fa && data.mfa_token) {
        setManualMfaToken(data.mfa_token);
        setMfaCode("");
        toast.info("Enter your 6-digit authenticator code or backup code");
        return;
      }

      handleLoginSuccess(data.user);
    } catch (err) {
      toast.error((err as ApiError)?.message || "Invalid email or password");
    } finally {
      setIsSubmitting(false);
    }
  };

  // ধাপ ২: 2FA কোড (Authenticator 6-digit বা Backup Code) ভেরিফাই
  const handleVerify2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaToken) return;

    const cleanCode = mfaCode.trim().toUpperCase();
    if (cleanCode.length < 6) {
      toast.error("Please enter a valid 6-digit code or backup code");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await api.post<ApiResponse<{ user: unknown }>>(
        "/auth/2fa/verify-login",
        {
          mfa_token: mfaToken,
          code: cleanCode,
        },
      );
      handleLoginSuccess(res.data.data?.user);
    } catch (err) {
      toast.error(
        (err as ApiError)?.message || "Invalid authenticator or backup code",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // সরাসরি Passkey (Passwordless) লগইন
  const handlePasskeySignIn = () => {
    passkeyLogin.mutate(undefined, {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      onSuccess: (data: any) => {
        handleLoginSuccess(data?.user);
      },
      onError: (err) => {
        toast.error(err.message || "Passkey sign-in failed");
      },
    });
  };

  // Google OAuth লগইন
  const handleGoogleSignIn = async () => {
    setIsGoogleLoading(true);
    try {
      const res =
        await api.post<ApiResponse<{ url: string }>>("/auth/OAuth/google");
      if (res.data.data?.url) {
        window.location.href = res.data.data.url;
      }
    } catch (err) {
      toast.error((err as ApiError)?.message || "Failed to start Google login");
      setIsGoogleLoading(false);
    }
  };

  const isBusy = isSubmitting || passkeyLogin.isPending || isGoogleLoading;

  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader className="space-y-1">
        <CardTitle className="flex items-center gap-2 text-2xl font-bold">
          {mfaToken && <ShieldCheck className="h-6 w-6 text-primary" />}
          {mfaToken ? "Two-Factor Verification" : "Sign In"}
        </CardTitle>
        <CardDescription>
          {mfaToken
            ? "Enter the 6-digit code from your authenticator app or an 8-character backup code."
            : "Enter your email and password to access your Shopkit account."}
        </CardDescription>
      </CardHeader>

      <CardContent>
        {mfaToken ? (
          /* --- ২য় ধাপ: 2FA CODE VERIFICATION --- */
          <form onSubmit={handleVerify2FA} className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="mfa-code">Authenticator or Backup Code</Label>
                <button
                  type="button"
                  onClick={() => {
                    setManualMfaToken(null);
                    setMfaCode("");
                    if (queryMfaToken) {
                      router.replace("/login");
                    }
                  }}
                  disabled={isBusy}
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  <ArrowLeft className="h-3 w-3" />
                  Back to login
                </button>
              </div>

              <div className="relative">
                <KeyRound className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  id="mfa-code"
                  type="text"
                  maxLength={9}
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value.toUpperCase())}
                  placeholder="000000 or A1B2-C3D4"
                  disabled={isBusy}
                  className="pl-9 text-center font-mono text-base tracking-widest"
                  autoFocus
                  required
                />
              </div>
            </div>

            <Button
              type="submit"
              className="w-full"
              disabled={isBusy || mfaCode.trim().length < 6}
            >
              {isSubmitting && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Verify &amp; Sign In
            </Button>
          </form>
        ) : (
          /* --- ১ম ধাপ: EMAIL/PASSWORD + PASSKEY + GOOGLE --- */
          <div className="space-y-4">
            <form onSubmit={handlePasswordLogin} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="login-email">Email</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    disabled={isBusy}
                    className="pl-9"
                    required
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="login-password">Password</Label>
                  <Link
                    href="/forgot-password"
                    className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>

                <div className="relative">
                  <Lock className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    disabled={isBusy}
                    className="pl-9 pr-10"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-2.5 text-muted-foreground hover:text-foreground"
                    aria-label={
                      showPassword ? "Hide password" : "Show password"
                    }
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <Button type="submit" className="w-full" disabled={isBusy}>
                {isSubmitting && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}
                Sign In
              </Button>
            </form>

            <div className="relative my-2">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-background px-2 text-muted-foreground">
                  Or continue with
                </span>
              </div>
            </div>

            <div className="grid gap-2.5">
              {/* Passkey Passwordless Sign-In */}
              <Button
                type="button"
                variant="outline"
                className="w-full gap-2"
                disabled={isBusy}
                onClick={handlePasskeySignIn}
              >
                {passkeyLogin.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Fingerprint className="h-4 w-4" />
                )}
                Sign in with Passkey
              </Button>

              {/* Google OAuth Sign-In */}
              <Button
                type="button"
                variant="outline"
                className="w-full gap-2"
                disabled={isBusy}
                onClick={handleGoogleSignIn}
              >
                {isGoogleLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <svg className="h-4 w-4" viewBox="0 0 24 24">
                    <path
                      fill="currentColor"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="currentColor"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="currentColor"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="currentColor"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                )}
                Continue with Google
              </Button>
            </div>

            <p className="pt-2 text-center text-sm text-muted-foreground">
              Don&apos;t have an account?{" "}
              <Link
                href="/register"
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                Create an account
              </Link>
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
