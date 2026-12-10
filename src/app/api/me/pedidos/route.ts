import { requireUser } from "@/lib/auth";
import { ORDER_STATUS_LABEL, type OrderStatus } from "@/lib/domain/rules";
import { ok, route } from "@/lib/http";
import { userDb } from "@/lib/supabase/server";

// GET /api/me/pedidos · "Meus pedidos". Lido com a sessão do aluno: as regras
// de acesso do banco garantem que ele só vê os próprios.
export const GET = route(async () => {
  await requireUser();
  const db = await userDb();
  const { data, error } = await db
    .from("orders")
    .select(
      "id, code, status, total_cents, delivery_method, pickup_code, tracking_code, created_at, paid_at, expires_at, lots(name, pickup_location, pickup_schedule, pickup_deadline), order_items(quantity, description, unit_price_cents)",
    )
    .order("created_at", { ascending: false });
  if (error) throw error;
  return ok({
    pedidos: (data ?? []).map((o) => ({
      ...o,
      status_texto: ORDER_STATUS_LABEL[o.status as OrderStatus],
      // o código só aparece depois de pago
      pickup_code: ["pago", "em_producao", "pronto_retirada"].includes(o.status) ? o.pickup_code : null,
    })),
  });
});
