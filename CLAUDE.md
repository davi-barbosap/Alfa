# Site da Atlética Alfa Adrenérgica

Site e sistema de vendas da Atlética Alfa Adrenérgica (A.A.A. Medicina UNIMA, Maceió). Responsável: Davi, diretor financeiro. Idioma da interface e da conversa: português do Brasil.

## Fontes da verdade

- **Escopo técnico** (páginas, modelo de dados, fluxos, automações, stack, LGPD, painel, métricas, passagem de gestão): https://claude.ai/artifact/1HcB2RYkWc5WbG2W6pX6u6
- **Plano de membros** (níveis, cobrança, parceiros): https://claude.ai/artifact/Cjtdqfw2vXz9qSqwrks7ND
- **Design no Figma** ("Alfa Adrenérgica · Site", time Trilha Performance): https://www.figma.com/design/1Z5DiLP0Zq94pjhNkVU960
  - Páginas: Capa, Fundações, Marca, Componentes, Telas · Fase 1.
  - Telas prontas: Início e Loja (celular 390 px e desktop 1440 px) e Loja sem lote aberto (celular).

Se algo aqui conflitar com o escopo técnico, o escopo técnico vale.

## O que o site resolve

A atlética não tem sala própria e vende de forma esporádica no refeitório. Calouros não perguntam preço. O site mostra tudo com preço e permite comprar sem falar com ninguém. Público interno (alunos do curso).

## Decisões fechadas

- Pré-venda por lote com pagamento antecipado; sem estoque.
- Retirada na faculdade é o padrão (equipe de patrimônio); Correios é exceção, com frete pago pelo comprador.
- Plantões presenciais continuam, registrados no mesmo sistema (Pix do gateway).
- Fonte única de dados; nenhum sistema paralelo.
- Pagamento sempre por gateway pronto (Pix, cartão, assinatura); o sistema nunca processa cartão.
- Domínio, hospedagem, gateway e repositório em contas da atlética.
- Plano de membros é fase 2: no lançamento aparece como "Em breve · lista de espera".
- Posicionamento: "a maior torcida".

## Stack

Next.js + Supabase (Postgres, login por link no e-mail ou Google, storage) + Vercel + gateway brasileiro (a escolher: Mercado Pago, Asaas ou Pagar.me) + Resend para e-mail + GA4 ou Plausible + UTM gravada no pedido.

## Design system (tokens do Figma)

- Fundo: base #0F0F0F, surface #181818, elevated #242424.
- Acento único: amarelo Alfa #FCC512 (ações principais). Texto sobre amarelo: preto.
- Texto: primário #FFFFFF, secundário #9A9A9A, apoio #8A8A8A.
- Status: sucesso #2FAE5B, erro #E5484D (texto preto), alerta #E8690B.
- Contornos: padrão #242424, neutro forte #8A8A8A.
- Fontes (Google Fonts): Teko (títulos de impacto e preços) e Barlow (o resto). Grafite (Sprite Graffiti) só em chamadas emocionais; conferir a licença para web antes de usar, ou usar como SVG.
- Cantos: 4, 8, 16, 24, 32 e pílula (botões, badges, chips).
- Espaçamento: 4, 8, 12, 16, 24, 32, 48, 64.
- Sombra: shadow-lg do Tailwind. Sem degradês decorativos, sem brilho em botões.
- Componentes: Button (Primary/Secondary/Ghost × M/L), Badge, Chip, Product Card (Aberto/Encerrado), Event Card (À venda/Em breve), Header e Footer (Mobile/Desktop).
- Áreas de toque mínimas de 44 px.

## Skills de interface

- **baseline-ui** e **fixing-accessibility** (github.com/ibelick/skills): base obrigatória.
- **apple-design** (github.com/emilkowalski/skills): só para interações e movimento (resposta imediata ao toque, folhas deslizantes como o seletor de tamanho e a sacola, transições interrompíveis). Quando ela conflitar com a baseline-ui (animação não pedida, desfoque grande em superfícies), vale a baseline-ui, e sempre com `prefers-reduced-motion`.

## Regras de código

- Tailwind com valores padrão mais as variáveis do design system; `cn` (clsx + tailwind-merge).
- Primitivas acessíveis (Base UI, Radix ou React Aria) para menus, diálogos e seletores; não misturar bibliotecas na mesma tela.
- `aria-label` em botões só com ícone; foco sempre visível.
- `text-balance` em títulos, `text-pretty` em textos, `tabular-nums` em preços e contadores.
- `h-dvh`, área segura do celular respeitada em elementos fixos.
- Erros ao lado da ação; esqueletos no carregamento; estados vazios com uma única ação.
- Ação destrutiva sempre com diálogo de confirmação.

## Fase 1 (prazo: acolhimento da calourada 2027.1)

Início, Loja, Produto, Checkout, Meu pedido, Calouro, Eventos, Sobre e Contato; painel com produtos, lotes, pedidos e lista de retirada. Próximas telas a desenhar no Figma: Produto, Checkout e Meus pedidos, com estados de erro e esgotado.

## Pendências que bloqueiam

- Conta bancária no CNPJ (pré-requisito do gateway).
- Data da calourada 2027.1.
- Escolha do gateway.
- Fotos reais da torcida; número real de modalidades.

## Back end (já implementado)

- Banco: `supabase/migrations` (fase 1 e fase 2). Toda regra de dinheiro e vaga fica em funções do banco; mudou regra, mudou a função e o teste em `supabase/tests`.
- Pagamento: só pela interface `src/lib/payments/types.ts`. Provedor atual: `teste`. Gateway real: ver `docs/gateway.md`.
- Rotas de API e decisões: `docs/arquitetura.md`. Rotina agendada: `docs/automacoes.md`.
- Antes de commitar: `npm test`, `npm run db:test` e `npm run typecheck`.
- Nunca: aceitar preço vindo do navegador, editar status de pagamento à mão, expor `sponsors.contract_value_cents` ou dados pessoais em rota pública.
