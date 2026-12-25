-- Etapa 4.2: entradas extras do mês e até 5 horários de lembrete por hábito
-- (seções 4.3, 4.4, 5.1, 6 e 9 da especificação).
-- Cole no Supabase: SQL Editor > New query > Run. Rode uma vez só, depois das
-- migrações anteriores (a última foi a da Etapa 3).
--
-- Compatibilidade: a coluna antiga habito_participantes.horario continua por
-- enquanto, sempre igual ao primeiro horário da lista. Assim o app que ainda
-- estiver aberto num celular, na versão anterior, continua funcionando até
-- recarregar. Ela sai numa próxima migração.

-------------------------------------------------------------------------------
-- Entradas extras do mês (seções 4.4 e 5.1)
-------------------------------------------------------------------------------

-- Dinheiro que entrou além da renda: freela, presente, venda, ou a sobra do
-- mês anterior que a pessoa quer usar. Mesmas regras dos gastos: o dono lê e
-- escreve; quem é do mesmo grupo só lê.
create table public.entradas (
  id          uuid primary key default gen_random_uuid(),
  criado_em   timestamptz not null default now(),
  usuario_id  uuid not null default auth.uid() references public.perfis (id) on delete cascade,
  valor       numeric(12, 2) not null check (valor > 0 and valor < 10000000),
  descricao   text check (char_length(descricao) between 1 and 100),
  data        date not null
);

create index entradas_usuario_data_idx on public.entradas (usuario_id, data);

alter table public.entradas enable row level security;

create policy "ver minhas entradas e do meu grupo" on public.entradas for select to authenticated
  using (usuario_id = (select auth.uid()) or public.compartilha_grupo_comigo(usuario_id));
create policy "anotar minha entrada" on public.entradas for insert to authenticated
  with check (usuario_id = (select auth.uid()));
create policy "editar minha entrada" on public.entradas for update to authenticated
  using (usuario_id = (select auth.uid())) with check (usuario_id = (select auth.uid()));
create policy "apagar minha entrada" on public.entradas for delete to authenticated
  using (usuario_id = (select auth.uid()));

revoke all on public.entradas from anon, authenticated;
grant select on public.entradas to authenticated;
grant insert (valor, descricao, data), update (valor, descricao, data), delete
  on public.entradas to authenticated;

-------------------------------------------------------------------------------
-- Até 5 horários de lembrete por pessoa em cada hábito (seção 4.3)
-------------------------------------------------------------------------------

alter table public.habito_participantes
  add column horarios time[] not null default '{}';

update public.habito_participantes set horarios = array[horario] where horario is not null;

alter table public.habito_participantes
  add constraint habito_participantes_horarios_check
    check (cardinality(horarios) <= 5 and array_position(horarios, null) is null),
  -- Lembrete precisa de pelo menos um horário (antes: "precisa de horário").
  drop constraint if exists habito_participantes_check,
  add constraint habito_participantes_lembrete_horario_check
    check (not lembrete or cardinality(horarios) >= 1);

-- p_participantes: [{ "usuario_id", "frequencia": "dias" | "semana", "vezes_semana",
--                     "dias_semana": [0..6], "horarios": ["09:00", "14:00"],
--                     "lembrete": bool, "detalhe": text | null }, ...]
-- Aceita também "horario": "07:00" (app da versão anterior).
-- Igual à da Etapa 2.1, com a lista de horários (sem repetição, em ordem,
-- no máximo 5).
create or replace function public.salvar_habito(
  p_habito uuid,
  p_nome text,
  p_tipo text,
  p_participantes jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  eu uuid := auth.uid();
  atual public.habitos;
  v_grupo uuid;
  v_dono uuid;
  v_id uuid;
  v_usuarios uuid[];
  item jsonb;
  v_dias int[];
  v_horarios time[];
  v_frequencia text;
  v_vezes int;
begin
  if eu is null then
    raise exception 'sem_login';
  end if;

  p_nome := left(trim(coalesce(p_nome, '')), 60);
  if p_nome = '' then
    raise exception 'nome_vazio';
  end if;
  if p_tipo is null or p_tipo not in ('individual', 'compartilhado') then
    raise exception 'tipo_invalido';
  end if;

  if p_habito is null then
    -- Versão 1: cada pessoa tem um grupo só.
    select grupo_id into v_grupo
    from public.membros_grupo where usuario_id = eu
    order by entrou_em limit 1;
    if v_grupo is null then
      raise exception 'sem_grupo';
    end if;
    v_dono := eu;
  else
    select * into atual from public.habitos where id = p_habito for update;
    if not found or not public.sou_membro(atual.grupo_id) then
      raise exception 'habito_nao_encontrado';
    end if;
    if not public.pode_editar_habito(atual) then
      raise exception 'so_o_dono_edita';
    end if;
    if p_tipo <> atual.tipo and atual.criado_por <> eu then
      raise exception 'so_o_dono_muda_tipo';
    end if;
    v_grupo := atual.grupo_id;
    v_dono := atual.criado_por;
  end if;

  -- Participantes: lista sem repetição, todos do grupo.
  if jsonb_typeof(p_participantes) is distinct from 'array' then
    raise exception 'participantes_invalidos';
  end if;
  v_usuarios := array(select (e ->> 'usuario_id')::uuid from jsonb_array_elements(p_participantes) e);
  if cardinality(v_usuarios) = 0
     or cardinality(v_usuarios) <> (select count(distinct u) from unnest(v_usuarios) u)
     or exists (select 1 from unnest(v_usuarios) u
                where u is null
                   or not exists (select 1 from public.membros_grupo
                                  where grupo_id = v_grupo and usuario_id = u)) then
    raise exception 'participantes_invalidos';
  end if;
  -- "Só meu": só quem criou participa. "Nosso": quem criou e pelo menos mais uma pessoa.
  if p_tipo = 'individual' and v_usuarios <> array[v_dono] then
    raise exception 'participantes_invalidos';
  end if;
  if p_tipo = 'compartilhado' and (cardinality(v_usuarios) < 2 or not v_dono = any (v_usuarios)) then
    raise exception 'participantes_invalidos';
  end if;

  if p_habito is null then
    insert into public.habitos (grupo_id, criado_por, nome, tipo)
    values (v_grupo, eu, p_nome, p_tipo)
    returning id into v_id;
  else
    update public.habitos set nome = p_nome, tipo = p_tipo where id = p_habito;
    v_id := p_habito;
    -- Quem saiu do hábito (ex.: "Nosso" virou "Só meu") deixa de participar.
    -- Os registros antigos ficam guardados.
    delete from public.habito_participantes
    where habito_id = v_id and usuario_id <> all (v_usuarios);
  end if;

  for item in select * from jsonb_array_elements(p_participantes) loop
    -- A configuração de outra pessoa que já participa não muda aqui: só ela
    -- mesma muda os próprios dias, horários, lembrete e detalhe.
    if (item ->> 'usuario_id')::uuid <> eu
       and exists (select 1 from public.habito_participantes
                   where habito_id = v_id and usuario_id = (item ->> 'usuario_id')::uuid) then
      continue;
    end if;

    v_dias := array(
      select distinct d::int
      from jsonb_array_elements_text(coalesce(item -> 'dias_semana', '[]'::jsonb)) d
      order by 1);
    v_frequencia := coalesce(item ->> 'frequencia', 'dias');
    if v_frequencia not in ('dias', 'semana') then
      raise exception 'frequencia_invalida';
    end if;
    if v_frequencia = 'dias' then
      if cardinality(v_dias) = 0 then
        raise exception 'dias_vazios';
      end if;
      v_vezes := null;
    else
      v_vezes := (item ->> 'vezes_semana')::int;
      if v_vezes is null or v_vezes not between 1 and 7 then
        raise exception 'vezes_invalidas';
      end if;
    end if;

    -- Horários: "horarios" (lista) ou, do app antigo, "horario" (um só).
    v_horarios := array(
      select distinct nullif(h, '')::time
      from jsonb_array_elements_text(
        case when jsonb_typeof(item -> 'horarios') = 'array' then item -> 'horarios'
             when nullif(item ->> 'horario', '') is not null then jsonb_build_array(item ->> 'horario')
             else '[]'::jsonb end) h
      where nullif(h, '') is not null
      order by 1);
    if cardinality(v_horarios) > 5 then
      raise exception 'horarios_demais';
    end if;

    insert into public.habito_participantes
      (habito_id, usuario_id, frequencia, vezes_semana, dias_semana, horarios, horario, lembrete, detalhe)
    values (
      v_id,
      (item ->> 'usuario_id')::uuid,
      v_frequencia,
      v_vezes,
      v_dias,
      v_horarios,
      v_horarios[1],
      -- Lembrete precisa de horário e, no modo "semana", de dias preferidos
      -- (é só neles que ele toca).
      coalesce((item ->> 'lembrete')::boolean, false) and cardinality(v_horarios) > 0
        and cardinality(v_dias) > 0,
      nullif(left(trim(coalesce(item ->> 'detalhe', '')), 100), '')
    )
    on conflict (habito_id, usuario_id) do update set
      frequencia   = excluded.frequencia,
      vezes_semana = excluded.vezes_semana,
      dias_semana  = excluded.dias_semana,
      horarios     = excluded.horarios,
      horario      = excluded.horario,
      lembrete     = excluded.lembrete,
      detalhe      = excluded.detalhe;
  end loop;

  return v_id;
end;
$$;

revoke all on function public.salvar_habito(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.salvar_habito(uuid, text, text, jsonb) to authenticated;

-------------------------------------------------------------------------------
-- Lembretes: um por horário, e tocar abre o hábito (seção 6)
-------------------------------------------------------------------------------

-- Igual à da Etapa 3, mudando só a parte dos hábitos:
--   * um lembrete para cada horário da lista; a chave leva o horário
--     ('lembrete:<habito>:<usuario>:2027-01-05:14:00');
--   * marcou, os próximos do dia não chegam (falta_no_dia);
--   * tocar abre o hábito (#/habitos/<id>), com o botão de marcar no topo.
create or replace function public.preparar_notificacoes(p_agora timestamptz default now())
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
         format('lembrete:%s:%s:%s:%s', h.id, p.usuario_id, d.dia, to_char(hr.hora, 'HH24:MI')),
         'lembrete',
         format('⏰ %s', h.nome),
         concat_ws(' · ', p.detalhe,
           case when p.frequencia = 'semana'
             then format('Já foram %s de %s esta semana. Bora? 💪',
                         public.feitas_na_semana(p, d.dia), p.vezes_semana)
             else 'Está na hora. Você consegue! 💪'
           end),
         './#/habitos/' || h.id,
         'lembrete-' || h.id,
         30 * 60
  from public.habito_participantes p
  join public.habitos h on h.id = p.habito_id and h.ativo
  join public.membros_grupo m on m.grupo_id = h.grupo_id and m.usuario_id = p.usuario_id
  join public.perfis pf on pf.id = p.usuario_id
  cross join lateral unnest(p.horarios) hr (hora)
  cross join lateral (select p_agora at time zone pf.fuso_horario as agora) l
  cross join lateral (values (l.agora::date), (l.agora::date - 1)) d (dia)
  where p.lembrete
    and d.dia + hr.hora <= l.agora
    and d.dia + hr.hora > l.agora - interval '10 minutes'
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

revoke all on function public.preparar_notificacoes(timestamptz) from public, anon, authenticated;
grant execute on function public.preparar_notificacoes(timestamptz) to service_role;
