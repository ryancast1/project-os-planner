"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const tabs = [
  { href: "/weather", label: "Indoor" },
  { href: "/weather/outdoor", label: "Outdoor" },
];

export default function WeatherTabs() {
  const pathname = usePathname();

  return (
    <nav aria-label="Weather" className="shrink-0 border-t border-white/10 pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto grid max-w-md grid-cols-2">
        {tabs.map(({ href, label }) => (
          <Link
            key={href}
            href={href}
            replace
            aria-current={pathname === href ? "page" : undefined}
            className="group flex min-h-14 flex-col items-center justify-center gap-1.5 pt-2 text-sm font-semibold text-slate-400 hover:text-white aria-[current=page]:text-white"
          >
            {label}
            <span className="h-0.5 w-7 rounded-full group-aria-[current=page]:bg-white" />
          </Link>
        ))}
      </div>
    </nav>
  );
}
