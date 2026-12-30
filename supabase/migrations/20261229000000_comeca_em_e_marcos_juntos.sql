-- Ajustes depois da Etapa 5b:
-- 1. "Começa em" no hábito, para cada pessoa (seção 4.3): antes dessa data o
--    hábito não manda lembrete e não entra na porcentagem nem na sequência.
-- 2. Marcos com o mesmo valor viram uma fase só: os dois são atingidos juntos
--    e cada pessoa recebe UM aviso por valor (não um por marco).
-- Cole no Supabase: SQL Editor > New query > Run. Rode uma vez só, depois da
-- migração 20261228000000_etapa5b_apagar_marco_atingido.sql.

-------------------------------------------------------------------------------
-- 1. "Começa em"
-------------------------------------------------------------------------------

-- null = começa logo (no dia em que a pessoa entrou no hábito). Quem lê a
-- tabela já pode ler a coluna (o select é da tabela inteira).
alter table public.habito_participantes add column comeca_em date;

-- "Ainda falta fazer neste dia?" Antes do "Começa em", nunca falta. Os
-- lembretes (preparar_notificacoes) e o aviso do hábito "Nosso" ("Quando der,
-- é a sua vez") usam esta função, então os dois passam a respeitar a data.
create or replace function public.falta_no_dia(p public.habito_participantes, p_dia date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (p.comeca_em is null or p_dia >= p.comeca_em)
     and not exists (select 1 from public.habito_registros r
                     where r.habito_id = p.habito_id and r.usuario_id = p.usuario_id and r.data = p_dia)
     and case p.frequencia
           when 'dias' then extract(dow from p_dia)::int = any (p.dias_semana)
           else (select count(*) from public.habito_registros r
                 where r.habito_id = p.habito_id and r.usuario_id = p.usuario_id
                   and r.data between date_trunc('week', p_dia)::date and date_trunc('week', p_dia)::date + 6)
                < p.vezes_semana
         end;
$$;

revoke all on function public.falta_no_dia(public.habito_participantes, date) from public, anon, authenticated;

-- p_participantes ganha "comeca_em": "AAAA-MM-DD" ou null. Igual à da Etapa
-- 4.2 no resto. Cada pessoa continua mudando só a própria configuração (quem
-- cria um hábito "Nosso" preenche a inicial do outro, com a data também).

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

    insert into public.habito_participantes
      (habito_id, usuario_id, frequencia, vezes_semana, dias_semana, horarios, horario, lembrete, detalhe, comeca_em)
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
      v_comeca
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
                          else public.habito_participantes.comeca_em end;
  end loop;

  return v_id;
end;
$$;

revoke all on function public.salvar_habito(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.salvar_habito(uuid, text, text, jsonb) to authenticated;

-------------------------------------------------------------------------------
-- 2. Marcos com o mesmo valor: uma fase só
-------------------------------------------------------------------------------

-- Igual à da Etapa 5b, com uma conferência a mais: não dá para criar (ou
-- mudar para) o valor de um marco já atingido. Ele seria uma fase atingida
-- com uma mensagem ainda trancada; as mensagens de uma fase abrem juntas.
create or replace function public.conferir_marco()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.valor is distinct from old.valor then
    if new.valor <= public.saldo_da_caixinha(new.caixinha_id) then
      raise exception 'marco_ja_atingido';
    end if;
    if new.valor > (select meta_total from public.caixinhas where id = new.caixinha_id) then
      raise exception 'marco_acima_da_meta';
    end if;
    if exists (select 1 from public.marcos o
               where o.caixinha_id = new.caixinha_id and o.valor = new.valor
                 and o.atingido_em is not null and o.id <> new.id) then
      raise exception 'marco_valor_ja_atingido';
    end if;
  end if;
  new.mensagem := trim(new.mensagem);
  return new;
end;
$$;

revoke all on function public.conferir_marco() from public, anon, authenticated;

-- Igual à da Etapa 5b, mas o aviso é por valor (fase), não por marco: com um
-- marco de cada pessoa em R$ 15.000, cada um recebe um aviso só, que fala da
-- mensagem do outro (e da própria, que também foi liberada). A chave e a tag
-- usam o primeiro marco da fase.
create or replace function public.atingir_marcos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caixinha uuid := coalesce(new.caixinha_id, old.caixinha_id);
  v_saldo numeric := public.saldo_da_caixinha(v_caixinha);
begin
  with atingidos as (
    update public.marcos m
    set atingido_em = now()
    where m.caixinha_id = v_caixinha
      and m.atingido_em is null
      and m.valor <= v_saldo
    returning m.id, m.valor, m.escrito_por, m.criado_em
  ),
  fases as (
    select a.valor,
           (array_agg(a.id order by a.criado_em, a.id))[1] as primeiro,
           array_agg(distinct a.escrito_por) as autores
    from atingidos a
    group by a.valor
  )
  insert into public.notificacoes (usuario_id, chave, tipo, titulo, corpo, url, tag, validade_segundos)
  select mg.usuario_id,
         format('marco:%s:%s', f.primeiro, mg.usuario_id),
         'marco',
         format('Vocês chegaram a %s! 🎉', public.formatar_reais(f.valor)),
         case
           when outro.nome is null then 'Sua mensagem secreta foi liberada 💌'
           when mg.usuario_id = any (f.autores)
             then format('%s deixou uma mensagem para você, e a sua também foi liberada. Toque para ler 💌', outro.nome)
           else format('%s deixou uma mensagem para você. Toque para ler 💌', outro.nome)
         end,
         './#/dinheiro/caixinha',
         'marco-' || f.primeiro,
         24 * 3600
  from fases f
  join public.caixinhas c on c.id = v_caixinha
  join public.membros_grupo mg on mg.grupo_id = c.grupo_id
  -- Quem (além da própria pessoa) escreveu nesta fase.
  left join lateral (
    select coalesce(nullif(pf.nome, ''), 'Seu par') as nome
    from public.perfis pf
    where pf.id = any (f.autores) and pf.id <> mg.usuario_id
    order by pf.nome
    limit 1
  ) outro on true
  on conflict (chave) do nothing;
  return null;
end;
$$;

revoke all on function public.atingir_marcos() from public, anon, authenticated;
