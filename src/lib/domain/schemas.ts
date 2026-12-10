import { z } from "zod";

// Formatos aceitos nas rotas de API. O navegador nunca envia preço:
// o preço é calculado no banco a partir do lote.

const uuid = z.string().uuid();

export const cartItemSchema = z.union([
  z.object({ offer_id: uuid, quantity: z.number().int().min(1).max(20), variant_id: uuid }),
  z.object({
    offer_id: uuid,
    quantity: z.number().int().min(1).max(20),
    selections: z.array(z.object({ product_id: uuid, variant_id: uuid })).min(1).max(10),
  }),
]);

export const addressSchema = z.object({
  cep: z.string().regex(/^\d{5}-?\d{3}$/, "CEP inválido"),
  rua: z.string().min(3).max(200),
  numero: z.string().min(1).max(20),
  complemento: z.string().max(100).optional(),
  bairro: z.string().min(2).max(100),
  cidade: z.string().min(2).max(100),
  uf: z.string().regex(/^[A-Z]{2}$/, "UF com duas letras maiúsculas"),
});

export const utmSchema = z
  .object({
    source: z.string().max(100).optional(),
    medium: z.string().max(100).optional(),
    campaign: z.string().max(100).optional(),
    content: z.string().max(100).optional(),
    term: z.string().max(100).optional(),
  })
  .partial()
  .default({});

const buyerSchema = z.object({
  nome: z.string().trim().min(2).max(120),
  whatsapp: z
    .string()
    .transform((s) => s.replace(/\D/g, ""))
    .pipe(z.string().regex(/^\d{10,13}$/, "WhatsApp com DDD")),
  periodo: z.number().int().min(1).max(12),
  cpf: z
    .string()
    .transform((s) => s.replace(/\D/g, ""))
    .pipe(z.string().length(11))
    .optional(),
  aceita_comunicacoes: z.boolean().default(false),
});

export const checkoutSchema = z
  .object({
    lote_id: uuid,
    itens: z.array(cartItemSchema).min(1).max(20),
    recebimento: z.enum(["retirada", "correios"]).default("retirada"),
    endereco: addressSchema.optional(),
    metodo: z.enum(["pix", "cartao"]).default("pix"),
    cupom: z.string().trim().max(40).optional(),
    utm: utmSchema,
    comprador: buyerSchema,
  })
  .refine((v) => v.recebimento === "retirada" || !!v.endereco, {
    message: "Endereço obrigatório para envio pelos Correios",
    path: ["endereco"],
  });

export type CheckoutInput = z.infer<typeof checkoutSchema>;

// Venda no plantão: a diretoria registra para um aluno pelo e-mail.
export const plantaoSchema = z.object({
  lote_id: uuid,
  itens: z.array(cartItemSchema).min(1).max(20),
  cupom: z.string().trim().max(40).optional(),
  comprador: buyerSchema.extend({ email: z.string().email().max(200) }),
});

export const subscribeSchema = z.object({
  plano: z.string().min(1).max(60),
  cpf: z
    .string()
    .transform((s) => s.replace(/\D/g, ""))
    .pipe(z.string().length(11))
    .optional(),
});

export const waitlistSchema = z.object({
  email: z.string().email().max(200),
  tipo: z.enum(["lote", "plano_socio"]),
  produto_id: uuid.optional(),
});

export const lotActionSchema = z.object({
  acao: z.enum(["abrir", "encerrar", "prorrogar", "registrar_pedido_fornecedor", "chegou", "cancelar"]),
  novo_encerramento: z.string().datetime().optional(),
  motivo: z.string().max(300).optional(),
});

export const pickupSchema = z.object({ codigo: z.string().trim().min(4).max(12) });

export const shipmentSchema = z.object({
  codigo_rastreio: z.string().trim().regex(/^[A-Z]{2}\d{9}[A-Z]{2}$/, "Código de rastreio no formato AA123456789BR"),
});

export const refundSchema = z.object({ motivo: z.string().trim().min(3).max(300) });

export const profileSchema = z
  .object({
    nome: z.string().trim().min(2).max(120),
    whatsapp: z.string().transform((s) => s.replace(/\D/g, "")).pipe(z.string().regex(/^\d{10,13}$/)),
    periodo: z.number().int().min(1).max(12),
    aceita_comunicacoes: z.boolean(),
  })
  .partial();
