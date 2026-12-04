"use client";

import { Dialog } from "./dialog";
import { Loader2 } from "lucide-react";
import { useState } from "react";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  onConfirm: () => Promise<void>;
  confirmLabel?: string;
  variant?: "danger" | "default";
  /** Extra content shown under the description, e.g. an option checkbox. */
  children?: React.ReactNode;
  /** What's about to happen, as label and value pairs (amount, class…). */
  details?: { label: string; value: string }[];
}

/**
 * Above every other layer, so a confirmation opened from inside a dialog or
 * a student's window (antd Modal, z-index 1000) is in front of it.
 */
const CONFIRM_Z_INDEX = 1100;

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  onConfirm,
  confirmLabel = "Confirm",
  variant = "danger",
  children,
  details,
}: ConfirmDialogProps) {
  const [loading, setLoading] = useState(false);

  const handleConfirm = async () => {
    setLoading(true);
    try {
      await onConfirm();
    } finally {
      setLoading(false);
      onOpenChange(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      className="max-w-sm"
      zIndex={CONFIRM_Z_INDEX}
    >
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">{description}</p>
        {details && details.length > 0 && (
          <dl className="divide-y rounded-lg border text-sm">
            {details.map((d) => (
              <div
                key={d.label}
                className="flex items-start justify-between gap-4 px-3 py-2"
              >
                <dt className="text-muted-foreground">{d.label}</dt>
                <dd className="text-right font-medium">{d.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {children}
        <div className="flex gap-2 justify-end">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-9 px-4 border rounded-lg text-sm hover:bg-muted transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            autoFocus
            onClick={handleConfirm}
            disabled={loading}
            className={`h-9 px-4 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 disabled:opacity-60 ${
              variant === "danger"
                ? "bg-red-600 text-white hover:bg-red-700"
                : "bg-violet-600 text-white hover:bg-violet-700"
            }`}
          >
            {loading && <Loader2 className="w-3 h-3 animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
