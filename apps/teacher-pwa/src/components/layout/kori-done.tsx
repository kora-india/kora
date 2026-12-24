"use client";

import { useEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { Kori } from "@schoolos/ui/kori";

/**
 * Kori's "done" moment, shown once a whole job is finished: a class's
 * attendance for the day, or a section's marks. Celebrate only finished work.
 */
export function KoriDone({
  title,
  detail,
  children,
  primary,
  secondary,
}: Readonly<{
  title: string;
  detail: string;
  /** The counts that sum up the job, as small chips. */
  children?: ReactNode;
  primary: {
    label: string;
    busyLabel?: string;
    busy?: boolean;
    onClick: () => void;
  };
  secondary?: { label: string; href: string };
}>) {
  const reduceMotion = useReducedMotion();
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);

  return (
    <div className="max-w-lg mx-auto min-h-[75dvh] flex flex-col items-center justify-center px-6 py-10 text-center">
      <motion.div
        initial={reduceMotion ? false : { y: 24, rotate: -10, scale: 0.9 }}
        animate={{ y: 0, rotate: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 16 }}
      >
        <Kori pose="celebrate" width={200} />
      </motion.div>
      <h1
        ref={headingRef}
        tabIndex={-1}
        className="mt-4 text-xl font-bold outline-none"
      >
        {title}
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">{detail}</p>
      {children && <div className="flex gap-2 mt-4">{children}</div>}
      <div className="w-full max-w-xs mt-8 space-y-2">
        <button
          onClick={primary.onClick}
          disabled={primary.busy}
          className="w-full py-3.5 bg-violet-600 text-white rounded-2xl font-semibold text-sm hover:bg-violet-700 transition-colors active:scale-[0.98] disabled:opacity-50"
        >
          {primary.busy ? (primary.busyLabel ?? primary.label) : primary.label}
        </button>
        {secondary && (
          <Link
            href={secondary.href}
            className="block w-full py-3 rounded-2xl text-sm font-semibold text-violet-700 dark:text-violet-300 hover:bg-muted transition-colors"
          >
            {secondary.label}
          </Link>
        )}
      </div>
    </div>
  );
}

/** A count chip for KoriDone: green for good, red for absent. */
export function DoneChip({
  tone,
  icon,
  children,
}: Readonly<{
  tone: "good" | "bad" | "plain";
  icon?: ReactNode;
  children: ReactNode;
}>) {
  const tones = {
    good: "bg-green-50 dark:bg-green-950/40 text-green-700 dark:text-green-400",
    bad: "bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400",
    plain: "bg-muted text-muted-foreground",
  };
  return (
    <span
      className={`flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold ${tones[tone]}`}
    >
      {icon}
      {children}
    </span>
  );
}
