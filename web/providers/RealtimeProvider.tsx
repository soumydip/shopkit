"use client";

import React, { createContext, useContext } from "react";
import { useRealtimeEvents } from "@/hooks/useRealtimeEvents";

interface RealtimeContextValue {
  isConnected: boolean;
}

const RealtimeContext = createContext<RealtimeContextValue>({
  isConnected: false,
});

export const useRealtimeStatus = () => useContext(RealtimeContext);

interface RealtimeProviderProps {
  isAuthenticated: boolean;
  onForceLogout?: () => void;
  children: React.ReactNode;
}

export function RealtimeProvider({
  isAuthenticated,
  onForceLogout,
  children,
}: RealtimeProviderProps) {
  const { isConnected } = useRealtimeEvents({
    enabled: isAuthenticated,
    onForceLogout,
  });

  return (
    <RealtimeContext.Provider value={{ isConnected }}>
      {children}
    </RealtimeContext.Provider>
  );
}
