"use cache";

import Link from "next/link";
import {
  ShoppingBag,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Truck,
  RotateCcw,
} from "lucide-react";

export async function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="border-t border-border/60 bg-muted/25">
      {/* Main Footer Grid */}
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-12">
          {/* Brand Column */}
          <div className="space-y-3.5 lg:col-span-4">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 font-bold transition-opacity hover:opacity-90"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
                <ShoppingBag className="h-4 w-4" />
              </span>
              <span className="text-lg font-extrabold tracking-tight">
                Shopkit
              </span>
            </Link>
            <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
              Curated essentials, electronics, and everyday products delivered
              fast with real-time order tracking and secure checkout.
            </p>
          </div>

          {/* Shop Links */}
          <div className="space-y-3 lg:col-span-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
              Shop
            </h4>
            <ul className="space-y-2.5 text-sm text-muted-foreground">
              <li>
                <Link
                  href="/"
                  className="transition-colors hover:text-foreground"
                >
                  Storefront
                </Link>
              </li>
              <li>
                <Link
                  href="/#products"
                  className="transition-colors hover:text-foreground"
                >
                  All Products
                </Link>
              </li>
              <li>
                <Link
                  href="/cart"
                  className="transition-colors hover:text-foreground"
                >
                  Shopping Cart
                </Link>
              </li>
              <li>
                <Link
                  href="/orders"
                  className="transition-colors hover:text-foreground"
                >
                  My Orders
                </Link>
              </li>
            </ul>
          </div>

          {/* Support Links */}
          <div className="space-y-3 lg:col-span-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
              Customer Care
            </h4>
            <ul className="space-y-2.5 text-sm text-muted-foreground">
              <li>
                <Link
                  href="/orders"
                  className="transition-colors hover:text-foreground"
                >
                  Track Your Order
                </Link>
              </li>
              <li>
                <Link
                  href="/profile"
                  className="transition-colors hover:text-foreground"
                >
                  Account &amp; Profile
                </Link>
              </li>
              <li>
                <Link
                  href="/"
                  className="transition-colors hover:text-foreground"
                >
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link
                  href="/"
                  className="transition-colors hover:text-foreground"
                >
                  Terms &amp; Conditions
                </Link>
              </li>
            </ul>
          </div>

          {/* Contact Info */}
          <div className="space-y-3 lg:col-span-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
              Contact Us
            </h4>
            <ul className="space-y-2.5 text-sm text-muted-foreground">
              <li className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <span>Kolkata, West Bengal, India</span>
              </li>
              <li className="flex items-center gap-2.5">
                <Phone className="h-4 w-4 shrink-0 text-primary" />
                <a
                  href="tel:+919876543210"
                  className="transition-colors hover:text-foreground"
                >
                  +91 98765 43210
                </a>
              </li>
              <li className="flex items-center gap-2.5">
                <Mail className="h-4 w-4 shrink-0 text-primary" />
                <a
                  href="mailto:support@ucoder.in"
                  className="transition-colors hover:text-foreground"
                >
                  support@ucoder.in
                </a>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </footer>
  );
}
