"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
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
  ChevronDown,
} from "lucide-react";
import { toast } from "sonner";
import { useMounted } from "@/hooks/useMounted";
import { useMe, useLogout } from "@/hooks/useAuth";
import { useCart } from "@/hooks/useCart";
import { useAuthStore } from "@/store/auth.store";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function NavbarFallback() {
  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 font-bold">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <ShoppingBag className="h-4 w-4" />
          </span>
          <span className="text-lg font-extrabold tracking-tight">Shopkit</span>
        </Link>
        <Skeleton className="h-9 w-28 rounded-full" />
      </div>
    </header>
  );
}

function NavbarContent() {
  const mounted = useMounted();
  const pathname = usePathname();
  const router = useRouter();
  const storeUser = useAuthStore((state) => state.user);
  const { data: fetchedUser, isLoading } = useMe();
  const { data: cart } = useCart();
  const logoutMutation = useLogout();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Hide main Navbar on Seller and Admin dashboards
  if (pathname.startsWith("/seller") || pathname.startsWith("/admin")) {
    return null;
  }

  const user = fetchedUser ?? storeUser;
  const role = user?.role?.toLowerCase();
  const showLoading = !mounted || (isLoading && !user);
  const userInitial = user?.name?.charAt(0)?.toUpperCase() || "U";
  const cartCount = mounted ? (cart?.totalItems ?? 0) : 0;

  const handleLogout = () => {
    logoutMutation.mutate(undefined, {
      onSettled: () => {
        setMobileMenuOpen(false);
        toast.success("Logged out successfully");
        router.push("/login");
      },
    });
  };

  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/85 backdrop-blur-md supports-[backdrop-filter]:bg-background/75">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        {/* Left: Brand Logo & Primary Navigation */}
        <div className="flex items-center gap-8">
          <Link
            href="/"
            className="group flex items-center gap-2.5 font-bold transition-opacity hover:opacity-90"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm transition-transform group-hover:scale-105">
              <ShoppingBag className="h-4 w-4" />
            </span>
            <span className="text-lg font-extrabold tracking-tight">
              Shopkit
            </span>
          </Link>

          <nav className="hidden items-center gap-1.5 md:flex">
            <Link
              href="/"
              className={cn(
                "rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors",
                pathname === "/"
                  ? "bg-primary/10 font-semibold text-primary"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              Storefront
            </Link>
            {mounted && user && (
              <Link
                href="/orders"
                className={cn(
                  "rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors",
                  pathname.startsWith("/orders")
                    ? "bg-primary/10 font-semibold text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                My Orders
              </Link>
            )}
          </nav>
        </div>

        {/* Right: Desktop Actions */}
        <div className="hidden items-center gap-3 md:flex">
          {/* Quick Dashboard Pill (Only for Seller / Admin) */}
          {!showLoading && role === "admin" && (
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-700 transition hover:bg-amber-500/20 dark:text-amber-400"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Admin
            </Link>
          )}

          {!showLoading && (role === "seller" || role === "admin") && (
            <Link
              href="/seller"
              className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/5 px-3 py-1.5 text-xs font-semibold text-primary transition hover:bg-primary/15"
            >
              <Store className="h-3.5 w-3.5" />
              Seller Studio
            </Link>
          )}

          {/* Cart Button with Pill Counter */}
          <Link
            href="/cart"
            className={cn(
              "relative inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-colors",
              pathname === "/cart"
                ? "border-primary bg-primary/10 text-primary"
                : "border-border/80 bg-background hover:bg-muted",
            )}
            aria-label="Shopping Cart"
          >
            <ShoppingCart className="h-4 w-4" />
            <span>Cart</span>
            {cartCount > 0 && (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-bold leading-none text-primary-foreground">
                {cartCount > 99 ? "99+" : cartCount}
              </span>
            )}
          </Link>

          {/* Auth / User Profile Dropdown */}
          {showLoading ? (
            <Skeleton className="h-9 w-28 rounded-full" />
          ) : user ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <button
                    type="button"
                    className="flex items-center gap-2 rounded-full border border-border/80 bg-muted/40 py-1 pl-1.5 pr-3 text-left transition hover:bg-muted focus:outline-none"
                  />
                }
              >
                <Avatar className="h-7 w-7 border">
                  <AvatarImage
                    src={user.profile_picture ?? undefined}
                    alt={user.name || "User Avatar"}
                    className="object-cover"
                  />
                  <AvatarFallback className="bg-primary/10 text-xs font-bold text-primary">
                    {userInitial}
                  </AvatarFallback>
                </Avatar>
                <span className="max-w-[100px] truncate text-xs font-semibold">
                  {user.name}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="w-56 p-1.5">
                <div className="px-2.5 py-2">
                  <p className="truncate text-sm font-semibold">{user.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {user.email}
                  </p>
                  <span className="mt-1 inline-block rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {user.role}
                  </span>
                </div>

                <DropdownMenuSeparator />

                <DropdownMenuItem onClick={() => router.push("/profile")}>
                  <User className="mr-2 h-4 w-4 text-muted-foreground" />
                  My Profile
                </DropdownMenuItem>

                <DropdownMenuItem onClick={() => router.push("/orders")}>
                  <Package className="mr-2 h-4 w-4 text-muted-foreground" />
                  My Orders
                </DropdownMenuItem>

                {(role === "seller" || role === "admin") && (
                  <DropdownMenuItem onClick={() => router.push("/seller")}>
                    <Store className="mr-2 h-4 w-4 text-primary" />
                    Seller Studio
                  </DropdownMenuItem>
                )}

                {role === "admin" && (
                  <DropdownMenuItem onClick={() => router.push("/admin")}>
                    <ShieldCheck className="mr-2 h-4 w-4 text-amber-600" />
                    Admin Console
                  </DropdownMenuItem>
                )}

                <DropdownMenuSeparator />

                <DropdownMenuItem
                  onClick={handleLogout}
                  disabled={logoutMutation.isPending}
                  className="text-destructive focus:bg-destructive/10 focus:text-destructive"
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  {logoutMutation.isPending ? "Logging out..." : "Logout"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/login"
                className={cn(
                  buttonVariants({ variant: "ghost", size: "sm" }),
                  "rounded-full px-4",
                )}
              >
                Login
              </Link>
              <Link
                href="/register"
                className={cn(
                  buttonVariants({ size: "sm" }),
                  "rounded-full px-4 shadow-sm",
                )}
              >
                Sign Up
              </Link>
            </div>
          )}
        </div>

        {/* Mobile Cart & Menu Trigger */}
        <div className="flex items-center gap-2 md:hidden">
          <Link
            href="/cart"
            className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-border/80 bg-background hover:bg-muted"
            aria-label="Cart"
          >
            <ShoppingCart className="h-4 w-4" />
            {cartCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground">
                {cartCount > 99 ? "99+" : cartCount}
              </span>
            )}
          </Link>
          <Button
            variant="ghost"
            size="icon"
            className="rounded-full"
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
        <div className="space-y-3 border-t bg-background px-4 py-4 shadow-lg md:hidden">
          <nav className="flex flex-col gap-1">
            <Link
              href="/"
              onClick={() => setMobileMenuOpen(false)}
              className={cn(
                "rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors",
                pathname === "/"
                  ? "bg-primary/10 font-semibold text-primary"
                  : "hover:bg-muted",
              )}
            >
              Storefront
            </Link>

            {mounted && user && (
              <Link
                href="/orders"
                onClick={() => setMobileMenuOpen(false)}
                className={cn(
                  "flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors",
                  pathname.startsWith("/orders")
                    ? "bg-primary/10 font-semibold text-primary"
                    : "hover:bg-muted",
                )}
              >
                <Package className="h-4 w-4" />
                My Orders
              </Link>
            )}

            {!showLoading && role === "admin" && (
              <Link
                href="/admin"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2.5 rounded-xl bg-amber-500/10 px-3.5 py-2.5 text-sm font-semibold text-amber-700 dark:text-amber-400"
              >
                <ShieldCheck className="h-4 w-4" />
                Admin Console
              </Link>
            )}

            {!showLoading && (role === "seller" || role === "admin") && (
              <Link
                href="/seller"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2.5 rounded-xl bg-primary/10 px-3.5 py-2.5 text-sm font-semibold text-primary"
              >
                <Store className="h-4 w-4" />
                Seller Studio
              </Link>
            )}
          </nav>

          <div className="border-t pt-3">
            {user ? (
              <div className="flex items-center justify-between gap-2">
                <Link
                  href="/profile"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2.5 rounded-xl p-1.5 hover:bg-muted"
                >
                  <Avatar className="h-9 w-9 border">
                    <AvatarImage
                      src={user.profile_picture ?? undefined}
                      alt={user.name || "User Avatar"}
                      className="object-cover"
                    />
                    <AvatarFallback className="bg-primary/10 text-xs font-bold text-primary">
                      {userInitial}
                    </AvatarFallback>
                  </Avatar>
                  <div>
                    <p className="text-sm font-semibold">{user.name}</p>
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                      {user.role}
                    </p>
                  </div>
                </Link>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleLogout}
                  disabled={logoutMutation.isPending}
                  className="gap-1.5 rounded-full text-destructive hover:bg-destructive/10 hover:text-destructive"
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
                  className={cn(
                    buttonVariants({ variant: "outline" }),
                    "rounded-full",
                  )}
                >
                  Login
                </Link>
                <Link
                  href="/register"
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(buttonVariants(), "rounded-full")}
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