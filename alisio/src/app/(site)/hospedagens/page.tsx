import type { Metadata } from "next";
import { HotelSearchForm } from "@/features/search/components/search-forms";
import { VerticalLanding } from "@/features/search/components/landing";
import { listDestinations } from "@/features/catalog/queries";
import { DestinationCard, SectionTitle } from "@/components/travel/cards";

export const metadata: Metadata = { title: "Hotéis e hospedagens", description: "Hotéis, resorts, pousadas, hostels, apartamentos e casas de temporada com cancelamento grátis em muitas opções.", alternates: { canonical: "/hospedagens" } };

export default async function HotelsPage() {
  const destinations = (await listDestinations()).slice(0, 8);
  return (
    <VerticalLanding
      eyebrow="Hospedagens"
      title="O lugar certo para descansar"
      subtitle="Hotéis, resorts, pousadas, hostels, apartamentos e casas de temporada. Filtre por comodidades, avaliação e cancelamento grátis."
      form={<HotelSearchForm />}
      points={["Preço total da estadia com taxas, sem surpresas no check-out", "Política de cancelamento clara em cada tarifa", "Disponibilidade confirmada antes do pagamento"]}
    >
      <section className="container-page pb-8">
        <SectionTitle title="Onde se hospedar" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{destinations.map((d) => <DestinationCard key={d.id} d={d} />)}</div>
      </section>
    </VerticalLanding>
  );
}
