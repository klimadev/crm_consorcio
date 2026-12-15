"use client";

import { usePathname } from "next/navigation";

/** Mantido apenas para compatibilidade de import; a página atual é monolítica (Lab Chat). */
export function useLaboratorio() {
  const pathname = usePathname();
  return { features: [], pathname };
}
