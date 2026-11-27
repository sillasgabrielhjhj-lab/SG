import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-(--z-toast) focus:rounded-field focus:bg-white focus:px-4 focus:py-2 focus:font-semibold">Pular para o conteúdo</a>
      <SiteHeader />
      <main id="conteudo" className="min-h-[60vh]">{children}</main>
      <SiteFooter />
    </>
  );
}
