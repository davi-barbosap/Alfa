import "server-only";
import { formatDateBR, pickupDeadline, shouldSendLastPickupNotice } from "../domain/rules";
import { sendEmail, templates } from "../email";
import { env } from "../env";
import { adminDb } from "../supabase/admin";
import { sendSupplierSummary } from "./lots";
import { notifyStaff } from "./notify";

/**
 * Rotina das automações do escopo técnico. Pode rodar quantas vezes quiser:
 * cada passo só age sobre o que ainda não foi tratado.
 * A reserva de vaga no lote já ignora Pix vencido mesmo antes desta rotina rodar.
 */
export async function runRoutine() {
  const db = adminDb();
  const report: Record<string, number> = {};

  // 1) Pix não pago no prazo: cancela e avisa o comprador
  const { data: expired } = await db.rpc("expire_pending_orders");
  report.pedidos_expirados = expired?.length ?? 0;
  for (const o of (expired ?? []) as { person_id: string; code: string }[]) {
    const { data: p } = await db.from("people").select("name, email").eq("id", o.person_id).single();
    if (p) await sendEmail(p.email, templates.pedidoExpirado({ nome: p.name, codigoPedido: o.code }));
  }

  // 2) Lotes na data de encerramento ou no máximo: resumo para o fornecedor
  const { data: closed } = await db.rpc("close_due_lots");
  report.lotes_encerrados = closed?.length ?? 0;
  for (const l of (closed ?? []) as { id: string }[]) await sendSupplierSummary(l.id);

  // 3) Último aviso de retirada (uma vez, até 3 dias antes do prazo)
  const { data: waiting } = await db
    .from("orders")
    .select("id, code, pickup_reminded_at, ready_at, people(name, email), lots(pickup_deadline, arrived_at, pickup_location, pickup_schedule)")
    .eq("status", "pronto_retirada")
    .is("pickup_reminded_at", null);
  let reminders = 0;
  for (const raw of waiting ?? []) {
    const o = raw as unknown as {
      id: string;
      code: string;
      people: { name: string; email: string };
      lots: { pickup_deadline: string | null; arrived_at: string | null; pickup_location: string | null; pickup_schedule: string | null };
    };
    const deadline = pickupDeadline(new Date(o.lots.arrived_at ?? Date.now()), o.lots.pickup_deadline, env().PICKUP_DEADLINE_DAYS);
    if (!shouldSendLastPickupNotice(deadline, new Date(), false)) continue;
    await sendEmail(
      o.people.email,
      templates.ultimoAvisoRetirada({
        nome: o.people.name,
        codigoPedido: o.code,
        prazo: formatDateBR(deadline),
        local: o.lots.pickup_location ?? "faculdade",
        horario: o.lots.pickup_schedule ?? "horário da retirada",
      }),
    );
    await db.from("orders").update({ pickup_reminded_at: new Date().toISOString() }).eq("id", o.id);
    reminders++;
  }
  report.avisos_retirada = reminders;

  // 4) Lote sem nada pendente: concluído e relatório para o financeiro
  const { data: done } = await db.rpc("complete_finished_lots");
  report.lotes_concluidos = done?.length ?? 0;
  for (const l of (done ?? []) as { id: string; name: string }[]) {
    await notifyStaff(["financeiro"], {
      subject: `${l.name} concluído: relatório financeiro disponível`,
      text: `Todos os pedidos do ${l.name} foram entregues ou enviados. O relatório está no painel, em Relatórios (exportação CSV em /api/admin/relatorios/lote/${l.id}?formato=csv).`,
    });
  }

  // 5) Sócio que passou da tolerância: suspende os benefícios
  const { data: suspended } = await db.rpc("suspend_overdue_subscriptions");
  report.assinaturas_suspensas = suspended?.length ?? 0;
  for (const s of (suspended ?? []) as { person_id: string }[]) {
    const { data: p } = await db.from("people").select("name, email").eq("id", s.person_id).single();
    if (p) await sendEmail(p.email, templates.assinaturaSuspensa({ nome: p.name }));
  }
  if (report.assinaturas_suspensas) {
    await notifyStaff(["financeiro"], {
      subject: `${report.assinaturas_suspensas} assinatura(s) suspensa(s) por falta de pagamento`,
      text: "Veja a lista no painel, em Sócios.",
    });
  }

  // 6) Eventos que já passaram
  const { data: archived } = await db.rpc("archive_past_events");
  report.eventos_arquivados = (archived as number | null) ?? 0;

  return report;
}
