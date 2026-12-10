# Arquitetura do back end

O site é um app Next.js na Vercel com banco Postgres no Supabase. Regras que mexem com dinheiro e vagas (criar pedido, confirmar pagamento, retirada, assinatura) ficam em funções do banco, testadas em `supabase/tests`. As rotas de API conferem quem está pedindo, chamam essas funções e mandam os e-mails.

```
navegador ──> rotas /api (Next.js) ──> funções do banco (Supabase)
                     │                         ▲
                     ├──> gateway de pagamento ─┘ (webhook assinado)
                     └──> e-mail (Resend)
```

## Pastas

| Caminho | Conteúdo |
| --- | --- |
| `supabase/migrations/` | `…_fase1_base.sql` (loja, pedidos, pagamentos, retirada, eventos, histórico) e `…_fase2_socio_patrocinio.sql` (planos, assinaturas, patrocinadores, relatórios, transparência) |
| `supabase/tests/` | Testes de banco em SQL, rodados por `npm run db:test` |
| `supabase/seed.sql` | Dados de exemplo para desenvolvimento |
| `src/lib/payments/` | Interface do gateway (`types.ts`), provedor de teste, assinatura de webhook |
| `src/lib/services/` | Pedidos, lotes, assinaturas, webhook, rotina agendada, avisos à diretoria |
| `src/lib/domain/` | Regras puras (sem banco), validação de entrada, carteirinha |
| `src/lib/email/` | Envio e textos dos e-mails |
| `src/app/api/` | Rotas de API |

## Banco

Dinheiro sempre em centavos. Status em português, iguais aos do escopo.

| Tabela | Para quê |
| --- | --- |
| `people` | Pessoa (com ou sem login). Venda no plantão cria pelo e-mail; o login liga a conta depois |
| `staff_roles` | Perfis da diretoria: produtos, patrimonio, eventos_marketing, financeiro, admin |
| `products`, `variants`, `product_images` | Catálogo permanente, sem preço |
| `kits`, `kit_items` | Pacotes vendidos como um item; o comprador escolhe o tamanho de cada peça |
| `lots`, `lot_offers` | Lote de pré-venda e o preço de cada produto/kit no lote (preço de sócio e custo do fornecedor também) |
| `coupons` | Cupom percentual ou em reais, por lote ou geral, com limite de usos e opção "só sócio" |
| `orders`, `order_items`, `order_item_parts` | Pedido, itens com preço copiado na compra, e o detalhe por tamanho/cor que vira o resumo do fornecedor |
| `payments`, `webhook_events` | Pagamentos (só o gateway escreve) e registro único de cada notificação |
| `events`, `event_member_coupons` | Eventos (ingresso vendido fora) e cupom que só o sócio vê |
| `membership_plans`, `subscriptions` | Planos e assinaturas; número de carteirinha dado no primeiro pagamento |
| `sponsors` | Patrocinadores; o público só vê a visão `public_sponsors` |
| `waitlist` | "Avise-me quando abrir" e lista de espera do plano sócio |
| `audit_log` | Histórico de ações do painel |
| `app_settings` | Configurações editáveis (tolerância do sócio, link do mídia kit) |

Funções principais: `create_order` (trava o lote, calcula preço, aplica sócio e cupom, recusa se passar do máximo), `mark_order_paid` (idempotente; pagamento tardio volta se ainda couber, senão marca para estorno), `expire_pending_orders`, `close_due_lots`, `mark_lot_in_production`, `mark_lot_arrived`, `confirm_pickup`, `complete_finished_lots`, `apply_subscription_event`, `suspend_overdue_subscriptions`, `archive_past_events`.

Visões: `lot_counters` (contador público do lote), `lot_supplier_summary`, `pickup_list`, `lot_financial_report`, `sales_by_source`, `members_overview`, `public_sponsors`, `transparency_monthly`.

Uma vaga no lote é ocupada por pedido pago ou por pedido aguardando pagamento dentro do prazo do Pix. Pix vencido deixa de contar na hora, mesmo antes da rotina agendada rodar.

## Rotas de API

Respostas em JSON. Erros vêm como `{ "erro": "CODIGO", "mensagem": "texto para mostrar" }`.

| Rota | Quem | O que faz |
| --- | --- | --- |
| `GET /api/loja` | Público | Lotes à venda com produtos, tamanhos, preços e contador |
| `POST /api/checkout` | Logado | Cria o pedido e devolve o Pix ou o link do cartão |
| `GET /api/me`, `PATCH /api/me` | Logado | Dados do aluno, perfis, se é sócio; atualização de dados e consentimento |
| `GET /api/me/pedidos` | Logado | Meus pedidos, com o código de retirada depois de pago |
| `GET /api/me/pedidos/[codigo]` | Logado | Detalhe do pedido e o Pix pendente |
| `POST /api/me/exclusao` | Logado | Exclusão de dados (LGPD); registros financeiros ficam sem nome |
| `POST /api/lista-de-espera` | Público | "Avise-me quando abrir" e lista do plano sócio |
| `POST /api/socio/assinar` | Logado | Começa a assinatura e devolve o link do gateway |
| `POST /api/socio/cancelar` | Logado | O sócio cancela sozinho |
| `GET /api/socio/carteirinha` | Logado | Carteirinha e token do QR (vale 24 h) |
| `GET /api/socio/verificar/[token]` | Público (parceiros) | Confere se o sócio está em dia; mostra só primeiro nome, número e plano |
| `GET /api/socio/cupons` | Sócio | Cupons de sócio nos eventos |
| `GET /api/patrocinadores` | Público | Vitrine e link do mídia kit |
| `GET /api/transparencia` | Público | Receita mensal agregada e sócios ativos |
| `POST /api/webhooks/pagamentos` | Gateway | Notificações de pagamento e assinatura |
| `POST /api/admin/lotes/[id]` | Produtos (cancelar: financeiro) | abrir, encerrar, prorrogar, registrar_pedido_fornecedor, chegou, cancelar |
| `GET/POST /api/admin/retirada` | Patrimônio | Conferir itens pelo código e confirmar a entrega |
| `POST /api/admin/pedidos/[id]/envio` | Patrimônio | Rastreio dos Correios e aviso ao comprador |
| `POST /api/admin/pedidos/[id]/estorno` | Financeiro | Estorno pelo gateway e aviso ao comprador |
| `POST /api/admin/plantao` | Produtos, patrimônio, financeiro | Venda no plantão com Pix |
| `GET /api/admin/relatorios/lote/[id]` | Financeiro | Relatório do lote (JSON ou `?formato=csv`) |
| `GET /api/admin/relatorios/fornecedor/[id]` | Produtos | Resumo por produto, tamanho e cor (JSON, CSV ou texto) |
| `GET /api/cron/rotina` | Agendador | Rotina das automações (ver docs/automacoes.md) |
| `POST /api/dev/simular-pagamento` | Só desenvolvimento | Simula o gateway |
| `GET /auth/callback` | Supabase Auth | Volta do login por link no e-mail ou Google |

O cadastro de produtos, variantes, lotes, eventos e patrocinadores é feito pelo painel direto no banco, com a sessão do diretor: as regras de acesso liberam cada diretoria só no que ela opera. Ações que mexem em pedidos, dinheiro ou e-mails passam pelas rotas acima.

## Decisões

- **Preço de sócio**: o escopo deixou em aberto "desconto ou acesso antecipado". O sistema aceita os dois por lote: `member_price_cents` na oferta e `member_early_access_hours` no lote. Basta não preencher o que não for usado.
- **Pagamento tardio**: se o Pix for pago depois de vencer, o pedido volta quando ainda cabe no lote; senão fica marcado para estorno e o financeiro é avisado.
- **Frete**: valor fixo (`SHIPPING_FLAT_CENTS`) até integrar uma API de frete.
- **Verificação em duas etapas**: admin e financeiro só usam o painel com o segundo fator ativo no Supabase Auth.
