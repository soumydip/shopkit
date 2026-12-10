"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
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
import {
  useSendResetPasswordOtp,
  useVerifyResetPasswordOtp,
  useResetPassword,
} from "@/hooks/useAuth";
import {
  useCheckStepUpMethods,
  useStepUpPasskey,
  type StepUpMethods,
} from "@/hooks/usePasskeys";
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

const OTP_RESEND_SECONDS = 60;

export default function ForgotPasswordPage() {
  const router = useRouter();

  const sendOtp = useSendResetPasswordOtp();
  const verifyOtp = useVerifyResetPasswordOtp();
  const resetPassword = useResetPassword();
  const checkMethods = useCheckStepUpMethods();
  const stepUpPasskey = useStepUpPasskey();

  // 1 = Enter Email, 2 = Verify OTP, 3 = New Password (+ 2FA/Passkey if enabled)
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [mfaCode, setMfaCode] = useState("");
  const [methods, setMethods] = useState<StepUpMethods>({
    requires_step_up: false,
    has_totp: false,
    has_passkey: false,
  });

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const isBusy =
    sendOtp.isPending ||
    verifyOtp.isPending ||
    checkMethods.isPending ||
    stepUpPasskey.isPending ||
    resetPassword.isPending;

  // Step 1: Send Reset OTP
  const handleSendOtp = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (resendCooldown > 0) return;

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      toast.error("Please enter a valid email address");
      return;
    }

    sendOtp.mutate(
      { email: cleanEmail },
      {
        onSuccess: () => {
          setEmail(cleanEmail);
          setStep(2);
          setResendCooldown(OTP_RESEND_SECONDS);
        },
      },
    );
  };

  // Step 2: Verify OTP & Check if account has 2FA or Passkey enabled
  const handleVerifyOtp = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOtp = otp.trim();
    if (cleanOtp.length < 4) {
      toast.error("Please enter the verification OTP");
      return;
    }

    verifyOtp.mutate(
      { email, otp: cleanOtp },
      {
        onSuccess: () => {
          checkMethods.mutate(
            { email },
            {
              onSuccess: (stepUpInfo) => {
                setMethods(stepUpInfo);
                setStep(3);
              },
              onError: () => {
                setStep(3);
              },
            },
          );
        },
      },
    );
  };

  // Step 3: Submit New Password
  const submitNewPassword = (stepUpData: {
    mfa_code?: string;
    passkey_challenge_id?: string;
    passkey_assertion?: unknown;
  }) => {
    if (newPassword.length < 8) {
      toast.error("Password must be at least 8 characters long");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }

    resetPassword.mutate(
      {
        email,
        password: newPassword,
        ...stepUpData,
      },
      {
        onSuccess: () => {
          router.replace("/login");
        },
      },
    );
  };

  const handlePasskeyStepUp = () => {
    if (newPassword.length < 8 || newPassword !== confirmPassword) {
      toast.error("Please enter matching new passwords (min 8 characters) first");
      return;
    }

    stepUpPasskey.mutate(
      { email, isProtected: false },
      {
        onSuccess: (passkeyData) => {
          submitNewPassword(passkeyData);
        },
        onError: (err) => {
          toast.error(err.message);
        },
      },
    );
  };

  const handlePasswordFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (methods.requires_step_up && methods.has_totp && !mfaCode.trim()) {
      toast.error("Please enter your authenticator or backup code");
      return;
    }

    submitNewPassword(
      methods.has_totp && mfaCode.trim() ? { mfa_code: mfaCode.trim() } : {},
    );
  };

  return (
    <div className="mx-auto flex min-h-[80vh] max-w-md items-center px-4 py-10">
      <Card className="w-full">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            Reset Password
          </CardTitle>
          <CardDescription>
            {step === 1 &&
              "Enter your registered email address to receive a password reset OTP."}
            {step === 2 &&
              `Enter the 6-digit verification code sent to ${email}.`}
            {step === 3 &&
              "Create a strong new password for your Shopkit account."}
          </CardDescription>
        </CardHeader>

        <CardContent>
          {/* STEP 1: EMAIL INPUT */}
          {step === 1 && (
            <form onSubmit={handleSendOtp} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="forgot-email">Email Address</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="forgot-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    disabled={isBusy}
                    className="pl-9"
                    required
                    autoFocus
                  />
                </div>
              </div>

              <Button type="submit" className="w-full" disabled={isBusy}>
                {sendOtp.isPending && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}
                Send Reset OTP
              </Button>
            </form>
          )}

          {/* STEP 2: VERIFY OTP */}
          {step === 2 && (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="forgot-otp">Verification OTP</Label>
                  <button
                    type="button"
                    onClick={() => {
                      setStep(1);
                      setOtp("");
                      setResendCooldown(0);
                    }}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
                  >
                    <ArrowLeft className="h-3 w-3" />
                    Change email
                  </button>
                </div>

                <div className="relative">
                  <KeyRound className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="forgot-otp"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                    placeholder="Enter 6-digit OTP"
                    disabled={isBusy}
                    className="pl-9 tracking-widest"
                    required
                    autoFocus
                  />
                </div>

                <div className="flex items-center justify-end">
                  {resendCooldown > 0 ? (
                    <span className="text-xs text-muted-foreground">
                      Resend OTP in {resendCooldown}s
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSendOtp()}
                      disabled={isBusy}
                      className="text-xs font-medium text-primary hover:underline disabled:opacity-50"
                    >
                      {sendOtp.isPending ? "Sending..." : "Resend OTP"}
                    </button>
                  )}
                </div>
              </div>

              <Button
                type="submit"
                className="w-full"
                disabled={isBusy || otp.length < 4}
              >
                {(verifyOtp.isPending || checkMethods.isPending) && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}
                Verify OTP
              </Button>
            </form>
          )}

          {/* STEP 3: NEW PASSWORD + OPTIONAL STEP-UP 2FA/PASSKEY */}
          {step === 3 && (
            <form onSubmit={handlePasswordFormSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="reset-new-password">New Password</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="reset-new-password"
                    type={showPassword ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    disabled={isBusy}
                    className="pl-9 pr-10"
                    required
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-2.5 text-muted-foreground hover:text-foreground"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="reset-confirm-password">
                  Confirm New Password
                </Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="reset-confirm-password"
                    type={showPassword ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    disabled={isBusy}
                    className="pl-9"
                    required
                  />
                </div>
              </div>

              {methods.requires_step_up && (
                <div className="space-y-3 rounded-lg border bg-muted/30 p-3.5">
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold">
                      Two-Factor Security Verification
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Your account has extra security enabled. Verify using{" "}
                      {methods.has_passkey && methods.has_totp
                        ? "your Passkey or Authenticator code"
                        : methods.has_passkey
                          ? "your Passkey"
                          : "your Authenticator code"}
                      .
                    </p>
                  </div>

                  {methods.has_passkey && (
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full gap-2"
                      disabled={isBusy}
                      onClick={handlePasskeyStepUp}
                    >
                      {stepUpPasskey.isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Fingerprint className="h-4 w-4" />
                      )}
                      Verify with Passkey &amp; Reset
                    </Button>
                  )}

                  {methods.has_passkey && methods.has_totp && (
                    <div className="relative my-1">
                      <div className="absolute inset-0 flex items-center">
                        <span className="w-full border-t" />
                      </div>
                      <div className="relative flex justify-center text-[10px] uppercase">
                        <span className="bg-background px-2 text-muted-foreground">
                          Or use code
                        </span>
                      </div>
                    </div>
                  )}

                  {methods.has_totp && (
                    <div className="space-y-1.5">
                      <Label htmlFor="reset-mfa-code" className="text-xs">
                        Authenticator or Backup Code
                      </Label>
                      <Input
                        id="reset-mfa-code"
                        type="text"
                        maxLength={9}
                        value={mfaCode}
                        onChange={(e) =>
                          setMfaCode(e.target.value.toUpperCase())
                        }
                        placeholder="000000 or A1B2-C3D4"
                        disabled={isBusy}
                        className="text-center font-mono tracking-widest"
                      />
                    </div>
                  )}
                </div>
              )}

              {(!methods.requires_step_up || methods.has_totp) && (
                <Button
                  type="submit"
                  className="w-full gap-2"
                  disabled={
                    isBusy ||
                    !newPassword ||
                    !confirmPassword ||
                    (methods.has_totp && mfaCode.trim().length < 6)
                  }
                >
                  {resetPassword.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  Reset Password
                </Button>
              )}
            </form>
          )}

          <div className="mt-5 text-center">
            <Link
              href="/login"
              className="inline-flex items-center text-xs text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="mr-1 h-3.5 w-3.5" />
              Back to Sign In
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}