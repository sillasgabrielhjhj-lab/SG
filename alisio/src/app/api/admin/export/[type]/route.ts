import { NextResponse } from "next/server";
import { db } from "@/server/db";
import { requirePermission } from "@/server/auth/guards";
import { audit } from "@/server/observability/audit";
import { errorResponse } from "@/server/http";

/** CSV com proteção contra injeção de fórmulas (=, +, -, @). */
function csv(rows: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  return "﻿" + rows.map((r) => r.map(esc).join(";")).join("\n");
}
const brl = (c: number) => (c / 100).toFixed(2).replace(".", ",");

export async function GET(request: Request, { params }: { params: Promise<{ type: string }> }) {
  try {
    const user = await requirePermission("admin:finance");
    const { type } = await params;
    const url = new URL(request.url);
    const from = new Date(`${url.searchParams.get("de") ?? new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)}T00:00:00-03:00`);
    const to = new Date(`${url.searchParams.get("ate") ?? new Date().toISOString().slice(0, 10)}T23:59:59-03:00`);
    let rows: (string | number | null)[][];
    if (type === "pagamentos") {
      const data = await db.payment.findMany({ where: { createdAt: { gte: from, lte: to } }, include: { order: { select: { number: true } } }, orderBy: { createdAt: "asc" } });
      rows = [["data", "reserva", "gateway", "id_gateway", "forma", "parcelas", "status", "valor", "reembolsado", "teste"], ...data.map((p) => [p.createdAt.toISOString(), p.order.number, p.provider, p.providerPaymentId, p.method, p.installments, p.status, brl(p.amountCents), brl(p.refundedCents), p.isSandbox ? "sim" : "não"])];
    } else if (type === "reembolsos") {
      const data = await db.refund.findMany({ where: { createdAt: { gte: from, lte: to } }, include: { order: { select: { number: true } } }, orderBy: { createdAt: "asc" } });
      rows = [["data", "reserva", "status", "valor", "motivo", "id_gateway"], ...data.map((r) => [r.createdAt.toISOString(), r.order.number, r.status, brl(r.amountCents), r.reason, r.providerRefundId])];
    } else if (type === "vendas") {
      const data = await db.orderItem.findMany({ where: { order: { paidAt: { gte: from, lte: to } } }, include: { order: { select: { number: true, paidAt: true, isDemo: true } }, supplier: { select: { name: true, commissionBps: true } } }, orderBy: { createdAt: "asc" } });
      rows = [["pago_em", "reserva", "servico", "titulo", "fornecedor", "localizador", "status", "valor_venda", "custo_moeda", "custo_valor", "comissao_estimada", "demo"], ...data.map((i) => { const o = i.snapshot as { price?: { originalCurrency?: string; originalAmount?: string } }; return [i.order.paidAt?.toISOString() ?? "", i.order.number, i.vertical, i.title, i.supplier?.name ?? i.providerCode, i.supplierReference, i.status, brl(i.priceCents), o.price?.originalCurrency ?? "", o.price?.originalAmount ?? "", brl(Math.round((i.priceCents * (i.supplier?.commissionBps ?? 0)) / 10000)), i.order.isDemo ? "sim" : "não"]; })];
    } else {
      return NextResponse.json({ error: "Tipo inválido." }, { status: 404 });
    }
    await audit({ actorId: user.id, action: "finance.exported", entityType: "Report", entityId: type, after: { from: from.toISOString(), to: to.toISOString() } });
    return new NextResponse(csv(rows), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${type}-${from.toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error, "admin.export");
  }
}
