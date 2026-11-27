"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ITEMS = [
  ["/minha-conta", "Resumo"],
  ["/minhas-viagens", "Minhas viagens"],
  ["/minha-conta/pagamentos", "Pagamentos e reembolsos"],
  ["/minha-conta/viajantes", "Viajantes frequentes"],
  ["/minha-conta/alertas", "Alertas de preço"],
  ["/minha-conta/favoritos", "Favoritos"],
  ["/minha-conta/cupons", "Cupons"],
  ["/minha-conta/fidelidade", "Fidelidade"],
  ["/minha-conta/notificacoes", "Notificações"],
  ["/atendimento", "Atendimento"],
  ["/minha-conta/dados", "Dados pessoais"],
  ["/minha-conta/seguranca", "Segurança"],
  ["/minha-conta/privacidade", "Privacidade (LGPD)"],
] as const;

export function AccountNav() {
  const path = usePathname();
  return (
    <nav aria-label="Minha conta" className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-2 scrollbar-none lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
      {ITEMS.map(([href, label]) => {
        const active = href === "/minha-conta" ? path === href : path.startsWith(href);
        return <Link key={href} href={href} aria-current={active ? "page" : undefined} className={cn("shrink-0 rounded-field px-3 py-2 text-sm font-medium focus-ring", active ? "bg-brand-700 text-white" : "text-fg-muted hover:bg-surface-muted hover:text-fg")}>{label}</Link>;
      })}
    </nav>
  );
}
