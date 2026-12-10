// Erros de negócio com mensagem pronta para o comprador ou para a diretoria.
// Os códigos vêm das funções do banco (raise exception 'CODIGO').

export const ERROR_MESSAGES: Record<string, { status: number; message: string }> = {
  NAO_AUTENTICADO: { status: 401, message: "Entre com seu e-mail para continuar." },
  SEM_PERMISSAO: { status: 403, message: "Seu perfil não tem acesso a esta ação." },
  MFA_OBRIGATORIO: { status: 403, message: "Confirme a verificação em duas etapas para continuar." },
  DADOS_INVALIDOS: { status: 400, message: "Confira os dados enviados." },
  NAO_ENCONTRADO: { status: 404, message: "Não encontramos o que você procurou." },
  CARRINHO_VAZIO: { status: 400, message: "Escolha pelo menos um produto." },
  LOTE_NAO_ENCONTRADO: { status: 404, message: "Este lote não existe." },
  LOTE_FECHADO: { status: 409, message: "Este lote já encerrou. Entre na lista para saber do próximo." },
  LOTE_AINDA_NAO_ABRIU: { status: 409, message: "Este lote ainda não abriu." },
  LOTE_ESGOTADO: { status: 409, message: "As peças deste lote acabaram." },
  OFERTA_INVALIDA: { status: 400, message: "Um dos produtos não faz parte deste lote." },
  PRODUTO_INDISPONIVEL: { status: 409, message: "Um dos produtos não está mais disponível." },
  VARIANTE_INVALIDA: { status: 400, message: "Escolha um tamanho e uma cor válidos." },
  KIT_SEM_TAMANHO: { status: 400, message: "Escolha o tamanho de cada peça do kit." },
  KIT_VAZIO: { status: 409, message: "Este kit está sem itens. Avise a diretoria de produtos." },
  QUANTIDADE_INVALIDA: { status: 400, message: "A quantidade deve ser de 1 a 20." },
  CUPOM_INVALIDO: { status: 400, message: "Cupom inválido ou vencido." },
  CUPOM_SO_SOCIO: { status: 403, message: "Este cupom é só para sócios." },
  CUPOM_ESGOTADO: { status: 409, message: "Este cupom já atingiu o limite de usos." },
  PEDIDO_NAO_ENCONTRADO: { status: 404, message: "Pedido não encontrado." },
  CODIGO_INVALIDO: { status: 404, message: "Código de retirada não encontrado." },
  JA_ENTREGUE: { status: 409, message: "Este pedido já foi entregue." },
  PEDIDO_NAO_ESTA_PRONTO: { status: 409, message: "Este pedido ainda não está liberado para retirada." },
  LOTE_NAO_ESTA_ENCERRADO: { status: 409, message: "Encerre o lote antes de registrar o pedido ao fornecedor." },
  LOTE_NAO_PODE_CHEGAR: { status: 409, message: "Só um lote encerrado ou em produção pode ser marcado como chegou." },
  ACAO_INVALIDA: { status: 409, message: "Esta ação não vale para a situação atual." },
  PAGAMENTO_FALHOU: { status: 502, message: "Não conseguimos gerar o pagamento. Tente de novo em instantes." },
  ASSINATURA_EXISTENTE: { status: 409, message: "Você já tem uma assinatura." },
  ASSINATURA_NAO_ENCONTRADA: { status: 404, message: "Assinatura não encontrada." },
  WEBHOOK_INVALIDO: { status: 401, message: "Assinatura do webhook inválida." },
};

export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: string, details?: unknown) {
    const known = ERROR_MESSAGES[code];
    super(known?.message ?? code);
    this.code = code;
    this.status = known?.status ?? 500;
    this.details = details;
  }
}

// Converte o erro do Postgres/Supabase (raise exception 'CODIGO') em AppError.
export function fromDbError(err: { message?: string; code?: string } | null | undefined): AppError {
  const msg = err?.message ?? "";
  if (msg in ERROR_MESSAGES) return new AppError(msg);
  if (err?.code === "23505") return new AppError("ASSINATURA_EXISTENTE");
  return new AppError("ERRO_INTERNO", msg);
}
