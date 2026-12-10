import { requireUser } from "@/lib/auth";
import { subscribeSchema } from "@/lib/domain/schemas";
import { ok, parseBody, route } from "@/lib/http";
import { subscribe } from "@/lib/services/subscriptions";

// POST /api/socio/assinar · começa a assinatura e devolve o link do gateway
// para o aluno cadastrar o cartão ou o Pix automático.
export const POST = route(async (req: Request) => {
  const s = await requireUser();
  const input = await parseBody(req, subscribeSchema);
  return ok(await subscribe(s.person, input.plano, input.cpf), { status: 201 });
});
