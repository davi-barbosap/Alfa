-- =============================================================================
-- Fase 1 · base do sistema de vendas da Atlética Alfa Adrenérgica
-- Loja por lotes (pré-venda), pedidos, pagamentos pelo gateway, retirada,
-- envio pelos Correios, venda no plantão, eventos e histórico do painel.
--
-- Convenções
--   * Dinheiro sempre em centavos (integer). Nunca float.
--   * Nomes de status em português, iguais aos do escopo técnico.
--   * Escritas sensíveis (pedido, pagamento, retirada) passam por funções
--     deste arquivo, chamadas pelo servidor com a chave de serviço.
--   * As regras de acesso (RLS) valem para leituras feitas com a sessão do
--     usuário (site e painel).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------------
create type public.staff_role as enum (
  'produtos', 'patrimonio', 'eventos_marketing', 'financeiro', 'admin'
);

create type public.lot_status as enum (
  'rascunho', 'aberto', 'encerrado', 'em_producao',
  'disponivel_retirada', 'concluido', 'cancelado'
);

create type public.order_status as enum (
  'aguardando_pagamento', 'pago', 'em_producao', 'pronto_retirada',
  'entregue', 'enviado', 'cancelado', 'reembolsado'
);

create type public.delivery_method as enum ('retirada', 'correios');
create type public.sales_channel   as enum ('site', 'plantao');
create type public.payment_method  as enum ('pix', 'cartao', 'boleto');
create type public.payment_status  as enum ('pendente', 'aprovado', 'recusado', 'expirado', 'estornado');
create type public.event_status    as enum ('rascunho', 'publicado', 'passado', 'cancelado');

-- ---------------------------------------------------------------------------
-- Utilidades
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Código aleatório sem caracteres ambíguos (sem 0/O, 1/I/L).
-- Usa gen_random_uuid() como fonte de bytes aleatórios seguros.
create or replace function public.random_code(len int)
returns text language plpgsql volatile as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  bytes bytea := '';
  result text := '';
  i int;
begin
  while length(bytes) < len loop
    bytes := bytes || uuid_send(gen_random_uuid());
  end loop;
  for i in 0 .. len - 1 loop
    result := result || substr(alphabet, (get_byte(bytes, i) % length(alphabet)) + 1, 1);
  end loop;
  return result;
end $$;

-- ---------------------------------------------------------------------------
-- Pessoas e perfis da diretoria
-- ---------------------------------------------------------------------------
-- "Pessoa" existe mesmo sem login: uma venda no plantão cria a pessoa pelo
-- e-mail, e quando ela entra no site pela primeira vez a conta é ligada.
create table public.people (
  id               uuid primary key default gen_random_uuid(),
  auth_user_id     uuid unique references auth.users (id) on delete set null,
  name             text not null check (length(trim(name)) between 2 and 120),
  email            text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  whatsapp         text,
  period           smallint check (period between 1 and 12),
  cpf              text check (cpf is null or cpf ~ '^\d{11}$'),
  marketing_opt_in boolean not null default false,
  marketing_opt_in_at timestamptz,
  anonymized_at    timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index people_email_key on public.people (lower(email));
create trigger people_updated_at before update on public.people
  for each row execute function public.set_updated_at();

create table public.staff_roles (
  person_id  uuid not null references public.people (id) on delete cascade,
  role       public.staff_role not null,
  granted_by uuid references public.people (id),
  granted_at timestamptz not null default now(),
  primary key (person_id, role)
);

-- Pessoa ligada ao usuário logado (null para visitante).
create or replace function public.current_person_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.people where auth_user_id = auth.uid()
$$;

-- O usuário logado tem o perfil pedido? Admin tem todos.
create or replace function public.has_role(r public.staff_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.staff_roles s
    join public.people p on p.id = s.person_id
    where p.auth_user_id = auth.uid()
      and (s.role = r or s.role = 'admin')
  )
$$;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.staff_roles s
    join public.people p on p.id = s.person_id
    where p.auth_user_id = auth.uid()
  )
$$;

-- Substituída na fase 2 (plano sócio). Na fase 1 ninguém é sócio.
create or replace function public.is_member(p_person_id uuid)
returns boolean language sql stable as $$
  select false
$$;

-- ---------------------------------------------------------------------------
-- Catálogo: produtos, variantes, fotos e kits
-- ---------------------------------------------------------------------------
create table public.products (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name        text not null,
  description text,
  category    text not null default 'vestuario',
  size_chart  jsonb,                         -- tabela de medidas exibida no produto
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger products_updated_at before update on public.products
  for each row execute function public.set_updated_at();

create table public.product_images (
  id           uuid primary key default gen_random_uuid(),
  product_id   uuid not null references public.products (id) on delete cascade,
  storage_path text not null,               -- caminho no Supabase Storage
  alt          text not null,
  position     smallint not null default 0
);

create table public.variants (
  id         uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  size       text not null default 'unico',
  color      text not null default 'padrao',
  active     boolean not null default true,
  unique (product_id, size, color)
);

create table public.kits (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  name        text not null,
  description text,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- Itens de um kit são produtos; o comprador escolhe tamanho/cor de cada um.
create table public.kit_items (
  kit_id     uuid not null references public.kits (id) on delete cascade,
  product_id uuid not null references public.products (id),
  quantity   smallint not null default 1 check (quantity > 0),
  primary key (kit_id, product_id)
);

-- ---------------------------------------------------------------------------
-- Lotes de pré-venda e ofertas (o preço mora no lote)
-- ---------------------------------------------------------------------------
create table public.lots (
  id                 uuid primary key default gen_random_uuid(),
  slug               text not null unique,
  name               text not null,           -- ex.: Lote 01/2027
  description        text,
  opens_at           timestamptz not null,
  closes_at          timestamptz not null,
  min_pieces         int not null default 0 check (min_pieces >= 0),
  max_pieces         int check (max_pieces is null or max_pieces > 0),
  supplier           text,
  supplier_ordered_at timestamptz,
  expected_arrival   date,
  arrived_at         timestamptz,
  pickup_location    text,
  pickup_schedule    text,                    -- ex.: "terças e quintas, 12h às 13h30"
  pickup_deadline    date,
  member_early_access_hours int not null default 0 check (member_early_access_hours >= 0),
  status             public.lot_status not null default 'rascunho',
  needs_decision     boolean not null default false, -- encerrou abaixo do mínimo
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (closes_at > opens_at),
  check (max_pieces is null or max_pieces >= min_pieces)
);
create trigger lots_updated_at before update on public.lots
  for each row execute function public.set_updated_at();

-- Uma oferta é um produto (qualquer variante ativa) ou um kit dentro do lote.
create table public.lot_offers (
  id                 uuid primary key default gen_random_uuid(),
  lot_id             uuid not null references public.lots (id) on delete cascade,
  product_id         uuid references public.products (id),
  kit_id             uuid references public.kits (id),
  price_cents        int not null check (price_cents > 0),
  member_price_cents int check (member_price_cents is null or member_price_cents > 0),
  unit_cost_cents    int not null default 0 check (unit_cost_cents >= 0),
  position           smallint not null default 0,
  check ((product_id is null) <> (kit_id is null)),
  check (member_price_cents is null or member_price_cents <= price_cents),
  unique (lot_id, product_id),
  unique (lot_id, kit_id)
);

-- ---------------------------------------------------------------------------
-- Cupons (fase 1 usa cupons comuns; "só para sócio" vale a partir da fase 2)
-- ---------------------------------------------------------------------------
create table public.coupons (
  id            uuid primary key default gen_random_uuid(),
  code          text not null,
  description   text,
  percent_off   smallint check (percent_off between 1 and 100),
  amount_off_cents int check (amount_off_cents > 0),
  member_only   boolean not null default false,
  lot_id        uuid references public.lots (id) on delete cascade, -- null = qualquer lote
  starts_at     timestamptz,
  ends_at       timestamptz,
  max_uses      int check (max_uses > 0),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  check ((percent_off is null) <> (amount_off_cents is null))
);
create unique index coupons_code_key on public.coupons (upper(code));

-- ---------------------------------------------------------------------------
-- Pedidos
-- ---------------------------------------------------------------------------
create table public.orders (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique default ('ALF-' || public.random_code(6)),
  person_id        uuid not null references public.people (id),
  lot_id           uuid not null references public.lots (id),
  channel          public.sales_channel not null default 'site',
  delivery_method  public.delivery_method not null default 'retirada',
  shipping_address jsonb,
  subtotal_cents   int not null check (subtotal_cents >= 0),
  discount_cents   int not null default 0 check (discount_cents >= 0),
  shipping_cents   int not null default 0 check (shipping_cents >= 0),
  total_cents      int not null check (total_cents >= 0),
  coupon_id        uuid references public.coupons (id),
  member_pricing   boolean not null default false,
  status           public.order_status not null default 'aguardando_pagamento',
  pickup_code      text unique,
  expires_at       timestamptz,
  paid_at          timestamptz,
  production_at    timestamptz,
  ready_at         timestamptz,
  pickup_reminded_at timestamptz,               -- último aviso antes do prazo de retirada
  delivered_at     timestamptz,
  delivered_by     uuid references public.people (id),
  shipped_at       timestamptz,
  tracking_code    text,
  cancelled_at     timestamptz,
  cancel_reason    text,
  refunded_at      timestamptz,
  needs_refund     boolean not null default false, -- pagou depois de expirar e o lote já estava cheio
  utm_source       text,
  utm_medium       text,
  utm_campaign     text,
  utm_content      text,
  utm_term         text,
  created_by       uuid references public.people (id), -- diretor que registrou (plantão)
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (total_cents = subtotal_cents - discount_cents + shipping_cents),
  check (delivery_method = 'retirada' or shipping_address is not null)
);
create index orders_person_idx on public.orders (person_id, created_at desc);
create index orders_lot_status_idx on public.orders (lot_id, status);
create index orders_pending_idx on public.orders (expires_at) where status = 'aguardando_pagamento';
create trigger orders_updated_at before update on public.orders
  for each row execute function public.set_updated_at();

create table public.order_items (
  id               uuid primary key default gen_random_uuid(),
  order_id         uuid not null references public.orders (id) on delete cascade,
  lot_offer_id     uuid not null references public.lot_offers (id),
  product_id       uuid references public.products (id),
  kit_id           uuid references public.kits (id),
  description      text not null,               -- nome copiado no momento da compra
  quantity         int not null check (quantity between 1 and 20),
  unit_price_cents int not null check (unit_price_cents >= 0), -- copiado; nunca muda
  unit_cost_cents  int not null default 0,
  pieces_per_unit  int not null default 1 check (pieces_per_unit >= 1),
  line_total_cents int not null,
  check (line_total_cents = unit_price_cents * quantity)
);
create index order_items_order_idx on public.order_items (order_id);

-- Detalhe por variante (tamanho/cor). Base do resumo para o fornecedor.
create table public.order_item_parts (
  id            uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references public.order_items (id) on delete cascade,
  variant_id    uuid not null references public.variants (id),
  quantity      int not null check (quantity > 0)
);
create index order_item_parts_item_idx on public.order_item_parts (order_item_id);

-- ---------------------------------------------------------------------------
-- Pagamentos (só o gateway escreve aqui, pelo webhook)
-- ---------------------------------------------------------------------------
create table public.payments (
  id                  uuid primary key default gen_random_uuid(),
  order_id            uuid references public.orders (id),
  provider            text not null,
  provider_payment_id text not null,
  method              public.payment_method,
  status              public.payment_status not null default 'pendente',
  gross_cents         int not null check (gross_cents >= 0),
  fee_cents           int not null default 0 check (fee_cents >= 0),
  net_cents           int generated always as (gross_cents - fee_cents) stored,
  checkout_url        text,
  pix_copy_paste      text,
  pix_qr_base64       text,
  expires_at          timestamptz,
  paid_at             timestamptz,
  refunded_at         timestamptz,
  raw                 jsonb,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (provider, provider_payment_id)
);
create index payments_order_idx on public.payments (order_id);
create trigger payments_updated_at before update on public.payments
  for each row execute function public.set_updated_at();

-- Cada notificação do gateway é guardada uma vez (idempotência).
create table public.webhook_events (
  id           uuid primary key default gen_random_uuid(),
  provider     text not null,
  event_id     text not null,
  type         text not null,
  payload      jsonb not null,
  received_at  timestamptz not null default now(),
  processed_at timestamptz,
  error        text,
  unique (provider, event_id)
);

-- ---------------------------------------------------------------------------
-- Eventos (o ingresso é vendido fora; o site só aponta)
-- ---------------------------------------------------------------------------
create table public.events (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  name        text not null,
  description text,
  starts_at   timestamptz not null,
  ends_at     timestamptz,
  location    text,
  ticket_url  text check (ticket_url is null or ticket_url ~ '^https://'),
  image_path  text,
  status      public.event_status not null default 'rascunho',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index events_starts_idx on public.events (starts_at);
create trigger events_updated_at before update on public.events
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Lista de espera ("Avise-me quando abrir")
-- ---------------------------------------------------------------------------
create table public.waitlist (
  id         uuid primary key default gen_random_uuid(),
  email      text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  kind       text not null check (kind in ('lote', 'plano_socio')),
  product_id uuid references public.products (id) on delete cascade,
  notified_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index waitlist_unique on public.waitlist
  (lower(email), kind, coalesce(product_id, '00000000-0000-0000-0000-000000000000'));

-- ---------------------------------------------------------------------------
-- Histórico de tudo o que é feito no painel
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id              bigint generated always as identity primary key,
  actor_person_id uuid references public.people (id),
  action          text not null,
  entity          text not null,
  entity_id       text,
  before          jsonb,
  after           jsonb,
  created_at      timestamptz not null default now()
);
create index audit_log_entity_idx on public.audit_log (entity, entity_id);
create index audit_log_created_idx on public.audit_log (created_at desc);

-- =============================================================================
-- Regras de negócio no banco
-- =============================================================================

-- Pedidos que ocupam vaga no lote: pagos em diante, ou aguardando dentro do prazo.
create or replace function public.order_holds_capacity(s public.order_status, exp timestamptz)
returns boolean language sql immutable as $$
  select s in ('pago', 'em_producao', 'pronto_retirada', 'entregue', 'enviado')
      or (s = 'aguardando_pagamento' and (exp is null or exp > now()))
$$;

create or replace function public.lot_pieces_reserved(p_lot_id uuid)
returns int language sql stable security definer set search_path = public as $$
  select coalesce(sum(oi.quantity * oi.pieces_per_unit), 0)::int
  from public.orders o
  join public.order_items oi on oi.order_id = o.id
  where o.lot_id = p_lot_id
    and public.order_holds_capacity(o.status, o.expires_at)
$$;

create or replace function public.lot_pieces_sold(p_lot_id uuid)
returns int language sql stable security definer set search_path = public as $$
  select coalesce(sum(oi.quantity * oi.pieces_per_unit), 0)::int
  from public.orders o
  join public.order_items oi on oi.order_id = o.id
  where o.lot_id = p_lot_id
    and o.status in ('pago', 'em_producao', 'pronto_retirada', 'entregue', 'enviado')
$$;

-- Contador público do lote (peças vendidas contra o mínimo e o máximo).
create or replace view public.lot_counters as
  select l.id as lot_id, l.slug, l.status, l.min_pieces, l.max_pieces,
         public.lot_pieces_sold(l.id)     as pieces_sold,
         public.lot_pieces_reserved(l.id) as pieces_reserved
  from public.lots l
  where l.status <> 'rascunho';

-- -----------------------------------------------------------------------------
-- create_order: cria o pedido de forma atômica.
--   * trava o lote para que dois compradores não passem do máximo ao mesmo tempo;
--   * calcula preços no banco (o navegador nunca manda preço);
--   * aplica preço de sócio e acesso antecipado de sócio quando houver;
--   * valida cupom.
-- p_items: [{"offer_id": uuid, "quantity": int, "variant_id": uuid}            -- produto
--           {"offer_id": uuid, "quantity": int, "selections": [{"product_id","variant_id"}]}] -- kit
-- -----------------------------------------------------------------------------
create or replace function public.create_order(
  p_person_id        uuid,
  p_lot_id           uuid,
  p_items            jsonb,
  p_delivery_method  public.delivery_method,
  p_shipping_address jsonb,
  p_shipping_cents   int,
  p_channel          public.sales_channel,
  p_coupon_code      text,
  p_utm              jsonb,
  p_created_by       uuid,
  p_expires_minutes  int
) returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  v_lot        public.lots;
  v_member     boolean := public.is_member(p_person_id);
  v_order      public.orders;
  v_item       jsonb;
  v_offer      public.lot_offers;
  v_qty        int;
  v_price      int;
  v_pieces     int;
  v_desc       text;
  v_subtotal   int := 0;
  v_new_pieces int := 0;
  v_discount   int := 0;
  v_coupon     public.coupons;
  v_order_item_id uuid;
  v_sel        jsonb;
  v_variant    uuid;
  v_kit_item   record;
  v_uses       int;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'CARRINHO_VAZIO' using errcode = 'P0001';
  end if;

  select * into v_lot from public.lots where id = p_lot_id for update;
  if not found then
    raise exception 'LOTE_NAO_ENCONTRADO' using errcode = 'P0001';
  end if;
  if v_lot.status <> 'aberto' then
    raise exception 'LOTE_FECHADO' using errcode = 'P0001';
  end if;
  if now() >= v_lot.closes_at then
    raise exception 'LOTE_FECHADO' using errcode = 'P0001';
  end if;
  if now() < v_lot.opens_at - make_interval(hours => case when v_member then v_lot.member_early_access_hours else 0 end) then
    raise exception 'LOTE_AINDA_NAO_ABRIU' using errcode = 'P0001';
  end if;

  insert into public.orders (
    person_id, lot_id, channel, delivery_method, shipping_address,
    subtotal_cents, discount_cents, shipping_cents, total_cents,
    member_pricing, status, expires_at,
    utm_source, utm_medium, utm_campaign, utm_content, utm_term, created_by
  ) values (
    p_person_id, p_lot_id, p_channel, p_delivery_method,
    case when p_delivery_method = 'correios' then p_shipping_address end,
    0, 0, case when p_delivery_method = 'correios' then greatest(p_shipping_cents, 0) else 0 end,
    case when p_delivery_method = 'correios' then greatest(p_shipping_cents, 0) else 0 end,
    v_member, 'aguardando_pagamento', now() + make_interval(mins => p_expires_minutes),
    left(p_utm->>'source', 100), left(p_utm->>'medium', 100), left(p_utm->>'campaign', 100),
    left(p_utm->>'content', 100), left(p_utm->>'term', 100), p_created_by
  ) returning * into v_order;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_item->>'quantity')::int, 0);
    if v_qty < 1 or v_qty > 20 then
      raise exception 'QUANTIDADE_INVALIDA' using errcode = 'P0001';
    end if;

    select * into v_offer from public.lot_offers
      where id = (v_item->>'offer_id')::uuid and lot_id = p_lot_id;
    if not found then
      raise exception 'OFERTA_INVALIDA' using errcode = 'P0001';
    end if;

    v_price := case when v_member and v_offer.member_price_cents is not null
                    then v_offer.member_price_cents else v_offer.price_cents end;

    if v_offer.product_id is not null then
      select p.name into v_desc from public.products p
        where p.id = v_offer.product_id and p.active;
      if not found then
        raise exception 'PRODUTO_INDISPONIVEL' using errcode = 'P0001';
      end if;
      v_variant := (v_item->>'variant_id')::uuid;
      perform 1 from public.variants
        where id = v_variant and product_id = v_offer.product_id and active;
      if not found then
        raise exception 'VARIANTE_INVALIDA' using errcode = 'P0001';
      end if;
      v_pieces := 1;

      insert into public.order_items (order_id, lot_offer_id, product_id, description, quantity,
        unit_price_cents, unit_cost_cents, pieces_per_unit, line_total_cents)
      values (v_order.id, v_offer.id, v_offer.product_id, v_desc, v_qty,
        v_price, v_offer.unit_cost_cents, 1, v_price * v_qty)
      returning id into v_order_item_id;

      insert into public.order_item_parts (order_item_id, variant_id, quantity)
      values (v_order_item_id, v_variant, v_qty);
    else
      select k.name into v_desc from public.kits k where k.id = v_offer.kit_id and k.active;
      if not found then
        raise exception 'PRODUTO_INDISPONIVEL' using errcode = 'P0001';
      end if;
      select coalesce(sum(quantity), 0) into v_pieces from public.kit_items where kit_id = v_offer.kit_id;
      if v_pieces = 0 then
        raise exception 'KIT_VAZIO' using errcode = 'P0001';
      end if;

      insert into public.order_items (order_id, lot_offer_id, kit_id, description, quantity,
        unit_price_cents, unit_cost_cents, pieces_per_unit, line_total_cents)
      values (v_order.id, v_offer.id, v_offer.kit_id, v_desc, v_qty,
        v_price, v_offer.unit_cost_cents, v_pieces, v_price * v_qty)
      returning id into v_order_item_id;

      -- cada produto do kit precisa de uma variante escolhida
      for v_kit_item in select * from public.kit_items where kit_id = v_offer.kit_id loop
        select s into v_sel from jsonb_array_elements(coalesce(v_item->'selections', '[]'::jsonb)) s
          where (s->>'product_id')::uuid = v_kit_item.product_id limit 1;
        if v_sel is null then
          raise exception 'KIT_SEM_TAMANHO' using errcode = 'P0001';
        end if;
        v_variant := (v_sel->>'variant_id')::uuid;
        perform 1 from public.variants
          where id = v_variant and product_id = v_kit_item.product_id and active;
        if not found then
          raise exception 'VARIANTE_INVALIDA' using errcode = 'P0001';
        end if;
        insert into public.order_item_parts (order_item_id, variant_id, quantity)
        values (v_order_item_id, v_variant, v_kit_item.quantity * v_qty);
        v_sel := null;
      end loop;
    end if;

    v_subtotal := v_subtotal + v_price * v_qty;
    v_new_pieces := v_new_pieces + v_pieces * v_qty;
  end loop;

  -- máximo de peças (conta o pedido atual, que já foi inserido)
  if v_lot.max_pieces is not null and public.lot_pieces_reserved(p_lot_id) > v_lot.max_pieces then
    raise exception 'LOTE_ESGOTADO' using errcode = 'P0001';
  end if;

  -- cupom
  if p_coupon_code is not null and length(trim(p_coupon_code)) > 0 then
    select * into v_coupon from public.coupons
      where upper(code) = upper(trim(p_coupon_code)) and active
        and (lot_id is null or lot_id = p_lot_id)
        and (starts_at is null or starts_at <= now())
        and (ends_at is null or ends_at > now())
      for update;
    if not found then
      raise exception 'CUPOM_INVALIDO' using errcode = 'P0001';
    end if;
    if v_coupon.member_only and not v_member then
      raise exception 'CUPOM_SO_SOCIO' using errcode = 'P0001';
    end if;
    if v_coupon.max_uses is not null then
      select count(*) into v_uses from public.orders
        where coupon_id = v_coupon.id and public.order_holds_capacity(status, expires_at);
      if v_uses >= v_coupon.max_uses then
        raise exception 'CUPOM_ESGOTADO' using errcode = 'P0001';
      end if;
    end if;
    v_discount := least(v_subtotal,
      coalesce(v_coupon.amount_off_cents, (v_subtotal * v_coupon.percent_off) / 100));
  end if;

  update public.orders
     set subtotal_cents = v_subtotal,
         discount_cents = v_discount,
         coupon_id      = v_coupon.id,
         total_cents    = v_subtotal - v_discount + shipping_cents
   where id = v_order.id
  returning * into v_order;

  return v_order;
end $$;

-- -----------------------------------------------------------------------------
-- mark_order_paid: chamado quando o gateway confirma. Idempotente.
-- Retorna 'pago' | 'ja_pago' | 'reembolsar' (pagou depois de expirar e
-- o lote não tem mais vaga: o financeiro estorna).
-- -----------------------------------------------------------------------------
create or replace function public.mark_order_paid(p_order_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
  v_lot   public.lots;
  v_code  text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'PEDIDO_NAO_ENCONTRADO' using errcode = 'P0001';
  end if;

  if v_order.status in ('pago', 'em_producao', 'pronto_retirada', 'entregue', 'enviado') then
    return 'ja_pago';
  end if;
  if v_order.status = 'reembolsado' then
    return 'ja_pago';
  end if;

  select * into v_lot from public.lots where id = v_order.lot_id for update;

  -- pagamento de pedido que tinha expirado: só volta se ainda couber no lote
  if v_order.status = 'cancelado' then
    if v_lot.status not in ('aberto', 'encerrado')
       or (v_lot.max_pieces is not null and
           public.lot_pieces_reserved(v_lot.id) +
           (select coalesce(sum(quantity * pieces_per_unit), 0) from public.order_items where order_id = p_order_id)
           > v_lot.max_pieces) then
      update public.orders set needs_refund = true where id = p_order_id;
      return 'reembolsar';
    end if;
  end if;

  if v_order.delivery_method = 'retirada' then
    loop
      v_code := public.random_code(6);
      exit when not exists (select 1 from public.orders where pickup_code = v_code);
    end loop;
  end if;

  update public.orders
     set status = case when v_lot.status in ('em_producao') then 'em_producao'::public.order_status
                       when v_lot.status = 'disponivel_retirada' and v_order.delivery_method = 'retirada'
                         then 'pronto_retirada'::public.order_status
                       else 'pago'::public.order_status end,
         paid_at = now(),
         pickup_code = coalesce(pickup_code, v_code),
         cancelled_at = null,
         cancel_reason = null
   where id = p_order_id;
  return 'pago';
end $$;

-- Pix/boleto não pago no prazo: cancela e libera a vaga.
create or replace function public.expire_pending_orders()
returns setof public.orders language sql security definer set search_path = public as $$
  update public.orders
     set status = 'cancelado', cancelled_at = now(), cancel_reason = 'pagamento_expirado'
   where status = 'aguardando_pagamento' and expires_at <= now()
  returning *
$$;

-- Fecha lotes que passaram da data de encerramento ou venderam o máximo.
-- Marca para decisão (prorrogar ou cancelar e estornar) quem ficou abaixo do mínimo.
create or replace function public.close_due_lots()
returns setof public.lots language plpgsql security definer set search_path = public as $$
begin
  return query
  update public.lots l
     set status = 'encerrado',
         needs_decision = public.lot_pieces_sold(l.id) < l.min_pieces
   where l.status = 'aberto'
     and (l.closes_at <= now()
          or (l.max_pieces is not null and public.lot_pieces_sold(l.id) >= l.max_pieces))
  returning l.*;
end $$;

-- Abre lotes cuja data de abertura chegou (rascunho continua manual).
-- Lotes "agendados" ficam com status aberto e opens_at no futuro; o site
-- mostra "abre em" até lá. Esta função não muda nada; existe para clareza.

-- Produtos registrou o pedido ao fornecedor.
create or replace function public.mark_lot_in_production(p_lot_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.lots set status = 'em_producao', supplier_ordered_at = coalesce(supplier_ordered_at, now()),
         needs_decision = false
   where id = p_lot_id and status = 'encerrado';
  if not found then
    raise exception 'LOTE_NAO_ESTA_ENCERRADO' using errcode = 'P0001';
  end if;
  update public.orders set status = 'em_producao', production_at = now()
   where lot_id = p_lot_id and status = 'pago';
end $$;

-- Produtos marcou "chegou e conferido": retirada liberada.
create or replace function public.mark_lot_arrived(p_lot_id uuid)
returns setof public.orders language plpgsql security definer set search_path = public as $$
begin
  update public.lots set status = 'disponivel_retirada', arrived_at = now()
   where id = p_lot_id and status in ('encerrado', 'em_producao');
  if not found then
    raise exception 'LOTE_NAO_PODE_CHEGAR' using errcode = 'P0001';
  end if;
  return query
  update public.orders
     set status = 'pronto_retirada', ready_at = now()
   where lot_id = p_lot_id
     and delivery_method = 'retirada'
     and status in ('pago', 'em_producao')
  returning *;
end $$;

-- Patrimônio confirma a entrega pelo código mostrado no celular do aluno.
create or replace function public.confirm_pickup(p_pickup_code text, p_staff_person_id uuid)
returns public.orders language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
begin
  select * into v_order from public.orders
   where pickup_code = upper(trim(p_pickup_code)) for update;
  if not found then
    raise exception 'CODIGO_INVALIDO' using errcode = 'P0001';
  end if;
  if v_order.status = 'entregue' then
    raise exception 'JA_ENTREGUE' using errcode = 'P0001';
  end if;
  if v_order.status <> 'pronto_retirada' then
    raise exception 'PEDIDO_NAO_ESTA_PRONTO' using errcode = 'P0001';
  end if;
  update public.orders
     set status = 'entregue', delivered_at = now(), delivered_by = p_staff_person_id
   where id = v_order.id
  returning * into v_order;
  return v_order;
end $$;

-- Lote concluído quando não sobra pedido pago esperando retirada ou envio.
create or replace function public.complete_finished_lots()
returns setof public.lots language sql security definer set search_path = public as $$
  update public.lots l set status = 'concluido'
   where l.status = 'disponivel_retirada'
     and not exists (
       select 1 from public.orders o
        where o.lot_id = l.id
          and o.status in ('pago', 'em_producao', 'pronto_retirada', 'aguardando_pagamento'))
  returning l.*
$$;

-- Eventos que já passaram vão para "eventos passados".
create or replace function public.archive_past_events()
returns int language sql security definer set search_path = public as $$
  with moved as (
    update public.events set status = 'passado'
     where status = 'publicado' and coalesce(ends_at, starts_at + interval '6 hours') < now()
    returning 1)
  select count(*)::int from moved
$$;

-- Resumo para o fornecedor: quantidade por produto, tamanho e cor (pedidos pagos).
create or replace view public.lot_supplier_summary with (security_invoker = true) as
  select o.lot_id, p.name as product, v.size, v.color, sum(oip.quantity)::int as quantity
  from public.orders o
  join public.order_items oi on oi.order_id = o.id
  join public.order_item_parts oip on oip.order_item_id = oi.id
  join public.variants v on v.id = oip.variant_id
  join public.products p on p.id = v.product_id
  where o.status in ('pago', 'em_producao', 'pronto_retirada', 'entregue', 'enviado')
  group by o.lot_id, p.name, v.size, v.color;

-- Lista de retirada (patrimônio consulta pelo painel; não circula em grupo).
create or replace view public.pickup_list with (security_invoker = true) as
  select o.id as order_id, o.code, o.lot_id, o.status, o.pickup_code, o.ready_at,
         o.delivered_at, pe.name as buyer_name, pe.period,
         (select string_agg(oi.quantity || 'x ' || oi.description, ', ')
            from public.order_items oi where oi.order_id = o.id) as items
  from public.orders o
  join public.people pe on pe.id = o.person_id
  where o.delivery_method = 'retirada'
    and o.status in ('pago', 'em_producao', 'pronto_retirada', 'entregue');

-- =============================================================================
-- Regras de acesso (RLS)
-- =============================================================================
alter table public.people           enable row level security;
alter table public.staff_roles      enable row level security;
alter table public.products         enable row level security;
alter table public.product_images   enable row level security;
alter table public.variants         enable row level security;
alter table public.kits             enable row level security;
alter table public.kit_items        enable row level security;
alter table public.lots             enable row level security;
alter table public.lot_offers       enable row level security;
alter table public.coupons          enable row level security;
alter table public.orders           enable row level security;
alter table public.order_items      enable row level security;
alter table public.order_item_parts enable row level security;
alter table public.payments         enable row level security;
alter table public.webhook_events   enable row level security;
alter table public.events           enable row level security;
alter table public.waitlist         enable row level security;
alter table public.audit_log        enable row level security;

-- Pessoas: cada um vê e edita os próprios dados; a diretoria vê todos.
create policy people_select on public.people for select
  using (auth_user_id = auth.uid() or public.is_staff());
create policy people_update_self on public.people for update
  using (auth_user_id = auth.uid()) with check (auth_user_id = auth.uid());
-- só estes campos podem ser alterados pelo próprio usuário
revoke update on public.people from anon, authenticated;
grant update (name, whatsapp, period, marketing_opt_in, marketing_opt_in_at) on public.people to authenticated;

create policy staff_roles_select on public.staff_roles for select
  using (person_id = public.current_person_id() or public.has_role('admin'));
create policy staff_roles_admin on public.staff_roles for all
  using (public.has_role('admin')) with check (public.has_role('admin'));

-- Catálogo: público lê o que está ativo; produtos gerencia.
create policy products_read on public.products for select
  using (active or public.has_role('produtos'));
create policy products_write on public.products for all
  using (public.has_role('produtos')) with check (public.has_role('produtos'));

create policy product_images_read on public.product_images for select using (true);
create policy product_images_write on public.product_images for all
  using (public.has_role('produtos')) with check (public.has_role('produtos'));

create policy variants_read on public.variants for select
  using (active or public.has_role('produtos'));
create policy variants_write on public.variants for all
  using (public.has_role('produtos')) with check (public.has_role('produtos'));

create policy kits_read on public.kits for select
  using (active or public.has_role('produtos'));
create policy kits_write on public.kits for all
  using (public.has_role('produtos')) with check (public.has_role('produtos'));

create policy kit_items_read on public.kit_items for select using (true);
create policy kit_items_write on public.kit_items for all
  using (public.has_role('produtos')) with check (public.has_role('produtos'));

create policy lots_read on public.lots for select
  using (status <> 'rascunho' or public.has_role('produtos') or public.has_role('financeiro'));
create policy lots_write on public.lots for all
  using (public.has_role('produtos')) with check (public.has_role('produtos'));

create policy lot_offers_read on public.lot_offers for select
  using (exists (select 1 from public.lots l where l.id = lot_id and l.status <> 'rascunho')
         or public.has_role('produtos') or public.has_role('financeiro'));
create policy lot_offers_write on public.lot_offers for all
  using (public.has_role('produtos')) with check (public.has_role('produtos'));

-- Cupons não são listados publicamente (validados dentro de create_order).
create policy coupons_staff on public.coupons for all
  using (public.has_role('financeiro') or public.has_role('produtos'))
  with check (public.has_role('financeiro') or public.has_role('produtos'));

-- Pedidos: o comprador vê os próprios; diretoria que opera vê todos.
-- Nenhuma escrita direta: tudo passa pelo servidor e pelas funções acima.
create policy orders_select on public.orders for select
  using (person_id = public.current_person_id()
         or public.has_role('financeiro') or public.has_role('patrimonio') or public.has_role('produtos'));

create policy order_items_select on public.order_items for select
  using (exists (select 1 from public.orders o where o.id = order_id));
create policy order_item_parts_select on public.order_item_parts for select
  using (exists (select 1 from public.order_items oi where oi.id = order_item_id));

-- Pagamentos: comprador vê os próprios; financeiro vê todos; ninguém edita.
create policy payments_select on public.payments for select
  using (public.has_role('financeiro')
         or exists (select 1 from public.orders o where o.id = order_id
                     and o.person_id = public.current_person_id()));

-- webhook_events e waitlist: sem política = só o servidor (chave de serviço).

create policy events_read on public.events for select
  using (status in ('publicado', 'passado') or public.has_role('eventos_marketing'));
create policy events_write on public.events for all
  using (public.has_role('eventos_marketing')) with check (public.has_role('eventos_marketing'));

create policy audit_read on public.audit_log for select
  using (public.has_role('admin') or public.has_role('financeiro'));

-- Funções de escrita: só o servidor (service_role) executa.
revoke execute on function public.create_order(uuid, uuid, jsonb, public.delivery_method, jsonb, int,
  public.sales_channel, text, jsonb, uuid, int) from public, anon, authenticated;
revoke execute on function public.mark_order_paid(uuid) from public, anon, authenticated;
revoke execute on function public.expire_pending_orders() from public, anon, authenticated;
revoke execute on function public.close_due_lots() from public, anon, authenticated;
revoke execute on function public.mark_lot_in_production(uuid) from public, anon, authenticated;
revoke execute on function public.mark_lot_arrived(uuid) from public, anon, authenticated;
revoke execute on function public.confirm_pickup(text, uuid) from public, anon, authenticated;
revoke execute on function public.complete_finished_lots() from public, anon, authenticated;
revoke execute on function public.archive_past_events() from public, anon, authenticated;
grant execute on function public.create_order(uuid, uuid, jsonb, public.delivery_method, jsonb, int,
  public.sales_channel, text, jsonb, uuid, int) to service_role;
grant execute on function public.mark_order_paid(uuid) to service_role;
grant execute on function public.expire_pending_orders() to service_role;
grant execute on function public.close_due_lots() to service_role;
grant execute on function public.mark_lot_in_production(uuid) to service_role;
grant execute on function public.mark_lot_arrived(uuid) to service_role;
grant execute on function public.confirm_pickup(text, uuid) to service_role;
grant execute on function public.complete_finished_lots() to service_role;
grant execute on function public.archive_past_events() to service_role;
