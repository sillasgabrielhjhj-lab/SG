"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PrintButton() {
  return <Button variant="outline" className="print:hidden" leftIcon={<Printer className="size-4" />} onClick={() => window.print()}>Imprimir ou salvar em PDF</Button>;
}
