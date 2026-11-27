"use client";

import { useState, useTransition } from "react";
import { Send } from "lucide-react";
import { subscribeNewsletterAction } from "@/features/marketing/actions";

export function NewsletterForm() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <form
      className="space-y-2"
      action={(fd) =>
        start(async () => {
          const r = await subscribeNewsletterAction(fd);
          setMsg(r.ok ? { ok: true, text: r.message ?? "Inscrição recebida." } : { ok: false, text: r.fieldErrors?.consent?.[0] ?? r.fieldErrors?.email?.[0] ?? r.error });
        })
      }
    >
      <label htmlFor="newsletter-email" className="text-sm font-semibold text-white">Receba ofertas e inspirações</label>
      <div className="flex max-w-sm overflow-hidden rounded-full bg-white/10 ring-1 ring-white/15 focus-within:ring-white/40">
        <input id="newsletter-email" name="email" type="email" required placeholder="seu@email.com" autoComplete="email" className="min-w-0 flex-1 bg-transparent px-4 py-2.5 text-sm text-white placeholder:text-white/50 focus:outline-none" />
        <button type="submit" disabled={pending} className="flex items-center gap-1.5 bg-coral-600 px-4 text-sm font-semibold text-white hover:bg-coral-700 disabled:opacity-60" aria-label="Inscrever">
          <Send className="size-4" aria-hidden />
        </button>
      </div>
      <label className="flex max-w-sm items-start gap-2 text-xs text-white/70">
        <input type="checkbox" name="consent" className="mt-0.5 accent-coral-600" /> Aceito receber e-mails promocionais. Posso cancelar a qualquer momento.
      </label>
      {msg ? <p role="status" className={msg.ok ? "text-xs text-success-50" : "text-xs text-coral-200"}>{msg.text}</p> : null}
    </form>
  );
}
