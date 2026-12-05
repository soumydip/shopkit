"use client";

import { createElement, Fragment, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useMe } from "@/hooks/useAuth";
import { UserRole } from "@/types/auth.types";


export function RequireAuth({
  children,
  allowedRoles,
}: {
  children: React.ReactNode;
  allowedRoles?: UserRole[];
}) {
  const { data: user, isLoading } = useMe();
  const router = useRouter();
  const pathname = usePathname();

  const isDenied =
    !isLoading &&
    (!user || (allowedRoles && !allowedRoles.includes(user.role as UserRole)));

  useEffect(() => {
    if (!isDenied) return;
    router.replace(user ? "/" : `/login?next=${encodeURIComponent(pathname)}`);
  }, [isDenied, user, pathname, router]);

  if (isLoading || isDenied) {
    return createElement(
      "div",
      { className: "flex min-h-screen items-center justify-center" },
      createElement(Loader2, {
        className: "h-6 w-6 animate-spin text-primary",
      }),
    );
  }

  return createElement(Fragment, null, children);
}

export function GuestOnly({ children }: { children: React.ReactNode }) {
  const { data: user } = useMe();
  const router = useRouter();

  useEffect(() => {
    if (user) router.replace("/");
  }, [user, router]);

  if (user) return null;
  return createElement(Fragment, null, children);
}
