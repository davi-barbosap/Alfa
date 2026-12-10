-- =============================================================================
-- Fase 2 · plano sócio e patrocínio
-- Planos com cobrança recorrente, assinatura, carteirinha digital, preço e
-- cupons de sócio, cupom de sócio em evento, patrocinadores, relatório
-- financeiro por lote e página de transparência.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Configurações editáveis pelo admin (sem mexer em código)
-- ---------------------------------------------------------------------------
create table public.app_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);
insert into public.app_settings (key, value) values
  ('member_grace_days', '7'::jsonb),
  ('media_kit_url', 'null'::jsonb);

create or replace function public.setting_int(p_key text, p_default int)
returns int language sql stable security definer set search_path = public as $$
  select coalesce((select (value #>> '{}')::int from public.app_settings where key = p_key), p_default)
$$;

-- ---------------------------------------------------------------------------
-- Planos e assinaturas
-- ---------------------------------------------------------------------------
create type public.billing_interval as enum ('mensal', 'anual');
create type public.subscription_status as enum (
  'pendente',      -- criada, esperando o primeiro pagamento
  'ativa',
  'inadimplente',  -- cobrança falhou; benefícios valem até o fim da tolerância
  'suspensa',      -- passou da tolerância; benefícios suspensos até pagar
  'cancelada'
);

create table public.membership_plans (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null unique,            -- ex.: alfa-1-mensal
  name             text not null,                   -- ex.: Alfa 1
  tier             smallint not null default 1 check (tier between 1 and 5),
  description      text,
  price_cents      int not null check (price_cents > 0),
  interval         public.billing_interval not null default 'mensal',
  benefits         jsonb not null default '[]'::jsonb,
  provider_plan_id text,                            -- id do plano no gateway, quando existir
  active           boolean not null default true,
  created_at       timestamptz not null default now()
);

create sequence public.member_number_seq start 1;

create table public.subscriptions (
  id                       uuid primary key default gen_random_uuid(),
  person_id                uuid not null references public.people (id),
  plan_id                  uuid not null references public.membership_plans (id),
  provider                 text not null,
  provider_subscription_id text,
  status                   public.subscription_status not null default 'pendente',
  member_number            int unique,               -- número da carteirinha, dado na 1ª ativação
  started_at               timestamptz,
  current_period_end       timestamptz,
  next_charge_at           timestamptz,
  past_due_since           timestamptz,
  cancel_requested_at      timestamptz,
  cancelled_at             timestamptz,
  checkout_url             text,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (provider, provider_subscription_id)
);
-- uma assinatura viva por pessoa
create unique index subscriptions_one_live_per_person on public.subscriptions (person_id)
  where status in ('pendente', 'ativa', 'inadimplente', 'suspensa');
create trigger subscriptions_updated_at before update on public.subscriptions
  for each row execute function public.set_updated_at();

alter table public.payments add column subscription_id uuid references public.subscriptions (id);
alter table public.payments add constraint payments_one_target
  check ((order_id is null) <> (subscription_id is null));
create index payments_subscription_idx on public.payments (subscription_id);

-- Sócio = assinatura ativa, ou inadimplente ainda dentro da tolerância.
create or replace function public.is_member(p_person_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.subscriptions s
     where s.person_id = p_person_id
       and (s.status = 'ativa'
            or (s.status = 'inadimplente'
                and s.past_due_since > now() - make_interval(days => public.setting_int('member_grace_days', 7))))
  )
$$;

create or replace function public.current_user_is_member()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_member(public.current_person_id())
$$;

-- Atualização vinda do gateway (webhook). Idempotente.
-- p_event: 'paga' | 'falhou' | 'cancelada'
create or replace function public.apply_subscription_event(
  p_subscription_id uuid,
  p_event           text,
  p_period_end      timestamptz
) returns public.subscriptions
language plpgsql security definer set search_path = public as $$
declare
  v_sub public.subscriptions;
begin
  select * into v_sub from public.subscriptions where id = p_subscription_id for update;
  if not found then
    raise exception 'ASSINATURA_NAO_ENCONTRADA' using errcode = 'P0001';
  end if;

  if p_event = 'paga' then
    update public.subscriptions
       set status = 'ativa',
           started_at = coalesce(started_at, now()),
           member_number = coalesce(member_number, nextval('public.member_number_seq')::int),
           current_period_end = coalesce(p_period_end, current_period_end),
           next_charge_at = coalesce(p_period_end, next_charge_at),
           past_due_since = null
     where id = p_subscription_id and status <> 'cancelada'
    returning * into v_sub;
  elsif p_event = 'falhou' then
    update public.subscriptions
       set status = case when status = 'suspensa' then 'suspensa'::public.subscription_status
                         else 'inadimplente'::public.subscription_status end,
           past_due_since = coalesce(past_due_since, now())
     where id = p_subscription_id and status in ('ativa', 'inadimplente', 'suspensa')
    returning * into v_sub;
  elsif p_event = 'cancelada' then
    update public.subscriptions
       set status = 'cancelada', cancelled_at = coalesce(cancelled_at, now())
     where id = p_subscription_id
    returning * into v_sub;
  else
    raise exception 'EVENTO_INVALIDO' using errcode = 'P0001';
  end if;

  if v_sub is null then
    select * into v_sub from public.subscriptions where id = p_subscription_id;
  end if;
  return v_sub;
end $$;

-- Passou da tolerância: suspende os benefícios.
create or replace function public.suspend_overdue_subscriptions()
returns setof public.subscriptions language sql security definer set search_path = public as $$
  update public.subscriptions
     set status = 'suspensa'
   where status = 'inadimplente'
     and past_due_since <= now() - make_interval(days => public.setting_int('member_grace_days', 7))
  returning *
$$;

-- ---------------------------------------------------------------------------
-- Cupom de sócio em evento (o ingresso é vendido fora; o sócio vê o código)
-- ---------------------------------------------------------------------------
create table public.event_member_coupons (
  event_id    uuid primary key references public.events (id) on delete cascade,
  code        text not null,
  description text                                -- ex.: "20% no 1º lote do ingresso"
);

-- ---------------------------------------------------------------------------
-- Patrocinadores
-- ---------------------------------------------------------------------------
create type public.sponsor_tier as enum ('master', 'ouro', 'prata', 'apoio', 'parceiro_beneficio');

create table public.sponsors (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null,
  tier                 public.sponsor_tier not null,
  logo_path            text,
  url                  text check (url is null or url ~ '^https://'),
  public_benefit       text,              -- ex.: "15% para sócios" (clube de benefícios)
  members_only_benefit boolean not null default false,
  starts_on            date not null,
  ends_on              date,
  deliverables         jsonb not null default '[]'::jsonb, -- contrapartidas combinadas
  contract_value_cents int,               -- privado: só financeiro
  contact_name         text,              -- privado
  contact_phone        text,              -- privado
  position             smallint not null default 0,
  active               boolean not null default true,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);
create trigger sponsors_updated_at before update on public.sponsors
  for each row execute function public.set_updated_at();

-- Vitrine pública: só o que pode aparecer no site (sem valor de contrato nem contato).
create or replace view public.public_sponsors as
  select id, name, tier, logo_path, url, public_benefit, members_only_benefit, position
  from public.sponsors
  where active
    and starts_on <= current_date
    and (ends_on is null or ends_on >= current_date)
  order by tier, position, name;

-- ---------------------------------------------------------------------------
-- Relatórios
-- ---------------------------------------------------------------------------
-- Relatório financeiro por lote (financeiro). Respeita as regras de acesso de quem consulta.
create or replace view public.lot_financial_report with (security_invoker = true) as
  with paid as (
    select o.* from public.orders o
     where o.status in ('pago', 'em_producao', 'pronto_retirada', 'entregue', 'enviado')
  ),
  fees as (
    select p.order_id, sum(p.fee_cents) as fee_cents
      from public.payments p where p.status = 'aprovado' group by p.order_id
  )
  select l.id as lot_id, l.name as lot_name, l.status as lot_status,
         count(distinct paid.id)::int                                      as orders_paid,
         coalesce(sum(oi.quantity * oi.pieces_per_unit), 0)::int           as pieces,
         coalesce(sum(oi.line_total_cents), 0)::int                        as items_gross_cents,
         coalesce((select sum(p2.discount_cents) from paid p2 where p2.lot_id = l.id), 0)::int as discounts_cents,
         coalesce((select sum(p2.shipping_cents) from paid p2 where p2.lot_id = l.id), 0)::int as shipping_cents,
         coalesce((select sum(f.fee_cents) from fees f join paid p3 on p3.id = f.order_id where p3.lot_id = l.id), 0)::int as gateway_fees_cents,
         coalesce(sum(oi.unit_cost_cents * oi.quantity), 0)::int           as supplier_cost_cents,
         (coalesce(sum(oi.line_total_cents), 0)
          - coalesce((select sum(p2.discount_cents) from paid p2 where p2.lot_id = l.id), 0)
          - coalesce((select sum(f.fee_cents) from fees f join paid p3 on p3.id = f.order_id where p3.lot_id = l.id), 0)
          - coalesce(sum(oi.unit_cost_cents * oi.quantity), 0))::int       as margin_cents,
         (select count(*) from public.orders o2 where o2.lot_id = l.id and o2.status = 'reembolsado')::int as refunds,
         (select count(*) from public.orders o3 where o3.lot_id = l.id and o3.needs_refund)::int as pending_refunds
  from public.lots l
  left join paid on paid.lot_id = l.id
  left join public.order_items oi on oi.order_id = paid.id
  group by l.id, l.name, l.status;

-- Vendas por origem (UTM): qual canal vende.
create or replace view public.sales_by_source with (security_invoker = true) as
  select o.lot_id, coalesce(o.utm_source, case when o.channel = 'plantao' then 'plantao' else 'direto' end) as source,
         o.utm_campaign as campaign, count(*)::int as orders, sum(o.total_cents)::int as revenue_cents
  from public.orders o
  where o.status in ('pago', 'em_producao', 'pronto_retirada', 'entregue', 'enviado')
  group by 1, 2, 3;

-- Painel de sócios: ativos, inadimplentes, cancelados, renovações próximas.
create or replace view public.members_overview with (security_invoker = true) as
  select s.id as subscription_id, s.member_number, s.status, s.started_at, s.next_charge_at,
         s.past_due_since, s.cancelled_at, pl.name as plan_name, pl.interval,
         pe.name as member_name, pe.email, pe.period,
         (s.next_charge_at is not null and s.next_charge_at < now() + interval '7 days'
          and s.status = 'ativa') as renews_soon
  from public.subscriptions s
  join public.membership_plans pl on pl.id = s.plan_id
  join public.people pe on pe.id = s.person_id;

-- Transparência (pública): só agregados por mês, sem nenhum dado pessoal.
create or replace view public.transparency_monthly as
  with months as (
    select date_trunc('month', coalesce(p.paid_at, p.created_at)) as month,
           case when p.order_id is not null then 'produtos' else 'socios' end as source,
           p.gross_cents, p.fee_cents
      from public.payments p
     where p.status = 'aprovado'
  )
  select to_char(month, 'YYYY-MM') as month,
         sum(gross_cents) filter (where source = 'produtos')::int as product_revenue_cents,
         sum(gross_cents) filter (where source = 'socios')::int   as membership_revenue_cents,
         sum(fee_cents)::int                                      as gateway_fees_cents,
         (select count(*) from public.subscriptions s where s.status = 'ativa')::int as active_members_now
  from months
  group by month
  order by month desc;

-- ---------------------------------------------------------------------------
-- Regras de acesso
-- ---------------------------------------------------------------------------
alter table public.app_settings         enable row level security;
alter table public.membership_plans     enable row level security;
alter table public.subscriptions        enable row level security;
alter table public.event_member_coupons enable row level security;
alter table public.sponsors             enable row level security;

create policy app_settings_read on public.app_settings for select using (true);
create policy app_settings_admin on public.app_settings for all
  using (public.has_role('admin')) with check (public.has_role('admin'));

create policy plans_read on public.membership_plans for select
  using (active or public.has_role('financeiro'));
create policy plans_write on public.membership_plans for all
  using (public.has_role('financeiro')) with check (public.has_role('financeiro'));

create policy subscriptions_select on public.subscriptions for select
  using (person_id = public.current_person_id() or public.has_role('financeiro'));
-- escrita só pelo servidor (gateway)

create policy event_coupons_members on public.event_member_coupons for select
  using (public.current_user_is_member() or public.has_role('eventos_marketing'));
create policy event_coupons_write on public.event_member_coupons for all
  using (public.has_role('eventos_marketing')) with check (public.has_role('eventos_marketing'));

-- tabela completa: só quem cadastra e o financeiro; o público usa public_sponsors
create policy sponsors_staff on public.sponsors for select
  using (public.has_role('eventos_marketing') or public.has_role('financeiro'));
create policy sponsors_write on public.sponsors for all
  using (public.has_role('eventos_marketing')) with check (public.has_role('eventos_marketing'));

-- Relatórios internos não ficam expostos para visitantes.
revoke all on public.lot_financial_report, public.sales_by_source, public.members_overview from anon;
grant select on public.public_sponsors, public.transparency_monthly, public.lot_counters to anon, authenticated;

revoke execute on function public.apply_subscription_event(uuid, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.suspend_overdue_subscriptions() from public, anon, authenticated;
grant execute on function public.apply_subscription_event(uuid, text, timestamptz) to service_role;
grant execute on function public.suspend_overdue_subscriptions() to service_role;
