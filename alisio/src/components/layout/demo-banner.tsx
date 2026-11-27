import { FlaskConical } from "lucide-react";
import { env, isLiveEnvironment } from "@/server/env";
import { isSandboxPayments } from "@/server/providers/payments";

/** Faixa obrigatória fora de produção: tarifas simuladas e nenhuma cobrança real. */
export function DemoBanner() {
  if (isLiveEnvironment && !isSandboxPayments()) return null;
  const parts = [env.DEMO_SUPPLIERS_ENABLED ? "tarifas e disponibilidade de demonstração (itens marcados DEMO)" : null, isSandboxPayments() ? "pagamentos em modo de teste — nenhuma cobrança real" : null].filter(Boolean);
  if (!parts.length) return null;
  return (
    <div className="bg-sun-300 text-sun-900">
      <p className="container-page flex items-center justify-center gap-2 py-1.5 text-center text-xs font-semibold">
        <FlaskConical className="size-3.5 shrink-0" aria-hidden /> Ambiente de {env.APP_ENV === "staging" ? "homologação" : "demonstração"}: {parts.join(" · ")}.
      </p>
    </div>
  );
}
