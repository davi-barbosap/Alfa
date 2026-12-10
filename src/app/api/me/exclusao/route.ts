import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { ok, route } from "@/lib/http";
import { adminDb } from "@/lib/supabase/admin";

// POST /api/me/exclusao · LGPD: o aluno pede a exclusão dos próprios dados.
// Os dados pessoais são apagados; pedidos e pagamentos ficam (sem nome) pelo
// prazo da prestação de contas. A assinatura ativa, se houver, é cancelada antes.
export const POST = route(async () => {
  const s = await requireUser();
  const db = adminDb();
  const { data: live } = await db
    .from("subscriptions")
    .select("id")
    .eq("person_id", s.person.id)
    .in("status", ["pendente", "ativa", "inadimplente", "suspensa"])
    .maybeSingle();
  if (live) {
    const { cancelOwnSubscription } = await import("@/lib/services/subscriptions");
    await cancelOwnSubscription(s.person);
  }

  await db
    .from("people")
    .update({
      name: "Pessoa removida",
      email: `removido+${s.person.id}@invalido.local`,
      whatsapp: null,
      cpf: null,
      marketing_opt_in: false,
      marketing_opt_in_at: null,
      auth_user_id: null,
      anonymized_at: new Date().toISOString(),
    })
    .eq("id", s.person.id);
  await db.from("orders").update({ shipping_address: null }).eq("person_id", s.person.id).in("status", ["entregue", "enviado", "cancelado", "reembolsado"]);
  await db.from("waitlist").delete().ilike("email", s.person.email);
  await db.from("staff_roles").delete().eq("person_id", s.person.id);
  await db.auth.admin.deleteUser(s.user.id);
  await audit({ actor: null, action: "pessoa.exclusao_lgpd", entity: "people", entityId: s.person.id });
  return ok({ excluido: true });
});
