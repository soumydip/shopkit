"use client";

import React, { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  ShieldCheck,
  ShieldAlert,
  Copy,
  Check,
  Download,
  KeyRound,
  RefreshCw,
  Loader2,
  Fingerprint,
} from "lucide-react";
import { toast } from "sonner";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  useMFAStatus,
  useSetupMFA,
  useEnableMFA,
  useDisableMFA,
  useRegenerateBackupCodes,
} from "@/hooks/useTwoFactor";
import { usePasskeys, useStepUpPasskey } from "@/hooks/usePasskeys";

type ModalMode = "setup-qr" | "regenerate-verify" | "backup-codes" | null;

interface TwoFactorCardProps {
  userEmail?: string;
}

export function TwoFactorCard({
  userEmail = "user@shopkit.in",
}: TwoFactorCardProps) {
  const { data: status, isLoading: isStatusLoading } = useMFAStatus();
  const setupMFA = useSetupMFA();
  const enableMFA = useEnableMFA();
  const disableMFA = useDisableMFA();
  const regenerateCodes = useRegenerateBackupCodes();

  const { data: passkeys = [] } = usePasskeys();
  const stepUpPasskey = useStepUpPasskey();
  const hasPasskey = passkeys.length > 0;

  const [modalMode, setModalMode] = useState<ModalMode>(null);
  const [isDisableOpen, setIsDisableOpen] = useState(false);

  const [secret, setSecret] = useState("");
  const [otpauthUrl, setOtpauthUrl] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);

  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);

  const isEnabled = Boolean(status?.is_enabled);
  const remainingCodes = status?.remaining_backup_codes ?? 0;

  // ১. Setup শুরু করা -> POST /auth/2fa/setup
  const handleStartSetup = async () => {
    const res = await setupMFA.mutateAsync();
    setSecret(res.secret);
    setOtpauthUrl(res.otpauth_url);
    setOtpCode("");
    setModalMode("setup-qr");
  };

  // ২. ৬-ডিজিট OTP ভেরিফাই করে Enable করা -> POST /auth/2fa/enable
  const handleVerifyAndEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otpCode.trim().length !== 6) {
      toast.error(
        "Please enter a valid 6-digit code from your authenticator app.",
      );
      return;
    }

    const codes = await enableMFA.mutateAsync(otpCode.trim());
    setBackupCodes(codes);
    setOtpCode("");
    setModalMode("backup-codes");
  };

  // ৩. নতুন Backup Codes জেনারেট করা (OTP বা Passkey দিয়ে)
  const handleRegenerateCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otpCode.trim().length !== 6) {
      toast.error("Enter your current 6-digit authenticator code.");
      return;
    }

    const codes = await regenerateCodes.mutateAsync(otpCode.trim());
    setBackupCodes(codes);
    setOtpCode("");
    setModalMode("backup-codes");
  };

  const handleRegenerateWithPasskey = () => {
    stepUpPasskey.mutate(
      { isProtected: true },
      {
        onSuccess: async (passkeyData) => {
          const codes = await regenerateCodes.mutateAsync(passkeyData);
          setBackupCodes(codes);
          setOtpCode("");
          setModalMode("backup-codes");
        },
        onError: (err) => toast.error(err.message),
      },
    );
  };

  // ৪. 2FA Disable করা (OTP/Backup Code বা Passkey দিয়ে)
  const handleDisable2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (disableCode.trim().length < 6) {
      toast.error("Enter your 6-digit authenticator code or a backup code.");
      return;
    }

    await disableMFA.mutateAsync(disableCode.trim());
    setIsDisableOpen(false);
    setDisableCode("");
  };

  const handleDisableWithPasskey = () => {
    stepUpPasskey.mutate(
      { isProtected: true },
      {
        onSuccess: async (passkeyData) => {
          await disableMFA.mutateAsync(passkeyData);
          setIsDisableOpen(false);
          setDisableCode("");
        },
        onError: (err) => toast.error(err.message),
      },
    );
  };

  const copySecret = () => {
    navigator.clipboard.writeText(secret);
    setCopiedSecret(true);
    toast.success("Setup key copied to clipboard");
    setTimeout(() => setCopiedSecret(false), 2000);
  };

  const copyBackupCodes = () => {
    navigator.clipboard.writeText(backupCodes.join("\n"));
    setCopiedCodes(true);
    toast.success("Backup codes copied");
    setTimeout(() => setCopiedCodes(false), 2000);
  };

  const downloadBackupCodes = () => {
    const content = [
      "Shopkit Two-Factor Authentication Backup Codes",
      `Account: ${userEmail}`,
      "Keep these codes in a safe place. Each code can only be used once.",
      "",
      ...backupCodes,
    ].join("\n");

    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "shopkit-2fa-backup-codes.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row items-start justify-between space-y-0">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <CardTitle className="text-base font-semibold">
                Two-Factor Authentication (2FA)
              </CardTitle>
              {!isStatusLoading &&
                (isEnabled ? (
                  <Badge className="border-emerald-500/20 bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/15">
                    Enabled
                  </Badge>
                ) : (
                  <Badge variant="secondary">Not Enabled</Badge>
                ))}
            </div>
            <CardDescription>
              Add an extra layer of security to your Shopkit account using an
              authenticator app (Google Authenticator, Authy, or 1Password).
            </CardDescription>
          </div>

          <div className="rounded-lg border bg-muted/40 p-2.5">
            {isEnabled ? (
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
            ) : (
              <ShieldAlert className="h-5 w-5 text-muted-foreground" />
            )}
          </div>
        </CardHeader>

        <CardContent className="border-t pt-4">
          {isStatusLoading ? (
            <div className="flex items-center justify-center py-4 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Checking 2FA status...
            </div>
          ) : (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm text-muted-foreground">
                {isEnabled ? (
                  <span>
                    TOTP protection is active.{" "}
                    <span className="font-medium text-foreground">
                      {remainingCodes} of 8
                    </span>{" "}
                    recovery codes remaining.
                  </span>
                ) : (
                  "You will be asked for a 6-digit verification code when signing in."
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {isEnabled ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setOtpCode("");
                        setModalMode("regenerate-verify");
                      }}
                    >
                      <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                      New Backup Codes
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => setIsDisableOpen(true)}
                    >
                      Disable 2FA
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    onClick={handleStartSetup}
                    disabled={setupMFA.isPending}
                  >
                    {setupMFA.isPending ? (
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    ) : (
                      <KeyRound className="mr-1.5 h-4 w-4" />
                    )}
                    Set Up 2FA
                  </Button>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Setup / Regenerate / Backup Codes Modal */}
      <Dialog
        open={modalMode !== null}
        onOpenChange={(open) => {
          if (!open) {
            setModalMode(null);
            setOtpCode("");
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          {modalMode === "setup-qr" && (
            <form onSubmit={handleVerifyAndEnable}>
              <DialogHeader>
                <DialogTitle>Set Up Authenticator App</DialogTitle>
                <DialogDescription>
                  Scan this QR code with Google Authenticator or Authy, then
                  enter the 6-digit code below.
                </DialogDescription>
              </DialogHeader>

              <div className="my-5 flex flex-col items-center gap-4">
                <div className="rounded-xl border bg-white p-4 shadow-xs">
                  <QRCodeSVG value={otpauthUrl} size={176} />
                </div>

                <div className="w-full space-y-1.5">
                  <p className="text-center text-xs text-muted-foreground">
                    Can&apos;t scan the QR code? Enter this setup key manually:
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 rounded-md border bg-muted px-3 py-2 text-center font-mono text-xs tracking-wider">
                      {secret}
                    </code>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={copySecret}
                    >
                      {copiedSecret ? (
                        <Check className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                </div>

                <div className="w-full space-y-1.5 pt-2">
                  <label className="text-xs font-medium">
                    Verification Code
                  </label>
                  <Input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="000000"
                    value={otpCode}
                    onChange={(e) =>
                      setOtpCode(e.target.value.replace(/\D/g, ""))
                    }
                    className="text-center font-mono text-lg tracking-[0.4em]"
                    autoFocus
                  />
                </div>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={enableMFA.isPending}
                  onClick={() => setModalMode(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={enableMFA.isPending || otpCode.length !== 6}
                >
                  {enableMFA.isPending && (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  )}
                  Verify &amp; Enable
                </Button>
              </DialogFooter>
            </form>
          )}

          {modalMode === "regenerate-verify" && (
            <div className="space-y-4">
              <DialogHeader>
                <DialogTitle>Generate New Recovery Codes</DialogTitle>
                <DialogDescription>
                  This will invalidate all your previous backup codes. Verify
                  using your Passkey or current 6-digit authenticator code.
                </DialogDescription>
              </DialogHeader>

              {hasPasskey && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full gap-2"
                    disabled={
                      regenerateCodes.isPending || stepUpPasskey.isPending
                    }
                    onClick={handleRegenerateWithPasskey}
                  >
                    {stepUpPasskey.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Fingerprint className="h-4 w-4" />
                    )}
                    Verify with Passkey
                  </Button>

                  <div className="relative my-1">
                    <div className="absolute inset-0 flex items-center">
                      <span className="w-full border-t" />
                    </div>
                    <div className="relative flex justify-center text-[11px] uppercase">
                      <span className="bg-background px-2 text-muted-foreground">
                        Or use authenticator code
                      </span>
                    </div>
                  </div>
                </>
              )}

              <form onSubmit={handleRegenerateCodes} className="space-y-4">
                <Input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="000000"
                  value={otpCode}
                  onChange={(e) =>
                    setOtpCode(e.target.value.replace(/\D/g, ""))
                  }
                  className="text-center font-mono text-lg tracking-[0.4em]"
                  autoFocus={!hasPasskey}
                />

                <DialogFooter>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={
                      regenerateCodes.isPending || stepUpPasskey.isPending
                    }
                    onClick={() => setModalMode(null)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={
                      regenerateCodes.isPending ||
                      stepUpPasskey.isPending ||
                      otpCode.length !== 6
                    }
                  >
                    {regenerateCodes.isPending && (
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    )}
                    Generate Codes
                  </Button>
                </DialogFooter>
              </form>
            </div>
          )}

          {modalMode === "backup-codes" && (
            <div>
              <DialogHeader>
                <DialogTitle>Save Your Recovery Codes</DialogTitle>
                <DialogDescription>
                  Store these one-time backup codes safely. Each code can only
                  be used once if you lose access to your authenticator device.
                </DialogDescription>
              </DialogHeader>

              <div className="my-5 space-y-3">
                <div className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/40 p-3 font-mono text-sm">
                  {backupCodes.map((code) => (
                    <div
                      key={code}
                      className="rounded border bg-background px-2.5 py-1.5 text-center tracking-wider"
                    >
                      {code}
                    </div>
                  ))}
                </div>

                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="flex-1"
                    onClick={copyBackupCodes}
                  >
                    {copiedCodes ? (
                      <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="mr-1.5 h-3.5 w-3.5" />
                    )}
                    Copy All
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="flex-1"
                    onClick={downloadBackupCodes}
                  >
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                    Download .txt
                  </Button>
                </div>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  className="w-full"
                  onClick={() => setModalMode(null)}
                >
                  I Have Saved These Codes
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Disable 2FA Confirmation Modal */}
      <Dialog open={isDisableOpen} onOpenChange={setIsDisableOpen}>
        <DialogContent className="sm:max-w-md">
          <div className="space-y-4">
            <DialogHeader>
              <DialogTitle>Disable Two-Factor Authentication</DialogTitle>
              <DialogDescription>
                Verify using your Passkey, authenticator app code, or a backup
                code to confirm disabling 2FA.
              </DialogDescription>
            </DialogHeader>

            {hasPasskey && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full gap-2"
                  disabled={disableMFA.isPending || stepUpPasskey.isPending}
                  onClick={handleDisableWithPasskey}
                >
                  {stepUpPasskey.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Fingerprint className="h-4 w-4" />
                  )}
                  Verify with Passkey &amp; Disable
                </Button>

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
              </>
            )}

            <form onSubmit={handleDisable2FA} className="space-y-4">
              <Input
                type="text"
                maxLength={9}
                placeholder="123456 or A1B2-C3D4"
                value={disableCode}
                onChange={(e) => setDisableCode(e.target.value.toUpperCase())}
                className="text-center font-mono text-base tracking-widest"
                autoFocus={!hasPasskey}
              />

              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={disableMFA.isPending || stepUpPasskey.isPending}
                  onClick={() => setIsDisableOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={
                    disableMFA.isPending ||
                    stepUpPasskey.isPending ||
                    disableCode.trim().length < 6
                  }
                >
                  {disableMFA.isPending && (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  )}
                  Confirm Disable
                </Button>
              </DialogFooter>
            </form>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
