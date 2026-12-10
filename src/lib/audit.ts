import "server-only";
import { adminDb } from "./supabase/admin";

// Registra no histórico tudo o que é feito pelo painel. Falha aqui não
// derruba a ação, mas fica no log do servidor.
export async function audit(entry: {
  actor: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
}) {
  const { error } = await adminDb().from("audit_log").insert({
    actor_person_id: entry.actor,
    action: entry.action,
    entity: entry.entity,
    entity_id: entry.entityId ?? null,
    before: entry.before ?? null,
    after: entry.after ?? null,
  });
  if (error) console.error("[audit] falhou ao registrar", entry.action, error.message);
}
