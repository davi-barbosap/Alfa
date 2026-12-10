import { requireUser } from "@/lib/auth";
import { ok, route } from "@/lib/http";
import { userDb } from "@/lib/supabase/server";

// GET /api/socio/cupons · cupons de sócio para os eventos (ingresso vendido fora).
// As regras do banco só devolvem as linhas para quem é sócio em dia.
export const GET = route(async () => {
  await requireUser();
  const db = await userDb();
  const { data, error } = await db
    .from("event_member_coupons")
    .select("code, description, events(slug, name, starts_at, location, ticket_url, status)")
    .order("event_id");
  if (error) throw error;
  return ok({
    cupons: (data ?? []).filter((c) => (c.events as unknown as { status: string } | null)?.status === "publicado"),
  });
});
