"use client";

import { useState } from "react";
import {
  Laptop,
  Smartphone,
  Tablet,
  Globe,
  LogOut,
  ShieldAlert,
  Clock,
  CheckCircle2,
} from "lucide-react";
import {
  useSessions,
  useRevokeSession,
  useRevokeOtherSessions,
} from "@/hooks/useSessions";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

function parseUserAgent(ua: string) {
  const lower = (ua || "").toLowerCase();

  let deviceType: "mobile" | "tablet" | "desktop" = "desktop";
  if (lower.includes("ipad") || lower.includes("tablet")) {
    deviceType = "tablet";
  } else if (
    lower.includes("mobile") ||
    lower.includes("android") ||
    lower.includes("iphone")
  ) {
    deviceType = "mobile";
  }

  let os = "Unknown OS";
  if (lower.includes("windows")) os = "Windows";
  else if (lower.includes("android")) os = "Android";
  else if (lower.includes("iphone") || lower.includes("ipad")) os = "iOS";
  else if (lower.includes("mac os") || lower.includes("macintosh"))
    os = "macOS";
  else if (lower.includes("linux")) os = "Linux";

  let browser = "Browser";
  if (lower.includes("edg/")) browser = "Edge";
  else if (lower.includes("chrome/") && !lower.includes("edg/"))
    browser = "Chrome";
  else if (lower.includes("firefox/")) browser = "Firefox";
  else if (lower.includes("safari/") && !lower.includes("chrome/"))
    browser = "Safari";
  else if (lower.includes("postman")) browser = "Postman API";

  return { deviceType, os, browser };
}

function formatRelativeTime(dateStr: string) {
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return "Recently";

  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function ActiveSessionsCard() {
  const { data: sessions = [], isLoading } = useSessions();
  const { mutate: revokeSession, isPending: isRevokingOne } =
    useRevokeSession();
  const { mutate: revokeOthers, isPending: isRevokingAll } =
    useRevokeOtherSessions();
  const [revokingId, setRevokingId] = useState<string | null>(null);

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-6 w-44" />
          <Skeleton className="h-4 w-72" />
        </CardHeader>
        <CardContent className="space-y-3">
          {Array.from({ length: 2 }).map((_, i) => (
            <Skeleton key={i} className="h-20 w-full rounded-xl" />
          ))}
        </CardContent>
      </Card>
    );
  }

  // বর্তমান ব্রাউজারের User-Agent ও সর্বশেষ আপডেটের ভিত্তিতে বর্তমান সেশন শনাক্ত করা
  const currentBrowserUA =
    typeof navigator !== "undefined" ? navigator.userAgent : "";
  const hasExplicitCurrent = sessions.some((s) => s.is_current);

  const sortedSessions = [...sessions].sort(
    (a, b) =>
      new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
  );

  const inferredCurrentId = hasExplicitCurrent
    ? sortedSessions.find((s) => s.is_current)?.id
    : (sortedSessions.find((s) => s.user_agent === currentBrowserUA)?.id ??
      sortedSessions[0]?.id);

  const otherSessionsCount = sortedSessions.filter(
    (s) => s.id !== inferredCurrentId,
  ).length;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="text-lg">Active Sessions</CardTitle>
          <CardDescription>
            Manage devices where your Shopkit account is currently logged in.
          </CardDescription>
        </div>

        {otherSessionsCount > 0 && (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            className="gap-1.5 self-start sm:self-auto"
            disabled={isRevokingAll}
            onClick={() => revokeOthers()}
          >
            <ShieldAlert className="h-4 w-4" />
            {isRevokingAll
              ? "Logging out..."
              : `Log Out Other Devices (${otherSessionsCount})`}
          </Button>
        )}
      </CardHeader>

      <CardContent className="space-y-3">
        {sortedSessions.length === 0 ? (
          <p className="rounded-xl border border-dashed py-8 text-center text-sm text-muted-foreground">
            No active sessions found.
          </p>
        ) : (
          sortedSessions.map((session) => {
            const { deviceType, os, browser } = parseUserAgent(
              session.user_agent,
            );
            const isCurrent = session.id === inferredCurrentId;
            const DeviceIcon =
              deviceType === "mobile"
                ? Smartphone
                : deviceType === "tablet"
                  ? Tablet
                  : Laptop;

            return (
              <div
                key={session.id}
                className={`flex flex-col justify-between gap-3 rounded-xl border p-4 transition-colors sm:flex-row sm:items-center ${
                  isCurrent
                    ? "border-primary/40 bg-primary/5"
                    : "bg-card hover:bg-muted/30"
                }`}
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${
                      isCurrent
                        ? "border-primary/30 bg-primary/10 text-primary"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    <DeviceIcon className="h-5 w-5" />
                  </div>

                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold">
                        {browser} on {os}
                      </p>

                      {isCurrent && (
                        <Badge
                          variant="secondary"
                          className="gap-1 bg-emerald-500/15 text-xs font-medium text-emerald-600 hover:bg-emerald-500/15"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          This Device
                        </Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Globe className="h-3 w-3" />
                        IP: {session.ip || "Unknown"}
                      </span>
                      <span>•</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        Active {formatRelativeTime(session.updated_at)}
                      </span>
                    </div>
                  </div>
                </div>

                {!isCurrent && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5 self-end text-destructive hover:bg-destructive/10 hover:text-destructive sm:self-center"
                    disabled={isRevokingOne && revokingId === session.id}
                    onClick={() => {
                      setRevokingId(session.id);
                      revokeSession(session.id, {
                        onSettled: () => setRevokingId(null),
                      });
                    }}
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Log Out
                  </Button>
                )}
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
