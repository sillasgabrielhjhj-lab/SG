"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, ShoppingBag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { addToCartAction } from "@/features/cart/actions";

/** Adiciona uma oferta cotada ao carrinho (o servidor recupera o preço da busca em cache). */
export function AddToCartButton({ searchId, offerId, label = "Selecionar", goToCart = false, fullWidth, size = "md" }: { searchId: string; offerId: string; label?: string; goToCart?: boolean; fullWidth?: boolean; size?: "sm" | "md" | "lg" }) {
  const [pending, start] = useTransition();
  const [added, setAdded] = useState(false);
  const toast = useToast();
  const router = useRouter();
  return (
    <Button
      variant={added ? "secondary" : "accent"}
      size={size}
      fullWidth={fullWidth}
      loading={pending}
      leftIcon={added ? <Check className="size-4" aria-hidden /> : <ShoppingBag className="size-4" aria-hidden />}
      onClick={() =>
        start(async () => {
          const r = await addToCartAction({ searchId, offerId });
          if (!r.ok) return toast.error(r.error);
          setAdded(true);
          if (goToCart) return router.push("/carrinho");
          toast.success(r.message ?? "Adicionado.", { description: <Link href="/carrinho" className="font-semibold underline">Ver carrinho de viagem</Link> });
          router.refresh();
        })
      }
    >
      {added ? "No carrinho" : label}
    </Button>
  );
}
