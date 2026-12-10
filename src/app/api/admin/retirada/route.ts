import { audit } from "@/lib/audit";
import { requireStaff } from "@/lib/auth";
import { normalizePickupCode } from "@/lib/domain/rules";
import { pickupSchema } from "@/lib/domain/schemas";
import { AppError, fromDbError } from "@/lib/errors";
import { ok, parseBody, route } from "@/lib/http";
import { adminDb } from "@/lib/supabase/admin";

// GET /api/admin/retirada?codigo=XXXXXX · patrimônio confere os itens antes de entregar.
export const GET = route(async (req: Request) => {
  await requireStaff("patrimonio");
  const code = normalizePickupCode(new URL(req.url).searchParams.get("codigo") ?? "");
  if (code.length < 4) throw new AppError("DADOS_INVALIDOS", "Informe o código.");
  const { data } = await adminDb()
    .from("orders")
    .select("code, status, delivered_at, people(name, period), lots(name), order_items(quantity, description, order_item_parts(quantity, variants(size, color, products(name))))")
    .eq("pickup_code", code)
    .maybeSingle();
  if (!data) throw new AppError("CODIGO_INVALIDO");
  return ok({ pedido: data, pode_entregar: data.status === "pronto_retirada" });
});

// POST /api/admin/retirada { codigo } · confirma a entrega (fica registrado quem entregou e quando).
export const POST = route(async (req: Request) => {
  const s = await requireStaff("patrimonio");
  const { codigo } = await parseBody(req, pickupSchema);
  const { data, error } = await adminDb().rpc("confirm_pickup", {
    p_pickup_code: normalizePickupCode(codigo),
    p_staff_person_id: s.person.id,
  });
  if (error) throw fromDbError(error);
  await audit({ actor: s.person.id, action: "pedido.entregue", entity: "orders", entityId: data.id, after: { status: "entregue" } });
  return ok({ entregue: true, pedido: data.code, entregue_em: data.delivered_at });
});
