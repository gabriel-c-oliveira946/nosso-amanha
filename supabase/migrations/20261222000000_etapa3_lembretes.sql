-- Etapa 3: lembretes e avisos (seções 4.2, 4.5, 4.6, 6 e 9 da especificação).
-- Cole no Supabase: SQL Editor > New query > Run. Rode uma vez só, depois das
-- migrações anteriores (a última foi a 4.1).
--
-- Como funciona:
--   * Tudo o que vai virar notificação entra na tabela "notificacoes", com uma
--     chave única (ex.: 'lembrete:<habito>:<usuario>:2027-01-05'). A chave
--     impede envio duplicado: é a "notificacoes_enviadas" da seção 7.
--   * Avisos que nascem de uma ação (incentivo, hábito "Nosso" concluído,
--     hábito "Nosso" criado com a pessoa) entram na fila por gatilhos.
--   * Lembretes com horário (hábito, "Anotou seus gastos de hoje?", dia do
--     depósito) entram na fila pela função preparar_notificacoes, que a Edge
--     Function enviar-lembretes chama a cada minuto (pg_cron). A mesma função
--     devolve o que falta enviar e marca como enviado, num passo só.
--   * A Edge Function só envia. Todas as regras ficam aqui, no banco.

-------------------------------------------------------------------------------
-- Preferências de cada pessoa (Ajustes e Meu plano)
-------------------------------------------------------------------------------

alter table public.perfis
  -- "Anotou seus gastos de hoje?": desligado por padrão (seção 9).
  add column lembrete_gastos         boolean not null default false,
  add column lembrete_gastos_horario time    not null default '21:00',
  -- "Parceiro concluiu hábito Nosso": ligado por padrão, pode desligar (seção 6).
  add column avisar_habito_nosso     boolean not null default true,
  -- Dia do mês em que a pessoa costuma guardar (seção 4.5). 29 a 31 valem como
  -- "último dia" nos meses mais curtos.
  add column dia_deposito            smallint check (dia_deposito between 1 and 31);

grant update (lembrete_gastos, lembrete_gastos_horario, avisar_habito_nosso, dia_deposito)
  on public.perfis to authenticated;

-------------------------------------------------------------------------------
-- Fila de notificações
-------------------------------------------------------------------------------

create table public.notificacoes (
  id                 uuid primary key default gen_random_uuid(),
  criado_em          timestamptz not null default now(),
  usuario_id         uuid not null references public.perfis (id) on delete cascade,  -- quem recebe
  chave              text not null unique,
  tipo               text not null check (tipo in ('lembrete', 'gastos', 'deposito', 'incentivo', 'concluiu', 'novo_nosso')),
  titulo             text not null,
  corpo              text not null,
  url                text not null default './',
  tag                text,  -- notificação nova com a mesma tag substitui a anterior no celular
  -- "Validade" da seção 6 (TTL do Web Push). Passado esse tempo, não envia mais.
  validade_segundos  int  not null check (validade_segundos between 60 and 86400),
  enviada_em         timestamptz,
  resultado          text   -- ex.: '2 de 2 aparelhos', 'sem aparelhos'
);

create index notificacoes_pendentes_idx on public.notificacoes (criado_em) where enviada_em is null;

-- Só a Edge Function (chave secreta, que passa por cima do RLS) mexe aqui.
alter table public.notificacoes enable row level security;
revoke all on public.notificacoes from anon, authenticated;

-------------------------------------------------------------------------------
-- Incentivos (botão "Dar um incentivo", seção 4.2)
-------------------------------------------------------------------------------

create table public.incentivos (
  id            uuid primary key default gen_random_uuid(),
  criado_em     timestamptz not null default now(),
  habito_id     uuid not null references public.habitos (id) on delete cascade,
  de_usuario    uuid not null default auth.uid() references public.perfis (id) on delete cascade,
  para_usuario  uuid not null references public.perfis (id) on delete cascade,
  data          date not null default public.hoje_para_mim(),
  -- No máximo 1 por hábito por dia (seção 4.2).
  unique (habito_id, de_usuario, data),
  check (de_usuario <> para_usuario)
);

-- A pessoa participa deste hábito, ele está ativo e ela ainda está no grupo?
create function public.pessoa_participa(p_habito uuid, p_usuario uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.habitos h
    join public.habito_participantes p on p.habito_id = h.id
    join public.membros_grupo m on m.grupo_id = h.grupo_id and m.usuario_id = p.usuario_id
    where h.id = p_habito and h.ativo and p.usuario_id = p_usuario
  );
$$;

alter table public.incentivos enable row level security;

create policy "membros veem os incentivos" on public.incentivos for select to authenticated
  using (public.habito_do_meu_grupo(habito_id));

-- Só em meu nome, só hoje, só para quem participa de um hábito do meu grupo.
create policy "dar incentivo" on public.incentivos for insert to authenticated
  with check (
    de_usuario = (select auth.uid())
    and data = public.hoje_para_mim()
    and public.habito_do_meu_grupo(habito_id)
    and public.pessoa_participa(habito_id, para_usuario)
  );

revoke all on public.incentivos from anon, authenticated;
grant select on public.incentivos to authenticated;
grant insert (habito_id, para_usuario) on public.incentivos to authenticated;

revoke all on function public.pessoa_participa(uuid, uuid) from public, anon, authenticated;
grant execute on function public.pessoa_participa(uuid, uuid) to authenticated;

-------------------------------------------------------------------------------
-- Regras de "hoje ainda falta" (seção 5.3)
-------------------------------------------------------------------------------

-- A pessoa ainda "deve" o hábito neste dia?
--   modo "dias":   o dia está nos dias escolhidos e ela não marcou;
--   modo "semana": ela não marcou no dia e a meta da semana (seg a dom) não
--                  foi batida.
-- Não olha o dia preferido: isso é só do lembrete (ver preparar_notificacoes).
create function public.falta_no_dia(p public.habito_participantes, p_dia date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (select 1 from public.habito_registros r
                     where r.habito_id = p.habito_id and r.usuario_id = p.usuario_id and r.data = p_dia)
     and case p.frequencia
           when 'dias' then extract(dow from p_dia)::int = any (p.dias_semana)
           else (select count(*) from public.habito_registros r
                 where r.habito_id = p.habito_id and r.usuario_id = p.usuario_id
                   and r.data between date_trunc('week', p_dia)::date and date_trunc('week', p_dia)::date + 6)
                < p.vezes_semana
         end;
$$;

-- Quantas vezes a pessoa fez o hábito na semana (seg a dom) deste dia.
create function public.feitas_na_semana(p public.habito_participantes, p_dia date)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from public.habito_registros r
  where r.habito_id = p.habito_id and r.usuario_id = p.usuario_id
    and r.data between date_trunc('week', p_dia)::date and date_trunc('week', p_dia)::date + 6;
$$;

revoke all on function public.falta_no_dia(public.habito_participantes, date) from public, anon, authenticated;
revoke all on function public.feitas_na_semana(public.habito_participantes, date) from public, anon, authenticated;

-------------------------------------------------------------------------------
-- Avisos que nascem de uma ação (gatilhos)
-------------------------------------------------------------------------------

-- Incentivo: avisa na hora quem recebeu. Validade 2 h (seção 6).
create function public.avisar_incentivo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_de text;
  v_habito text;
begin
  select coalesce(nullif(nome, ''), 'Seu par') into v_de from public.perfis where id = new.de_usuario;
  select nome into v_habito from public.habitos where id = new.habito_id;
  insert into public.notificacoes (usuario_id, chave, tipo, titulo, corpo, url, tag, validade_segundos)
  values (
    new.para_usuario,
    'incentivo:' || new.id,
    'incentivo',
    format('%s mandou um incentivo 💛', v_de),
    format('“%s”: você consegue! Estou torcendo por você.', v_habito),
    './#/hoje',
    'incentivo-' || new.habito_id,
    2 * 3600
  )
  on conflict (chave) do nothing;
  return null;
end;
$$;

create trigger avisar_incentivo after insert on public.incentivos
  for each row execute function public.avisar_incentivo();

-- Hábito "Nosso" marcado como feito HOJE: avisa os outros participantes que
-- não desligaram o aviso. Marcar, desmarcar e marcar de novo não repete o
-- aviso (a chave é a mesma). "Fiz ontem" não avisa. Validade 2 h (seção 6).
create function public.avisar_habito_nosso_feito()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  h public.habitos;
  v_de text;
  v_fuso text;
  outro record;
begin
  select * into h from public.habitos where id = new.habito_id;
  if h.tipo <> 'compartilhado' or not h.ativo then
    return null;
  end if;
  select coalesce(nullif(nome, ''), 'Seu par'), fuso_horario into v_de, v_fuso
  from public.perfis where id = new.usuario_id;
  if new.data <> (now() at time zone v_fuso)::date then
    return null;
  end if;

  for outro in
    select p as part, pf.id, (now() at time zone pf.fuso_horario)::date as hoje
    from public.habito_participantes p
    join public.perfis pf on pf.id = p.usuario_id
    join public.membros_grupo m on m.grupo_id = h.grupo_id and m.usuario_id = p.usuario_id
    where p.habito_id = h.id and p.usuario_id <> new.usuario_id and pf.avisar_habito_nosso
  loop
    insert into public.notificacoes (usuario_id, chave, tipo, titulo, corpo, url, tag, validade_segundos)
    values (
      outro.id,
      format('concluiu:%s:%s:%s:%s', h.id, new.usuario_id, new.data, outro.id),
      'concluiu',
      format('%s fez “%s” ✓', v_de, h.nome),
      case
        when exists (select 1 from public.habito_registros r
                     where r.habito_id = h.id and r.usuario_id = outro.id and r.data = outro.hoje)
          then 'Vocês dois fizeram hoje! 🎉'
        when public.falta_no_dia(outro.part, outro.hoje)
          then 'Quando der, é a sua vez. 💪'
        else 'Mandou bem! ✨'
      end,
      './#/hoje',
      'concluiu-' || h.id,
      2 * 3600
    )
    on conflict (chave) do nothing;
  end loop;
  return null;
end;
$$;

create trigger avisar_habito_nosso_feito after insert on public.habito_registros
  for each row execute function public.avisar_habito_nosso_feito();

-- Alguém criou um hábito "Nosso" com a pessoa (ou a incluiu num hábito que
-- virou "Nosso"): "<nome> criou 'Academia' com você. Confira seus dias"
-- (seção 9). Quem cria preenche a configuração do outro; é essa linha nova,
-- escrita por outra pessoa, que dispara o aviso.
create function public.avisar_novo_nosso()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  eu uuid := auth.uid();
  h public.habitos;
  v_de text;
begin
  if eu is null or new.usuario_id = eu then
    return null;
  end if;
  select * into h from public.habitos where id = new.habito_id;
  select coalesce(nullif(nome, ''), 'Seu par') into v_de from public.perfis where id = eu;
  insert into public.notificacoes (usuario_id, chave, tipo, titulo, corpo, url, tag, validade_segundos)
  values (
    new.usuario_id,
    'novo_nosso:' || new.id,
    'novo_nosso',
    'Hábito novo com você 🤝',
    -- Mesma transação que criou o hábito = hábito novo; senão, foi incluída depois.
    case when h.criado_em = now()
      then format('%s criou “%s” com você. Confira seus dias.', v_de, h.nome)
      else format('%s incluiu você em “%s”. Confira seus dias.', v_de, h.nome)
    end,
    './#/habitos/' || h.id || '/editar',
    'novo-nosso-' || h.id,
    24 * 3600
  )
  on conflict (chave) do nothing;
  return null;
end;
$$;

create trigger avisar_novo_nosso after insert on public.habito_participantes
  for each row execute function public.avisar_novo_nosso();

revoke all on function public.avisar_incentivo() from public, anon, authenticated;
revoke all on function public.avisar_habito_nosso_feito() from public, anon, authenticated;
revoke all on function public.avisar_novo_nosso() from public, anon, authenticated;

-------------------------------------------------------------------------------
-- Lembretes com horário + o que enviar agora
-------------------------------------------------------------------------------

-- Chamada pela Edge Function enviar-lembretes (a cada minuto e depois de um
-- incentivo). p_agora existe para os testes; no uso normal fica now().
--
-- 1. Põe na fila os lembretes que venceram nos últimos 10 minutos, no fuso de
--    cada pessoa (10 minutos de folga para o caso de o cron atrasar ou pular
--    um minuto; a chave impede repetir):
--    * hábito com lembrete ligado, no horário dela, se ainda não fez. No modo
--      "semana", só nos dias preferidos e só se a meta da semana não foi
--      batida (seção 5.3). Validade 30 min.
--    * "Anotou seus gastos de hoje?", se ligado e se não anotou nenhum gasto
--      naquele dia. Validade 2 h.
--    * dia do depósito, às 10h. Validade 12 h.
-- 2. Devolve o que está na fila e ainda vale, marcando como enviado (o
--    "skip locked" impede duas chamadas ao mesmo tempo de pegarem o mesmo).
-- 3. Apaga da fila o que tem mais de 30 dias.
create function public.preparar_notificacoes(p_agora timestamptz default now())
returns table (
  n_id uuid, n_usuario uuid, n_tipo text, n_titulo text, n_corpo text,
  n_url text, n_tag text, n_ttl int
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Hábitos
  insert into public.notificacoes (criado_em, usuario_id, chave, tipo, titulo, corpo, url, tag, validade_segundos)
  select p_agora, p.usuario_id,
         format('lembrete:%s:%s:%s', h.id, p.usuario_id, d.dia),
         'lembrete',
         format('⏰ %s', h.nome),
         concat_ws(' · ', p.detalhe,
           case when p.frequencia = 'semana'
             then format('Já foram %s de %s esta semana. Bora? 💪',
                         public.feitas_na_semana(p, d.dia), p.vezes_semana)
             else 'Está na hora. Você consegue! 💪'
           end),
         './#/hoje',
         'lembrete-' || h.id,
         30 * 60
  from public.habito_participantes p
  join public.habitos h on h.id = p.habito_id and h.ativo
  join public.membros_grupo m on m.grupo_id = h.grupo_id and m.usuario_id = p.usuario_id
  join public.perfis pf on pf.id = p.usuario_id
  cross join lateral (select p_agora at time zone pf.fuso_horario as agora) l
  cross join lateral (values (l.agora::date), (l.agora::date - 1)) d (dia)
  where p.lembrete and p.horario is not null
    and d.dia + p.horario <= l.agora
    and d.dia + p.horario > l.agora - interval '10 minutes'
    and d.dia >= (p.criado_em at time zone pf.fuso_horario)::date
    and (p.frequencia = 'dias' or extract(dow from d.dia)::int = any (p.dias_semana))
    and public.falta_no_dia(p, d.dia)
  on conflict (chave) do nothing;

  -- "Anotou seus gastos de hoje?"
  insert into public.notificacoes (criado_em, usuario_id, chave, tipo, titulo, corpo, url, tag, validade_segundos)
  select p_agora, pf.id,
         format('gastos:%s:%s', pf.id, d.dia),
         'gastos',
         'Anotou seus gastos de hoje? 📝',
         'Se gastou algo hoje, anotar leva só um toque.',
         './#/hoje/gasto',
         'gastos',
         2 * 3600
  from public.perfis pf
  cross join lateral (select p_agora at time zone pf.fuso_horario as agora) l
  cross join lateral (values (l.agora::date), (l.agora::date - 1)) d (dia)
  where pf.lembrete_gastos
    and d.dia + pf.lembrete_gastos_horario <= l.agora
    and d.dia + pf.lembrete_gastos_horario > l.agora - interval '10 minutes'
    and not exists (select 1 from public.gastos g where g.usuario_id = pf.id and g.data = d.dia)
  on conflict (chave) do nothing;

  -- Dia do depósito, às 10h. Dia 29, 30 ou 31 num mês mais curto = último dia.
  -- Etapa 5: quando existirem os depósitos, só enviar se a pessoa ainda não
  -- registrou depósito no mês.
  insert into public.notificacoes (criado_em, usuario_id, chave, tipo, titulo, corpo, url, tag, validade_segundos)
  select p_agora, pf.id,
         format('deposito:%s:%s', pf.id, to_char(l.agora, 'YYYY-MM')),
         'deposito',
         'Dia de guardar 💛',
         'Hoje é dia de guardar para o nosso amanhã.',
         './#/dinheiro/caixinha',
         'deposito',
         12 * 3600
  from public.perfis pf
  cross join lateral (select p_agora at time zone pf.fuso_horario as agora) l
  where pf.dia_deposito is not null
    and l.agora::date = least(
          date_trunc('month', l.agora)::date + pf.dia_deposito - 1,
          (date_trunc('month', l.agora) + interval '1 month' - interval '1 day')::date)
    and l.agora::time >= time '10:00'
  on conflict (chave) do nothing;

  delete from public.notificacoes where criado_em < p_agora - interval '30 days';

  return query
  update public.notificacoes n
  set enviada_em = p_agora
  where n.id in (
    select f.id from public.notificacoes f
    where f.enviada_em is null
      and f.criado_em > p_agora - make_interval(secs => f.validade_segundos)
    order by f.criado_em
    for update skip locked)
  returning n.id, n.usuario_id, n.tipo, n.titulo, n.corpo, n.url, n.tag,
            -- validade que ainda resta, entre 1 minuto e a validade inteira
            greatest(60, least(n.validade_segundos,
              n.validade_segundos - extract(epoch from (p_agora - n.criado_em))::int));
end;
$$;

-- A Edge Function anota o resultado do envio.
create function public.registrar_envio(p_id uuid, p_resultado text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.notificacoes set resultado = left(p_resultado, 300) where id = p_id;
$$;

revoke all on function public.preparar_notificacoes(timestamptz) from public, anon, authenticated;
revoke all on function public.registrar_envio(uuid, text) from public, anon, authenticated;
grant execute on function public.preparar_notificacoes(timestamptz) to service_role;
grant execute on function public.registrar_envio(uuid, text) to service_role;
