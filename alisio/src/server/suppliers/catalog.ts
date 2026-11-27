import type { Vertical } from "@/generated/prisma/enums";

/**
 * Catálogo de fornecedores conhecidos pela plataforma. `connector: true`
 * significa que há conector implementado; os demais são integrações que
 * dependem de contrato comercial e documentação privada do fornecedor —
 * aparecem no painel com a indicação do que precisa ser contratado.
 */
export type SupplierDefinition = {
  code: string;
  name: string;
  verticals: Vertical[];
  connector: boolean;
  requiresContract: boolean;
  docsUrl?: string;
  /** Variáveis de ambiente usadas como fallback das credenciais do cofre. */
  envCredentials?: Record<string, string>;
  notes: string;
};

export const SUPPLIER_CATALOG: SupplierDefinition[] = [
  {
    code: "demo",
    name: "Fornecedor de demonstração",
    verticals: ["FLIGHT", "HOTEL", "CAR", "ACTIVITY", "INSURANCE", "TRANSFER", "BUS", "CRUISE"],
    connector: true,
    requiresContract: false,
    notes: "Inventário simulado para desenvolvimento/homologação. Bloqueado automaticamente em produção.",
  },
  {
    code: "direct",
    name: "Inventário próprio (contratos diretos)",
    verticals: ["HOTEL", "ACTIVITY"],
    connector: true,
    requiresContract: false,
    notes: "Hotéis e passeios cadastrados no painel com disponibilidade e tarifas próprias.",
  },
  {
    code: "duffel",
    name: "Duffel",
    verticals: ["FLIGHT"],
    connector: true,
    requiresContract: false,
    docsUrl: "https://duffel.com/docs/api",
    envCredentials: { accessToken: "DUFFEL_ACCESS_TOKEN", webhookSecret: "DUFFEL_WEBHOOK_SECRET" },
    notes: "Cadastro self-service com token de teste. Emissão real exige conta verificada, saldo (balance) e acordo comercial com a Duffel.",
  },
  {
    code: "hotelbeds",
    name: "Hotelbeds (APItude)",
    verticals: ["HOTEL"],
    connector: true,
    requiresContract: true,
    docsUrl: "https://developer.hotelbeds.com",
    envCredentials: { apiKey: "HOTELBEDS_API_KEY", secret: "HOTELBEDS_SECRET" },
    notes: "Chave de avaliação gratuita (cota diária). Produção exige contrato e certificação do fluxo de reserva pela Hotelbeds.",
  },
  {
    code: "expedia-rapid",
    name: "Expedia Rapid API",
    verticals: ["HOTEL"],
    connector: false,
    requiresContract: true,
    docsUrl: "https://developers.expediagroup.com/docs/products/rapid",
    notes: "Acesso somente para parceiros aprovados pelo Expedia Group. Conector a implementar após aprovação e acesso à documentação de certificação.",
  },
  {
    code: "amadeus-enterprise",
    name: "Amadeus Enterprise",
    verticals: ["FLIGHT", "HOTEL"],
    connector: false,
    requiresContract: true,
    docsUrl: "https://developers.amadeus.com",
    notes: "O portal Self-Service foi descontinuado em 17/07/2026. Resta o acesso Enterprise, mediante contrato comercial com a Amadeus.",
  },
  {
    code: "car-rental-partner",
    name: "Distribuidor de locação de veículos",
    verticals: ["CAR"],
    connector: false,
    requiresContract: true,
    notes: "Ex.: CarTrawler, Rentcars ou APIs diretas de locadoras (Localiza, Movida, Unidas). Todas exigem contrato de afiliação.",
  },
  {
    code: "activities-partner",
    name: "Distribuidor de passeios e ingressos",
    verticals: ["ACTIVITY"],
    connector: false,
    requiresContract: true,
    notes: "Ex.: Hotelbeds Activities, Viator Partner API, GetYourGuide Partner API, Civitatis. Exigem cadastro de parceiro.",
  },
  {
    code: "insurance-partner",
    name: "Seguradora / distribuidor autorizado SUSEP",
    verticals: ["INSURANCE"],
    connector: false,
    requiresContract: true,
    notes: "A venda de seguro exige corretora registrada na SUSEP ou representação contratada com seguradora (ex.: Assist Card, Affinity, GTA).",
  },
  {
    code: "transfers-partner",
    name: "Distribuidor de transfers",
    verticals: ["TRANSFER"],
    connector: false,
    requiresContract: true,
    notes: "Ex.: Hotelbeds Transfers API, transportadoras locais. Exigem contrato.",
  },
  {
    code: "bus-partner",
    name: "Distribuidor de passagens rodoviárias",
    verticals: ["BUS"],
    connector: false,
    requiresContract: true,
    notes: "Ex.: ClickBus, Quero Passagem, Distribusion. Exigem contrato de parceria.",
  },
  {
    code: "cruise-partner",
    name: "Armadores / consolidadores de cruzeiros",
    verticals: ["CRUISE"],
    connector: false,
    requiresContract: true,
    notes: "Ex.: MSC, Costa (portais B2B para agências cadastradas). Exigem cadastro de agência e acordo comercial.",
  },
];
