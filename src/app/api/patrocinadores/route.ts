import { ok, route } from "@/lib/http";
import { userDb } from "@/lib/supabase/server";

// GET /api/patrocinadores · vitrine pública e link do mídia kit.
// Valor de contrato e contato do patrocinador nunca saem por aqui.
export const GET = route(async () => {
  const db = await userDb();
  const [{ data: sponsors, error }, { data: kit }] = await Promise.all([
    db.from("public_sponsors").select("*"),
    db.from("app_settings").select("value").eq("key", "media_kit_url").maybeSingle(),
  ]);
  if (error) throw error;
  return ok(
    { patrocinadores: sponsors ?? [], midia_kit: (kit?.value as string | null) ?? null },
    { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } },
  );
});
