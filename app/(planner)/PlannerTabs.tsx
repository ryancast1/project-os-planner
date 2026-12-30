"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useState, type ReactNode } from "react";
import clsx from "clsx";

export const PlannerTabSlot = createContext<HTMLDivElement | null>(null);

export default function PlannerTabs({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const pathname = usePathname();

  const tabs = [
    { href: "/", label: "Home" },
    { href: "/planner", label: "Planner" },
    { href: "/goals", label: "Goals" },
    { href: "/habits", label: "Habits" },
    { href: "/calendar", label: "Calendar" },
  ] as const;

  const [homeTab, ...otherTabs] = tabs;

  const navigation = (
    <nav
      className={clsx(
        "fixed inset-x-0 bottom-0 z-[80] border-t border-neutral-800 bg-neutral-950/95",
        "backdrop-blur supports-[backdrop-filter]:bg-neutral-950/70"
      )}
      aria-label="Planner tabs"
    >
      <div className="mx-auto grid max-w-6xl grid-flow-col grid-cols-[0.85fr_12px_repeat(4,1fr)] items-stretch gap-1 px-3 pb-[calc(env(safe-area-inset-bottom)+10px)] pt-1">
        {/* Home */}
        {(() => {
          const active = pathname === homeTab.href;
          return (
            <Link
              href={homeTab.href}
              className={clsx(
                "flex flex-col items-center justify-center py-4 min-h-[56px] rounded-xl",
                active ? "text-neutral-50" : "text-neutral-400"
              )}
              aria-current={active ? "page" : undefined}
            >
              <span className="text-[13px] font-semibold">{homeTab.label}</span>
              <span
                className={clsx(
                  "mt-1 h-0.5 w-6 rounded-full",
                  active ? "bg-neutral-50" : "bg-transparent"
                )}
              />
            </Link>
          );
        })()}

        {/* Separator */}
        <div className="flex items-center justify-center">
          <div className="h-8 w-px bg-neutral-800/80" />
        </div>

        {/* Other tabs */}
        {otherTabs.map((t) => {
          const active = pathname === t.href;
          return (
            <Link
              key={t.href}
              href={t.href}
              className={clsx(
                "flex flex-col items-center justify-center py-4 min-h-[56px] rounded-xl",
                active ? "text-neutral-50" : "text-neutral-400"
              )}
              aria-current={active ? "page" : undefined}
            >
              <span className="text-[13px] font-semibold">{t.label}</span>
              <span
                className={clsx(
                  "mt-1 h-0.5 w-6 rounded-full",
                  active ? "bg-neutral-50" : "bg-transparent"
                )}
              />
            </Link>
          );
        })}
        <div ref={setSlot} className="self-center empty:hidden" />
      </div>
    </nav>
  );

  return (
    <PlannerTabSlot.Provider value={slot}>
      {children}
      {navigation}
    </PlannerTabSlot.Provider>
  );
}
