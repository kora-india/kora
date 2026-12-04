"use client";

import { SessionProvider } from "next-auth/react";
import { Suspense } from "react";
import { TopLoader } from "@/components/layout/top-loader";
import { ConfirmProvider } from "@/components/ui/confirm-provider";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <Suspense fallback={null}>
        <TopLoader />
      </Suspense>
      <ConfirmProvider>{children}</ConfirmProvider>
    </SessionProvider>
  );
}
