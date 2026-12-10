import { requireUser } from "@/lib/auth";
import { ORDER_STATUS_LABEL, type OrderStatus } from "@/lib/domain/rules";
import { AppError } from "@/lib/errors";
import { ok, route } from "@/lib/http";
import { userDb } from "@/lib/supabase/server";

// GET /api/me/pedidos/ALF-XXXXXX · detalhe do pedido com o Pix pendente (se houver).
export const GET = route(async (_req: Request, ctx: { params: Promise<{ codigo: string }> }) => {
  await requireUser();
  const { codigo } = await ctx.params;
  const db = await userDb();
  const { data: o } = await db
    .from("orders")
    .select(
      "id, code, status, subtotal_cents, discount_cents, shipping_cents, total_cents, delivery_method, shipping_address, pickup_code, tracking_code, created_at, paid_at, ready_at, delivered_at, expires_at, lots(name, pickup_location, pickup_schedule, pickup_deadline), order_items(quantity, description, unit_price_cents, line_total_cents), payments(method, status, pix_copy_paste, pix_qr_base64, checkout_url, expires_at)",
    )
    .eq("code", codigo.toUpperCase())
    .maybeSingle();
  if (!o) throw new AppError("PEDIDO_NAO_ENCONTRADO");
  return ok({
    ...o,
    status_texto: ORDER_STATUS_LABEL[o.status as OrderStatus],
    pickup_code: ["pago", "em_producao", "pronto_retirada"].includes(o.status) ? o.pickup_code : null,
    payments: o.status === "aguardando_pagamento" ? o.payments : (o.payments ?? []).map((p) => ({ method: p.method, status: p.status })),
  });
});
