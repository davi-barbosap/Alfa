import { requireUser } from "@/lib/auth";
import { profileSchema } from "@/lib/domain/schemas";
import { ok, parseBody, route } from "@/lib/http";
import { adminDb } from "@/lib/supabase/admin";

// GET /api/me · dados do usuário logado, perfis na diretoria e se é sócio.
export const GET = route(async () => {
  const s = await requireUser();
  const { data: member } = await adminDb().rpc("is_member", { p_person_id: s.person.id });
  return ok({
    nome: s.person.name,
    email: s.person.email,
    whatsapp: s.person.whatsapp,
    periodo: s.person.period,
    aceita_comunicacoes: s.person.marketing_opt_in,
    perfis: s.roles,
    socio: !!member,
  });
});

// PATCH /api/me · o próprio aluno atualiza nome, WhatsApp, período e consentimento.
export const PATCH = route(async (req: Request) => {
  const s = await requireUser();
  const input = await parseBody(req, profileSchema);
  const update: Record<string, unknown> = {};
  if (input.nome) update.name = input.nome;
  if (input.whatsapp) update.whatsapp = input.whatsapp;
  if (input.periodo) update.period = input.periodo;
  if (input.aceita_comunicacoes !== undefined) {
    update.marketing_opt_in = input.aceita_comunicacoes;
    update.marketing_opt_in_at = input.aceita_comunicacoes ? new Date().toISOString() : null;
  }
  await adminDb().from("people").update(update).eq("id", s.person.id);
  return ok({ atualizado: true });
});
