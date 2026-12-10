import { requireUser } from "@/lib/auth";
import { checkoutSchema } from "@/lib/domain/schemas";
import { ok, parseBody, route } from "@/lib/http";
import { createOrderAndCharge } from "@/lib/services/orders";
import { adminDb } from "@/lib/supabase/admin";

// POST /api/checkout · cria o pedido e devolve o Pix (ou o link do cartão).
// Exige login. O preço vem do lote; o navegador só manda o que escolheu.
export const POST = route(async (req: Request) => {
  const session = await requireUser();
  const input = await parseBody(req, checkoutSchema);

  // atualiza os dados do comprador (período e WhatsApp segmentam calouro/veterano)
  const c = input.comprador;
  const update: Record<string, unknown> = { name: c.nome, whatsapp: c.whatsapp, period: c.periodo };
  if (c.cpf) update.cpf = c.cpf;
  if (c.aceita_comunicacoes && !session.person.marketing_opt_in) {
    update.marketing_opt_in = true;
    update.marketing_opt_in_at = new Date().toISOString();
  }
  const { data: person } = await adminDb().from("people").update(update).eq("id", session.person.id).select("*").single();

  const result = await createOrderAndCharge({
    person: person ?? session.person,
    lotId: input.lote_id,
    items: input.itens,
    delivery: input.recebimento,
    address: input.endereco,
    method: input.metodo,
    coupon: input.cupom,
    utm: input.utm,
    channel: "site",
  });
  return ok(result, { status: 201 });
});
