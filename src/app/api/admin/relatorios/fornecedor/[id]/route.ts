import { requireStaff } from "@/lib/auth";
import { supplierSummaryText, toCsv } from "@/lib/domain/rules";
import { ok, route } from "@/lib/http";
import { adminDb } from "@/lib/supabase/admin";

// GET /api/admin/relatorios/fornecedor/<lote>[?formato=csv|texto] · quantidade por
// produto, tamanho e cor dos pedidos pagos, para fazer o pedido ao fornecedor.
export const GET = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requireStaff("produtos");
  const { id } = await ctx.params;
  const { data, error } = await adminDb()
    .from("lot_supplier_summary")
    .select("product, size, color, quantity")
    .eq("lot_id", id)
    .order("product");
  if (error) throw error;
  const rows = data ?? [];
  const formato = new URL(req.url).searchParams.get("formato");
  if (formato === "csv") {
    return new Response("﻿" + toCsv(rows.map((r) => ({ produto: r.product, tamanho: r.size, cor: r.color, quantidade: r.quantity }))), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="fornecedor-${id}.csv"` },
    });
  }
  if (formato === "texto") return new Response(supplierSummaryText(rows), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
  return ok({ itens: rows, total: rows.reduce((s, r) => s + r.quantity, 0) });
});
