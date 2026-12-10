import "server-only";
import { audit } from "../audit";
import type { Person } from "../auth";
import type { CheckoutInput } from "../domain/schemas";
import { REFUNDABLE, shippingCents, type OrderStatus } from "../domain/rules";
import { sendEmail, templates } from "../email";
import { env } from "../env";
import { AppError, fromDbError } from "../errors";
import { payments } from "../payments";
import type { PaymentMethod } from "../payments/types";
import { adminDb } from "../supabase/admin";
import { notifyStaff } from "./notify";

export interface OrderRow {
  id: string;
  code: string;
  person_id: string;
  lot_id: string;
  status: OrderStatus;
  delivery_method: "retirada" | "correios";
  total_cents: number;
  pickup_code: string | null;
  expires_at: string | null;
  needs_refund: boolean;
}

export interface CheckoutResult {
  pedido: { id: string; codigo: string; total_cents: number; status: OrderStatus; expira_em: string | null };
  pagamento: {
    metodo: PaymentMethod;
    pix_copia_e_cola: string | null;
    pix_qr_base64: string | null;
    link_pagamento: string | null;
    expira_em: string | null;
  };
}

interface CreateParams {
  person: Person;
  lotId: string;
  items: CheckoutInput["itens"];
  delivery: "retirada" | "correios";
  address?: CheckoutInput["endereco"];
  method: PaymentMethod;
  coupon?: string;
  utm: Record<string, string | undefined>;
  channel: "site" | "plantao";
  createdBy?: string | null;
}

/** Cria o pedido (reserva no lote) e a cobrança no gateway. */
export async function createOrderAndCharge(p: CreateParams): Promise<CheckoutResult> {
  const e = env();
  const db = adminDb();

  const { data: order, error } = await db.rpc("create_order", {
    p_person_id: p.person.id,
    p_lot_id: p.lotId,
    p_items: p.items,
    p_delivery_method: p.delivery,
    p_shipping_address: p.address ?? null,
    p_shipping_cents: shippingCents(p.delivery, e.SHIPPING_FLAT_CENTS),
    p_channel: p.channel,
    p_coupon_code: p.coupon ?? null,
    p_utm: p.utm,
    p_created_by: p.createdBy ?? null,
    p_expires_minutes: e.PIX_EXPIRATION_MINUTES,
  });
  if (error) throw fromDbError(error);
  const o = order as OrderRow & { total_cents: number };

  // Pedido de valor zero (cupom de 100%): confirma direto, sem gateway.
  if (o.total_cents === 0) {
    await db.rpc("mark_order_paid", { p_order_id: o.id });
    await sendConfirmation(o.id);
    return {
      pedido: { id: o.id, codigo: o.code, total_cents: 0, status: "pago", expira_em: null },
      pagamento: { metodo: p.method, pix_copia_e_cola: null, pix_qr_base64: null, link_pagamento: null, expira_em: null },
    };
  }

  const { data: lot } = await db.from("lots").select("name").eq("id", p.lotId).single();
  let charge;
  try {
    charge = await payments().createCharge({
      orderId: o.id,
      orderCode: o.code,
      amountCents: o.total_cents,
      method: p.method,
      payer: { name: p.person.name, email: p.person.email, cpf: p.person.cpf },
      description: `Alfa Adrenérgica · ${lot?.name ?? "pedido"} · ${o.code}`,
      expiresAt: new Date(o.expires_at ?? Date.now() + e.PIX_EXPIRATION_MINUTES * 60_000),
    });
  } catch (err) {
    // sem cobrança, o pedido não pode segurar vaga no lote
    await db
      .from("orders")
      .update({ status: "cancelado", cancelled_at: new Date().toISOString(), cancel_reason: "falha_no_gateway" })
      .eq("id", o.id);
    throw new AppError("PAGAMENTO_FALHOU", String(err));
  }

  const { error: payErr } = await db.from("payments").insert({
    order_id: o.id,
    provider: payments().name,
    provider_payment_id: charge.providerPaymentId,
    method: p.method,
    status: charge.status,
    gross_cents: o.total_cents,
    checkout_url: charge.checkoutUrl ?? null,
    pix_copy_paste: charge.pixCopyPaste ?? null,
    pix_qr_base64: charge.pixQrBase64 ?? null,
    expires_at: charge.expiresAt?.toISOString() ?? o.expires_at,
  });
  if (payErr) throw new AppError("ERRO_INTERNO", payErr.message);

  return {
    pedido: { id: o.id, codigo: o.code, total_cents: o.total_cents, status: o.status, expira_em: o.expires_at },
    pagamento: {
      metodo: p.method,
      pix_copia_e_cola: charge.pixCopyPaste ?? null,
      pix_qr_base64: charge.pixQrBase64 ?? null,
      link_pagamento: charge.checkoutUrl ?? null,
      expira_em: charge.expiresAt?.toISOString() ?? o.expires_at,
    },
  };
}

/** E-mail de pagamento confirmado, com o código de retirada quando houver. */
export async function sendConfirmation(orderId: string) {
  const db = adminDb();
  const { data } = await db
    .from("orders")
    .select("code, total_cents, delivery_method, pickup_code, people(name, email), lots(name), order_items(quantity, description)")
    .eq("id", orderId)
    .single();
  if (!data) return;
  const d = data as unknown as {
    code: string;
    total_cents: number;
    delivery_method: string;
    pickup_code: string | null;
    people: { name: string; email: string };
    lots: { name: string };
    order_items: { quantity: number; description: string }[];
  };
  await sendEmail(
    d.people.email,
    templates.pedidoConfirmado({
      nome: d.people.name,
      codigoPedido: d.code,
      totalCents: d.total_cents,
      itens: d.order_items.map((i) => `${i.quantity}x ${i.description}`).join(", "),
      retirada: d.delivery_method === "retirada",
      codigoRetirada: d.pickup_code,
      lote: d.lots.name,
    }),
  );
}

/** Pagamento aprovado pelo gateway: confirma o pedido. */
export async function onOrderPaid(orderId: string) {
  const db = adminDb();
  const { data: result, error } = await db.rpc("mark_order_paid", { p_order_id: orderId });
  if (error) throw fromDbError(error);
  if (result === "pago") {
    await sendConfirmation(orderId);
  } else if (result === "reembolsar") {
    const { data: o } = await db.from("orders").select("code").eq("id", orderId).single();
    await notifyStaff(
      ["financeiro"],
      templates.reembolsoPendente({
        codigoPedido: o?.code ?? orderId,
        motivo: "pagamento chegou depois do prazo e o lote não tinha mais vaga",
      }),
    );
  }
  return result as "pago" | "ja_pago" | "reembolsar";
}

/** Estorno feito pelo financeiro (ou pelo cancelamento do lote). */
export async function refundOrder(orderId: string, actorId: string | null, reason: string) {
  const db = adminDb();
  const { data: order } = await db
    .from("orders")
    .select("id, code, status, total_cents, needs_refund, people(name, email)")
    .eq("id", orderId)
    .single();
  if (!order) throw new AppError("PEDIDO_NAO_ENCONTRADO");
  const o = order as unknown as OrderRow & { people: { name: string; email: string } };
  if (!REFUNDABLE.includes(o.status) && !o.needs_refund) throw new AppError("ACAO_INVALIDA");

  const { data: pay } = await db
    .from("payments")
    .select("provider_payment_id, status")
    .eq("order_id", orderId)
    .eq("status", "aprovado")
    .maybeSingle();
  if (pay) await payments().refund(pay.provider_payment_id);

  const now = new Date().toISOString();
  await db
    .from("orders")
    .update({ status: "reembolsado", refunded_at: now, needs_refund: false, cancel_reason: reason })
    .eq("id", orderId);
  // o status do pagamento muda quando o gateway confirmar o estorno pelo webhook
  await audit({ actor: actorId, action: "pedido.estorno", entity: "orders", entityId: orderId, before: { status: o.status }, after: { status: "reembolsado", reason } });
  await sendEmail(
    o.people.email,
    templates.pedidoReembolsado({ nome: o.people.name, codigoPedido: o.code, totalCents: o.total_cents, motivo: reason }),
  );
}
