import Link from "next/link";
import { Lock } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { DemoBanner } from "@/components/layout/demo-banner";

export default function CheckoutLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="bg-brand-950 text-white">
        <DemoBanner />
        <div className="container-page flex h-16 items-center justify-between">
          <Link href="/" aria-label="Voltar para a página inicial"><Logo inverse /></Link>
          <span className="flex items-center gap-2 text-sm text-white/80"><Lock className="size-4" aria-hidden /> Compra segura</span>
        </div>
      </header>
      <main className="container-page py-6 sm:py-8">{children}</main>
    </>
  );
}
