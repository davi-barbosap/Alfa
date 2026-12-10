import "server-only";
import { audit } from "../audit";
import { formatDateBR, pickupDeadline, supplierSummaryText } from "../domain/rules";
import { sendEmail, templates } from "../email";
import { env } from "../env";
import { AppError, fromDbError } from "../errors";
import { adminDb } from "../supabase/admin";
import { notifyStaff } from "./notify";
import { refundOrder } from "./orders";

type Action = "abrir" | "encerrar" | "prorrogar" | "registrar_pedido_fornecedor" | "chegou" | "cancelar";

/** Ações da diretoria de produtos sobre um lote, sempre registradas no histórico. */
export async function lotAction(
  lotId: string,
  action: Action,
  actorId: string,
  opts: { novoEncerramento?: string; motivo?: string } = {},
) {
  const db = adminDb();
  const { data: lot } = await db.from("lots").select("*").eq("id", lotId).maybeSingle();
  if (!lot) throw new AppError("LOTE_NAO_ENCONTRADO");
  const before = { status: lot.status, closes_at: lot.closes_at, needs_decision: lot.needs_decision };

  switch (action) {
    case "abrir": {
      if (lot.status !== "rascunho") throw new AppError("ACAO_INVALIDA");
      const { count } = await db.from("lot_offers").select("id", { count: "exact", head: true }).eq("lot_id", lotId);
      if (!count) throw new AppError("ACAO_INVALIDA", "O lote precisa de pelo menos um produto com preço.");
      await db.from("lots").update({ status: "aberto" }).eq("id", lotId);
      break;
    }
    case "encerrar": {
      if (lot.status !== "aberto") throw new AppError("ACAO_INVALIDA");
      await db.from("lots").update({ closes_at: new Date().toISOString() }).eq("id", lotId);
      await db.rpc("close_due_lots");
      await sendSupplierSummary(lotId);
      break;
    }
    case "prorrogar": {
      // vale para lote aberto ou encerrado abaixo do mínimo
      if (!["aberto", "encerrado"].includes(lot.status) || !opts.novoEncerramento) throw new AppError("ACAO_INVALIDA");
      if (new Date(opts.novoEncerramento) <= new Date()) throw new AppError("DADOS_INVALIDOS", "A nova data precisa ser no futuro.");
      await db
        .from("lots")
        .update({ status: "aberto", closes_at: opts.novoEncerramento, needs_decision: false })
        .eq("id", lotId);
      break;
    }
    case "registrar_pedido_fornecedor": {
      const { error } = await db.rpc("mark_lot_in_production", { p_lot_id: lotId });
      if (error) throw fromDbError(error);
      break;
    }
    case "chegou": {
      const { data: ready, error } = await db.rpc("mark_lot_arrived", { p_lot_id: lotId });
      if (error) throw fromDbError(error);
      await notifyReadyForPickup(lotId, (ready ?? []) as { id: string }[]);
      break;
    }
    case "cancelar": {
      if (!["rascunho", "aberto", "encerrado"].includes(lot.status)) throw new AppError("ACAO_INVALIDA");
      await db.from("lots").update({ status: "cancelado", needs_decision: false }).eq("id", lotId);
      // pendentes deixam de valer; pagos são estornados (regra: abaixo do mínimo, estorno de 100%)
      await db
        .from("orders")
        .update({ status: "cancelado", cancelled_at: new Date().toISOString(), cancel_reason: "lote_cancelado" })
        .eq("lot_id", lotId)
        .eq("status", "aguardando_pagamento");
      const { data: paid } = await db.from("orders").select("id").eq("lot_id", lotId).eq("status", "pago");
      for (const o of paid ?? []) {
        await refundOrder(o.id, actorId, opts.motivo ?? "lote cancelado por não atingir o mínimo de peças");
      }
      break;
    }
  }

  const { data: after } = await db.from("lots").select("status, closes_at, needs_decision").eq("id", lotId).single();
  await audit({ actor: actorId, action: `lote.${action}`, entity: "lots", entityId: lotId, before, after });
  return after;
}

/** Resumo por produto, tamanho e cor para a diretoria de produtos fazer o pedido ao fornecedor. */
export async function sendSupplierSummary(lotId: string) {
  const db = adminDb();
  const [{ data: lot }, { data: rows }] = await Promise.all([
    db.from("lots").select("name, needs_decision").eq("id", lotId).single(),
    db.from("lot_supplier_summary").select("product, size, color, quantity").eq("lot_id", lotId),
  ]);
  if (!lot) return;
  await notifyStaff(
    lot.needs_decision ? ["produtos", "financeiro"] : ["produtos"],
    templates.loteEncerrado({ lote: lot.name, resumo: supplierSummaryText(rows ?? []), abaixoDoMinimo: lot.needs_decision }),
  );
}

async function notifyReadyForPickup(lotId: string, orders: { id: string }[]) {
  const db = adminDb();
  const { data: lot } = await db
    .from("lots")
    .select("pickup_location, pickup_schedule, pickup_deadline, arrived_at")
    .eq("id", lotId)
    .single();
  if (!lot) return;
  const deadline = pickupDeadline(new Date(lot.arrived_at ?? Date.now()), lot.pickup_deadline, env().PICKUP_DEADLINE_DAYS);
  if (!lot.pickup_deadline) {
    await db.from("lots").update({ pickup_deadline: deadline.toISOString().slice(0, 10) }).eq("id", lotId);
  }
  for (const { id } of orders) {
    const { data } = await db.from("orders").select("code, pickup_code, people(name, email)").eq("id", id).single();
    const o = data as unknown as { code: string; pickup_code: string; people: { name: string; email: string } } | null;
    if (!o) continue;
    await sendEmail(
      o.people.email,
      templates.prontoParaRetirada({
        nome: o.people.name,
        codigoPedido: o.code,
        codigoRetirada: o.pickup_code,
        local: lot.pickup_location ?? "a definir (a diretoria avisa)",
        horario: lot.pickup_schedule ?? "a definir",
        prazo: formatDateBR(deadline),
      }),
    );
  }
}
