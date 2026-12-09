"use client";

import { useEffect, useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/sonner";
import { setForbiddenHandler } from "@/lib/api";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { RealtimeProvider } from "./RealtimeProvider";
import { useAuthStore } from "@/store/auth.store";

function RealtimeBridge({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuthStore();
  return (
    <RealtimeProvider isAuthenticated={!!user} onForceLogout={logout}>
      {children}
    </RealtimeProvider>
  );
}

export default function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false },
        },
      }),
  );

  useEffect(() => {
    setForbiddenHandler(() => {
      client.invalidateQueries({ queryKey: ["me"] });
    });
    return () => setForbiddenHandler(null);
  }, [client]);

  return (
    <QueryClientProvider client={client}>
      <RealtimeBridge>{children}</RealtimeBridge>
      <Toaster richColors position="top-right" />
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  );
}
