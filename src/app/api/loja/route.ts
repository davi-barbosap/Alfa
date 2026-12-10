import { ok, route } from "@/lib/http";
import { userDb } from "@/lib/supabase/server";

// GET /api/loja · lotes à venda (abertos ou abrindo em breve) com produtos,
// tamanhos, preços e o contador de peças. Dados públicos.
export const GET = route(async () => {
  const db = await userDb();
  const { data: lots, error } = await db
    .from("lots")
    .select(
      `id, slug, name, description, opens_at, closes_at, min_pieces, max_pieces, pickup_location, pickup_schedule, member_early_access_hours,
       lot_offers(id, price_cents, member_price_cents, position,
         products(id, slug, name, description, category, size_chart, product_images(storage_path, alt, position), variants(id, size, color, active)),
         kits(id, slug, name, description, kit_items(quantity, products(id, name, variants(id, size, color, active)))))`,
    )
    .eq("status", "aberto")
    .gt("closes_at", new Date().toISOString())
    .order("closes_at");
  if (error) throw error;

  const { data: counters } = await db.from("lot_counters").select("lot_id, pieces_sold, pieces_reserved");
  const byLot = new Map((counters ?? []).map((c) => [c.lot_id, c]));

  return ok(
    { lotes: (lots ?? []).map((l) => ({ ...l, contador: byLot.get(l.id) ?? null })) },
    { headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" } },
  );
});
