import { waitlistSchema } from "@/lib/domain/schemas";
import { ok, parseBody, route } from "@/lib/http";
import { adminDb } from "@/lib/supabase/admin";

// POST /api/lista-de-espera · "Avise-me quando abrir" (lote) e
// "Entrar na lista de espera" (plano sócio). Não exige login.
export const POST = route(async (req: Request) => {
  const input = await parseBody(req, waitlistSchema);
  const { error } = await adminDb()
    .from("waitlist")
    .insert({ email: input.email.toLowerCase(), kind: input.tipo, product_id: input.produto_id ?? null });
  // e-mail repetido na mesma lista não é erro para quem se inscreve
  if (error && error.code !== "23505") throw error;
  return ok({ inscrito: true }, { status: 201 });
});
