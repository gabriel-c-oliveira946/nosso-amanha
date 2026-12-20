-- Etapa 2.1: frequência "Algumas vezes por semana" (seções 4.3 e 5.3).
-- Cole no Supabase: SQL Editor > New query > Run. Rode uma vez só,
-- DEPOIS da migração da Etapa 2 (20261219000000_etapa2_habitos.sql).
--
-- Cada pessoa escolhe o próprio modo, inclusive em hábito "Nosso":
--   * "dias"   (Em dias certos): dias_semana = os dias do hábito (pelo menos 1);
--   * "semana" (Algumas vezes por semana): vezes_semana = quantas vezes (1 a 7)
--     na semana de segunda a domingo; dias_semana = dias preferidos, opcionais,
--     que servem só para os lembretes. Qualquer dia conta.
-- Hábitos que já existem ficam no modo "dias", como estavam.

alter table public.habito_participantes
  add column frequencia text not null default 'dias' check (frequencia in ('dias', 'semana')),
  add column vezes_semana int;

-- Antes, dias_semana precisava ter pelo menos 1 dia. Agora isso vale só no
-- modo "dias": no modo "semana" os dias preferidos são opcionais.
alter table public.habito_participantes
  drop constraint habito_participantes_dias_semana_check;

alter table public.habito_participantes
  add constraint habito_participantes_dias_semana_check
    check (cardinality(dias_semana) <= 7 and dias_semana <@ array[0, 1, 2, 3, 4, 5, 6]),
  add constraint habito_participantes_modo_check
    check ((frequencia = 'dias' and vezes_semana is null and cardinality(dias_semana) >= 1)
        or (frequencia = 'semana' and vezes_semana is not null and vezes_semana between 1 and 7)),
  -- Lembrete no modo "semana" toca só nos dias preferidos: sem eles, não tem quando tocar.
  add constraint habito_participantes_lembrete_dias_check
    check (not lembrete or cardinality(dias_semana) >= 1);

-------------------------------------------------------------------------------
-- salvar_habito passa a receber o modo de frequência de cada pessoa.
-- As regras de quem edita continuam as mesmas da Etapa 2.
-------------------------------------------------------------------------------

-- p_participantes: [{ "usuario_id",
--                     "frequencia": "dias" | "semana",
--                     "vezes_semana": 1..7 (só no modo "semana"),
--                     "dias_semana": [0..6] (modo "dias": os dias do hábito;
--                                    modo "semana": dias preferidos, opcionais),
--                     "horario": "07:00" | null, "lembrete": bool, "detalhe": text | null }, ...]
-- Devolve o id do hábito. p_habito nulo = criar.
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
  v_horario time;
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
    -- mesma muda os próprios dias, horário, lembrete e detalhe.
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
    v_horario := nullif(item ->> 'horario', '')::time;

    insert into public.habito_participantes
      (habito_id, usuario_id, frequencia, vezes_semana, dias_semana, horario, lembrete, detalhe)
    values (
      v_id,
      (item ->> 'usuario_id')::uuid,
      v_frequencia,
      v_vezes,
      v_dias,
      v_horario,
      -- Lembrete precisa de horário e, no modo "semana", de dias preferidos
      -- (é só neles que ele toca).
      coalesce((item ->> 'lembrete')::boolean, false) and v_horario is not null
        and cardinality(v_dias) > 0,
      nullif(left(trim(coalesce(item ->> 'detalhe', '')), 100), '')
    )
    on conflict (habito_id, usuario_id) do update set
      frequencia   = excluded.frequencia,
      vezes_semana = excluded.vezes_semana,
      dias_semana  = excluded.dias_semana,
      horario     = excluded.horario,
      lembrete    = excluded.lembrete,
      detalhe     = excluded.detalhe;
  end loop;

  return v_id;
end;
$$;

revoke all on function public.salvar_habito(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.salvar_habito(uuid, text, text, jsonb) to authenticated;
