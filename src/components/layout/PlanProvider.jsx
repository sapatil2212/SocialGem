"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { onAccountsChanged } from "@/lib/connect-client";
import { inWorkspace } from "@/lib/workspace-client";

const Context = createContext(null);

/**
 * The workspace's plan and how much of it is used, or null until it is known. The server is what
 * refuses; this is only so the dashboard can say so first. Check `enforced` before showing a limit.
 */
export const usePlan = () => useContext(Context);

export default function PlanProvider({ children }) {
  const [plan, setPlan] = useState(null);
  const pathname = usePathname();

  const load = useCallback(async () => {
    const res = await fetch(inWorkspace("/plan")).catch(() => null);
    const data = res?.ok ? await res.json().catch(() => null) : null;
    if (data) setPlan(data);
  }, []);

  // On every page change, so a post just scheduled is counted.
  useEffect(() => {
    const first = setTimeout(load, 0);
    return () => clearTimeout(first);
  }, [load, pathname]);

  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && load(), 120_000);
    const stop = onAccountsChanged(() => load());
    return () => {
      clearInterval(timer);
      stop();
    };
  }, [load]);

  return <Context.Provider value={plan}>{children}</Context.Provider>;
}
