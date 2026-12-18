-- ⚠️ ETAPA 0 CONCLUÍDA (18/12/2026). NÃO RODE ESTE ARQUIVO DE NOVO.
-- O agendamento 'push-teste-cada-minuto' deve ficar DESLIGADO. Para conferir:
--   select jobname, active from cron.job;   -- não deve aparecer push-teste-cada-minuto
-- Ele fica aqui só como registro e modelo para o 'enviar-lembretes' da Etapa 3.

-- Etapa 0: agendar a função push-teste para rodar a cada minuto.
-- NÃO é uma migração: tem valores seus. Troque os dois textos marcados e rode
-- no SQL Editor. Não salve este arquivo com os valores reais no GitHub.

-- 1) Extensões (se já estiverem ligadas, não acontece nada)
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 2) Guardar a URL do projeto e o segredo do cron no Vault (cofre do Supabase)
select vault.create_secret('https://COLE-O-ID-DO-PROJETO.supabase.co', 'url_projeto');
select vault.create_secret('COLE-AQUI-O-MESMO-SEGREDO_CRON-DA-FUNCAO', 'segredo_cron');

-- 3) Agendar: a cada minuto, chama a Edge Function
select cron.schedule(
  'push-teste-cada-minuto',
  '* * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'url_projeto')
           || '/functions/v1/push-teste',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-segredo-cron', (select decrypted_secret from vault.decrypted_secrets where name = 'segredo_cron')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 15000
  );
  $$
);
