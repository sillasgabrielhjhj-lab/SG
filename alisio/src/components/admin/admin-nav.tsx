"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export type AdminNavItem = { href: string; label: string; group: string };

export function AdminNav({ items }: { items: AdminNavItem[] }) {
  const path = usePathname();
  const groups = [...new Set(items.map((i) => i.group))];
  return (
    <nav aria-label="Administração" className="space-y-4">
      {groups.map((g) => (
        <div key={g}>
          <p className="px-3 pb-1 text-2xs font-semibold tracking-wider text-white/50 uppercase">{g}</p>
          {items.filter((i) => i.group === g).map((i) => {
            const active = i.href === "/admin" ? path === i.href : path.startsWith(i.href);
            return <Link key={i.href} href={i.href} aria-current={active ? "page" : undefined} className={cn("block rounded-field px-3 py-2 text-sm", active ? "bg-white/15 font-semibold text-white" : "text-white/75 hover:bg-white/10 hover:text-white")}>{i.label}</Link>;
          })}
        </div>
      ))}
    </nav>
  );
}
