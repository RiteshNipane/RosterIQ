"use client";

import type { ReactNode } from "react";
import { Shell } from "@/components/shell";
import { RosterProvider } from "@/lib/roster-context";

export function Providers({ children }: { children: ReactNode }) {
  return <RosterProvider><Shell>{children}</Shell></RosterProvider>;
}
