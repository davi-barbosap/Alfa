import { randomUUID } from "node:crypto";
import { z } from "zod";
import { verify } from "./signature";
import type { NormalizedEvent, PaymentProvider } from "./types";

// Provedor de TESTE. Não cobra nada: gera um Pix fictício e aceita
// notificações assinadas com PAYMENT_WEBHOOK_SECRET. Serve para montar e
// testar o site antes de o gateway real ser escolhido e contratado.
// Para simular um pagamento em desenvolvimento: POST /api/dev/simular-pagamento.

export const SIGNATURE_HEADER = "x-alfa-signature";

const webhookSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("payment"),
    id: z.string().min(1),
    provider_payment_id: z.string().min(1),
    target: z.enum(["order", "subscription"]),
    reference: z.string().uuid(),
    status: z.enum(["pendente", "aprovado", "recusado", "expirado", "estornado"]),
    method: z.enum(["pix", "cartao", "boleto"]).nullable().default("pix"),
    gross_cents: z.number().int().min(0),
    fee_cents: z.number().int().min(0).default(0),
    paid_at: z.string().datetime().nullable().default(null),
  }),
  z.object({
    kind: z.literal("subscription"),
    id: z.string().min(1),
    provider_subscription_id: z.string().min(1),
    reference: z.string().uuid(),
    event: z.enum(["paga", "falhou", "cancelada"]),
    period_end: z.string().datetime().nullable().default(null),
  }),
]);

export type TestWebhookPayload = z.input<typeof webhookSchema>;

// Taxa fictícia do Pix no ambiente de teste (0,99%), para o relatório ter números.
export function testPixFee(amountCents: number) {
  return Math.round(amountCents * 0.0099);
}

export function createTestProvider(opts: { webhookSecret: string; siteUrl: string }): PaymentProvider {
  return {
    name: "teste",

    async createCharge(req) {
      const id = `teste_pay_${randomUUID()}`;
      return {
        providerPaymentId: id,
        status: "pendente",
        pixCopyPaste: `00020126TESTE-ALFA-${req.orderCode}-${req.amountCents}5204000053039865802BR6304TEST`,
        pixQrBase64: null,
        checkoutUrl: req.method === "cartao" ? `${opts.siteUrl}/pagamento-teste?pid=${id}` : null,
        expiresAt: req.expiresAt,
      };
    },

    async refund() {
      // nada a fazer no teste; o estorno real acontece no gateway
    },

    async createSubscription(req) {
      const id = `teste_sub_${randomUUID()}`;
      return { providerSubscriptionId: id, checkoutUrl: `${opts.siteUrl}/pagamento-teste?sid=${id}&ref=${req.subscriptionId}` };
    },

    async cancelSubscription() {},

    async parseWebhook(rawBody, headers): Promise<NormalizedEvent> {
      if (!verify(rawBody, headers.get(SIGNATURE_HEADER), opts.webhookSecret)) {
        throw new Error("assinatura inválida");
      }
      const p = webhookSchema.parse(JSON.parse(rawBody));
      if (p.kind === "payment") {
        return {
          kind: "payment",
          eventId: p.id,
          providerPaymentId: p.provider_payment_id,
          target: p.target,
          reference: p.reference,
          status: p.status,
          method: p.method ?? null,
          grossCents: p.gross_cents,
          feeCents: p.fee_cents ?? 0,
          paidAt: p.paid_at ? new Date(p.paid_at) : null,
          raw: p,
        };
      }
      return {
        kind: "subscription",
        eventId: p.id,
        providerSubscriptionId: p.provider_subscription_id,
        reference: p.reference,
        event: p.event,
        periodEnd: p.period_end ? new Date(p.period_end) : null,
        raw: p,
      };
    },
  };
}
