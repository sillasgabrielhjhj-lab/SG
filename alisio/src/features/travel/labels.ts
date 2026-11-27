export const ACTIVITY_CATEGORY_LABELS: Record<string, string> = {
  TOUR: "Passeio",
  CITY_TOUR: "City tour",
  PARK: "Parque",
  MUSEUM: "Museu",
  EVENT: "Evento",
  SHOW: "Show",
  ATTRACTION: "Atração",
  GASTRONOMY: "Gastronomia",
  EXCURSION: "Excursão",
  ADVENTURE: "Aventura",
};

export const ORDER_STATUS_LABELS: Record<string, { label: string; tone: "neutral" | "brand" | "success" | "warning" | "danger" | "info" }> = {
  PENDING_PAYMENT: { label: "Aguardando pagamento", tone: "warning" },
  PROCESSING: { label: "Emitindo reservas", tone: "info" },
  CONFIRMED: { label: "Confirmada", tone: "success" },
  PARTIALLY_CONFIRMED: { label: "Confirmada parcialmente", tone: "warning" },
  FAILED: { label: "Não confirmada", tone: "danger" },
  CANCELLED: { label: "Cancelada", tone: "neutral" },
  EXPIRED: { label: "Expirada", tone: "neutral" },
  REFUNDED: { label: "Reembolsada", tone: "neutral" },
};

export const ITEM_STATUS_LABELS: Record<string, { label: string; tone: "neutral" | "brand" | "success" | "warning" | "danger" | "info" }> = {
  PENDING: { label: "Aguardando pagamento", tone: "warning" },
  BOOKING: { label: "Emitindo", tone: "info" },
  CONFIRMED: { label: "Confirmado", tone: "success" },
  ON_REQUEST: { label: "Sob consulta", tone: "warning" },
  FAILED: { label: "Não emitido", tone: "danger" },
  CANCEL_REQUESTED: { label: "Cancelamento solicitado", tone: "warning" },
  CANCELLED: { label: "Cancelado", tone: "neutral" },
  REFUNDED: { label: "Reembolsado", tone: "neutral" },
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  PENDING: "Pendente",
  AUTHORIZED: "Em análise",
  PAID: "Aprovado",
  FAILED: "Recusado",
  CANCELLED: "Cancelado",
  EXPIRED: "Expirado",
  REFUNDED: "Reembolsado",
  PARTIALLY_REFUNDED: "Reembolsado parcialmente",
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = { PIX: "PIX", CREDIT_CARD: "Cartão de crédito" };
