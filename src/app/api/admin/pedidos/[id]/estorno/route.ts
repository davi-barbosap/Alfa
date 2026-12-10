import { requireStaff } from "@/lib/auth";
import { refundSchema } from "@/lib/domain/schemas";
import { ok, parseBody, route } from "@/lib/http";
import { refundOrder } from "@/lib/services/orders";

// POST /api/admin/pedidos/<id>/estorno { motivo } · só o financeiro (com verificação em duas etapas).
export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const s = await requireStaff("financeiro");
  const { id } = await ctx.params;
  const { motivo } = await parseBody(req, refundSchema);
  await refundOrder(id, s.person.id, motivo);
  return ok({ estornado: true });
});
