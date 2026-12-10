-- Dados de EXEMPLO para desenvolvimento local e testes.
-- Não rode em produção: preços, datas e planos aqui são ilustrativos.

insert into public.products (id, slug, name, description, category, size_chart) values
  ('11111111-0000-0000-0000-000000000001', 'camisa-torcida-2027', 'Camisa da Torcida 2027',
   'Camisa oficial da maior torcida.', 'vestuario',
   '{"P":{"largura_cm":50,"altura_cm":70},"M":{"largura_cm":53,"altura_cm":72},"G":{"largura_cm":56,"altura_cm":74}}'),
  ('11111111-0000-0000-0000-000000000002', 'short-alfa', 'Short Alfa', 'Short de treino.', 'vestuario', null),
  ('11111111-0000-0000-0000-000000000003', 'caneca-alfa', 'Caneca Alfa', 'Caneca de 400 ml.', 'acessorio', null);

insert into public.variants (id, product_id, size, color) values
  ('22222222-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'P', 'preta'),
  ('22222222-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000001', 'M', 'preta'),
  ('22222222-0000-0000-0000-000000000003', '11111111-0000-0000-0000-000000000001', 'G', 'preta'),
  ('22222222-0000-0000-0000-000000000004', '11111111-0000-0000-0000-000000000002', 'M', 'preta'),
  ('22222222-0000-0000-0000-000000000005', '11111111-0000-0000-0000-000000000002', 'G', 'preta'),
  ('22222222-0000-0000-0000-000000000006', '11111111-0000-0000-0000-000000000003', 'unico', 'padrao');

insert into public.kits (id, slug, name, description) values
  ('33333333-0000-0000-0000-000000000001', 'kit-calouro-2027-1', 'Kit Calouro 2027.1', 'Camisa + caneca.');
insert into public.kit_items (kit_id, product_id, quantity) values
  ('33333333-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 1),
  ('33333333-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000003', 1);

insert into public.lots (id, slug, name, opens_at, closes_at, min_pieces, max_pieces, supplier,
                         pickup_location, pickup_schedule, status, member_early_access_hours) values
  ('44444444-0000-0000-0000-000000000001', 'lote-01-2027', 'Lote 01/2027',
   now() - interval '1 day', now() + interval '14 days', 3, 10, 'Fornecedor exemplo',
   'Hall do bloco de Medicina', 'terças e quintas, 12h às 13h30', 'aberto', 48);

insert into public.lot_offers (id, lot_id, product_id, kit_id, price_cents, member_price_cents, unit_cost_cents) values
  ('55555555-0000-0000-0000-000000000001', '44444444-0000-0000-0000-000000000001',
   '11111111-0000-0000-0000-000000000001', null, 8500, 7500, 4200),
  ('55555555-0000-0000-0000-000000000002', '44444444-0000-0000-0000-000000000001',
   '11111111-0000-0000-0000-000000000002', null, 6000, null, 2800),
  ('55555555-0000-0000-0000-000000000003', '44444444-0000-0000-0000-000000000001',
   null, '33333333-0000-0000-0000-000000000001', 11000, 9900, 5600);

insert into public.coupons (code, description, percent_off, max_uses) values
  ('ACOLHIMENTO10', 'Exemplo: 10% na semana do acolhimento', 10, 50);
insert into public.coupons (code, description, amount_off_cents, member_only) values
  ('SOCIO5', 'Exemplo: R$ 5 de desconto só para sócio', 500, true);

insert into public.events (slug, name, starts_at, location, ticket_url, status) values
  ('calourada-2027-1', 'Calourada 2027.1', now() + interval '30 days', 'Maceió',
   'https://exemplo-ingressos.com.br/calourada', 'publicado');

-- Planos de exemplo (Alfa 1 entre R$ 10 e R$ 15 por mês, conforme o plano de membros).
insert into public.membership_plans (slug, name, tier, price_cents, interval, benefits) values
  ('alfa-1-mensal', 'Alfa 1', 1, 1200, 'mensal', '["Carteirinha digital","Preço de sócio nos lotes","Clube de benefícios"]'),
  ('alfa-1-anual',  'Alfa 1 anual', 1, 12000, 'anual', '["Tudo do Alfa 1","Dois meses grátis"]');

insert into public.sponsors (name, tier, url, public_benefit, members_only_benefit, starts_on) values
  ('Parceiro Exemplo', 'parceiro_beneficio', 'https://exemplo.com.br', '15% para sócios', true, current_date);
