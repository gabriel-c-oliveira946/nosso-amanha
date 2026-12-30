-- Etapa 5.1 (continuação): cada dia guarda a meta que valia nele.
-- Assim, trocar um hábito de "Sim ou não" para "Quantidade" (ou mudar a meta
-- de 8 para 10 copos) não desfaz os dias antigos: um "sim" de antes continua
-- feito, e um dia de 8 copos com a meta de 8 também. Hoje e ontem, que ainda
-- dá para mudar, passam a seguir a configuração nova (salvar_habito).
-- Cole no Supabase: SQL Editor > New query > Run. Rode uma vez só, depois da
-- migração 20261231000000_etapa5_1_quantidade.sql.

-------------------------------------------------------------------------------
-- A meta de cada dia
-------------------------------------------------------------------------------

-- "Sim ou não": 1 (a linha existir = feito). Quantidade: a meta do dia.
alter table public.habito_registros
  add column meta int not null default 1 check (meta between 1 and 1000);

-- Dias de quantidade já marcados (desde a migração anterior): a meta de hoje.
update public.habito_registros r set meta = p.meta_dia
from public.habito_participantes p
where p.habito_id = r.habito_id and p.usuario_id = r.usuario_id and p.medida = 'quantidade';

-- Feito no dia: chegou na meta daquele dia.
create or replace function public.feito_no_dia(p public.habito_participantes, p_dia date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.habito_registros r
                 where r.habito_id = p.habito_id and r.usuario_id = p.usuario_id and r.data = p_dia
                   and r.quantidade >= r.meta);
$$;

-- Dias feitos na semana (seg a dom) deste dia, cada um pela meta dele.
create or replace function public.feitas_na_semana(p public.habito_participantes, p_dia date)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from public.habito_registros r
  where r.habito_id = p.habito_id and r.usuario_id = p.usuario_id
    and r.data between date_trunc('week', p_dia)::date and date_trunc('week', p_dia)::date + 6
    and r.quantidade >= r.meta;
$$;

revoke all on function public.feito_no_dia(public.habito_participantes, date) from public, anon, authenticated;
revoke all on function public.feitas_na_semana(public.habito_participantes, date) from public, anon, authenticated;

-------------------------------------------------------------------------------
-- Somar, tirar e completar gravam a meta atual no dia
-------------------------------------------------------------------------------

create or replace function public.ajustar_quantidade(p_habito uuid, p_data date, p_delta int)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  eu uuid := auth.uid();
  p public.habito_participantes;
  v_atual int;
  v_novo int;
begin
  if eu is null then
    raise exception 'sem_login';
  end if;
  select * into p from public.habito_participantes where habito_id = p_habito and usuario_id = eu;
  if not found or not public.habito_do_meu_grupo(p_habito) then
    raise exception 'habito_nao_encontrado';
  end if;
  if p.medida <> 'quantidade' then
    raise exception 'habito_sem_quantidade';
  end if;
  if p_data is null or p_data not between public.hoje_para_mim() - 1 and public.hoje_para_mim() then
    raise exception 'so_hoje_ou_ontem';
  end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 100 then
    raise exception 'quantidade_invalida';
  end if;

  select quantidade into v_atual from public.habito_registros
  where habito_id = p_habito and usuario_id = eu and data = p_data
  for update;
  if coalesce(v_atual, 0) + p_delta <= 0 then
    delete from public.habito_registros where habito_id = p_habito and usuario_id = eu and data = p_data;
    return 0;
  end if;
  if v_atual is not null then
    update public.habito_registros set quantidade = least(v_atual + p_delta, 10000), meta = p.meta_dia
    where habito_id = p_habito and usuario_id = eu and data = p_data
    returning quantidade into v_novo;
  else
    -- Sem registro no dia (então p_delta > 0). O "on conflict" cobre dois
    -- toques que chegam juntos.
    insert into public.habito_registros (habito_id, usuario_id, data, quantidade, meta)
    values (p_habito, eu, p_data, least(p_delta, 10000), p.meta_dia)
    on conflict (habito_id, usuario_id, data)
      do update set quantidade = least(public.habito_registros.quantidade + p_delta, 10000), meta = p.meta_dia
    returning quantidade into v_novo;
  end if;
  return v_novo;
end;
$$;

create or replace function public.completar_quantidade(p_habito uuid, p_data date)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  eu uuid := auth.uid();
  p public.habito_participantes;
  v_novo int;
begin
  if eu is null then
    raise exception 'sem_login';
  end if;
  select * into p from public.habito_participantes where habito_id = p_habito and usuario_id = eu;
  if not found or not public.habito_do_meu_grupo(p_habito) then
    raise exception 'habito_nao_encontrado';
  end if;
  if p.medida <> 'quantidade' then
    raise exception 'habito_sem_quantidade';
  end if;
  if p_data is null or p_data not between public.hoje_para_mim() - 1 and public.hoje_para_mim() then
    raise exception 'so_hoje_ou_ontem';
  end if;
  insert into public.habito_registros (habito_id, usuario_id, data, quantidade, meta)
  values (p_habito, eu, p_data, p.meta_dia, p.meta_dia)
  on conflict (habito_id, usuario_id, data)
    do update set quantidade = greatest(public.habito_registros.quantidade, p.meta_dia), meta = p.meta_dia
  returning quantidade into v_novo;
  return v_novo;
end;
$$;

-------------------------------------------------------------------------------
-- Aviso do hábito "Nosso": pela meta do próprio dia
-------------------------------------------------------------------------------

create or replace function public.avisar_habito_nosso_feito()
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
  v_part public.habito_participantes;
begin
  select * into h from public.habitos where id = new.habito_id;
  if h.tipo <> 'compartilhado' or not h.ativo then
    return null;
  end if;
  -- Só avisa na vez que o dia fica feito (pela meta do próprio dia).
  if new.quantidade < new.meta or (tg_op = 'UPDATE' and old.quantidade >= old.meta) then
    return null;
  end if;
  select * into v_part from public.habito_participantes
  where habito_id = new.habito_id and usuario_id = new.usuario_id;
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
      case when v_part.medida = 'quantidade'
        then format('%s bateu a meta de “%s” (%s %s) ✓', v_de, h.nome, v_part.meta_dia, v_part.unidade)
        else format('%s fez “%s” ✓', v_de, h.nome)
      end,
      case
        when public.feito_no_dia(outro.part, outro.hoje)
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

-------------------------------------------------------------------------------
-- Salvar hábito: hoje e ontem seguem a configuração nova
-------------------------------------------------------------------------------

-- Igual à da migração 20261231000000, mais a atualização de hoje e ontem.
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
  v_tem_comeca boolean;
  v_comeca date;
  v_tem_medida boolean;
  v_medida text;
  v_meta int;
  v_unidade text;
  v_medida_antes text;
  v_ontem date;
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

    -- "Começa em" (opcional). Sem a chave (app da versão anterior), não muda.
    v_tem_comeca := item ? 'comeca_em';
    v_comeca := null;
    if v_tem_comeca and nullif(item ->> 'comeca_em', '') is not null then
      begin
        v_comeca := (item ->> 'comeca_em')::date;
      exception when others then
        raise exception 'comeca_em_invalida';
      end;
      if v_comeca not between date '2000-01-01' and date '2100-12-31' then
        raise exception 'comeca_em_invalida';
      end if;
    end if;

    -- Como marcar (Etapa 5.1): "sim_nao" (um toque = feito) ou "quantidade"
    -- (meta do dia e unidade; cada toque soma 1). Sem a chave (app da versão
    -- anterior), não muda.
    v_tem_medida := item ? 'medida';
    v_medida := coalesce(nullif(item ->> 'medida', ''), 'sim_nao');
    v_meta := null;
    v_unidade := null;
    if v_medida not in ('sim_nao', 'quantidade') then
      raise exception 'medida_invalida';
    end if;
    if v_medida = 'quantidade' then
      begin
        v_meta := (item ->> 'meta_dia')::int;
      exception when others then
        raise exception 'meta_invalida';
      end;
      if v_meta is null or v_meta not between 1 and 1000 then
        raise exception 'meta_invalida';
      end if;
      v_unidade := left(trim(coalesce(item ->> 'unidade', '')), 20);
      if v_unidade = '' then
        raise exception 'unidade_vazia';
      end if;
    end if;

    -- Hoje e ontem (os dias que ainda dá para mudar) passam a seguir a meta
    -- nova. Os dias antes disso ficam com a meta que valia neles. Quem
    -- marcou "sim" hoje ou ontem e trocou para quantidade fica com a meta
    -- cheia (fez); de quantidade para "sim ou não", o dia começado vira feito.
    if v_tem_medida then
      select p.medida into v_medida_antes from public.habito_participantes p
      where p.habito_id = v_id and p.usuario_id = (item ->> 'usuario_id')::uuid;
      select (now() at time zone pf.fuso_horario)::date - 1 into v_ontem
      from public.perfis pf where pf.id = (item ->> 'usuario_id')::uuid;
      update public.habito_registros r set
        quantidade = case when v_medida_antes = 'sim_nao' and v_medida = 'quantidade'
                          then greatest(r.quantidade, v_meta) else r.quantidade end,
        meta = coalesce(v_meta, 1)
      where r.habito_id = v_id and r.usuario_id = (item ->> 'usuario_id')::uuid
        and r.data >= v_ontem;
    end if;

    insert into public.habito_participantes
      (habito_id, usuario_id, frequencia, vezes_semana, dias_semana, horarios, horario, lembrete, detalhe, comeca_em,
       medida, meta_dia, unidade)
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
      nullif(left(trim(coalesce(item ->> 'detalhe', '')), 100), ''),
      v_comeca,
      v_medida,
      v_meta,
      v_unidade
    )
    on conflict (habito_id, usuario_id) do update set
      frequencia   = excluded.frequencia,
      vezes_semana = excluded.vezes_semana,
      dias_semana  = excluded.dias_semana,
      horarios     = excluded.horarios,
      horario      = excluded.horario,
      lembrete     = excluded.lembrete,
      detalhe      = excluded.detalhe,
      comeca_em    = case when v_tem_comeca then excluded.comeca_em
                          else public.habito_participantes.comeca_em end,
      medida       = case when v_tem_medida then excluded.medida
                          else public.habito_participantes.medida end,
      meta_dia     = case when v_tem_medida then excluded.meta_dia
                          else public.habito_participantes.meta_dia end,
      unidade      = case when v_tem_medida then excluded.unidade
                          else public.habito_participantes.unidade end;
  end loop;

  return v_id;
end;
$$;

revoke all on function public.salvar_habito(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.salvar_habito(uuid, text, text, jsonb) to authenticated;
