import { audit } from "@/lib/audit";
import { requireStaff } from "@/lib/auth";
import { shipmentSchema } from "@/lib/domain/schemas";
import { sendEmail, templates } from "@/lib/email";
import { AppError } from "@/lib/errors";
import { ok, parseBody, route } from "@/lib/http";
import { adminDb } from "@/lib/supabase/admin";

// POST /api/admin/pedidos/<id>/envio { codigo_rastreio } · patrimônio registra a postagem.
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const s = await requireStaff("patrimonio");
  const { id } = await ctx.params;
  const { codigo_rastreio } = await parseBody(req, shipmentSchema);
  const db = adminDb();

  const { data: o } = await db
    .from("orders")
    .select("id, code, status, delivery_method, people(name, email), lots(status)")
    .eq("id", id)
    .maybeSingle();
  if (!o) throw new AppError("PEDIDO_NAO_ENCONTRADO");
  const order = o as unknown as { id: string; code: string; status: string; delivery_method: string; people: { name: string; email: string }; lots: { status: string } };
  // envio só depois da chegada do lote (regra do escopo)
  if (order.delivery_method !== "correios" || !["pago", "em_producao"].includes(order.status) || order.lots.status !== "disponivel_retirada") {
    throw new AppError("ACAO_INVALIDA", "Só pedidos pelos Correios, pagos, de lote que já chegou.");
  }

  await db
    .from("orders")
    .update({ status: "enviado", tracking_code: codigo_rastreio, shipped_at: new Date().toISOString() })
    .eq("id", id);
  await audit({ actor: s.person.id, action: "pedido.enviado", entity: "orders", entityId: id, before: { status: order.status }, after: { status: "enviado", codigo_rastreio } });
  await sendEmail(order.people.email, templates.pedidoEnviado({ nome: order.people.name, codigoPedido: order.code, rastreio: codigo_rastreio }));
  return ok({ enviado: true });
});
