import { randomUUID } from "node:crypto";
import { z } from "zod";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { ok, parseBody, route } from "@/lib/http";
import { sign } from "@/lib/payments/signature";
import { SIGNATURE_HEADER, testPixFee } from "@/lib/payments/test-provider";
import { handleWebhook } from "@/lib/services/webhooks";
import { adminDb } from "@/lib/supabase/admin";

// POST /api/dev/simular-pagamento · SÓ EM DESENVOLVIMENTO, com PAYMENT_PROVIDER=teste.
// Simula o gateway avisando que um pedido foi pago (ou que a assinatura foi
// paga / falhou), passando pelo mesmo caminho do webhook real.
//   { "pedido": "ALF-XXXXXX" }                      → Pix aprovado
//   { "pedido": "ALF-XXXXXX", "status": "recusado" }
//   { "assinatura": "<uuid>", "evento": "paga" | "falhou" | "cancelada" }
const schema = z.union([
  z.object({ pedido: z.string().min(4), status: z.enum(["aprovado", "recusado", "estornado"]).default("aprovado") }),
  z.object({ assinatura: z.string().uuid(), evento: z.enum(["paga", "falhou", "cancelada"]).default("paga") }),
]);

export const POST = route(async (req: Request) => {
  const e = env();
  if (process.env.NODE_ENV === "production" || e.PAYMENT_PROVIDER !== "teste") throw new AppError("NAO_ENCONTRADO");
  const input = await parseBody(req, schema);
  const db = adminDb();
  let payload: Record<string, unknown>;

  if ("pedido" in input) {
    const { data: o } = await db
      .from("orders")
      .select("id, total_cents, payments(provider_payment_id, method)")
      .eq("code", input.pedido.toUpperCase())
      .maybeSingle();
    if (!o) throw new AppError("PEDIDO_NAO_ENCONTRADO");
    const pay = o.payments?.[0];
    payload = {
      kind: "payment",
      id: `evt_${randomUUID()}`,
      provider_payment_id: pay?.provider_payment_id ?? `teste_pay_${randomUUID()}`,
      target: "order",
      reference: o.id,
      status: input.status,
      method: pay?.method ?? "pix",
      gross_cents: o.total_cents,
      fee_cents: testPixFee(o.total_cents),
      paid_at: input.status === "aprovado" ? new Date().toISOString() : null,
    };
  } else {
    const { data: s } = await db
      .from("subscriptions")
      .select("id, provider_subscription_id, membership_plans(price_cents, interval)")
      .eq("id", input.assinatura)
      .maybeSingle();
    if (!s) throw new AppError("ASSINATURA_NAO_ENCONTRADA");
    const plan = s.membership_plans as unknown as { price_cents: number; interval: "mensal" | "anual" };
    const end = new Date();
    end.setMonth(end.getMonth() + (plan.interval === "anual" ? 12 : 1));
    if (input.evento === "paga") {
      // registra a cobrança da assinatura (entra na transparência)
      const pagamento = JSON.stringify({
        kind: "payment",
        id: `evt_${randomUUID()}`,
        provider_payment_id: `teste_pay_${randomUUID()}`,
        target: "subscription",
        reference: s.id,
        status: "aprovado",
        method: "cartao",
        gross_cents: plan.price_cents,
        fee_cents: testPixFee(plan.price_cents),
        paid_at: new Date().toISOString(),
      });
      await handleWebhook(pagamento, new Headers({ [SIGNATURE_HEADER]: sign(pagamento, e.PAYMENT_WEBHOOK_SECRET) }));
    }
    payload = {
      kind: "subscription",
      id: `evt_${randomUUID()}`,
      provider_subscription_id: s.provider_subscription_id,
      reference: s.id,
      event: input.evento,
      period_end: input.evento === "paga" ? end.toISOString() : null,
    };
  }

  const body = JSON.stringify(payload);
  const result = await handleWebhook(body, new Headers({ [SIGNATURE_HEADER]: sign(body, e.PAYMENT_WEBHOOK_SECRET) }));
  return ok({ simulado: payload, resultado: result });
});
