"use client";

import { useState } from "react";
import { Ban, MessageSquare, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { ActionForm, inputClass, labelClass } from "@/components/forms/action-form";
import { cancelItemAction, requestChangeAction } from "@/features/account/actions";
import { submitReviewAction } from "@/features/account/review-actions";

export function TripItemActions({ orderNumber, itemId, canCancel, canReview }: { orderNumber: string; itemId: string; canCancel: boolean; canReview: boolean }) {
  const [open, setOpen] = useState<"cancel" | "change" | "review" | null>(null);
  const close = () => setOpen(null);
  return (
    <>
      <Button size="sm" variant="outline" leftIcon={<MessageSquare className="size-4" />} onClick={() => setOpen("change")}>Solicitar alteração / ajuda</Button>
      {canCancel ? <Button size="sm" variant="ghost" className="text-danger-700" leftIcon={<Ban className="size-4" />} onClick={() => setOpen("cancel")}>Cancelar serviço</Button> : null}
      {canReview ? <Button size="sm" variant="secondary" leftIcon={<Star className="size-4" />} onClick={() => setOpen("review")}>Avaliar</Button> : null}

      <Modal open={open === "cancel"} onClose={close} title="Cancelar este serviço" description="O cancelamento segue a política do fornecedor exibida na reserva. O reembolso, quando houver, é proporcional ao valor devolvido pelo fornecedor.">
        <ActionForm action={cancelItemAction} submitLabel="Confirmar cancelamento" variant="danger" confirm="Tem certeza? Esta ação não pode ser desfeita." onSuccess={close}>
          <input type="hidden" name="itemId" value={itemId} />
          <label className={labelClass}>Motivo<textarea name="reason" required minLength={3} rows={3} className={`${inputClass} h-auto py-2`} /></label>
        </ActionForm>
      </Modal>
      <Modal open={open === "change"} onClose={close} title="Solicitar alteração ou ajuda" description="Abriremos um chamado com a equipe de atendimento, que verifica as regras do fornecedor (alterações podem ter multa e diferença tarifária).">
        <ActionForm action={requestChangeAction} submitLabel="Abrir chamado" onSuccess={close}>
          <input type="hidden" name="orderNumber" value={orderNumber} />
          <input type="hidden" name="itemId" value={itemId} />
          <label className={labelClass}>Assunto<select name="category" className={inputClass}><option value="BOOKING_CHANGE">Alterar datas, nomes ou serviço</option><option value="CANCELLATION">Cancelamento assistido</option><option value="REFUND">Reembolso</option><option value="COMPLAINT">Reclamação</option><option value="GENERAL">Outra dúvida</option></select></label>
          <label className={labelClass}>Descreva o que precisa<textarea name="message" required minLength={10} rows={4} className={`${inputClass} h-auto py-2`} /></label>
        </ActionForm>
      </Modal>
      <Modal open={open === "review"} onClose={close} title="Como foi a experiência?">
        <ActionForm action={submitReviewAction} submitLabel="Enviar avaliação" onSuccess={close}>
          <input type="hidden" name="itemId" value={itemId} />
          <label className={labelClass}>Nota<select name="rating" defaultValue="5" className={inputClass}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} — {["", "Ruim", "Regular", "Boa", "Muito boa", "Excelente"][n]}</option>)}</select></label>
          <label className={labelClass}>Título (opcional)<input name="title" maxLength={120} className={inputClass} /></label>
          <label className={labelClass}>Comentário<textarea name="body" required minLength={10} rows={4} className={`${inputClass} h-auto py-2`} /></label>
        </ActionForm>
      </Modal>
    </>
  );
}
