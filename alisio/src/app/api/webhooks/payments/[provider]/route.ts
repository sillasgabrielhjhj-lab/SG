import { after, NextResponse } from "next/server";
import { processPaymentWebhook } from "@/features/payments/webhook.server";
import { processJobs } from "@/server/jobs/queue";
import { JOB_HANDLERS } from "@/server/jobs/handlers";
import { errorResponse } from "@/server/http";

/**
 * Webhook dos gateways (Stripe, Mercado Pago, dev). Assinatura validada pelo
 * gateway; status confirmado no provedor; idempotente por evento.
 * Após responder, processa a emissão das reservas sem esperar o cron.
 */
export async function POST(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  try {
    const { provider } = await params;
    const rawBody = await request.text();
    const result = await processPaymentWebhook(provider, { headers: request.headers, rawBody, url: request.url });
    if (result.status === 200) after(() => processJobs(JOB_HANDLERS, { limit: 10, types: ["booking.fulfill", "notification.send"] }).then(() => undefined));
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    return errorResponse(error, "webhook.payments");
  }
}
