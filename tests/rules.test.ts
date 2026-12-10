import { describe, expect, it } from "vitest";
import { signCard, verifyCard } from "@/lib/domain/member-card";
import {
  normalizePickupCode,
  pickupDeadline,
  shippingCents,
  shouldSendLastPickupNotice,
  supplierSummaryText,
  toCsv,
  utmFromSearchParams,
} from "@/lib/domain/rules";
import { checkoutSchema } from "@/lib/domain/schemas";
import { sign, verify } from "@/lib/payments/signature";
import { createTestProvider, SIGNATURE_HEADER } from "@/lib/payments/test-provider";
import { pedidoConfirmado } from "@/lib/email/templates";

const SECRET = "segredo-de-teste-com-tamanho";
const uuid = "3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90";

describe("assinatura do webhook", () => {
  it("aceita corpo assinado e recusa corpo alterado", () => {
    const body = JSON.stringify({ a: 1 });
    const header = sign(body, SECRET);
    expect(verify(body, header, SECRET)).toBe(true);
    expect(verify(body.replace("1", "2"), header, SECRET)).toBe(false);
    expect(verify(body, header, "outro-segredo-qualquer")).toBe(false);
  });

  it("recusa notificação antiga (reenvio) e cabeçalho ausente", () => {
    const body = "{}";
    const old = sign(body, SECRET, Math.floor(Date.now() / 1000) - 3600);
    expect(verify(body, old, SECRET)).toBe(false);
    expect(verify(body, null, SECRET)).toBe(false);
    expect(verify(body, "t=1,v1=zz", SECRET)).toBe(false);
  });
});

describe("provedor de teste", () => {
  const provider = createTestProvider({ webhookSecret: SECRET, siteUrl: "http://localhost:3000" });

  it("gera Pix e normaliza o webhook assinado", async () => {
    const charge = await provider.createCharge({
      orderId: uuid, orderCode: "ALF-ABC234", amountCents: 8500, method: "pix",
      payer: { name: "Ana", email: "ana@exemplo.com" }, description: "teste", expiresAt: new Date(),
    });
    expect(charge.pixCopyPaste).toContain("ALF-ABC234");

    const body = JSON.stringify({
      kind: "payment", id: "evt_1", provider_payment_id: charge.providerPaymentId, target: "order",
      reference: uuid, status: "aprovado", method: "pix", gross_cents: 8500, fee_cents: 84, paid_at: new Date().toISOString(),
    });
    const ev = await provider.parseWebhook(body, new Headers({ [SIGNATURE_HEADER]: sign(body, SECRET) }));
    expect(ev.kind).toBe("payment");
    if (ev.kind === "payment") expect(ev.status).toBe("aprovado");
  });

  it("recusa webhook sem assinatura válida", async () => {
    await expect(provider.parseWebhook("{}", new Headers())).rejects.toThrow();
  });
});

describe("carteirinha digital", () => {
  it("token válido, adulterado e vencido", () => {
    const now = Date.now();
    const token = signCard({ sub: uuid, n: 42 }, SECRET, 3600, now);
    expect(verifyCard(token, SECRET, now)?.n).toBe(42);
    const [payload, mac] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ sub: uuid, n: 1, exp: 9999999999 })).toString("base64url");
    expect(verifyCard(`${forged}.${mac}`, SECRET, now)).toBeNull();
    expect(verifyCard(`${payload}.${mac}`, SECRET, now + 2 * 3600 * 1000)).toBeNull();
    expect(verifyCard("lixo", SECRET)).toBeNull();
  });
});

describe("regras", () => {
  it("normaliza o código de retirada", () => {
    expect(normalizePickupCode(" ab-c 234 ")).toBe("ABC234");
  });

  it("frete só para Correios", () => {
    expect(shippingCents("retirada", 2500)).toBe(0);
    expect(shippingCents("correios", 2500)).toBe(2500);
  });

  it("prazo de retirada usa o do lote ou chegada + dias", () => {
    const arrived = new Date("2027-03-01T12:00:00-03:00");
    expect(pickupDeadline(arrived, null, 30).toISOString().slice(0, 10)).toBe("2027-03-31");
    expect(pickupDeadline(arrived, "2027-03-20", 30).getDate()).toBeGreaterThanOrEqual(20);
  });

  it("último aviso só nos 3 dias finais e uma vez", () => {
    const deadline = new Date("2027-03-31T23:59:59-03:00");
    expect(shouldSendLastPickupNotice(deadline, new Date("2027-03-20T12:00:00-03:00"), false)).toBe(false);
    expect(shouldSendLastPickupNotice(deadline, new Date("2027-03-30T12:00:00-03:00"), false)).toBe(true);
    expect(shouldSendLastPickupNotice(deadline, new Date("2027-03-30T12:00:00-03:00"), true)).toBe(false);
    expect(shouldSendLastPickupNotice(deadline, new Date("2027-04-02T12:00:00-03:00"), false)).toBe(false);
  });

  it("UTM em minúsculas", () => {
    const utm = utmFromSearchParams(new URLSearchParams("utm_source=Instagram&utm_medium=Stories&x=1"));
    expect(utm).toEqual({ source: "instagram", medium: "stories" });
  });

  it("resumo do fornecedor e CSV", () => {
    const rows = [
      { product: "Camisa", size: "M", color: "preta", quantity: 3 },
      { product: "Camisa", size: "G", color: "preta", quantity: 2 },
    ];
    expect(supplierSummaryText(rows)).toContain("Total: 5 peças");
    expect(toCsv([{ a: "x;y", b: 1 }])).toBe('a;b\n"x;y";1');
  });
});

describe("checkout", () => {
  const base = {
    lote_id: uuid,
    itens: [{ offer_id: uuid, quantity: 1, variant_id: uuid }],
    comprador: { nome: "Ana Aluna", whatsapp: "(82) 99999-0000", periodo: 1 },
  };

  it("aceita retirada sem endereço e limpa o WhatsApp", () => {
    const r = checkoutSchema.parse(base);
    expect(r.comprador.whatsapp).toBe("82999990000");
    expect(r.recebimento).toBe("retirada");
  });

  it("exige endereço para Correios e ignora preço enviado pelo navegador", () => {
    expect(checkoutSchema.safeParse({ ...base, recebimento: "correios" }).success).toBe(false);
    const r = checkoutSchema.parse({ ...base, itens: [{ ...base.itens[0], price_cents: 1 }] });
    expect(JSON.stringify(r)).not.toContain("price_cents");
  });
});

describe("e-mails", () => {
  it("confirmação traz o código de retirada", () => {
    const e = pedidoConfirmado({
      nome: "Ana Aluna", codigoPedido: "ALF-ABC234", totalCents: 8500, itens: "1x Camisa",
      retirada: true, codigoRetirada: "XYZ789", lote: "Lote 01/2027",
    });
    expect(e.text).toContain("XYZ789");
    expect(e.text).toContain("Oi, Ana!");
    expect(e.text).toMatch(/R\$\s?85,00/);
  });
});
