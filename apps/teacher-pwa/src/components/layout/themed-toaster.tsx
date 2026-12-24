"use client";

import { useTheme } from "next-themes";
import { Toaster } from "sonner";

/** Toasts in the teacher's chosen light or dark mode (sonner defaults to light). */
export function ThemedToaster() {
  const { resolvedTheme } = useTheme();
  return (
    <Toaster
      richColors
      position="top-center"
      theme={resolvedTheme === "dark" ? "dark" : "light"}
    />
  );
}
