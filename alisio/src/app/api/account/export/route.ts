import { NextResponse } from "next/server";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/guards";
import { audit } from "@/server/observability/audit";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { errorResponse } from "@/server/http";

/** Portabilidade (LGPD art. 18): exporta os dados pessoais do titular em JSON. */
export async function GET() {
  try {
    const user = await requireUser();
    await enforceRateLimit(`export:${user.id}`, 5, 3600);
    const data = await db.user.findUniqueOrThrow({
      where: { id: user.id },
      select: {
        email: true, name: true, phone: true, cpf: true, birthDate: true, marketingOptIn: true, createdAt: true, loyaltyPoints: true, loyaltyTier: true,
        addresses: true,
        travelers: { select: { firstName: true, lastName: true, birthDate: true, gender: true, nationality: true, documentType: true, documentLast4: true, documentExpiry: true } },
        orders: { select: { number: true, status: true, totalCents: true, createdAt: true, items: { select: { title: true, vertical: true, status: true, priceCents: true, startDate: true, endDate: true, supplierReference: true } } } },
        priceAlerts: true, favorites: true, notifications: { select: { title: true, body: true, createdAt: true } }, loyaltyTxs: true,
      },
    });
    await audit({ actorId: user.id, action: "privacy.data_exported", entityType: "User", entityId: user.id });
    return new NextResponse(JSON.stringify({ exportedAt: new Date().toISOString(), data }, null, 2), { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="meus-dados-alisio.json"`, "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error, "account.export");
  }
}
