import { requireUser } from "@/lib/auth";
import { ok, route } from "@/lib/http";
import { cancelOwnSubscription } from "@/lib/services/subscriptions";

// POST /api/socio/cancelar · o próprio sócio cancela, sem pedir a ninguém.
export const POST = route(async () => {
  const s = await requireUser();
  await cancelOwnSubscription(s.person);
  return ok({ cancelada: true });
});
