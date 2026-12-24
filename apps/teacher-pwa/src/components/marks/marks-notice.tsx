import type { ReactNode } from "react";
import { Kori, type KoriPose } from "@schoolos/ui/kori";

/** A full-width message with Kori, for when there is nothing to mark. */
export function MarksNotice({
  pose,
  title,
  children,
}: Readonly<{ pose: KoriPose; title: string; children: ReactNode }>) {
  return (
    <div className="flex flex-col items-center px-8 py-14 text-center">
      <Kori pose={pose} width={160} />
      <p className="mt-3 text-sm font-semibold">{title}</p>
      <div className="mt-1 text-xs text-muted-foreground max-w-xs">
        {children}
      </div>
    </div>
  );
}
