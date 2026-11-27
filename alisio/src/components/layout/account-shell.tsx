import type { ReactNode } from "react";
import { AccountNav } from "@/components/layout/account-nav";

export function AccountShell({ children }: { children: ReactNode }) {
  return (
    <div className="container-page grid gap-6 py-6 lg:grid-cols-[15rem_1fr]">
      <aside className="lg:sticky lg:top-24 lg:self-start"><AccountNav /></aside>
      <div className="min-w-0 space-y-5">{children}</div>
    </div>
  );
}

export function PageTitle({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-3xl font-semibold text-brand-950">{title}</h1>
        {description ? <p className="mt-1 text-sm text-fg-muted">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}
