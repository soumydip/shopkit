"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  Camera,
  Loader2,
  Mail,
  Phone,
  ShieldCheck,
  User as UserIcon,
  Calendar,
  Save,
  Pencil,
  KeyRound,
  CheckCircle2,
  ArrowLeft,
  Lock,
  Eye,
  EyeOff,
  Fingerprint,
} from "lucide-react";
import { toast } from "sonner";
import api, { type ApiResponse } from "@/lib/api";
import { useMounted } from "@/hooks/useMounted";
import {
  useMe,
  useUpdateAvatar,
  useUpdateProfile,
  useSendEmailChangeOtp,
  useVerifyEmailChangeOtp,
  useChangeEmail,
  useChangePassword,
} from "@/hooks/useAuth";
import { usePasskeys, useStepUpPasskey } from "@/hooks/usePasskeys";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuthStore } from "@/store/auth.store";
import { compressImageWithStats } from "@/hooks/useSeller";

const OTP_RESEND_SECONDS = 60;

export default function ProfilePage() {
  const mounted = useMounted();
  const router = useRouter();
  const storeUser = useAuthStore((state) => state.user);
  const { data: fetchedUser, isLoading } = useMe();
  const updateAvatar = useUpdateAvatar();
  const updateProfile = useUpdateProfile();
  const changePassword = useChangePassword();

  // Email change mutations
  const sendEmailOtp = useSendEmailChangeOtp();
  const verifyEmailOtp = useVerifyEmailChangeOtp();
  const changeEmail = useChangeEmail();

  // Step-Up Security (2FA & Passkeys)
  const { data: passkeys } = usePasskeys();
  const stepUpPasskey = useStepUpPasskey();
  const { data: mfaStatus } = useQuery({
    queryKey: ["2fa-status"],
    queryFn: async () => {
      const res =
        await api.get<
          ApiResponse<{ is_enabled: boolean; remaining_backup_codes: number }>
        >("/auth/2fa/status");
      return res.data.data;
    },
    enabled: mounted,
  });

  const hasPasskey = (passkeys?.length ?? 0) > 0;
  const hasTOTP = Boolean(mfaStatus?.is_enabled);
  const needsStepUp = hasPasskey || hasTOTP;

  const user = fetchedUser ?? storeUser;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState<string | null>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // Email change modal state
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [emailOtpVerified, setEmailOtpVerified] = useState(false);
  const [stepUpMfaCode, setStepUpMfaCode] = useState("");

  // Password change modal state
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);

  const profileName = name ?? user?.name ?? "";
  const profilePhone = phone ?? user?.phone ?? "";

  useEffect(() => {
    if (mounted && !isLoading && !user) {
      router.replace("/login");
    }
  }, [mounted, isLoading, user, router]);

  // Countdown interval for Resend OTP button
  useEffect(() => {
    if (resendCooldown <= 0) return;

    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);

    return () => clearInterval(timer);
  }, [resendCooldown]);

  if (!mounted || (isLoading && !user) || !user) {
    return (
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-10">
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  const userInitial = user.name?.charAt(0)?.toUpperCase() || "U";
  const displayAvatar = previewUrl || user.profile_picture || undefined;

  const isEmailActionPending =
    sendEmailOtp.isPending ||
    verifyEmailOtp.isPending ||
    changeEmail.isPending ||
    stepUpPasskey.isPending;

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      toast.error("Image size must be under 2MB");
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("Only JPG, PNG, and WebP formats are allowed");
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl(objectUrl);
    const compressedImage = await compressImageWithStats(file, 400, 0.8);

    updateAvatar.mutate(compressedImage.file, {
      onError: () => setPreviewUrl(null),
      onSettled: () => {
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      },
    });
  };

  const handleProfileUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileName.trim()) {
      toast.error("Name cannot be empty");
      return;
    }

    updateProfile.mutate({
      name: profileName.trim(),
      phone: profilePhone.trim() || null,
    });
  };

  const resetEmailModalState = () => {
    setNewEmail("");
    setOtpSent(false);
    setOtp("");
    setResendCooldown(0);
    setEmailOtpVerified(false);
    setStepUpMfaCode("");
  };

  const handleEmailModalOpenChange = (open: boolean) => {
    if (isEmailActionPending) return;
    setIsEmailModalOpen(open);
    if (!open) {
      resetEmailModalState();
    }
  };

  const handleSendEmailOtp = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (resendCooldown > 0) return;

    const trimmedEmail = newEmail.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      toast.error("Please enter a valid email address");
      return;
    }
    if (trimmedEmail === user.email.toLowerCase()) {
      toast.error("New email cannot be the same as your current email");
      return;
    }

    sendEmailOtp.mutate(
      { email: trimmedEmail },
      {
        onSuccess: () => {
          setNewEmail(trimmedEmail);
          setOtpSent(true);
          setResendCooldown(OTP_RESEND_SECONDS);
        },
      },
    );
  };

  const submitFinalEmailChange = (stepUpData: {
    mfa_code?: string;
    passkey_challenge_id?: string;
    passkey_assertion?: unknown;
  }) => {
    changeEmail.mutate(
      {
        email: user.email,
        new_email: newEmail,
        ...stepUpData,
      } as Parameters<typeof changeEmail.mutate>[0],
      {
        onSuccess: () => {
          setIsEmailModalOpen(false);
          resetEmailModalState();
        },
      },
    );
  };

  const handleVerifyAndSaveEmail = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedOtp = otp.trim();
    if (!trimmedOtp || trimmedOtp.length < 4) {
      toast.error("Please enter the verification OTP");
      return;
    }

    verifyEmailOtp.mutate(
      { email: newEmail, otp: trimmedOtp },
      {
        onSuccess: () => {
          if (!needsStepUp) {
            submitFinalEmailChange({});
            return;
          }
          setEmailOtpVerified(true);
        },
      },
    );
  };

  const handleEmailStepUpWithPasskey = () => {
    stepUpPasskey.mutate(
      { isProtected: true },
      {
        onSuccess: (passkeyData) => {
          submitFinalEmailChange(passkeyData);
        },
        onError: (err) => {
          toast.error(err.message);
        },
      },
    );
  };

  const handleEmailStepUpWithCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (stepUpMfaCode.trim().length < 6) return;
    submitFinalEmailChange({ mfa_code: stepUpMfaCode.trim() });
  };

  const resetPasswordModalState = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmNewPassword("");
    setShowCurrentPassword(false);
    setShowNewPassword(false);
  };

  const handlePasswordModalOpenChange = (open: boolean) => {
    if (changePassword.isPending) return;
    setIsPasswordModalOpen(open);
    if (!open) {
      resetPasswordModalState();
    }
  };

  const handlePasswordUpdate = (e: React.FormEvent) => {
    e.preventDefault();

    if (!currentPassword) {
      toast.error("Please enter your current password");
      return;
    }
    if (newPassword.length < 8) {
      toast.error("New password must be at least 8 characters long");
      return;
    }
    if (newPassword === currentPassword) {
      toast.error("New password must be different from your current password");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      toast.error("New passwords do not match");
      return;
    }

    changePassword.mutate(
      {
        current_password: currentPassword,
        new_password: newPassword,
      },
      {
        onSuccess: () => {
          setIsPasswordModalOpen(false);
          resetPasswordModalState();
        },
      },
    );
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">My Profile</h1>
        <p className="text-sm text-muted-foreground">
          Manage your profile picture, personal details, and account security.
        </p>
      </div>

      {/* Profile Header & Avatar Upload Card */}
      <Card>
        <CardContent className="flex flex-col items-center gap-6 pt-6 sm:flex-row">
          <div className="relative">
            <Avatar className="h-24 w-24 border-2 border-border">
              <AvatarImage
                src={displayAvatar}
                alt={user.name}
                className="object-cover"
              />
              <AvatarFallback className="text-2xl font-bold">
                {userInitial}
              </AvatarFallback>
            </Avatar>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={updateAvatar.isPending}
              title="Change Profile Picture"
              className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full border bg-primary text-primary-foreground shadow-sm transition hover:bg-primary/90 disabled:opacity-50"
            >
              {updateAvatar.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Camera className="h-4 w-4" />
              )}
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleAvatarChange}
              className="hidden"
            />
          </div>

          <div className="flex-1 space-y-1.5 text-center sm:text-left">
            <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              <h2 className="text-xl font-semibold">{user.name}</h2>
              <Badge variant="secondary" className="uppercase">
                {user.role}
              </Badge>
              {user.is_email_verified && (
                <Badge
                  variant="outline"
                  className="gap-1 border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Verified
                </Badge>
              )}
            </div>

            <p className="text-sm text-muted-foreground">{user.email}</p>

            <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground sm:justify-start">
              <Calendar className="h-3.5 w-3.5" />
              Member since{" "}
              {new Date(user.created_at).toLocaleDateString("en-IN", {
                year: "numeric",
                month: "short",
                day: "numeric",
              })}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Personal Information Form */}
      <Card>
        <CardHeader>
          <CardTitle>Personal Details</CardTitle>
          <CardDescription>
            Update your display name, contact phone number, or login email.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleProfileUpdate} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="name">Full Name</Label>
                <div className="relative">
                  <UserIcon className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="name"
                    value={profileName}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Enter your full name"
                    className="pl-9"
                    required
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="phone">Phone Number</Label>
                <div className="relative">
                  <Phone className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="phone"
                    type="tel"
                    value={profilePhone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 9876543210"
                    className="pl-9"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="current-email">Email Address</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Mail className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="current-email"
                    value={user.email}
                    disabled
                    className="bg-muted/50 pl-9"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsEmailModalOpen(true)}
                  className="gap-2"
                >
                  <Pencil className="h-4 w-4" />
                  Change Email
                </Button>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <Button
                type="submit"
                disabled={updateProfile.isPending}
                className="gap-2"
              >
                {updateProfile.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Save Changes
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Security & Change Password Card */}
      <Card>
        <CardHeader>
          <CardTitle>Password &amp; Security</CardTitle>
          <CardDescription>
            Update your account password to keep your account secure.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col justify-between gap-4 rounded-lg border p-4 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <p className="text-sm font-medium">Account Password</p>
              <p className="text-xs text-muted-foreground">
                Use a strong password with at least 8 characters.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsPasswordModalOpen(true)}
              className="gap-2"
            >
              <Lock className="h-4 w-4" />
              Change Password
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Change Email OTP & Step-Up Verification Modal */}
      <Dialog open={isEmailModalOpen} onOpenChange={handleEmailModalOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Change Email Address</DialogTitle>
            <DialogDescription>
              {!otpSent
                ? "Enter your new email address. We will send a verification OTP to confirm ownership."
                : !emailOtpVerified
                  ? `Enter the 6-digit verification code sent to ${newEmail}.`
                  : "Complete two-factor verification to confirm your identity."}
            </DialogDescription>
          </DialogHeader>

          {!otpSent ? (
            <form onSubmit={handleSendEmailOtp} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="modal-new-email">New Email Address</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="modal-new-email"
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="name@example.com"
                    disabled={isEmailActionPending}
                    className="pl-9"
                    autoFocus
                    required
                  />
                </div>
              </div>

              <DialogFooter className="gap-2 sm:gap-0">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleEmailModalOpenChange(false)}
                  disabled={isEmailActionPending}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isEmailActionPending || !newEmail.trim()}
                >
                  {sendEmailOtp.isPending && (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  )}
                  Send OTP
                </Button>
              </DialogFooter>
            </form>
          ) : !emailOtpVerified ? (
            <form onSubmit={handleVerifyAndSaveEmail} className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="modal-email-otp">Verification OTP</Label>
                  <button
                    type="button"
                    onClick={() => {
                      setOtpSent(false);
                      setOtp("");
                      setResendCooldown(0);
                    }}
                    disabled={isEmailActionPending}
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
                  >
                    <ArrowLeft className="h-3 w-3" />
                    Edit email
                  </button>
                </div>

                <div className="relative">
                  <KeyRound className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="modal-email-otp"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                    placeholder="Enter 6-digit OTP"
                    disabled={isEmailActionPending}
                    className="pl-9 tracking-widest"
                    autoFocus
                    required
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
                      onClick={() => handleSendEmailOtp()}
                      disabled={isEmailActionPending}
                      className="text-xs font-medium text-primary hover:underline disabled:opacity-50"
                    >
                      {sendEmailOtp.isPending ? "Sending..." : "Resend OTP"}
                    </button>
                  )}
                </div>
              </div>

              <DialogFooter className="gap-2 sm:gap-0">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleEmailModalOpenChange(false)}
                  disabled={isEmailActionPending}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isEmailActionPending || otp.length < 4}
                  className="gap-2"
                >
                  {verifyEmailOtp.isPending || changeEmail.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  {needsStepUp ? "Verify OTP & Continue" : "Verify & Update"}
                </Button>
              </DialogFooter>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
                New email OTP verified. Please verify using{" "}
                {hasPasskey && hasTOTP
                  ? "your Passkey or Authenticator code"
                  : hasPasskey
                    ? "your Passkey"
                    : "your Authenticator code"}{" "}
                to update your email to{" "}
                <span className="font-medium text-foreground">{newEmail}</span>.
              </div>

              {hasPasskey && (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full gap-2"
                  disabled={isEmailActionPending}
                  onClick={handleEmailStepUpWithPasskey}
                >
                  {stepUpPasskey.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Fingerprint className="h-4 w-4" />
                  )}
                  Verify with Passkey
                </Button>
              )}

              {hasPasskey && hasTOTP && (
                <div className="relative my-1">
                  <div className="absolute inset-0 flex items-center">
                    <span className="w-full border-t" />
                  </div>
                  <div className="relative flex justify-center text-[11px] uppercase">
                    <span className="bg-background px-2 text-muted-foreground">
                      Or use code
                    </span>
                  </div>
                </div>
              )}

              {hasTOTP && (
                <form
                  onSubmit={handleEmailStepUpWithCode}
                  className="space-y-3"
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="stepup-mfa-code">
                      Authenticator or Backup Code
                    </Label>
                    <Input
                      id="stepup-mfa-code"
                      type="text"
                      maxLength={9}
                      value={stepUpMfaCode}
                      onChange={(e) =>
                        setStepUpMfaCode(e.target.value.toUpperCase())
                      }
                      placeholder="000000 or A1B2-C3D4"
                      disabled={isEmailActionPending}
                      className="text-center font-mono tracking-widest"
                      autoFocus={!hasPasskey}
                    />
                  </div>
                  <Button
                    type="submit"
                    className="w-full gap-2"
                    disabled={
                      isEmailActionPending || stepUpMfaCode.trim().length < 6
                    }
                  >
                    {changeEmail.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    Confirm &amp; Update Email
                  </Button>
                </form>
              )}

              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleEmailModalOpenChange(false)}
                  disabled={isEmailActionPending}
                >
                  Cancel
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Change Password Modal */}
      <Dialog
        open={isPasswordModalOpen}
        onOpenChange={handlePasswordModalOpenChange}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Change Password</DialogTitle>
            <DialogDescription>
              Enter your current password and choose a new password for your
              account.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handlePasswordUpdate} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="current-password">Current Password</Label>
              <div className="relative">
                <Lock className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  id="current-password"
                  type={showCurrentPassword ? "text" : "password"}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Enter current password"
                  disabled={changePassword.isPending}
                  className="pl-9 pr-10"
                  autoFocus
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPassword((prev) => !prev)}
                  className="absolute right-3 top-2.5 text-muted-foreground hover:text-foreground"
                  aria-label={
                    showCurrentPassword
                      ? "Hide current password"
                      : "Show current password"
                  }
                >
                  {showCurrentPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="new-password">New Password</Label>
              <div className="relative">
                <KeyRound className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  id="new-password"
                  type={showNewPassword ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  disabled={changePassword.isPending}
                  className="pl-9 pr-10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((prev) => !prev)}
                  className="absolute right-3 top-2.5 text-muted-foreground hover:text-foreground"
                  aria-label={
                    showNewPassword ? "Hide new password" : "Show new password"
                  }
                >
                  {showNewPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="confirm-new-password">Confirm New Password</Label>
              <div className="relative">
                <KeyRound className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  id="confirm-new-password"
                  type={showNewPassword ? "text" : "password"}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  disabled={changePassword.isPending}
                  className="pl-9"
                  required
                />
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => handlePasswordModalOpenChange(false)}
                disabled={changePassword.isPending}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  changePassword.isPending ||
                  !currentPassword ||
                  !newPassword ||
                  !confirmNewPassword
                }
                className="gap-2"
              >
                {changePassword.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                Update Password
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
