"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Fingerprint, KeyRound, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import api, { type ApiResponse } from "@/lib/api";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  usePasskeys,
  useRegisterPasskey,
  useDeletePasskey,
  useStepUpPasskey,
} from "@/hooks/usePasskeys";

export function PasskeysCard() {
  const { data: passkeys = [], isLoading } = usePasskeys();
  const registerPasskey = useRegisterPasskey();
  const deletePasskey = useDeletePasskey();
  const stepUpPasskey = useStepUpPasskey();

  const { data: mfaStatus } = useQuery({
    queryKey: ["2fa-status"],
    queryFn: async () => {
      const res = await api.get<
        ApiResponse<{ is_enabled: boolean; remaining_backup_codes: number }>
      >("/auth/2fa/status");
      return res.data.data;
    },
  });

  const hasTOTP = Boolean(mfaStatus?.is_enabled);

  // Add Passkey State
  const [adding, setAdding] = useState(false);
  const [deviceName, setDeviceName] = useState("");

  // Delete Confirmation + Step-Up State
  const [targetPasskey, setTargetPasskey] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [mfaCode, setMfaCode] = useState("");

  const isDeleteBusy = deletePasskey.isPending || stepUpPasskey.isPending;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    registerPasskey.mutate(
      { deviceName },
      {
        onSuccess: () => {
          setDeviceName("");
          setAdding(false);
        },
      },
    );
  };

  const closeDeleteModal = () => {
    if (isDeleteBusy) return;
    setTargetPasskey(null);
    setMfaCode("");
  };

  const handleDeleteWithPasskey = () => {
    if (!targetPasskey) return;
    stepUpPasskey.mutate(
      { isProtected: true },
      {
        onSuccess: (passkeyData) => {
          deletePasskey.mutate(
            { id: targetPasskey.id, ...passkeyData },
            {
              onSuccess: () => {
                setTargetPasskey(null);
                setMfaCode("");
              },
            },
          );
        },
        onError: (err) => {
          toast.error(err.message);
        },
      },
    );
  };

  const handleDeleteWithCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetPasskey || mfaCode.trim().length < 6) return;

    deletePasskey.mutate(
      { id: targetPasskey.id, mfa_code: mfaCode.trim() },
      {
        onSuccess: () => {
          setTargetPasskey(null);
          setMfaCode("");
        },
      },
    );
  };

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row items-start justify-between space-y-0">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <Fingerprint className="h-4 w-4 text-primary" />
              Passkeys (Biometric &amp; Device PIN)
            </CardTitle>
            <CardDescription>
              Sign in faster and more securely with Touch ID, Face ID, Windows
              Hello, or a hardware security key.
            </CardDescription>
          </div>

          {!adding && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setAdding(true)}
            >
              <Plus className="mr-1.5 h-4 w-4" />
              Add Passkey
            </Button>
          )}
        </CardHeader>

        <CardContent className="space-y-4">
          {adding && (
            <form
              onSubmit={handleAdd}
              className="space-y-3 rounded-lg border bg-muted/40 p-3"
            >
              <div className="space-y-1">
                <label htmlFor="passkey-name" className="text-xs font-medium">
                  Passkey Label (optional)
                </label>
                <Input
                  id="passkey-name"
                  placeholder="e.g. Personal Laptop, Android Phone"
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  autoFocus
                />
              </div>

              {registerPasskey.error && (
                <p className="text-xs text-destructive">
                  {registerPasskey.error.message}
                </p>
              )}

              <div className="flex items-center gap-2">
                <Button
                  type="submit"
                  size="sm"
                  disabled={registerPasskey.isPending}
                >
                  {registerPasskey.isPending
                    ? "Waiting for device..."
                    : "Continue with Biometrics"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setAdding(false);
                    setDeviceName("");
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}

          {isLoading ? (
            <p className="text-xs text-muted-foreground">Loading passkeys...</p>
          ) : passkeys.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No passkeys registered yet. Add one to sign in without typing your
              password or 2FA code.
            </p>
          ) : (
            <div className="divide-y rounded-md border">
              {passkeys.map((pk) => (
                <div
                  key={pk.id}
                  className="flex items-center justify-between p-3 text-sm"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <KeyRound className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="font-medium">{pk.device_name}</p>
                      <p className="text-xs text-muted-foreground">
                        Added {new Date(pk.created_at).toLocaleDateString()}
                        {pk.last_used_at
                          ? ` · Last used ${new Date(pk.last_used_at).toLocaleDateString()}`
                          : ""}
                      </p>
                    </div>
                  </div>

                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="text-muted-foreground hover:text-destructive"
                    disabled={isDeleteBusy}
                    onClick={() =>
                      setTargetPasskey({ id: pk.id, name: pk.device_name })
                    }
                    title="Remove passkey"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Delete Passkey Step-Up Verification Modal */}
      <Dialog
        open={Boolean(targetPasskey)}
        onOpenChange={(open) => !open && closeDeleteModal()}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remove Passkey</DialogTitle>
            <DialogDescription>
              Verify your identity to remove{" "}
              <span className="font-medium text-foreground">
                {targetPasskey?.name}
              </span>{" "}
              from your account.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <Button
              type="button"
              variant="outline"
              className="w-full gap-2"
              disabled={isDeleteBusy}
              onClick={handleDeleteWithPasskey}
            >
              {stepUpPasskey.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Fingerprint className="h-4 w-4" />
              )}
              Verify with Passkey &amp; Remove
            </Button>

            {hasTOTP && (
              <>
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

                <form onSubmit={handleDeleteWithCode} className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="delete-pk-mfa">
                      Authenticator or Backup Code
                    </Label>
                    <Input
                      id="delete-pk-mfa"
                      type="text"
                      maxLength={9}
                      value={mfaCode}
                      onChange={(e) =>
                        setMfaCode(e.target.value.toUpperCase())
                      }
                      placeholder="000000 or A1B2-C3D4"
                      disabled={isDeleteBusy}
                      className="text-center font-mono tracking-widest"
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="destructive"
                    className="w-full"
                    disabled={isDeleteBusy || mfaCode.trim().length < 6}
                  >
                    {deletePasskey.isPending && (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    )}
                    Confirm &amp; Remove Passkey
                  </Button>
                </form>
              </>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={closeDeleteModal}
                disabled={isDeleteBusy}
              >
                Cancel
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}