import type { ReactNode } from "react";
import { getSiteSettings } from "@/features/settings/queries";

export async function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  const s = await getSiteSettings();
  return (
    <article className="container-page max-w-3xl py-10">
      <h1 className="font-display text-4xl font-semibold text-brand-950">{title}</h1>
      <p className="mt-2 text-sm text-fg-muted">Última atualização: {updated} · {s.legalName ?? s.brandName}{s.cnpj ? `, CNPJ ${s.cnpj}` : ""}</p>
      <div className="prose-legal mt-8 space-y-4 text-[0.95rem] leading-relaxed text-fg-muted [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-fg [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-fg">{children}</div>
      <p className="mt-10 rounded-card bg-surface-muted p-3 text-xs text-fg-subtle">Documento-modelo elaborado para a operação da plataforma. Deve ser revisado por assessoria jurídica e completado com razão social, CNPJ, endereço, Cadastur e encarregado de dados antes da operação comercial.</p>
    </article>
  );
}
