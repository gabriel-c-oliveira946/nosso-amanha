-- Etapa 3: agendar a função enviar-lembretes para rodar a cada minuto.
-- NÃO é uma migração. Rode no SQL Editor DEPOIS de:
--   1. rodar a migração 20261222000000_etapa3_lembretes.sql;
--   2. publicar a Edge Function enviar-lembretes (com "Verify JWT" desligado).
-- Usa os dois segredos que já estão no Vault desde a Etapa 0 (url_projeto e
-- segredo_cron). Não precisa colar nenhum valor aqui.

-- 1) Conferir que os segredos da Etapa 0 continuam lá (devem aparecer os dois)
select name from vault.decrypted_secrets where name in ('url_projeto', 'segredo_cron');

-- 2) Agendar: a cada minuto, chama a Edge Function
select cron.schedule(
  'enviar-lembretes-cada-minuto',
  '* * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'url_projeto')
           || '/functions/v1/enviar-lembretes',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-segredo-cron', (select decrypted_secret from vault.decrypted_secrets where name = 'segredo_cron')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 15000
  );
  $$
);

-- 3) Limpeza diária, às 3h UTC (meia-noite na Bahia):
--    * histórico do cron com mais de 7 dias (ele guarda 1.440 linhas por dia);
--    * notificações já enviadas com mais de 30 dias.
--    Rodar de novo com o mesmo nome só substitui o agendamento (não duplica).
select cron.schedule(
  'limpar-historico-cron',
  '0 3 * * *',
  $$
  delete from cron.job_run_details where end_time < now() - interval '7 days';
  delete from public.notificacoes where enviada_em is not null and criado_em < now() - interval '30 days';
  $$
);

-- 4) Conferir (rode depois de 2 ou 3 minutos). Deve aparecer status 200 e,
--    em "content", algo como {"notificacoes":0,"envios":0,...}
select created, status_code, content, error_msg
from net._http_response
order by created desc
limit 5;

-- O que foi enviado (e para quantos aparelhos)
select criado_em, tipo, titulo, corpo, enviada_em, resultado
from public.notificacoes
order by criado_em desc
limit 20;

-- Para desligar, se um dia precisar:
--   select cron.unschedule('enviar-lembretes-cada-minuto');
--   select cron.unschedule('limpar-historico-cron');
-- A tabela net._http_response é limpa sozinha pelo Supabase (guarda 6 horas).
