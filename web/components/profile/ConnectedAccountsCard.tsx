"use client";

import React, { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Link2,
  Unlink,
  Mail,
  ShieldAlert,
  Loader2,
  CheckCircle2,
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  useConnectedIdentities,
  useInitiateGoogleLink,
  useConfirmOAuthLink,
  useUnlinkProvider,
} from "@/hooks/useConnectedIdentities";

export function ConnectedAccountsCard() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const { data, isLoading } = useConnectedIdentities();
  const initiateGoogle = useInitiateGoogleLink();
  const confirmLink = useConfirmOAuthLink();
  const unlinkProvider = useUnlinkProvider();

  const [unlinkTarget, setUnlinkTarget] = useState<string | null>(null);

  // আলাদা useState ছাড়াই সরাসরি URL query থেকে ডিরাইভ করা হচ্ছে (React 19 lint-safe)
  const pendingToken = searchParams.get("link_token");
  const pendingEmail = searchParams.get("link_email");

  useEffect(() => {
    const linkError = searchParams.get("link_error");
    if (linkError) {
      const errorMessages: Record<string, string> = {
        invalid_state:
          "Security verification failed. Please try linking again.",
        expired: "Linking session expired. Please try again.",
        server_error: "Something went wrong while preparing your Google link.",
      };
      toast.error(errorMessages[linkError] || "Failed to link Google account.");
      router.replace("/profile/security", { scroll: false });
    }
  }, [searchParams, router]);

  const clearLinkParams = () => {
    router.replace("/profile/security", { scroll: false });
  };

  const googleIdentity = data?.identities?.find(
    (item) => item.provider === "google",
  );
  const hasPassword = Boolean(data?.has_password);
  const totalMethods = (hasPassword ? 1 : 0) + (data?.identities?.length ?? 0);
  const canUnlinkGoogle = Boolean(googleIdentity) && totalMethods > 1;

  const handleConfirmSave = async () => {
    if (!pendingToken) return;
    await confirmLink.mutateAsync(pendingToken);
    clearLinkParams();
  };

  const handleConfirmUnlink = async () => {
    if (!unlinkTarget) return;
    await unlinkProvider.mutateAsync(unlinkTarget);
    setUnlinkTarget(null);
  };

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <CardTitle className="text-base font-semibold">
                Connected Accounts
              </CardTitle>
              <CardDescription>
                Manage how you sign in to your Shopkit account. Link multiple
                methods so you never lose access.
              </CardDescription>
            </div>
            <div className="rounded-lg border bg-muted/40 p-2.5">
              <Link2 className="h-5 w-5 text-muted-foreground" />
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 border-t pt-4">
          {isLoading ? (
            <div className="flex items-center justify-center py-6 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading sign-in methods...
            </div>
          ) : (
            <>
              {/* ১. Email & Password Row */}
              <div className="flex items-center justify-between rounded-lg border p-3.5">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-md border bg-muted/50">
                    <Mail className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">
                        Email &amp; Password
                      </span>
                      {hasPassword ? (
                        <Badge
                          variant="secondary"
                          className="bg-emerald-500/15 text-emerald-600 border-emerald-500/20"
                        >
                          Active
                        </Badge>
                      ) : (
                        <Badge variant="outline">Not Set</Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {hasPassword
                        ? "You can sign in using your email and password."
                        : "Set a password if you ever want to unlink your social account."}
                    </p>
                  </div>
                </div>
              </div>

              {/* ২. Google OAuth Row */}
              <div className="flex flex-col gap-3 rounded-lg border p-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-md border bg-white text-sm font-bold text-slate-800">
                    G
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">Google</span>
                      {googleIdentity ? (
                        <Badge
                          variant="secondary"
                          className="bg-emerald-500/15 text-emerald-600 border-emerald-500/20"
                        >
                          Connected
                        </Badge>
                      ) : (
                        <Badge variant="outline">Not Connected</Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {googleIdentity
                        ? `Linked on ${new Date(
                            googleIdentity.created_at,
                          ).toLocaleDateString()}`
                        : "Connect your Google account for one-click sign-in."}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-center">
                  {googleIdentity ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!canUnlinkGoogle || unlinkProvider.isPending}
                      title={
                        !canUnlinkGoogle
                          ? "Set a password first before unlinking your only sign-in method"
                          : "Disconnect Google account"
                      }
                      onClick={() => setUnlinkTarget("google")}
                    >
                      <Unlink className="mr-1.5 h-3.5 w-3.5" />
                      Disconnect
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      onClick={() => initiateGoogle.mutate()}
                      disabled={initiateGoogle.isPending}
                    >
                      {initiateGoogle.isPending ? (
                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                      ) : (
                        <Link2 className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      Connect Google
                    </Button>
                  )}
                </div>
              </div>

              {!hasPassword && googleIdentity && (
                <div className="flex items-center gap-2 rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>
                    Google is currently your only login method. You cannot
                    disconnect it until you set an account password.
                  </span>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Confirm-to-Save Modal (Google Callback থেকে ফিরে আসার পর) */}
      <Dialog
        open={Boolean(pendingToken)}
        onOpenChange={(open) => {
          if (!open) clearLinkParams();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              Confirm Google Account Link
            </DialogTitle>
            <DialogDescription>
              Do you want to link{" "}
              <span className="font-semibold text-foreground">
                {pendingEmail || "this Google account"}
              </span>{" "}
              to your Shopkit profile? Once saved, you will be able to sign in
              using this Google account.
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="mt-4">
            <Button
              type="button"
              variant="ghost"
              disabled={confirmLink.isPending}
              onClick={clearLinkParams}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={confirmLink.isPending}
              onClick={handleConfirmSave}
            >
              {confirmLink.isPending && (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              )}
              Confirm &amp; Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Unlink Confirmation Modal */}
      <Dialog
        open={Boolean(unlinkTarget)}
        onOpenChange={(open) => {
          if (!open) setUnlinkTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Disconnect Google Account?</DialogTitle>
            <DialogDescription>
              You will no longer be able to sign in with Google unless you link
              it again later.
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="mt-4">
            <Button
              type="button"
              variant="ghost"
              disabled={unlinkProvider.isPending}
              onClick={() => setUnlinkTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={unlinkProvider.isPending}
              onClick={handleConfirmUnlink}
            >
              {unlinkProvider.isPending && (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              )}
              Disconnect
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
