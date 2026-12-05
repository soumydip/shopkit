"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  ShoppingBag,
  ShoppingCart,
  Store,
  ShieldCheck,
  Package,
  LogOut,
  Menu,
  X,
  User,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { useMounted } from "@/hooks/useMounted";
import { useMe } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

function NavbarFallback() {
  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-bold">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <ShoppingBag className="h-4 w-4" />
          </span>
          <span className="text-lg tracking-tight">Shopkit</span>
        </Link>
        <Skeleton className="h-9 w-28 rounded-lg" />
      </div>
    </header>
  );
}

function NavbarContent() {
  const mounted = useMounted();
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: user, isLoading } = useMe();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Seller এবং Admin ড্যাশবোর্ডের নিজস্ব হেডার থাকায় সেখানে মেইন Navbar হাইড থাকবে
  if (pathname.startsWith("/seller") || pathname.startsWith("/admin")) {
    return null;
  }

  const role = user?.role?.toLowerCase();
  const showLoading = !mounted || isLoading;

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await api.post("/auth/logout");
    } catch {
      // টোকেন এক্সপায়ার্ড হলেও লোকাল সেশন ক্লিয়ার হবে
    } finally {
      queryClient.clear();
      setIsLoggingOut(false);
      setMobileMenuOpen(false);
      toast.success("Logged out successfully");
      router.push("/login");
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        {/* Brand Logo & Primary Links */}
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center gap-2 font-bold">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <ShoppingBag className="h-4 w-4" />
            </span>
            <span className="text-lg tracking-tight">Shopkit</span>
          </Link>

          <nav className="hidden items-center gap-5 text-sm font-medium md:flex">
            <Link
              href="/"
              className={cn(
                "transition-colors hover:text-foreground",
                pathname === "/" ? "text-foreground" : "text-muted-foreground"
              )}
            >
              Storefront
            </Link>
            {mounted && user && (
              <Link
                href="/orders"
                className={cn(
                  "transition-colors hover:text-foreground",
                  pathname.startsWith("/orders")
                    ? "text-foreground"
                    : "text-muted-foreground"
                )}
              >
                My Orders
              </Link>
            )}
          </nav>
        </div>

        {/* Desktop Right Actions */}
        <div className="hidden items-center gap-2.5 md:flex">
          {/* Role-Based Quick Dashboard Links */}
          {!showLoading && role === "admin" && (
            <>
              <Link
                href="/admin"
                className={cn(
                  buttonVariants({ variant: "secondary", size: "sm" }),
                  "gap-1.5 font-semibold"
                )}
              >
                <ShieldCheck className="h-4 w-4 text-amber-600" />
                Admin Console
              </Link>
              <Link
                href="/seller"
                className={cn(
                  buttonVariants({ variant: "outline", size: "sm" }),
                  "gap-1.5"
                )}
              >
                <Store className="h-4 w-4" />
                Seller Studio
              </Link>
            </>
          )}

          {!showLoading && role === "seller" && (
            <Link
              href="/seller"
              className={cn(
                buttonVariants({ variant: "secondary", size: "sm" }),
                "gap-1.5 font-semibold"
              )}
            >
              <Store className="h-4 w-4 text-primary" />
              Seller Studio
            </Link>
          )}

          {/* Cart Button */}
          <Link
            href="/cart"
            className={cn(
              buttonVariants({ variant: "ghost", size: "icon" }),
              "relative"
            )}
            aria-label="Shopping Cart"
          >
            <ShoppingCart className="h-4 w-4" />
          </Link>

          {/* Auth State */}
          {showLoading ? (
            <Skeleton className="h-9 w-28 rounded-lg" />
          ) : user ? (
            <div className="flex items-center gap-2 border-l pl-3">
              <div className="flex items-center gap-1.5 text-xs">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-muted font-semibold uppercase">
                  {user.name?.charAt(0) ?? <User className="h-3.5 w-3.5" />}
                </span>
                <div className="max-w-[110px] truncate">
                  <p className="truncate font-semibold leading-none">
                    {user.name}
                  </p>
                  <p className="mt-0.5 text-[10px] uppercase text-muted-foreground">
                    {user.role}
                  </p>
                </div>
              </div>

              <Button
                variant="ghost"
                size="icon"
                onClick={handleLogout}
                disabled={isLoggingOut}
                title="Logout"
              >
                <LogOut className="h-4 w-4 text-muted-foreground" />
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/login"
                className={buttonVariants({ variant: "ghost", size: "sm" })}
              >
                Login
              </Link>
              <Link href="/register" className={buttonVariants({ size: "sm" })}>
                Sign Up
              </Link>
            </div>
          )}
        </div>

        {/* Mobile Cart & Menu Trigger */}
        <div className="flex items-center gap-1.5 md:hidden">
          <Link
            href="/cart"
            className={buttonVariants({ variant: "ghost", size: "icon" })}
            aria-label="Cart"
          >
            <ShoppingCart className="h-4 w-4" />
          </Link>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label="Toggle Menu"
          >
            {mobileMenuOpen ? (
              <X className="h-5 w-5" />
            ) : (
              <Menu className="h-5 w-5" />
            )}
          </Button>
        </div>
      </div>

      {/* Mobile Dropdown Drawer */}
      {mobileMenuOpen && (
        <div className="space-y-3 border-t bg-background px-4 py-4 md:hidden">
          <nav className="flex flex-col gap-1.5">
            <Link
              href="/"
              onClick={() => setMobileMenuOpen(false)}
              className="rounded-lg px-3 py-2 text-sm font-medium hover:bg-muted"
            >
              Storefront
            </Link>

            {mounted && user && (
              <Link
                href="/orders"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium hover:bg-muted"
              >
                <Package className="h-4 w-4" />
                My Orders
              </Link>
            )}

            {!showLoading && role === "admin" && (
              <Link
                href="/admin"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-sm font-semibold text-amber-700 dark:text-amber-400"
              >
                <ShieldCheck className="h-4 w-4" />
                Admin Console
              </Link>
            )}

            {!showLoading && (role === "seller" || role === "admin") && (
              <Link
                href="/seller"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 rounded-lg bg-primary/10 px-3 py-2 text-sm font-semibold text-primary"
              >
                <Store className="h-4 w-4" />
                Seller Studio
              </Link>
            )}
          </nav>

          <div className="border-t pt-3">
            {user ? (
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold">{user.name}</p>
                  <p className="text-xs uppercase text-muted-foreground">
                    {user.role}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleLogout}
                  disabled={isLoggingOut}
                  className="gap-1.5"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Logout
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Link
                  href="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className={buttonVariants({ variant: "outline" })}
                >
                  Login
                </Link>
                <Link
                  href="/register"
                  onClick={() => setMobileMenuOpen(false)}
                  className={buttonVariants()}
                >
                  Sign Up
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

export function Navbar() {
  return (
    <Suspense fallback={<NavbarFallback />}>
      <NavbarContent />
    </Suspense>
  );
}