import { primeiroNome } from "@/lib/email/templates";
import { verifyCard } from "@/lib/domain/member-card";
import { env } from "@/lib/env";
import { ok, route } from "@/lib/http";
import { adminDb } from "@/lib/supabase/admin";

// GET /api/socio/verificar/<token> · parceiro do clube de benefícios lê o QR
// da carteirinha e confere se o sócio está em dia. Mostra o mínimo:
// primeiro nome, número e situação. Nada de e-mail, telefone ou CPF.
export const GET = route(async (_req: Request, ctx: { params: Promise<{ token: string }> }) => {
  const { token } = await ctx.params;
  const claims = verifyCard(token, env().MEMBER_CARD_SECRET);
  if (!claims) return ok({ valida: false, motivo: "QR code inválido ou vencido. Peça para o sócio abrir a carteirinha de novo." });

  const db = adminDb();
  const { data: sub } = await db
    .from("subscriptions")
    .select("person_id, member_number, people(name), membership_plans(name)")
    .eq("id", claims.sub)
    .maybeSingle();
  if (!sub || sub.member_number !== claims.n) return ok({ valida: false, motivo: "Carteirinha não encontrada." });

  const { data: isMember } = await db.rpc("is_member", { p_person_id: sub.person_id });
  const s = sub as unknown as { member_number: number; people: { name: string }; membership_plans: { name: string } };
  return ok(
    {
      valida: !!isMember,
      socio: primeiroNome(s.people.name),
      numero: s.member_number,
      plano: s.membership_plans.name,
      ...(isMember ? {} : { motivo: "Assinatura suspensa ou cancelada." }),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
});
