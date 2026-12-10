"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Shell } from "@/components/shell";
import { RosterProvider } from "@/lib/roster-context";

export function Providers({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/login") return <>{children}</>;
  return <RosterProvider><Shell>{children}</Shell></RosterProvider>;
}
