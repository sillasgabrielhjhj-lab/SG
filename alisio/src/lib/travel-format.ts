/** Formatação de viagem (isomórfica). Horários de voos são locais de cada aeroporto. */
export const hhmm = (iso: string) => iso.slice(11, 16);

export function duration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h}h${m ? ` ${String(m).padStart(2, "0")}min` : ""}` : `${m}min`;
}

const dayFmt = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "short", timeZone: "UTC" });
const longFmt = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" });

/** "seg., 21 de dez." a partir de YYYY-MM-DD (ou ISO local). */
export const shortDay = (iso: string) => dayFmt.format(new Date(`${iso.slice(0, 10)}T12:00:00Z`)).replace(/\./g, "");
export const longDay = (iso: string) => longFmt.format(new Date(`${iso.slice(0, 10)}T12:00:00Z`));
export const brDate = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/** Dias de diferença entre partida e chegada (+1 no voo noturno). */
export function dayShift(departAt: string, arriveAt: string) {
  return Math.round((Date.parse(`${arriveAt.slice(0, 10)}T00:00:00Z`) - Date.parse(`${departAt.slice(0, 10)}T00:00:00Z`)) / 86400000);
}

export const stopsLabel = (n: number) => (n === 0 ? "Direto" : n === 1 ? "1 escala" : `${n} escalas`);
