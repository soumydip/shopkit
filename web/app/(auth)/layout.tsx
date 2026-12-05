import { Suspense } from "react";
import { GuestOnly } from "@/components/auth/guards";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <Suspense fallback={null}>
        <GuestOnly>{children}</GuestOnly>
      </Suspense>
    </main>
  );
}