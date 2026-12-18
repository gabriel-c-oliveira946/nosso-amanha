-- Etapa 0: consultas para conferir o teste. Rode uma de cada vez no SQL Editor.

-- O cron está rodando? (status 'succeeded' = o cron conseguiu disparar a chamada)
select jobname, status, return_message, start_time
from cron.job_run_details
join cron.job using (jobid)
order by start_time desc
limit 5;

-- O que a função respondeu? (status_code 200 e a lista de envios em "content")
select created, status_code, content, error_msg
from net._http_response
order by created desc
limit 5;

-- Inscrições salvas (uma por celular/navegador) e o último erro de cada uma
select aparelho, criado_em, ultimo_erro, left(endpoint, 40) as endpoint
from public.inscricoes_push
order by criado_em;

-- QUANDO O TESTE PASSAR: desligar o envio a cada minuto
select cron.unschedule('push-teste-cada-minuto');
