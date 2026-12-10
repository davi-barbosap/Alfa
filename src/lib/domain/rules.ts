// Regras pequenas e puras (sem banco), testadas em tests/rules.test.ts.

export type OrderStatus =
  | "aguardando_pagamento"
  | "pago"
  | "em_producao"
  | "pronto_retirada"
  | "entregue"
  | "enviado"
  | "cancelado"
  | "reembolsado";

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  aguardando_pagamento: "Aguardando pagamento",
  pago: "Pago",
  em_producao: "Em produção",
  pronto_retirada: "Pronto para retirada",
  entregue: "Entregue",
  enviado: "Enviado",
  cancelado: "Cancelado",
  reembolsado: "Reembolsado",
};

/** Estados em que o pedido foi pago e pode ser estornado. */
export const REFUNDABLE: OrderStatus[] = ["pago", "em_producao", "pronto_retirada"];

/**
 * Código de retirada digitado pelo patrimônio: maiúsculas, sem espaços nem hífens.
 * Os códigos não usam 0, O, 1, I nem L, então não há letra para confundir.
 */
export function normalizePickupCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, "");
}

/** Frete dos Correios: valor fixo por pedido até integrar uma API de frete. */
export function shippingCents(method: "retirada" | "correios", flatCents: number): number {
  return method === "correios" ? flatCents : 0;
}

/** Prazo de retirada: data de chegada + N dias, se o lote não tiver um prazo próprio. */
export function pickupDeadline(arrivedAt: Date, lotDeadline: string | null, days: number): Date {
  if (lotDeadline) return new Date(`${lotDeadline}T23:59:59-03:00`);
  return new Date(arrivedAt.getTime() + days * 24 * 3600 * 1000);
}

/** Último aviso: envia uma vez quando faltam 3 dias ou menos. */
export function shouldSendLastPickupNotice(deadline: Date, now: Date, alreadySent: boolean): boolean {
  if (alreadySent) return false;
  const msLeft = deadline.getTime() - now.getTime();
  return msLeft > 0 && msLeft <= 3 * 24 * 3600 * 1000;
}

/** UTM vinda da URL (?utm_source=...). Normaliza para minúsculas, como pede o padrão do escopo. */
export function utmFromSearchParams(params: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of ["source", "medium", "campaign", "content", "term"]) {
    const v = params.get(`utm_${key}`);
    if (v) out[key] = v.trim().toLowerCase().slice(0, 100);
  }
  return out;
}

export function formatDateBR(d: Date): string {
  return d.toLocaleDateString("pt-BR", { timeZone: "America/Maceio" });
}

/** Texto do resumo para o fornecedor, uma linha por produto/tamanho/cor. */
export function supplierSummaryText(rows: { product: string; size: string; color: string; quantity: number }[]): string {
  if (rows.length === 0) return "(nenhum pedido pago)";
  const sorted = [...rows].sort((a, b) => a.product.localeCompare(b.product) || a.size.localeCompare(b.size));
  const total = sorted.reduce((s, r) => s + r.quantity, 0);
  return (
    sorted.map((r) => `- ${r.product} · ${r.size} · ${r.color}: ${r.quantity}`).join("\n") + `\nTotal: ${total} peças`
  );
}

/** CSV com separador ";" (abre direto no Excel em português). */
export function toCsv(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0]!);
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.join(";"), ...rows.map((r) => headers.map((h) => esc(r[h])).join(";"))].join("\n");
}
