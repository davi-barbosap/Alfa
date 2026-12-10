import { ok, route } from "@/lib/http";
import { userDb } from "@/lib/supabase/server";

// GET /api/transparencia · página de transparência: receita por mês (produtos
// e sócios), taxas do gateway e número de sócios ativos. Só agregados.
export const GET = route(async () => {
  const db = await userDb();
  const { data, error } = await db.from("transparency_monthly").select("*").limit(24);
  if (error) throw error;
  return ok({ meses: data ?? [] }, { headers: { "Cache-Control": "public, s-maxage=3600" } });
});
