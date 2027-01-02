import type { ReactNode } from "react";
import { SiteAnalytics } from "@/components/site-analytics";

export default function RegisterLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <>
      {children}
      <SiteAnalytics />
    </>
  );
}
