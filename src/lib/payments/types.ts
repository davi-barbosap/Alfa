// Interface única de pagamento. O resto do sistema só conversa com isto,
// então trocar de gateway (Mercado Pago, Asaas, Pagar.me) é escrever um
// novo arquivo que implementa PaymentProvider, sem mexer em pedidos.

export type PaymentMethod = "pix" | "cartao" | "boleto";
export type PaymentStatus = "pendente" | "aprovado" | "recusado" | "expirado" | "estornado";

export interface Payer {
  name: string;
  email: string;
  cpf?: string | null;
}

export interface ChargeRequest {
  /** id do pedido no nosso banco; volta no webhook como referência */
  orderId: string;
  orderCode: string;
  amountCents: number;
  method: PaymentMethod;
  payer: Payer;
  description: string;
  expiresAt: Date;
}

export interface ChargeResult {
  providerPaymentId: string;
  status: PaymentStatus;
  checkoutUrl?: string | null;
  pixCopyPaste?: string | null;
  pixQrBase64?: string | null;
  expiresAt?: Date | null;
}

export interface SubscriptionRequest {
  /** id da assinatura no nosso banco */
  subscriptionId: string;
  planSlug: string;
  planName: string;
  providerPlanId?: string | null;
  amountCents: number;
  interval: "mensal" | "anual";
  payer: Payer;
}

export interface SubscriptionResult {
  providerSubscriptionId: string;
  checkoutUrl?: string | null;
}

/** Notificação do gateway já validada e traduzida para o nosso formato. */
export type NormalizedEvent =
  | {
      kind: "payment";
      eventId: string;
      providerPaymentId: string;
      /** "order" para pedidos, "subscription" para cobranças da assinatura */
      target: "order" | "subscription";
      /** id do pedido ou da assinatura no nosso banco */
      reference: string;
      status: PaymentStatus;
      method: PaymentMethod | null;
      grossCents: number;
      feeCents: number;
      paidAt: Date | null;
      raw: unknown;
    }
  | {
      kind: "subscription";
      eventId: string;
      providerSubscriptionId: string;
      reference: string;
      event: "paga" | "falhou" | "cancelada";
      periodEnd: Date | null;
      raw: unknown;
    };

export interface PaymentProvider {
  readonly name: string;
  createCharge(req: ChargeRequest): Promise<ChargeResult>;
  refund(providerPaymentId: string, amountCents?: number): Promise<void>;
  createSubscription(req: SubscriptionRequest): Promise<SubscriptionResult>;
  cancelSubscription(providerSubscriptionId: string): Promise<void>;
  /**
   * Valida a assinatura da notificação e devolve o evento normalizado.
   * Lança erro se a assinatura não bater. Gateways reais devem também
   * reconsultar o pagamento na API deles antes de devolver o status.
   */
  parseWebhook(rawBody: string, headers: Headers): Promise<NormalizedEvent>;
}
