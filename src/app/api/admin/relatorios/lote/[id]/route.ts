import { requireStaff } from "@/lib/auth";
import { toCsv } from "@/lib/domain/rules";
import { AppError } from "@/lib/errors";
import { ok, route } from "@/lib/http";
import { adminDb } from "@/lib/supabase/admin";

// GET /api/admin/relatorios/lote/<id>[?formato=csv] · relatório financeiro do lote:
// bruto, descontos, frete, taxas do gateway, custo do fornecedor e margem,
// mais vendas por origem (UTM) e a lista de pedidos para conciliação.
export const GET = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requireStaff("financeiro");
  const { id } = await ctx.params;
  const db = adminDb();
  const [{ data: resumo }, { data: origens }, { data: pedidos }] = await Promise.all([
    db.from("lot_financial_report").select("*").eq("lot_id", id).maybeSingle(),
    db.from("sales_by_source").select("source, campaign, orders, revenue_cents").eq("lot_id", id),
    db
      .from("orders")
      .select("code, status, channel, total_cents, discount_cents, shipping_cents, paid_at, refunded_at, payments(provider_payment_id, method, status, gross_cents, fee_cents, net_cents)")
      .eq("lot_id", id)
      .in("status", ["pago", "em_producao", "pronto_retirada", "entregue", "enviado", "reembolsado"])
      .order("paid_at"),
  ]);
  if (!resumo) throw new AppError("LOTE_NAO_ENCONTRADO");

  if (new URL(req.url).searchParams.get("formato") === "csv") {
    const rows = (pedidos ?? []).flatMap((o) =>
      (o.payments?.length ? o.payments : [null]).map((p) => ({
        pedido: o.code,
        status: o.status,
        canal: o.channel,
        total: (o.total_cents / 100).toFixed(2).replace(".", ","),
        pago_em: o.paid_at ?? "",
        id_gateway: p?.provider_payment_id ?? "",
        metodo: p?.method ?? "",
        status_pagamento: p?.status ?? "",
        bruto: p ? (p.gross_cents / 100).toFixed(2).replace(".", ",") : "",
        taxa: p ? (p.fee_cents / 100).toFixed(2).replace(".", ",") : "",
        liquido: p ? (p.net_cents / 100).toFixed(2).replace(".", ",") : "",
      })),
    );
    return new Response("﻿" + toCsv(rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="relatorio-${resumo.lot_name.replace(/[^\w-]+/g, "-")}.csv"`,
      },
    });
  }
  return ok({ resumo, origens: origens ?? [], pedidos: pedidos ?? [] });
});
