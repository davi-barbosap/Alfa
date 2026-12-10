import { audit } from "@/lib/audit";
import { requireStaff, type Person } from "@/lib/auth";
import { plantaoSchema } from "@/lib/domain/schemas";
import { ok, parseBody, route } from "@/lib/http";
import { createOrderAndCharge } from "@/lib/services/orders";
import { adminDb } from "@/lib/supabase/admin";

// POST /api/admin/plantao · venda presencial no plantão, no mesmo sistema.
// O diretor registra o pedido pelo e-mail do aluno e mostra o Pix na tela.
// Quando o aluno entrar no site com esse e-mail, o pedido aparece em "Meus pedidos".
export const POST = route(async (req: Request) => {
  const s = await requireStaff("produtos", "patrimonio", "financeiro");
  const input = await parseBody(req, plantaoSchema);
  const db = adminDb();
  const c = input.comprador;
  const email = c.email.toLowerCase();

  let { data: person } = await db.from("people").select("*").ilike("email", email).maybeSingle();
  if (!person) {
    const { data, error } = await db
      .from("people")
      .insert({ email, name: c.nome, whatsapp: c.whatsapp, period: c.periodo, cpf: c.cpf ?? null })
      .select("*")
      .single();
    if (error) throw error;
    person = data;
  }

  const result = await createOrderAndCharge({
    person: person as Person,
    lotId: input.lote_id,
    items: input.itens,
    delivery: "retirada",
    method: "pix",
    coupon: input.cupom,
    utm: { source: "plantao", medium: "presencial" },
    channel: "plantao",
    createdBy: s.person.id,
  });
  await audit({ actor: s.person.id, action: "pedido.plantao", entity: "orders", entityId: result.pedido.id, after: { codigo: result.pedido.codigo } });
  return ok(result, { status: 201 });
});
