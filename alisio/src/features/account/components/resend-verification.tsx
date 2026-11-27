"use client";

import { useTransition } from "react";
import { MailWarning } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { resendVerificationAction } from "@/features/auth/actions";

export function ResendVerification() {
  const [pending, start] = useTransition();
  const toast = useToast();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-warning-600/30 bg-warning-50 p-4 text-sm text-warning-700">
      <span className="flex items-center gap-2"><MailWarning className="size-4" aria-hidden /> Confirme seu e-mail para receber vouchers e proteger sua conta.</span>
      <Button size="sm" variant="outline" loading={pending} onClick={() => start(async () => { const r = await resendVerificationAction(); if (r.ok) toast.success(r.message ?? "E-mail enviado."); else toast.error(r.error); })}>Reenviar e-mail</Button>
    </div>
  );
}
