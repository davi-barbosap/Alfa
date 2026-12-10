-- Testes da fase 2: assinatura, benefícios de sócio, patrocinadores e transparência.

create or replace function pg_temp.check(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'FALHOU: %', msg; end if;
end $$;

insert into auth.users (id, email) values ('aaaaaaaa-0000-0000-0000-00000000000d', 'davi@exemplo.com');
insert into public.people (id, auth_user_id, name, email, period) values
  ('bbbbbbbb-0000-0000-0000-00000000000d', 'aaaaaaaa-0000-0000-0000-00000000000d', 'Dani Sócia', 'dani@exemplo.com', 3);

insert into public.subscriptions (id, person_id, plan_id, provider, provider_subscription_id)
select 'cccccccc-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-00000000000d', id, 'teste', 'sub_teste_1'
  from public.membership_plans where slug = 'alfa-1-mensal';

select pg_temp.check(not public.is_member('bbbbbbbb-0000-0000-0000-00000000000d'), 'pendente ainda não é sócio');

-- Primeiro pagamento: ativa e ganha número de carteirinha
select public.apply_subscription_event('cccccccc-0000-0000-0000-000000000001', 'paga', now() + interval '1 month');
select pg_temp.check(public.is_member('bbbbbbbb-0000-0000-0000-00000000000d'), 'ativa é sócio');
select pg_temp.check((select member_number from public.subscriptions where id = 'cccccccc-0000-0000-0000-000000000001') = 1,
  'carteirinha nº 1');

-- Segunda assinatura viva para a mesma pessoa é bloqueada
do $$ begin
  insert into public.subscriptions (person_id, plan_id, provider)
  select 'bbbbbbbb-0000-0000-0000-00000000000d', id, 'teste' from public.membership_plans where slug = 'alfa-1-anual';
  raise exception 'FALHOU: duas assinaturas vivas';
exception when unique_violation then null; end $$;

-- Sócio compra com preço de sócio e usa cupom de sócio num lote novo
insert into public.lots (id, slug, name, opens_at, closes_at, min_pieces, max_pieces, status, member_early_access_hours)
values ('44444444-0000-0000-0000-000000000003', 'lote-02-2027', 'Lote 02/2027',
        now() + interval '24 hours', now() + interval '10 days', 1, 50, 'aberto', 48);
insert into public.lot_offers (id, lot_id, product_id, price_cents, member_price_cents, unit_cost_cents)
values ('55555555-0000-0000-0000-000000000010', '44444444-0000-0000-0000-000000000003',
        '11111111-0000-0000-0000-000000000001', 8500, 7500, 4200);

do $$
declare o public.orders;
begin
  -- abre em 24h, mas sócio tem 48h de acesso antecipado
  o := public.create_order('bbbbbbbb-0000-0000-0000-00000000000d', '44444444-0000-0000-0000-000000000003',
    '[{"offer_id":"55555555-0000-0000-0000-000000000010","quantity":1,"variant_id":"22222222-0000-0000-0000-000000000001"}]',
    'retirada', null, 0, 'site', 'socio5', '{}', null, 30);
  perform pg_temp.check(o.member_pricing and o.subtotal_cents = 7500, 'preço de sócio aplicado');
  perform pg_temp.check(o.discount_cents = 500 and o.total_cents = 7000, 'cupom de sócio aplicado');
end $$;

do $$ begin
  perform public.create_order('bbbbbbbb-0000-0000-0000-00000000000a', '44444444-0000-0000-0000-000000000003',
    '[{"offer_id":"55555555-0000-0000-0000-000000000010","quantity":1,"variant_id":"22222222-0000-0000-0000-000000000001"}]',
    'retirada', null, 0, 'site', null, '{}', null, 30);
  raise exception 'FALHOU: não sócio comprou antes da abertura';
exception when others then
  perform pg_temp.check(sqlerrm = 'LOTE_AINDA_NAO_ABRIU', 'não sócio espera a abertura, veio ' || sqlerrm);
end $$;

-- Cobrança falhou: inadimplente, ainda sócio dentro da tolerância
select public.apply_subscription_event('cccccccc-0000-0000-0000-000000000001', 'falhou', null);
select pg_temp.check((select status from public.subscriptions where id = 'cccccccc-0000-0000-0000-000000000001') = 'inadimplente',
  'falha deixa inadimplente');
select pg_temp.check(public.is_member('bbbbbbbb-0000-0000-0000-00000000000d'), 'benefícios valem na tolerância');

-- Passou a tolerância de 7 dias: suspensa e sem benefícios
update public.subscriptions set past_due_since = now() - interval '8 days'
 where id = 'cccccccc-0000-0000-0000-000000000001';
select pg_temp.check((select count(*) from public.suspend_overdue_subscriptions()) = 1, 'suspende após tolerância');
select pg_temp.check(not public.is_member('bbbbbbbb-0000-0000-0000-00000000000d'), 'suspensa não é sócio');

-- Pagou de novo: volta a ativa, mantém o mesmo número
select public.apply_subscription_event('cccccccc-0000-0000-0000-000000000001', 'paga', now() + interval '1 month');
select pg_temp.check((select status = 'ativa' and member_number = 1 from public.subscriptions
  where id = 'cccccccc-0000-0000-0000-000000000001'), 'reativada com o mesmo número');

-- Cupom de evento: só sócio vê
insert into public.event_member_coupons (event_id, code, description)
select id, 'ALFA20', '20% no primeiro lote' from public.events where slug = 'calourada-2027-1';

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-00000000000d';
select pg_temp.check((select count(*) from public.event_member_coupons) = 1, 'sócio vê o cupom do evento');
select pg_temp.check((select count(*) from public.subscriptions) = 1, 'sócio vê a própria assinatura');
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-00000000000b';
select pg_temp.check((select count(*) from public.event_member_coupons) = 0, 'não sócio não vê o cupom');
select pg_temp.check((select count(*) from public.subscriptions) = 0, 'não vê assinatura alheia');
reset role;
reset request.jwt.claim.sub;

-- Patrocinadores: vitrine pública sem valor de contrato
update public.sponsors set contract_value_cents = 500000, contact_phone = '82999999999';
set role anon;
select pg_temp.check((select count(*) from public.public_sponsors) = 1, 'vitrine pública mostra o patrocinador');
select pg_temp.check((select count(*) from public.sponsors) = 0, 'tabela com valores fica fechada ao público');
do $$ begin
  perform 1 from public.lot_financial_report;
  raise exception 'FALHOU: visitante leu relatório financeiro';
exception when insufficient_privilege then null; end $$;
select pg_temp.check((select count(*) >= 0 from public.transparency_monthly), 'transparência é pública');
reset role;

-- Cancelamento pelo próprio sócio
select public.apply_subscription_event('cccccccc-0000-0000-0000-000000000001', 'cancelada', null);
select pg_temp.check(not public.is_member('bbbbbbbb-0000-0000-0000-00000000000d'), 'cancelada não é sócio');

\echo 'sócio e patrocínio OK'
