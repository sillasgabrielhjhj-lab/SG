"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { createPriceAlertAction } from "@/features/alerts/actions";

export function PriceAlertButton(props: { vertical: "FLIGHT" | "HOTEL"; origin?: string; destination: string; departDate: string; returnDate?: string; adults: number; loggedIn: boolean }) {
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);
  const toast = useToast();
  const pathname = usePathname();
  const sp = useSearchParams();
  if (!props.loggedIn) {
    return (
      <Link href={`/entrar?redirect=${encodeURIComponent(`${pathname}?${sp.toString()}`)}`} className="flex h-10 items-center gap-2 rounded-field border border-line-strong px-3 text-sm font-semibold text-brand-700 hover:border-brand-600">
        <BellRing className="size-4" aria-hidden /> Entre para criar alerta de preço
      </Link>
    );
  }
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={done}
      loading={pending}
      leftIcon={<BellRing className="size-4" aria-hidden />}
      onClick={() =>
        start(async () => {
          const { loggedIn: _l, ...input } = props;
          const r = await createPriceAlertAction(input);
          if (!r.ok) return toast.error(r.error);
          setDone(true);
          toast.success(r.message ?? "Alerta criado.");
        })
      }
    >
      {done ? "Alerta ativo" : "Avisar quando baixar"}
    </Button>
  );
}
