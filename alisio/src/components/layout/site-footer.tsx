import Link from "next/link";
import { Lock, ShieldCheck } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { PRODUCT_NAV } from "@/components/layout/nav-items";
import { getSiteSettings } from "@/features/settings/queries";
import { NewsletterForm } from "@/features/marketing/components/newsletter-form";
import { CookiePreferencesLink } from "@/components/layout/cookie-preferences-link";

export async function SiteFooter() {
  const s = await getSiteSettings();
  const social = (s.social as Record<string, string> | null) ?? {};
  const cols = [
    { title: "Viaje", links: PRODUCT_NAV.map((i) => ({ href: i.href, label: i.label })) },
    { title: "Inspiração", links: [{ href: "/destinos", label: "Destinos" }, { href: "/ofertas", label: "Ofertas" }, { href: "/pacotes", label: "Monte seu pacote" }] },
    { title: "Atendimento", links: [{ href: "/ajuda", label: "Central de ajuda" }, { href: "/atendimento", label: "Fale conosco" }, { href: "/minhas-viagens", label: "Minhas viagens" }, { href: "/politica-de-cancelamento", label: "Cancelamentos e reembolsos" }] },
    { title: "Institucional", links: [{ href: "/sobre", label: "Sobre a Alísio" }, { href: "/termos", label: "Termos de uso" }, { href: "/privacidade", label: "Política de privacidade" }, { href: "/cookies", label: "Política de cookies" }] },
  ];
  return (
    <footer className="mt-16 bg-brand-950 text-white/80">
      <div className="container-page grid gap-10 py-12 lg:grid-cols-[1.2fr_2fr]">
        <div className="space-y-5">
          <Logo inverse />
          <p className="max-w-sm text-sm leading-relaxed">Passagens, hospedagens, pacotes e experiências com preço transparente, pagamento seguro e suporte do início ao fim da viagem.</p>
          <NewsletterForm />
          <div className="flex flex-wrap gap-3 text-xs">
            <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5"><Lock className="size-3.5" aria-hidden /> Pagamento protegido</span>
            <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5"><ShieldCheck className="size-3.5" aria-hidden /> Dados protegidos (LGPD)</span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-8 sm:grid-cols-4">
          {cols.map((c) => (
            <div key={c.title}>
              <h2 className="mb-3 text-sm font-semibold text-white">{c.title}</h2>
              <ul className="space-y-2 text-sm">
                {c.links.map((l) => (
                  <li key={l.href}><Link href={l.href} className="hover:text-white hover:underline">{l.label}</Link></li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="container-page flex flex-col gap-3 py-5 text-xs sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {new Date().getFullYear()} {s.legalName ?? s.brandName}
            {s.cnpj ? ` · CNPJ ${s.cnpj}` : ""}
            {s.cadastur ? ` · Cadastur ${s.cadastur}` : ""}
            {s.contactPhone ? ` · ${s.contactPhone}` : ""} · {s.contactEmail}
          </p>
          <div className="flex flex-wrap items-center gap-4">
            {Object.entries(social).filter(([, url]) => /^https:\/\//.test(url)).map(([name, url]) => (
              <a key={name} href={url} target="_blank" rel="noopener noreferrer" className="capitalize hover:text-white">{name}</a>
            ))}
            <CookiePreferencesLink />
          </div>
        </div>
      </div>
    </footer>
  );
}
