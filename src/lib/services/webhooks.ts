import "server-only";
import { AppError } from "../errors";
import { payments } from "../payments";
import type { NormalizedEvent } from "../payments/types";
import { adminDb } from "../supabase/admin";
import { onOrderPaid } from "./orders";
import { onSubscriptionEvent } from "./subscriptions";

/**
 * Processa uma notificação do gateway.
 *  1. valida a assinatura (o provedor lança erro se não bater);
 *  2. guarda o evento uma única vez (notificação repetida é ignorada);
 *  3. atualiza o pagamento e, se aprovado, o pedido ou a assinatura.
 * O status do pagamento só muda por aqui: ninguém edita à mão.
 */
export async function handleWebhook(rawBody: string, headers: Headers): Promise<{ processado: boolean; motivo?: string }> {
  const provider = payments();
  let event: NormalizedEvent;
  try {
    event = await provider.parseWebhook(rawBody, headers);
  } catch (err) {
    throw new AppError("WEBHOOK_INVALIDO", String(err));
  }

  const db = adminDb();
  const { data: inserted, error: insErr } = await db
    .from("webhook_events")
    .upsert(
      { provider: provider.name, event_id: event.eventId, type: event.kind, payload: event.raw as object },
      { onConflict: "provider,event_id", ignoreDuplicates: true },
    )
    .select("id, processed_at");
  if (insErr) throw new AppError("ERRO_INTERNO", insErr.message);

  let eventRowId: string | undefined = inserted?.[0]?.id;
  if (!eventRowId) {
    const { data: existing } = await db
      .from("webhook_events")
      .select("id, processed_at")
      .eq("provider", provider.name)
      .eq("event_id", event.eventId)
      .single();
    if (existing?.processed_at) return { processado: false, motivo: "evento repetido" };
    eventRowId = existing?.id;
  }

  try {
    if (event.kind === "payment") await applyPayment(provider.name, event);
    else await onSubscriptionEvent(event.reference, event.event, event.periodEnd, event.providerSubscriptionId);

    await db.from("webhook_events").update({ processed_at: new Date().toISOString(), error: null }).eq("id", eventRowId!);
    return { processado: true };
  } catch (err) {
    // o gateway vai reenviar; o erro fica registrado para o admin ver
    await db.from("webhook_events").update({ error: String(err) }).eq("id", eventRowId!);
    throw err;
  }
}

async function applyPayment(providerName: string, ev: Extract<NormalizedEvent, { kind: "payment" }>) {
  const db = adminDb();
  const row = {
    provider: providerName,
    provider_payment_id: ev.providerPaymentId,
    order_id: ev.target === "order" ? ev.reference : null,
    subscription_id: ev.target === "subscription" ? ev.reference : null,
    method: ev.method,
    status: ev.status,
    gross_cents: ev.grossCents,
    fee_cents: ev.feeCents,
    paid_at: ev.paidAt?.toISOString() ?? null,
    refunded_at: ev.status === "estornado" ? new Date().toISOString() : null,
    raw: ev.raw as object,
  };
  const { error } = await db.from("payments").upsert(row, { onConflict: "provider,provider_payment_id" });
  if (error) throw new AppError("ERRO_INTERNO", error.message);

  if (ev.status !== "aprovado") return;
  if (ev.target === "order") await onOrderPaid(ev.reference);
  // cobrança aprovada de assinatura: o gateway também manda o evento "subscription",
  // que é quem muda o status do sócio
}
