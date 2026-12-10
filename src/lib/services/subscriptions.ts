import "server-only";
import { audit } from "../audit";
import type { Person } from "../auth";
import { signCard } from "../domain/member-card";
import { sendEmail, templates } from "../email";
import { env } from "../env";
import { AppError, fromDbError } from "../errors";
import { payments } from "../payments";
import { adminDb } from "../supabase/admin";

interface SubscriptionRow {
  id: string;
  person_id: string;
  plan_id: string;
  status: "pendente" | "ativa" | "inadimplente" | "suspensa" | "cancelada";
  member_number: number | null;
  provider_subscription_id: string | null;
  checkout_url: string | null;
  next_charge_at: string | null;
  current_period_end: string | null;
  started_at: string | null;
}

/** Começa a assinatura: cria no banco como "pendente" e no gateway. */
export async function subscribe(person: Person, planSlug: string, cpf?: string) {
  const db = adminDb();
  const { data: plan } = await db.from("membership_plans").select("*").eq("slug", planSlug).eq("active", true).maybeSingle();
  if (!plan) throw new AppError("NAO_ENCONTRADO", "Plano inexistente ou fora de venda.");

  const { data: live } = await db
    .from("subscriptions")
    .select("*")
    .eq("person_id", person.id)
    .in("status", ["pendente", "ativa", "inadimplente", "suspensa"])
    .maybeSingle();
  if (live) {
    // pendente: devolve o mesmo link para terminar o pagamento
    if (live.status === "pendente" && live.checkout_url) return { assinatura_id: live.id, link_pagamento: live.checkout_url };
    throw new AppError("ASSINATURA_EXISTENTE");
  }

  if (cpf) await db.from("people").update({ cpf }).eq("id", person.id);

  const { data: sub, error } = await db
    .from("subscriptions")
    .insert({ person_id: person.id, plan_id: plan.id, provider: payments().name })
    .select("*")
    .single();
  if (error) throw fromDbError(error);

  let result;
  try {
    result = await payments().createSubscription({
      subscriptionId: sub.id,
      planSlug: plan.slug,
      planName: plan.name,
      providerPlanId: plan.provider_plan_id,
      amountCents: plan.price_cents,
      interval: plan.interval,
      payer: { name: person.name, email: person.email, cpf: cpf ?? person.cpf },
    });
  } catch (err) {
    await db.from("subscriptions").update({ status: "cancelada", cancelled_at: new Date().toISOString() }).eq("id", sub.id);
    throw new AppError("PAGAMENTO_FALHOU", String(err));
  }

  await db
    .from("subscriptions")
    .update({ provider_subscription_id: result.providerSubscriptionId, checkout_url: result.checkoutUrl ?? null })
    .eq("id", sub.id);
  return { assinatura_id: sub.id, link_pagamento: result.checkoutUrl ?? null };
}

/** Evento de assinatura vindo do gateway (já validado). */
export async function onSubscriptionEvent(
  subscriptionId: string,
  event: "paga" | "falhou" | "cancelada",
  periodEnd: Date | null,
  providerSubscriptionId: string,
) {
  const db = adminDb();
  const { data: before } = await db.from("subscriptions").select("*").eq("id", subscriptionId).maybeSingle();
  if (!before) throw new AppError("ASSINATURA_NAO_ENCONTRADA");
  if (before.provider_subscription_id && before.provider_subscription_id !== providerSubscriptionId) {
    throw new AppError("ASSINATURA_NAO_ENCONTRADA", "id do gateway não confere");
  }

  const { data: after, error } = await db.rpc("apply_subscription_event", {
    p_subscription_id: subscriptionId,
    p_event: event,
    p_period_end: periodEnd?.toISOString() ?? null,
  });
  if (error) throw fromDbError(error);
  const a = after as SubscriptionRow;

  if (before.status === a.status) return; // repetição: sem e-mail de novo

  const { data: info } = await db
    .from("subscriptions")
    .select("people(name, email), membership_plans(name)")
    .eq("id", subscriptionId)
    .single();
  const p = info as unknown as { people: { name: string; email: string }; membership_plans: { name: string } };

  if (a.status === "ativa") {
    await sendEmail(p.people.email, templates.assinaturaAtiva({ nome: p.people.name, plano: p.membership_plans.name, numero: a.member_number! }));
  } else if (a.status === "inadimplente") {
    await sendEmail(
      p.people.email,
      templates.cobrancaFalhou({ nome: p.people.name, plano: p.membership_plans.name, diasTolerancia: env().MEMBER_GRACE_DAYS }),
    );
  } else if (a.status === "cancelada") {
    await sendEmail(p.people.email, templates.assinaturaCancelada({ nome: p.people.name }));
  }
}

/** O próprio sócio cancela, sem pedir a ninguém. */
export async function cancelOwnSubscription(person: Person) {
  const db = adminDb();
  const { data: sub } = await db
    .from("subscriptions")
    .select("*")
    .eq("person_id", person.id)
    .in("status", ["pendente", "ativa", "inadimplente", "suspensa"])
    .maybeSingle();
  if (!sub) throw new AppError("ASSINATURA_NAO_ENCONTRADA");

  if (sub.provider_subscription_id) await payments().cancelSubscription(sub.provider_subscription_id);
  await db
    .from("subscriptions")
    .update({ cancel_requested_at: new Date().toISOString() })
    .eq("id", sub.id);
  await db.rpc("apply_subscription_event", { p_subscription_id: sub.id, p_event: "cancelada", p_period_end: null });
  await audit({ actor: person.id, action: "assinatura.cancelada_pelo_socio", entity: "subscriptions", entityId: sub.id });
  await sendEmail(person.email, templates.assinaturaCancelada({ nome: person.name }));
}

/** Dados da carteirinha digital + token do QR code (vale 24 h). */
export async function memberCard(person: Person) {
  const db = adminDb();
  const { data: sub } = await db
    .from("subscriptions")
    .select("id, status, member_number, started_at, next_charge_at, membership_plans(name, benefits)")
    .eq("person_id", person.id)
    .in("status", ["ativa", "inadimplente", "suspensa"])
    .maybeSingle();
  if (!sub || !sub.member_number) throw new AppError("ASSINATURA_NAO_ENCONTRADA");

  const { data: isMember } = await db.rpc("is_member", { p_person_id: person.id });
  const s = sub as unknown as {
    id: string;
    status: string;
    member_number: number;
    started_at: string;
    next_charge_at: string | null;
    membership_plans: { name: string; benefits: string[] };
  };
  return {
    nome: person.name,
    numero: s.member_number,
    plano: s.membership_plans.name,
    beneficios: s.membership_plans.benefits,
    situacao: isMember ? "ativa" : "suspensa",
    status_assinatura: s.status,
    socio_desde: s.started_at,
    proxima_cobranca: s.next_charge_at,
    qr_token: isMember ? signCard({ sub: s.id, n: s.member_number }, env().MEMBER_CARD_SECRET) : null,
  };
}
