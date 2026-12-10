import { formatBRL } from "../money";

// Textos dos e-mails automáticos. Curtos, diretos, sem dado sensível além do necessário.

export interface Email {
  subject: string;
  text: string;
}

const assinatura = "\n\nAtlética Alfa Adrenérgica · a maior torcida";

export function pedidoConfirmado(p: {
  nome: string;
  codigoPedido: string;
  totalCents: number;
  itens: string;
  retirada: boolean;
  codigoRetirada?: string | null;
  lote: string;
}): Email {
  const entrega = p.retirada
    ? `Seu código de retirada é ${p.codigoRetirada}. Guarde: você mostra este código na retirada, na faculdade. Avisamos por e-mail quando o ${p.lote} chegar, com local e horário.`
    : `O envio pelos Correios acontece depois da chegada do ${p.lote}. Você recebe o código de rastreio por e-mail.`;
  return {
    subject: `Pagamento confirmado · pedido ${p.codigoPedido}`,
    text: `Oi, ${primeiroNome(p.nome)}! Recebemos o pagamento do pedido ${p.codigoPedido} (${formatBRL(p.totalCents)}).\n\nItens: ${p.itens}\n\n${entrega}${assinatura}`,
  };
}

export function pedidoExpirado(p: { nome: string; codigoPedido: string }): Email {
  return {
    subject: `Pedido ${p.codigoPedido} cancelado por falta de pagamento`,
    text: `Oi, ${primeiroNome(p.nome)}. O prazo do Pix do pedido ${p.codigoPedido} venceu e ele foi cancelado. Se ainda quiser as peças, faça um novo pedido enquanto o lote estiver aberto.${assinatura}`,
  };
}

export function prontoParaRetirada(p: {
  nome: string;
  codigoPedido: string;
  codigoRetirada: string;
  local: string;
  horario: string;
  prazo: string | null;
}): Email {
  return {
    subject: `Seu pedido ${p.codigoPedido} chegou`,
    text: `Oi, ${primeiroNome(p.nome)}! Suas peças chegaram.\n\nOnde: ${p.local}\nQuando: ${p.horario}${p.prazo ? `\nRetire até: ${p.prazo}` : ""}\nCódigo de retirada: ${p.codigoRetirada}\n\nOutra pessoa pode retirar por você com este código.${assinatura}`,
  };
}

export function ultimoAvisoRetirada(p: { nome: string; codigoPedido: string; prazo: string; local: string; horario: string }): Email {
  return {
    subject: `Último aviso: retire o pedido ${p.codigoPedido} até ${p.prazo}`,
    text: `Oi, ${primeiroNome(p.nome)}. Seu pedido ${p.codigoPedido} ainda está esperando por você em ${p.local} (${p.horario}). O prazo de retirada termina em ${p.prazo}.${assinatura}`,
  };
}

export function pedidoEnviado(p: { nome: string; codigoPedido: string; rastreio: string }): Email {
  return {
    subject: `Pedido ${p.codigoPedido} enviado pelos Correios`,
    text: `Oi, ${primeiroNome(p.nome)}! Seu pedido saiu pelos Correios. Código de rastreio: ${p.rastreio}\nAcompanhe em https://rastreamento.correios.com.br${assinatura}`,
  };
}

export function pedidoReembolsado(p: { nome: string; codigoPedido: string; totalCents: number; motivo: string }): Email {
  return {
    subject: `Estorno do pedido ${p.codigoPedido}`,
    text: `Oi, ${primeiroNome(p.nome)}. Estornamos ${formatBRL(p.totalCents)} do pedido ${p.codigoPedido}. Motivo: ${p.motivo}. O prazo para o valor voltar depende do meio de pagamento.${assinatura}`,
  };
}

export function loteEncerrado(p: { lote: string; resumo: string; abaixoDoMinimo: boolean }): Email {
  return {
    subject: `${p.lote} encerrado${p.abaixoDoMinimo ? " ABAIXO DO MÍNIMO: decidir" : ": resumo para o fornecedor"}`,
    text: `${p.abaixoDoMinimo ? "O lote encerrou abaixo do mínimo de peças. Decida no painel: prorrogar ou cancelar e estornar.\n\n" : ""}Resumo por produto, tamanho e cor (pedidos pagos):\n${p.resumo}`,
  };
}

export function reembolsoPendente(p: { codigoPedido: string; motivo: string }): Email {
  return {
    subject: `Estorno pendente · pedido ${p.codigoPedido}`,
    text: `O pedido ${p.codigoPedido} precisa de estorno. Motivo: ${p.motivo}. Resolva pelo painel, em Pedidos.`,
  };
}

export function assinaturaAtiva(p: { nome: string; plano: string; numero: number }): Email {
  return {
    subject: `Bem-vindo à Alfa, sócio nº ${p.numero}`,
    text: `Oi, ${primeiroNome(p.nome)}! Sua assinatura do ${p.plano} está ativa. A carteirinha digital já está na área do sócio, com seus cupons e o preço de sócio nos lotes.${assinatura}`,
  };
}

export function cobrancaFalhou(p: { nome: string; plano: string; diasTolerancia: number }): Email {
  return {
    subject: "Não conseguimos cobrar sua assinatura",
    text: `Oi, ${primeiroNome(p.nome)}. A cobrança do ${p.plano} não passou. Seus benefícios continuam por ${p.diasTolerancia} dias; atualize o pagamento na área do sócio para não perdê-los.${assinatura}`,
  };
}

export function assinaturaSuspensa(p: { nome: string }): Email {
  return {
    subject: "Benefícios de sócio suspensos",
    text: `Oi, ${primeiroNome(p.nome)}. Como a cobrança continuou pendente, suspendemos os benefícios de sócio. Assim que o pagamento passar, tudo volta, com o mesmo número de carteirinha.${assinatura}`,
  };
}

export function assinaturaCancelada(p: { nome: string }): Email {
  return {
    subject: "Assinatura cancelada",
    text: `Oi, ${primeiroNome(p.nome)}. Sua assinatura foi cancelada. Você pode voltar quando quiser pela área do sócio.${assinatura}`,
  };
}

export function primeiroNome(nome: string): string {
  return nome.trim().split(/\s+/)[0] ?? nome;
}
