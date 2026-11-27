/**
 * Seed idempotente.
 *  SEED_MODE=minimal (padrão em produção): configurações, fornecedores, aeroportos e destinos;
 *    administrador inicial via ADMIN_EMAIL + ADMIN_PASSWORD.
 *  SEED_MODE=demo: + contas de demonstração, inventário próprio DEMO (hotéis/passeios
 *    fictícios, sinalizados), cupom, regra de pacote, ofertas e banners.
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { hashPassword } from "../src/server/auth/password";
import { SUPPLIER_CATALOG } from "../src/server/suppliers/catalog";
import { AIRPORTS } from "./seed/airports";
import { DESTINATIONS } from "./seed/destinations";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const mode = process.env.SEED_MODE ?? (process.env.APP_ENV === "production" ? "minimal" : "demo");
if (mode === "demo" && process.env.APP_ENV === "production") throw new Error("SEED_MODE=demo é proibido em APP_ENV=production.");

const day = (offset: number) => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offset);
  return d;
};

async function base() {
  await db.siteSettings.upsert({ where: { id: "default" }, create: { id: "default" }, update: {} });
  for (const s of SUPPLIER_CATALOG) {
    const status = mode === "demo" && (s.code === "demo" || s.code === "direct") ? "ACTIVE" : s.code === "direct" ? "ACTIVE" : "INACTIVE";
    await db.supplier.upsert({
      where: { code: s.code },
      create: { code: s.code, name: s.name, verticals: s.verticals, status, environment: s.code === "demo" ? "SANDBOX" : s.code === "direct" ? "PRODUCTION" : "TEST", requiresContract: s.requiresContract, docsUrl: s.docsUrl, notes: s.notes },
      update: { name: s.name, verticals: s.verticals, requiresContract: s.requiresContract, docsUrl: s.docsUrl, notes: s.notes },
    });
  }
  for (const [iata, name, city, state, country, countryCode, lat, lng, timezone, isMajor] of AIRPORTS) {
    await db.airport.upsert({ where: { iata }, create: { iata, name, city, state, country, countryCode, lat, lng, timezone, isMajor: Boolean(isMajor) }, update: { name, city, state, country, countryCode, lat, lng, timezone, isMajor: Boolean(isMajor) } });
  }
  for (const [i, d] of DESTINATIONS.entries()) {
    const data = { name: d.name, state: d.state, country: d.country, countryCode: d.countryCode, scope: d.scope, summary: d.summary, description: d.description, artTheme: d.artTheme, airportIata: d.airportIata, lat: d.lat, lng: d.lng, tags: d.tags, bestSeason: d.bestSeason, featured: Boolean(d.featured), sort: i };
    await db.destination.upsert({ where: { slug: d.slug }, create: { slug: d.slug, ...data }, update: data });
  }
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    const email = process.env.ADMIN_EMAIL.toLowerCase();
    await db.user.upsert({ where: { email }, create: { email, name: "Administrador", role: "ADMIN", passwordHash: await hashPassword(process.env.ADMIN_PASSWORD), emailVerifiedAt: new Date() }, update: { role: "ADMIN" } });
  }
}

const DEMO_PASSWORD = "Alisio@2026";

type HotelSeed = { slug: string; name: string; dest: string; type: "HOTEL" | "RESORT" | "POUSADA" | "HOSTEL" | "APARTMENT" | "HOUSE"; stars: number; address: string; lat: number; lng: number; km: number; amenities: string[]; summary: string; rooms: [string, number, number, number, string, boolean][]; instant?: boolean };

const HOTELS: HotelSeed[] = [
  { slug: "orla-azul-copacabana", name: "Orla Azul Copacabana", dest: "rio-de-janeiro", type: "HOTEL", stars: 4, address: "Av. Atlântica (endereço fictício), Copacabana — Rio de Janeiro/RJ", lat: -22.97, lng: -43.18, km: 0.4, amenities: ["wifi", "breakfast", "pool", "gym", "air_conditioning", "restaurant"], summary: "Hotel de frente para o mar com piscina na cobertura.", rooms: [["Standard Vista Cidade", 2, 1, 52000, "1 cama queen", true], ["Superior Vista Mar", 2, 1, 69000, "1 cama king", true], ["Família", 4, 2, 89000, "2 camas de casal", true]] },
  { slug: "casa-santa-teresa", name: "Casa Santa Teresa", dest: "rio-de-janeiro", type: "POUSADA", stars: 3, address: "Rua fictícia, Santa Teresa — Rio de Janeiro/RJ", lat: -22.92, lng: -43.19, km: 2.1, amenities: ["wifi", "breakfast", "air_conditioning", "pet_friendly"], summary: "Pousada boutique em casarão histórico com vista para a baía.", rooms: [["Quarto Jardim", 2, 0, 38000, "1 cama de casal", true], ["Suíte Mirante", 2, 0, 54000, "1 cama queen", false]], instant: false },
  { slug: "solar-do-pelourinho", name: "Solar do Pelourinho", dest: "salvador", type: "POUSADA", stars: 4, address: "Largo fictício, Pelourinho — Salvador/BA", lat: -12.97, lng: -38.51, km: 0.3, amenities: ["wifi", "breakfast", "air_conditioning", "restaurant"], summary: "Casarão colonial restaurado no coração do centro histórico.", rooms: [["Standard Colonial", 2, 1, 34000, "1 cama de casal", true], ["Suíte Varanda", 3, 1, 48000, "1 cama king + 1 solteiro", true]] },
  { slug: "resort-dunas-de-itapua", name: "Resort Dunas de Itapuã", dest: "salvador", type: "RESORT", stars: 5, address: "Orla fictícia, Itapuã — Salvador/BA", lat: -12.95, lng: -38.36, km: 18, amenities: ["wifi", "breakfast", "pool", "parking", "gym", "air_conditioning", "restaurant"], summary: "Resort pé na areia com piscinas, spa e clube infantil.", rooms: [["Deluxe Jardim", 2, 2, 98000, "1 cama king", true], ["Bangalô Família", 4, 2, 145000, "2 camas queen", true]] },
  { slug: "lagoa-viva-floripa", name: "Lagoa Viva Floripa", dest: "florianopolis", type: "APARTMENT", stars: 3, address: "Rua fictícia, Lagoa da Conceição — Florianópolis/SC", lat: -27.6, lng: -48.47, km: 12, amenities: ["wifi", "parking", "air_conditioning", "pet_friendly"], summary: "Apartamentos com cozinha a poucos passos da Lagoa.", rooms: [["Studio", 2, 0, 31000, "1 cama de casal", true], ["Apartamento 2 quartos", 4, 2, 52000, "1 casal + 2 solteiro", true]] },
  { slug: "chale-serra-gramado", name: "Chalé da Serra", dest: "gramado", type: "HOUSE", stars: 4, address: "Estrada fictícia — Gramado/RS", lat: -29.38, lng: -50.88, km: 3.5, amenities: ["wifi", "breakfast", "parking"], summary: "Chalés com lareira e banheira, cercados de mata nativa.", rooms: [["Chalé Romântico", 2, 0, 72000, "1 cama king", true], ["Chalé Família", 4, 2, 95000, "1 casal + beliche", true]] },
  { slug: "hotel-cataratas-verde", name: "Hotel Cataratas Verde", dest: "foz-do-iguacu", type: "HOTEL", stars: 4, address: "Av. fictícia — Foz do Iguaçu/PR", lat: -25.54, lng: -54.58, km: 4, amenities: ["wifi", "breakfast", "pool", "parking", "air_conditioning", "restaurant"], summary: "Hotel com piscina e transfer opcional para as Cataratas.", rooms: [["Standard", 2, 1, 36000, "1 cama de casal", true], ["Luxo Família", 4, 2, 52000, "2 camas de casal", true]] },
  { slug: "alfama-house-lisboa", name: "Alfama House", dest: "lisboa", type: "HOTEL", stars: 4, address: "Rua fictícia, Alfama — Lisboa", lat: 38.71, lng: -9.13, km: 0.8, amenities: ["wifi", "breakfast", "air_conditioning"], summary: "Hotel de charme com terraço e vista para o Tejo.", rooms: [["Duplo Clássico", 2, 0, 82000, "1 cama de casal", true], ["Júnior Suíte Tejo", 3, 1, 118000, "1 cama king + sofá-cama", true]] },
];

type ActivitySeed = { slug: string; title: string; dest: string; category: "TOUR" | "CITY_TOUR" | "PARK" | "MUSEUM" | "EVENT" | "SHOW" | "ATTRACTION" | "GASTRONOMY" | "EXCURSION" | "ADVENTURE"; minutes: number; price: number; child?: number; meeting: string; summary: string; hours: number[]; capacity: number };

const ACTIVITIES: ActivitySeed[] = [
  { slug: "rio-city-tour-mirantes", title: "City tour pelos mirantes do Rio", dest: "rio-de-janeiro", category: "CITY_TOUR", minutes: 480, price: 28900, child: 19900, meeting: "Retirada em hotéis da Zona Sul", summary: "Roteiro guiado pelos principais mirantes e cartões-postais da cidade.", hours: [8], capacity: 18 },
  { slug: "rio-trilha-pedra-bonita", title: "Trilha guiada à Pedra Bonita", dest: "rio-de-janeiro", category: "ADVENTURE", minutes: 300, price: 17900, meeting: "Estacionamento da trilha (endereço enviado no voucher)", summary: "Trilha de nível moderado com vista panorâmica para São Conrado.", hours: [7], capacity: 12 },
  { slug: "rio-roteiro-gastronomico", title: "Roteiro gastronômico em Santa Teresa", dest: "rio-de-janeiro", category: "GASTRONOMY", minutes: 210, price: 24900, meeting: "Largo dos Guimarães, Santa Teresa", summary: "Degustação em bares e restaurantes tradicionais do bairro.", hours: [17], capacity: 14 },
  { slug: "salvador-pelourinho-historico", title: "Caminhada histórica pelo Pelourinho", dest: "salvador", category: "CITY_TOUR", minutes: 180, price: 9900, child: 4900, meeting: "Praça da Sé", summary: "Igrejas, casarões e histórias do centro histórico com guia local.", hours: [9, 15], capacity: 20 },
  { slug: "salvador-ilhas-baia", title: "Passeio de escuna pelas ilhas da Baía", dest: "salvador", category: "TOUR", minutes: 540, price: 18900, child: 9500, meeting: "Terminal Náutico", summary: "Escuna com paradas na Ilha dos Frades e em Itaparica.", hours: [8], capacity: 40 },
  { slug: "floripa-lagoa-sup", title: "Aula de stand up paddle na Lagoa", dest: "florianopolis", category: "ADVENTURE", minutes: 90, price: 12000, meeting: "Avenida das Rendeiras (escola parceira)", summary: "Aula para iniciantes com equipamento e instrutor.", hours: [8, 10, 16], capacity: 8 },
  { slug: "gramado-tour-uva-vinho", title: "Tour Uva e Vinho", dest: "gramado", category: "EXCURSION", minutes: 540, price: 21900, child: 15900, meeting: "Retirada em hotéis de Gramado e Canela", summary: "Vinícolas da Serra Gaúcha com degustação e almoço opcional.", hours: [8], capacity: 25 },
  { slug: "foz-cataratas-ingresso", title: "Parque Nacional do Iguaçu — ingresso com transfer", dest: "foz-do-iguacu", category: "PARK", minutes: 360, price: 23900, child: 17900, meeting: "Retirada no hotel", summary: "Transfer de ida e volta e ingresso para o lado brasileiro das Cataratas.", hours: [8, 13], capacity: 30 },
  { slug: "foz-itaipu-panoramica", title: "Itaipu — visita panorâmica", dest: "foz-do-iguacu", category: "ATTRACTION", minutes: 120, price: 6900, child: 3500, meeting: "Centro de Recepção de Visitantes", summary: "Visita guiada com vista da barragem e do vertedouro.", hours: [9, 11, 14, 16], capacity: 40 },
  { slug: "lisboa-sintra-dia", title: "Bate-volta a Sintra e Cascais", dest: "lisboa", category: "EXCURSION", minutes: 540, price: 42900, meeting: "Praça dos Restauradores", summary: "Palácios de Sintra, Cabo da Roca e a orla de Cascais em um dia.", hours: [9], capacity: 16 },
  { slug: "lisboa-fado-jantar", title: "Noite de fado com jantar em Alfama", dest: "lisboa", category: "SHOW", minutes: 150, price: 38900, meeting: "Casa de fado parceira em Alfama", summary: "Jantar típico com apresentação de fado ao vivo.", hours: [20], capacity: 30 },
];

async function demo() {
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const users: [string, string, "ADMIN" | "OPERATIONS" | "FINANCE" | "SUPPORT" | "MARKETING" | "CUSTOMER"][] = [
    ["admin@alisio.dev", "Ana Administradora", "ADMIN"],
    ["operacoes@alisio.dev", "Otávio Operações", "OPERATIONS"],
    ["financeiro@alisio.dev", "Fernanda Financeiro", "FINANCE"],
    ["atendimento@alisio.dev", "Sérgio Atendimento", "SUPPORT"],
    ["marketing@alisio.dev", "Mariana Marketing", "MARKETING"],
    ["cliente@alisio.dev", "Carla Cliente", "CUSTOMER"],
  ];
  for (const [email, name, role] of users) {
    await db.user.upsert({ where: { email }, create: { email, name, role, passwordHash, emailVerifiedAt: new Date(), phone: "11987654321" }, update: { role } });
  }
  const dest = new Map((await db.destination.findMany({ select: { id: true, slug: true } })).map((d) => [d.slug, d.id]));

  for (const h of HOTELS) {
    const hotel = await db.hotel.upsert({
      where: { slug: h.slug },
      create: { slug: h.slug, name: h.name, type: h.type, stars: h.stars, destinationId: dest.get(h.dest)!, address: h.address, lat: h.lat, lng: h.lng, distanceCenterKm: h.km, summary: h.summary, description: `${h.summary}\n\nPropriedade de DEMONSTRAÇÃO cadastrada para testar o fluxo completo de reserva do inventário próprio. Em produção, cadastre aqui os estabelecimentos contratados diretamente pela agência, com fotos licenciadas, tarifas e disponibilidade reais.`, amenities: h.amenities, images: [], cancellationPolicy: "Após o prazo gratuito, cobrança de 1 diária. Não comparecimento: cobrança integral.", houseRules: "Proibido fumar nas acomodações. Silêncio entre 22h e 8h. Documento com foto obrigatório no check-in.", instantConfirmation: h.instant ?? true, isDemo: true },
      update: {},
    });
    for (const [name, maxAdults, maxChildren, rate, beds, breakfast] of h.rooms) {
      let room = await db.room.findFirst({ where: { hotelId: hotel.id, name } });
      room ??= await db.room.create({ data: { hotelId: hotel.id, name, description: `${name} com ${beds}, enxoval completo, Wi-Fi e TV.`, maxAdults, maxChildren, beds, amenities: ["wifi", "tv", "air_conditioning"], breakfastIncluded: breakfast, baseRateCents: rate, freeCancellationDays: 3 } });
      const rows = Array.from({ length: 180 }, (_, i) => {
        const date = day(i);
        const weekend = [5, 6].includes(date.getUTCDay());
        return { roomId: room.id, date, allotment: 4, rateCents: weekend ? Math.round(rate * 1.15) : rate };
      });
      await db.roomInventory.createMany({ data: rows, skipDuplicates: true });
    }
  }

  for (const a of ACTIVITIES) {
    const activity = await db.activity.upsert({
      where: { slug: a.slug },
      create: { slug: a.slug, title: a.title, category: a.category, destinationId: dest.get(a.dest)!, summary: a.summary, description: `${a.summary}\n\nExperiência de DEMONSTRAÇÃO para testar o fluxo de reserva de passeios e ingressos do inventário próprio.`, durationMinutes: a.minutes, meetingPoint: a.meeting, images: [], included: ["Guia credenciado", "Seguro de acidentes pessoais"], rules: "Chegue com 15 minutos de antecedência. Crianças devem estar acompanhadas por um adulto.", languages: ["Português", "Espanhol", "Inglês"], adultPriceCents: a.price, childPriceCents: a.child ?? null, isDemo: true },
      update: {},
    });
    const sessions = [];
    for (let i = 1; i <= 60; i++) for (const hour of a.hours) sessions.push({ activityId: activity.id, startsAt: new Date(day(i).getTime() + (hour + (a.dest === "lisboa" ? 0 : 3)) * 3600000), capacity: a.capacity });
    await db.activitySession.createMany({ data: sessions, skipDuplicates: true });
  }

  await db.coupon.upsert({ where: { code: "BEMVINDO10" }, create: { code: "BEMVINDO10", description: "10% na primeira compra (até R$ 150)", type: "PERCENT", value: 10, maxDiscountCents: 15000, firstPurchaseOnly: true, perUserLimit: 1 }, update: {} });
  if (!(await db.bundleRule.count())) {
    await db.bundleRule.createMany({ data: [
      { name: "Pacote voo + hospedagem", requiredVerticals: ["FLIGHT", "HOTEL"], discountBps: 500, maxDiscountCents: 40000 },
      { name: "Pacote completo (voo + hospedagem + carro)", requiredVerticals: ["FLIGHT", "HOTEL", "CAR"], discountBps: 700, maxDiscountCents: 60000 },
    ] });
  }
  const deals: [string, string, string, string[], "HOTEL" | "FLIGHT" | "ACTIVITY", string][] = [
    ["ferias-em-salvador", "Férias em Salvador", "salvador", ["NATIONAL", "VACATION", "FAMILY"], "HOTEL", "/hospedagens/resultados?destino=salvador"],
    ["lua-de-mel-em-gramado", "Lua de mel na Serra Gaúcha", "gramado", ["NATIONAL", "HONEYMOON"], "HOTEL", "/hospedagens/resultados?destino=gramado"],
    ["cataratas-com-a-familia", "Cataratas do Iguaçu com a família", "foz-do-iguacu", ["NATIONAL", "FAMILY"], "ACTIVITY", "/passeios/resultados?destino=foz-do-iguacu"],
    ["lisboa-classica", "Lisboa clássica", "lisboa", ["INTERNATIONAL", "VACATION"], "HOTEL", "/hospedagens/resultados?destino=lisboa"],
    ["rio-ultima-hora", "Rio de Janeiro de última hora", "rio-de-janeiro", ["NATIONAL", "LAST_MINUTE", "HOTEL_DEALS"], "HOTEL", "/hospedagens/resultados?destino=rio-de-janeiro"],
  ];
  for (const [i, [slug, title, d, categories, vertical, searchUrl]] of deals.entries()) {
    await db.deal.upsert({
      where: { slug },
      create: { slug, title, subtitle: "Oferta de demonstração", description: "Oferta de DEMONSTRAÇÃO: o preço exibido é calculado em tempo real a partir da busca; não há preço “de/por” sem histórico comprovado.", categories: categories as never, vertical, destinationId: dest.get(d), searchUrl, terms: "Preços sujeitos à disponibilidade no momento da reserva. Cupom BEMVINDO10 válido na primeira compra.", isDemo: true, sort: i, validUntil: day(90) },
      update: {},
    });
  }
  if (!(await db.banner.count())) {
    await db.banner.createMany({ data: [
      { placement: "HOME_STRIP", title: "10% OFF na primeira viagem", subtitle: "Use o cupom BEMVINDO10 no checkout (até R$ 150).", linkUrl: "/ofertas", ctaLabel: "Ver ofertas", sort: 0 },
      { placement: "OFFERS", title: "Voo + hotel com desconto de pacote", subtitle: "Combine passagem e hospedagem no mesmo carrinho e ganhe 5% (até R$ 400).", linkUrl: "/pacotes", ctaLabel: "Montar pacote", sort: 0 },
    ] });
  }
  if (!(await db.loyaltyReward.count())) {
    await db.loyaltyReward.createMany({ data: [
      { name: "R$ 50 de desconto", description: "Cupom de R$ 50 em compras a partir de R$ 500.", pointsCost: 2500, discountType: "FIXED", discountValue: 5000, minOrderCents: 50000 },
      { name: "R$ 150 de desconto", description: "Cupom de R$ 150 em compras a partir de R$ 1.500.", pointsCost: 7000, discountType: "FIXED", discountValue: 15000, minOrderCents: 150000, minTier: "SILVER" },
    ] });
  }
}

async function main() {
  await base();
  if (mode === "demo") await demo();
  console.info(`Seed concluído (modo ${mode}).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
