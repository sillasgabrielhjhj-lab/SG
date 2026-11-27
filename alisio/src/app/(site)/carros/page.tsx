import type { Metadata } from "next";
import { CarSearchForm } from "@/features/search/components/search-forms";
import { VerticalLanding } from "@/features/search/components/landing";

export const metadata: Metadata = { title: "Aluguel de carros", description: "Compare locadoras, categorias, câmbio, quilometragem, seguro e franquia antes de reservar seu carro.", alternates: { canonical: "/carros" } };

export default function CarsPage() {
  return <VerticalLanding eyebrow="Aluguel de carros" title="Liberdade para explorar no seu ritmo" subtitle="Retire no aeroporto ou na cidade e devolva onde for melhor. Compare categoria, câmbio, quilometragem, política de combustível, seguro e franquia." form={<CarSearchForm />} points={["Franquia e proteção informadas em cada oferta", "Indicação clara do que é pago online ou no balcão", "Idade mínima do motorista verificada na busca"]} />;
}
