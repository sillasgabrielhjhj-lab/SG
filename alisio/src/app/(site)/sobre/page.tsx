import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Sobre a Alísio", description: "Uma agência de viagens digital que reúne passagens, hospedagens e experiências com transparência.", alternates: { canonical: "/sobre" } };

export default function AboutPage() {
  return (
    <div>
      <section className="bg-hero py-16 text-white"><div className="container-page max-w-3xl"><h1 className="font-display text-5xl font-semibold">Viagem boa começa com confiança</h1><p className="mt-4 text-lg text-white/80">Alísio é o nome dos ventos constantes que guiaram navegadores pelos oceanos. Nossa missão é a mesma: levar você ao destino com segurança, previsibilidade e boas surpresas só na viagem — nunca no preço.</p></div></section>
      <section className="container-page grid max-w-5xl gap-6 py-12 md:grid-cols-3">
        {[["Transparência", "Preço final com taxas, bagagem e regras de cancelamento visíveis antes de pagar. Nada de economia inventada."], ["Confirmação real", "Cada serviço é confirmado diretamente com o fornecedor. Se algo falhar, o reembolso é automático."], ["Gente de verdade", "Atendimento com histórico de cada reserva e acompanhamento de alterações, cancelamentos e reembolsos."]].map(([t, d]) => (
          <div key={t} className="rounded-panel border border-line bg-surface p-6"><h2 className="font-display text-2xl font-semibold text-brand-950">{t}</h2><p className="mt-2 text-sm text-fg-muted">{d}</p></div>
        ))}
      </section>
      <section className="container-page max-w-3xl pb-12 text-center"><Link href="/" className="rounded-full bg-coral-600 px-6 py-3 font-semibold text-white">Planejar uma viagem</Link></section>
    </div>
  );
}
