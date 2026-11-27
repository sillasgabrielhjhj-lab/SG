import "server-only";
import type { JobHandler, JobType } from "@/server/jobs/queue";
import { expireOrder, fulfillOrder, cancelOrderItem } from "@/features/bookings/fulfillment";
import { deliverNotification } from "@/features/notifications/service";
import { checkPriceAlert } from "@/features/alerts/service";
import { sendCampaignBatch } from "@/features/marketing/campaigns";

/** Registro de handlers da fila assíncrona. */
export const JOB_HANDLERS: Partial<Record<JobType, JobHandler>> = {
  "booking.fulfill": (p) => fulfillOrder(String(p.orderId)),
  "booking.cancel_item": async (p) => {
    await cancelOrderItem({ itemId: String(p.itemId), actorId: (p.actorId as string) ?? undefined, reason: String(p.reason ?? "Solicitação") });
  },
  "order.expire": (p) => expireOrder(String(p.orderId)),
  "notification.send": (p) => deliverNotification(p),
  "price_alert.check": (p) => checkPriceAlert(String(p.alertId)),
  "campaign.send": (p) => sendCampaignBatch(String(p.campaignId)),
};
