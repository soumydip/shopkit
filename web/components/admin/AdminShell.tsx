"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  FolderTree,
  Package,
  ShoppingBag,
  ShieldCheck,
  ShieldAlert,
} from "lucide-react";
import { useMounted } from "@/hooks/useMounted";
import { useMe } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

const ADMIN_NAV = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/categories", label: "Categories", icon: FolderTree },
  { href: "/admin/products", label: "All Products", icon: Package },
  { href: "/admin/orders", label: "All Orders", icon: ShoppingBag },
  { href: "/admin/users", label: "Users", icon: ShieldCheck },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const mounted = useMounted();
  const pathname = usePathname();
  const router = useRouter();
  const { data: user, isLoading } = useMe();

  const showLoading = !mounted || isLoading;
  const role = user?.role?.toLowerCase();
  const isAdmin = role === "admin";

  useEffect(() => {
    if (!showLoading && !user) {
      router.replace("/login");
    }
  }, [showLoading, user, router]);

  if (!showLoading && user && !isAdmin) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center px-4 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <h1 className="mt-4 text-2xl font-bold">Admin Access Required</h1>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">
          Your account role ({user.role}) does not have permission to access the
          Shopkit Admin Console.
        </p>
        <div className="mt-5 flex items-center gap-3">
          <Link href="/" className={buttonVariants()}>
            Back to Storefront
          </Link>
          {role === "seller" && (
            <Link
              href="/seller"
              className={buttonVariants({ variant: "outline" })}
            >
              Go to Seller Studio
            </Link>
          )}
        </div>
      </div>
    );
  }

  const canRenderPage = !showLoading && isAdmin;

  return (
    <div className="min-h-screen bg-muted/20">
      {/* Top Admin Navbar */}
      <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/admin" className="flex items-center gap-2 font-bold">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <ShieldCheck className="h-4 w-4" />
              </span>
              <span className="text-lg tracking-tight">Shopkit Admin</span>
            </Link>
            {showLoading ? (
              <Skeleton className="h-5 w-16 rounded-full" />
            ) : (
              user?.role && (
                <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-amber-700 dark:text-amber-400">
                  {user.role}
                </span>
              )
            )}
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/seller"
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              Seller Studio
            </Link>
            <Link
              href="/"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Storefront
            </Link>
          </div>
        </div>
      </header>

      {/* Main Layout */}
      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12">
        <aside className="lg:col-span-3 xl:col-span-2">
          <nav className="flex gap-1.5 overflow-x-auto pb-2 lg:flex-col lg:pb-0">
            {ADMIN_NAV.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.href === "/admin"
                  ? pathname === "/admin"
                  : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex shrink-0 items-center gap-2.5 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors",
                    isActive
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </aside>

        <main className="lg:col-span-9 xl:col-span-10">
          {canRenderPage ? (
            children
          ) : (
            <div className="space-y-4">
              <Skeleton className="h-8 w-48" />
              <Skeleton className="h-64 w-full" />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}