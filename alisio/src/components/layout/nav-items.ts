import { Bus, BedDouble, Car, CarTaxiFront, Compass, Luggage, Plane, ShieldCheck, Ship, Tag, Ticket } from "lucide-react";

export const PRODUCT_NAV = [
  { href: "/passagens", label: "Passagens", icon: Plane, primary: true },
  { href: "/hospedagens", label: "Hospedagens", icon: BedDouble, primary: true },
  { href: "/pacotes", label: "Pacotes", icon: Luggage, primary: true },
  { href: "/carros", label: "Carros", icon: Car, primary: true },
  { href: "/passeios", label: "Passeios", icon: Compass, primary: true },
  { href: "/ingressos", label: "Ingressos", icon: Ticket, primary: false },
  { href: "/seguro-viagem", label: "Seguro viagem", icon: ShieldCheck, primary: false },
  { href: "/transfers", label: "Transfers", icon: CarTaxiFront, primary: false },
  { href: "/onibus", label: "Ônibus", icon: Bus, primary: false },
  { href: "/cruzeiros", label: "Cruzeiros", icon: Ship, primary: false },
  { href: "/ofertas", label: "Ofertas", icon: Tag, primary: true },
] as const;
