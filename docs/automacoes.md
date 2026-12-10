# Rotina agendada

`GET /api/cron/rotina`, com o cabeçalho `Authorization: Bearer <CRON_SECRET>`, executa em ordem:

1. Cancela pedidos com Pix vencido e avisa o comprador.
2. Encerra lotes na data de encerramento ou no máximo de peças e manda o resumo para a diretoria de produtos (abaixo do mínimo, também para o financeiro, pedindo decisão).
3. Manda o último aviso de retirada (uma vez, nos 3 dias finais do prazo).
4. Conclui lotes sem nada pendente e avisa o financeiro que o relatório está pronto.
5. Suspende sócios que passaram da tolerância e avisa.
6. Move eventos passados para "eventos passados".

A rotina pode rodar várias vezes seguidas sem repetir nada.

## Frequência

O ideal é a cada 5 minutos (o aviso de Pix vencido chega na hora). A vaga do lote já é liberada no momento em que o Pix vence, mesmo sem a rotina; ela cuida dos e-mails e das mudanças de status.

O plano gratuito da Vercel só agenda uma vez por dia. O `vercel.json` já deixa uma execução diária (9h UTC, 6h em Maceió). Para rodar a cada 5 minutos de graça, use o `pg_cron` do Supabase.

### Supabase pg_cron (recomendado)

No Supabase, ative as extensões `pg_cron` e `pg_net` (Database > Extensions) e rode no SQL Editor, trocando o domínio e o segredo:

```sql
select cron.schedule(
  'alfa-rotina',
  '*/5 * * * *',
  $$
  select net.http_get(
    url := 'https://SEU-DOMINIO/api/cron/rotina',
    headers := jsonb_build_object('Authorization', 'Bearer SEU_CRON_SECRET')
  );
  $$
);
```

Para conferir: `select * from cron.job_run_details order by start_time desc limit 10;`
Para parar: `select cron.unschedule('alfa-rotina');`

O segredo fica no banco nesse caso. Troque o `CRON_SECRET` na Vercel e no agendamento ao mesmo tempo, na passagem de gestão.
