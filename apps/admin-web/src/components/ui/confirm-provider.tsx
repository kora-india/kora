"use client";

import { createContext, useContext } from "react";
import { ConfigProvider } from "antd";
import { useConfirm, type ConfirmOptions } from "./use-confirm";

type Confirm = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Confirm | null>(null);

/** One confirmation dialog for the whole app; see useConfirmAction. */
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const { confirm, dialog, open } = useConfirm();
  return (
    <ConfirmContext.Provider value={confirm}>
      {/*
        An antd window (a student's details) keeps focus inside itself, and so
        does the confirmation; both at once pass focus back and forth until
        the browser gives up. While a confirmation is open, antd lets go.
      */}
      <ConfigProvider modal={{ focusable: { trap: !open } }}>
        {children}
      </ConfigProvider>
      {dialog}
    </ConfirmContext.Provider>
  );
}

/**
 * Asks before an important action: `if (!(await confirm({ ... }))) return;`.
 * Outside the provider (a test rendering one component) it asks the
 * browser, so the question is never skipped.
 */
export function useConfirmAction(): Confirm {
  const confirm = useContext(ConfirmContext);
  return (
    confirm ??
    (async (o: ConfirmOptions) =>
      typeof window !== "undefined" &&
      window.confirm(`${o.title}\n\n${o.description}`))
  );
}
