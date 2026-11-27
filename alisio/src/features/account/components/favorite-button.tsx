"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Heart } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { toggleFavoriteAction } from "@/features/account/actions";
import { cn } from "@/lib/utils";

export function FavoriteButton({ targetType, targetId, initial = false }: { targetType: "HOTEL" | "ACTIVITY" | "DESTINATION" | "DEAL"; targetId: string; initial?: boolean }) {
  const [fav, setFav] = useState(initial);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  return (
    <button
      type="button"
      aria-pressed={fav}
      aria-label={fav ? "Remover dos favoritos" : "Salvar nos favoritos"}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await toggleFavoriteAction({ targetType, targetId });
          if (!r.ok) {
            if (r.code === "UNAUTHENTICATED") return router.push(`/entrar?redirect=${encodeURIComponent(location.pathname)}`);
            return toast.error(r.error);
          }
          setFav(r.data.favorite);
          toast.success(r.message ?? "");
        })
      }
      className="flex size-11 items-center justify-center rounded-full border border-line-strong bg-surface hover:border-coral-600 focus-ring"
    >
      <Heart className={cn("size-5", fav ? "animate-heart fill-coral-600 text-coral-600" : "text-fg-muted")} />
    </button>
  );
}
