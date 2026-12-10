import React, { Suspense } from "react";
import { Shield } from "lucide-react";
import { TwoFactorCard } from "@/components/profile/TwoFactorCard";
import { PasskeysCard } from "@/components/profile/PasskeysCard";
import { ConnectedAccountsCard } from "@/components/profile/ConnectedAccountsCard";
import { ActiveSessionsCard } from "@/components/profile/ActiveSessionsCard";

function CardSkeleton() {
  return (
    <div className="h-44 w-full animate-pulse rounded-xl border bg-muted/40" />
  );
}

export default function SecurityPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <div className="flex items-start gap-3 border-b pb-5">
        <div className="rounded-lg border bg-muted/50 p-2.5">
          <Shield className="h-5 w-5 text-primary" />
        </div>
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            Security &amp; Sign-In
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage passkeys, two-factor authentication, linked social accounts,
            and active device sessions.
          </p>
        </div>
      </div>

      <PasskeysCard />
      <TwoFactorCard />
      <Suspense fallback={<CardSkeleton />}>
        <ConnectedAccountsCard />
      </Suspense>

      <ActiveSessionsCard />
    </div>
  );
}
