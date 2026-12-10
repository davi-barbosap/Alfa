# Alfa Adrenérgica · site e sistema de vendas

Site da Atlética Alfa Adrenérgica (Medicina UNIMA/Afya, Maceió): loja em pré-venda por lotes, retirada na faculdade, venda no plantão, eventos, plano sócio e patrocinadores.

Este repositório tem o **back end das fases 1 e 2** do escopo técnico. As telas (front end) entram depois, a partir do Figma.

## O que já funciona

| Área | O que faz |
| --- | --- |
| Loja por lotes | Lote com abertura, encerramento, mínimo e máximo de peças; preço mora no lote; produtos com tamanho e cor; kits (ex.: kit calouro) |
| Pedido | Preço calculado no banco (o navegador nunca manda preço), cupom, frete dos Correios, UTM de origem, reserva de vaga sem passar do máximo |
| Pagamento | Adaptador neutro de gateway + provedor de teste; webhook assinado e idempotente; status de pagamento nunca editado à mão |
| Retirada | Código de 6 caracteres por pedido, confirmação pelo patrimônio com registro de quem entregou |
| Correios | Registro do rastreio e e-mail automático |
| Plantão | Venda presencial no mesmo sistema, com Pix na tela |
| Automações | Pix vencido cancela e libera vaga; lote encerra por data ou máximo e manda o resumo ao fornecedor; abaixo do mínimo pede decisão; aviso de chegada e último aviso de retirada; lote concluído gera relatório; evento passado é arquivado |
| Plano sócio (fase 2) | Planos mensal/anual, assinatura recorrente, tolerância de 7 dias, suspensão, cancelamento pelo próprio sócio, carteirinha digital com QR que parceiros conferem, preço e cupom de sócio, acesso antecipado ao lote, cupom de sócio em evento |
| Patrocínio (fase 2) | Vitrine pública (sem valor de contrato), mídia kit, níveis e parceiros do clube de benefícios |
| Relatórios (fase 2) | Relatório financeiro por lote (bruto, taxas, custo, margem), vendas por origem, CSV para conciliação, página de transparência com agregados |
| Segurança e LGPD | Regras de acesso por diretoria no banco, verificação em duas etapas para admin e financeiro, histórico de ações do painel, exclusão de dados a pedido |

## Começar

Pré-requisitos: Node 20+, uma conta no [Supabase](https://supabase.com) e, para os testes de banco, Postgres 15+ instalado.

```bash
npm install
cp .env.example .env.local        # preencha as chaves do Supabase e os segredos
npx supabase link --project-ref <id-do-projeto>
npx supabase db push              # aplica supabase/migrations
psql "$DATABASE_URL" -f supabase/seed.sql   # só em desenvolvimento: dados de exemplo
npm run dev
```

Simular um pagamento em desenvolvimento (sem gateway real):

```bash
curl -X POST localhost:3000/api/dev/simular-pagamento \
  -H 'Content-Type: application/json' -d '{"pedido":"ALF-XXXXXX"}'
```

## Testes

```bash
npm test          # regras, assinatura do webhook, carteirinha, validação do checkout
npm run db:test   # aplica as migrações num Postgres temporário e testa o ciclo do pedido,
                  # o máximo do lote, os cupons, o sócio e as regras de acesso
npm run typecheck
```

## Documentação

- [docs/arquitetura.md](docs/arquitetura.md): estrutura, banco, rotas de API e decisões.
- [docs/automacoes.md](docs/automacoes.md): como agendar a rotina (Vercel Cron e Supabase pg_cron).
- [docs/gateway.md](docs/gateway.md): como ligar o gateway real quando ele for escolhido.
- [CLAUDE.md](CLAUDE.md): contexto do projeto para quem continuar o desenvolvimento com o Claude Code.

## Pendências que bloqueiam o lançamento

- Conta bancária no CNPJ da atlética (pré-requisito do gateway).
- Escolha do gateway (Mercado Pago, Asaas ou Pagar.me) e o adaptador dele (ver docs/gateway.md).
- Data da calourada 2027.1 (prazo da fase 1).
- Regras de retirada definitivas (janela, prazo, item não retirado) e decisão sobre preço de sócio (desconto ou acesso antecipado; o sistema já aceita os dois).
- Telas do front end.
