"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

type Result = { ok: true; message?: string; data?: unknown } | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

/**
 * Formulário genérico ligado a uma Server Action (createAction aceita FormData):
 * mostra toast, erros por campo e atualiza a página ao concluir.
 */
export function ActionForm({ action, children, submitLabel = "Salvar", className, resetOnSuccess, variant = "primary", onSuccess, confirm }: { action: (fd: FormData) => Promise<Result>; children: ReactNode; submitLabel?: string; className?: string; resetOnSuccess?: boolean; variant?: ButtonVariant; onSuccess?: (data: unknown) => void; confirm?: string }) {
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const toast = useToast();
  const router = useRouter();
  return (
    <form
      className={cn("space-y-3", className)}
      onSubmit={(e) => {
        e.preventDefault();
        if (confirm && !window.confirm(confirm)) return;
        const form = e.currentTarget;
        const fd = new FormData(form);
        start(async () => {
          const r = await action(fd);
          if (!r.ok) {
            setErrors(r.fieldErrors ?? {});
            toast.error(r.error);
            return;
          }
          setErrors({});
          if (r.message) toast.success(r.message);
          if (resetOnSuccess) form.reset();
          onSuccess?.(r.data);
          router.refresh();
        });
      }}
    >
      {children}
      {Object.keys(errors).length ? (
        <ul className="rounded-card bg-danger-50 p-3 text-xs text-danger-700" role="alert">
          {Object.entries(errors).map(([k, v]) => <li key={k}>{v[0]}</li>)}
        </ul>
      ) : null}
      <Button type="submit" variant={variant} loading={pending}>{submitLabel}</Button>
    </form>
  );
}

/** Botão que dispara uma Server Action com dados fixos. */
export function ActionButton({ action, payload, children, variant = "outline", size = "sm", confirm, className }: { action: (input: never) => Promise<Result>; payload: unknown; children: ReactNode; variant?: ButtonVariant; size?: "sm" | "md"; confirm?: string; className?: string }) {
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  return (
    <Button
      variant={variant}
      size={size}
      loading={pending}
      className={className}
      onClick={() => {
        if (confirm && !window.confirm(confirm)) return;
        start(async () => {
          const r = await (action as (i: unknown) => Promise<Result>)(payload);
          if (!r.ok) return toast.error(r.error);
          if (r.message) toast.success(r.message);
          router.refresh();
        });
      }}
    >
      {children}
    </Button>
  );
}

export const inputClass = "h-11 w-full rounded-field border border-line-strong bg-surface px-3 text-sm focus:border-brand-600 focus:shadow-focus focus:outline-none";
export const labelClass = "block text-xs font-semibold text-fg";
