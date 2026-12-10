import { requireUser } from "@/lib/auth";
import { ok, route } from "@/lib/http";
import { memberCard } from "@/lib/services/subscriptions";

// GET /api/socio/carteirinha · dados da carteirinha digital e o token do QR code.
export const GET = route(async () => {
  const s = await requireUser();
  return ok(await memberCard(s.person), { headers: { "Cache-Control": "private, no-store" } });
});
