import { ok, route } from "@/lib/http";
import { handleWebhook } from "@/lib/services/webhooks";

// POST /api/webhooks/pagamentos · notificações do gateway.
// Lê o corpo cru (a assinatura é calculada sobre ele, byte a byte).
export const POST = route(async (req: Request) => {
  const raw = await req.text();
  const result = await handleWebhook(raw, req.headers);
  return ok(result);
});
