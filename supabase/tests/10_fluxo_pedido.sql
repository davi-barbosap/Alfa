-- Testes do ciclo do pedido, do lote e das regras de acesso.
-- Cada bloco falha com uma mensagem clara se a regra não for respeitada.

create or replace function pg_temp.check(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'FALHOU: %', msg; end if;
end $$;

-- Pessoas: A e B são alunos com login; C é da diretoria de patrimônio.
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', 'ana@exemplo.com'),
  ('aaaaaaaa-0000-0000-0000-00000000000b', 'bruno@exemplo.com'),
  ('aaaaaaaa-0000-0000-0000-00000000000c', 'carla@exemplo.com');
insert into public.people (id, auth_user_id, name, email, period) values
  ('bbbbbbbb-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-00000000000a', 'Ana Aluna', 'ana@exemplo.com', 1),
  ('bbbbbbbb-0000-0000-0000-00000000000b', 'aaaaaaaa-0000-0000-0000-00000000000b', 'Bruno Aluno', 'bruno@exemplo.com', 5),
  ('bbbbbbbb-0000-0000-0000-00000000000c', 'aaaaaaaa-0000-0000-0000-00000000000c', 'Carla Patrimônio', 'carla@exemplo.com', 8);
insert into public.staff_roles (person_id, role) values ('bbbbbbbb-0000-0000-0000-00000000000c', 'patrimonio');

create temp table t (k text primary key, id uuid);
grant all on t to anon, authenticated, service_role;

-- 1) Pedido com produto + kit: preço calculado no banco ---------------------------
do $$
declare o public.orders;
begin
  o := public.create_order(
    'bbbbbbbb-0000-0000-0000-00000000000a', '44444444-0000-0000-0000-000000000001',
    '[{"offer_id":"55555555-0000-0000-0000-000000000001","quantity":2,"variant_id":"22222222-0000-0000-0000-000000000002"},
      {"offer_id":"55555555-0000-0000-0000-000000000003","quantity":1,
       "selections":[{"product_id":"11111111-0000-0000-0000-000000000001","variant_id":"22222222-0000-0000-0000-000000000003"},
                     {"product_id":"11111111-0000-0000-0000-000000000003","variant_id":"22222222-0000-0000-0000-000000000006"}]}]',
    'retirada', null, 0, 'site', null, '{"source":"instagram","medium":"bio"}', null, 30);
  perform pg_temp.check(o.subtotal_cents = 2*8500 + 11000, 'subtotal produto + kit');
  perform pg_temp.check(o.total_cents = 28000, 'total sem desconto');
  perform pg_temp.check(not o.member_pricing, 'não sócio não tem preço de sócio');
  perform pg_temp.check(o.utm_source = 'instagram', 'UTM guardada no pedido');
  perform pg_temp.check(public.lot_pieces_reserved(o.lot_id) = 4, 'reserva 2 camisas + kit de 2 peças');
  insert into t values ('pedido_ana', o.id);
end $$;

-- 2) Cupom percentual ---------------------------------------------------------------
do $$
declare o public.orders;
begin
  o := public.create_order('bbbbbbbb-0000-0000-0000-00000000000b', '44444444-0000-0000-0000-000000000001',
    '[{"offer_id":"55555555-0000-0000-0000-000000000002","quantity":1,"variant_id":"22222222-0000-0000-0000-000000000004"}]',
    'correios', '{"cep":"57000000","rua":"Rua Exemplo, 1","cidade":"Maceió","uf":"AL"}', 2500,
    'site', 'acolhimento10', '{}', null, 30);
  perform pg_temp.check(o.discount_cents = 600, 'cupom 10% sobre 6000');
  perform pg_temp.check(o.total_cents = 6000 - 600 + 2500, 'total com cupom e frete');
  insert into t values ('pedido_bruno', o.id);
end $$;

-- 3) Cupom de sócio recusado para quem não é sócio --------------------------------------
do $$
begin
  perform public.create_order('bbbbbbbb-0000-0000-0000-00000000000b', '44444444-0000-0000-0000-000000000001',
    '[{"offer_id":"55555555-0000-0000-0000-000000000002","quantity":1,"variant_id":"22222222-0000-0000-0000-000000000004"}]',
    'retirada', null, 0, 'site', 'SOCIO5', '{}', null, 30);
  raise exception 'FALHOU: cupom de sócio deveria ser recusado';
exception when others then
  perform pg_temp.check(sqlerrm = 'CUPOM_SO_SOCIO', 'erro esperado CUPOM_SO_SOCIO, veio ' || sqlerrm);
end $$;

-- 4) Variante de outro produto é recusada ------------------------------------------------
do $$
begin
  perform public.create_order('bbbbbbbb-0000-0000-0000-00000000000b', '44444444-0000-0000-0000-000000000001',
    '[{"offer_id":"55555555-0000-0000-0000-000000000001","quantity":1,"variant_id":"22222222-0000-0000-0000-000000000004"}]',
    'retirada', null, 0, 'site', null, '{}', null, 30);
  raise exception 'FALHOU: variante trocada deveria ser recusada';
exception when others then
  perform pg_temp.check(sqlerrm = 'VARIANTE_INVALIDA', 'erro esperado VARIANTE_INVALIDA, veio ' || sqlerrm);
end $$;

-- 5) Máximo de peças: o lote tem 10, já há 5 reservadas; 6 a mais estoura ----------------
do $$
begin
  perform public.create_order('bbbbbbbb-0000-0000-0000-00000000000b', '44444444-0000-0000-0000-000000000001',
    '[{"offer_id":"55555555-0000-0000-0000-000000000001","quantity":6,"variant_id":"22222222-0000-0000-0000-000000000001"}]',
    'retirada', null, 0, 'site', null, '{}', null, 30);
  raise exception 'FALHOU: deveria esgotar';
exception when others then
  perform pg_temp.check(sqlerrm = 'LOTE_ESGOTADO', 'erro esperado LOTE_ESGOTADO, veio ' || sqlerrm);
end $$;
select pg_temp.check(public.lot_pieces_reserved('44444444-0000-0000-0000-000000000001') = 5,
  'pedido recusado não deixa reserva');

-- 6) Pagamento confirmado: código de retirada; segunda confirmação é ignorada -----------
do $$
declare r text; o public.orders;
begin
  r := public.mark_order_paid((select id from t where k = 'pedido_ana'));
  perform pg_temp.check(r = 'pago', 'primeira confirmação');
  r := public.mark_order_paid((select id from t where k = 'pedido_ana'));
  perform pg_temp.check(r = 'ja_pago', 'webhook repetido é idempotente');
  select * into o from public.orders where id = (select id from t where k = 'pedido_ana');
  perform pg_temp.check(o.status = 'pago' and o.pickup_code ~ '^[A-Z2-9]{6}$', 'pago com código de retirada');
end $$;

-- 7) Pix não pago no prazo: cancela e libera a vaga ----------------------------------
update public.orders set expires_at = now() - interval '1 minute'
 where id = (select id from t where k = 'pedido_bruno');
select pg_temp.check((select count(*) from public.expire_pending_orders()) = 1, 'um pedido expirado');
select pg_temp.check((select status from public.orders where id = (select id from t where k = 'pedido_bruno')) = 'cancelado',
  'pedido expirado fica cancelado');
select pg_temp.check(public.lot_pieces_reserved('44444444-0000-0000-0000-000000000001') = 4, 'vaga liberada');

-- 8) Pagou depois de expirar e ainda cabe: o pedido volta -------------------------------
select pg_temp.check(public.mark_order_paid((select id from t where k = 'pedido_bruno')) = 'pago',
  'pagamento tardio aceito quando cabe no lote');
select pg_temp.check((select pickup_code is null from public.orders where id = (select id from t where k = 'pedido_bruno')),
  'pedido pelos Correios não tem código de retirada');

-- 9) Regras de acesso -----------------------------------------------------------------
set role anon;
select pg_temp.check((select count(*) from public.orders) = 0, 'visitante não vê pedidos');
select pg_temp.check((select count(*) from public.people) = 0, 'visitante não vê pessoas');
select pg_temp.check((select pieces_sold from public.lot_counters where slug = 'lote-01-2027') = 5,
  'contador público mostra peças vendidas');
do $$ begin
  perform public.mark_order_paid((select id from t where k = 'pedido_ana'));
  raise exception 'FALHOU: visitante executou função de escrita';
exception when insufficient_privilege then null; end $$;
reset role;

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-00000000000a';
select pg_temp.check((select count(*) from public.orders) = 1, 'Ana vê só o próprio pedido');
select pg_temp.check((select count(*) from public.payments) = 0, 'Ana não vê pagamentos de outros');
do $$ begin
  update public.orders set total_cents = 1 where true;
  perform pg_temp.check((select total_cents from public.orders limit 1) = 28000, 'comprador não altera pedido');
end $$;
do $$ begin
  update public.people set email = 'outro@exemplo.com' where auth_user_id = auth.uid();
  raise exception 'FALHOU: e-mail não deveria ser editável pelo próprio usuário';
exception when insufficient_privilege then null; end $$;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-00000000000c';
select pg_temp.check((select count(*) from public.pickup_list) = 1, 'patrimônio vê a lista de retirada');
select pg_temp.check((select count(*) from public.payments) = 0, 'patrimônio não vê pagamentos');
reset role;
reset request.jwt.claim.sub;

-- 10) Encerrar, produzir, chegar, retirar, concluir --------------------------------------
update public.lots set closes_at = now() - interval '1 second', opens_at = now() - interval '2 days'
 where id = '44444444-0000-0000-0000-000000000001';
select pg_temp.check((select count(*) from public.close_due_lots()) = 1, 'lote encerrado na data');
select pg_temp.check((select not needs_decision from public.lots where id = '44444444-0000-0000-0000-000000000001'),
  '5 peças vendidas >= mínimo 3: sem decisão pendente');
select pg_temp.check((select sum(quantity) from public.lot_supplier_summary
  where lot_id = '44444444-0000-0000-0000-000000000001') = 5, 'resumo do fornecedor soma 5 peças');
select pg_temp.check((select quantity from public.lot_supplier_summary
  where lot_id = '44444444-0000-0000-0000-000000000001' and product = 'Camisa da Torcida 2027' and size = 'M') = 2,
  'resumo por tamanho');

select public.mark_lot_in_production('44444444-0000-0000-0000-000000000001');
select pg_temp.check((select count(*) from public.mark_lot_arrived('44444444-0000-0000-0000-000000000001')) = 1,
  'só o pedido de retirada fica pronto');

do $$
declare o public.orders; code text;
begin
  select pickup_code into code from public.orders where id = (select id from t where k = 'pedido_ana');
  o := public.confirm_pickup(lower(code), 'bbbbbbbb-0000-0000-0000-00000000000c');
  perform pg_temp.check(o.status = 'entregue' and o.delivered_by = 'bbbbbbbb-0000-0000-0000-00000000000c',
    'entrega registrada com quem entregou');
  begin
    perform public.confirm_pickup(code, 'bbbbbbbb-0000-0000-0000-00000000000c');
    raise exception 'FALHOU: código usado duas vezes';
  exception when others then
    perform pg_temp.check(sqlerrm = 'JA_ENTREGUE', 'segunda retirada recusada');
  end;
end $$;

select pg_temp.check((select count(*) from public.complete_finished_lots()) = 0,
  'lote não conclui com pedido dos Correios ainda não enviado');
update public.orders set status = 'enviado', tracking_code = 'AA123456789BR', shipped_at = now()
 where id = (select id from t where k = 'pedido_bruno');
select pg_temp.check((select count(*) from public.complete_finished_lots()) = 1, 'lote concluído');

-- 11) Relatório financeiro do lote ----------------------------------------------------
select pg_temp.check((select orders_paid from public.lot_financial_report
  where lot_id = '44444444-0000-0000-0000-000000000001') = 2, 'dois pedidos pagos no relatório');
select pg_temp.check((select supplier_cost_cents from public.lot_financial_report
  where lot_id = '44444444-0000-0000-0000-000000000001') = 2*4200 + 5600 + 2800, 'custo do fornecedor');

-- 12) Lote abaixo do mínimo fica marcado para decisão -----------------------------------
insert into public.lots (id, slug, name, opens_at, closes_at, min_pieces, status)
values ('44444444-0000-0000-0000-000000000002', 'lote-teste-minimo', 'Lote teste',
        now() - interval '2 days', now() - interval '1 second', 20, 'aberto');
select public.close_due_lots();
select pg_temp.check((select needs_decision from public.lots where id = '44444444-0000-0000-0000-000000000002'),
  'abaixo do mínimo pede decisão');

\echo 'fluxo do pedido OK'
