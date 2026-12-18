-- Etapa 2: hábitos (seções 4.3, 5.3 e 7 da especificação).
-- Cole no Supabase: SQL Editor > New query > Run. Rode uma vez só,
-- depois da migração da Etapa 1.
--
-- Como o app escreve aqui:
--   * criar, editar, arquivar e reativar hábitos: só pelas funções
--     salvar_habito e definir_habito_ativo (assim um hábito nunca fica
--     salvo sem participantes, e as regras de quem pode editar ficam no banco);
--   * marcar e desmarcar como feito: direto em habito_registros, com o RLS
--     garantindo "só eu, só nos meus hábitos, só hoje ou ontem".
--     Dá para marcar em dia que não está nos dias escolhidos: é um "dia extra",
--     que o app mostra com outra cor e não conta na porcentagem nem na sequência.

-------------------------------------------------------------------------------
-- Tabelas
-------------------------------------------------------------------------------

create table public.habitos (
  id          uuid primary key default gen_random_uuid(),
  criado_em   timestamptz not null default now(),
  grupo_id    uuid not null references public.grupos (id) on delete cascade,
  criado_por  uuid not null references public.perfis (id) on delete cascade,
  nome        text not null check (char_length(nome) between 1 and 60),
  tipo        text not null check (tipo in ('individual', 'compartilhado')),
  ativo       boolean not null default true
);

create index habitos_grupo_idx on public.habitos (grupo_id);

-- Configuração de cada pessoa no hábito: dias, horário, lembrete e detalhe.
-- dias_semana: 0 = domingo ... 6 = sábado.
create table public.habito_participantes (
  id           uuid primary key default gen_random_uuid(),
  criado_em    timestamptz not null default now(),  -- a partir daqui o hábito "vale" para a pessoa
  habito_id    uuid not null references public.habitos (id) on delete cascade,
  usuario_id   uuid not null references public.perfis (id) on delete cascade,
  dias_semana  int[] not null
               check (cardinality(dias_semana) between 1 and 7
                      and dias_semana <@ array[0, 1, 2, 3, 4, 5, 6]),
  horario      time,
  lembrete     boolean not null default false,
  detalhe      text check (char_length(detalhe) <= 100),
  unique (habito_id, usuario_id),
  -- Lembrete sem horário não tem quando tocar (os lembretes chegam na Etapa 3).
  check (not lembrete or horario is not null)
);

create index habito_participantes_usuario_idx on public.habito_participantes (usuario_id);

-- Um registro = a pessoa fez o hábito naquele dia (no fuso dela).
create table public.habito_registros (
  id          uuid primary key default gen_random_uuid(),
  criado_em   timestamptz not null default now(),
  habito_id   uuid not null references public.habitos (id) on delete cascade,
  usuario_id  uuid not null default auth.uid() references public.perfis (id) on delete cascade,
  data        date not null,
  unique (habito_id, usuario_id, data)
);

-------------------------------------------------------------------------------
-- Funções auxiliares das regras de acesso
-------------------------------------------------------------------------------

-- "Hoje" no fuso de quem está usando (perfis.fuso_horario).
create function public.hoje_para_mim()
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (now() at time zone coalesce(
    (select fuso_horario from public.perfis where id = (select auth.uid())),
    'America/Bahia'))::date;
$$;

-- O hábito é de um grupo do qual faço parte?
create function public.habito_do_meu_grupo(p_habito uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.habitos h
    join public.membros_grupo m on m.grupo_id = h.grupo_id
    where h.id = p_habito and m.usuario_id = (select auth.uid())
  );
$$;

-- Participo deste hábito, ele está ativo e ainda estou no grupo dele?
create function public.participo_do_habito(p_habito uuid)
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
    where h.id = p_habito and h.ativo and p.usuario_id = (select auth.uid())
  );
$$;

-------------------------------------------------------------------------------
-- RLS
-------------------------------------------------------------------------------

alter table public.habitos enable row level security;
alter table public.habito_participantes enable row level security;
alter table public.habito_registros enable row level security;

-- Os dois veem todos os hábitos do grupo (os meus, os do par e os nossos).
create policy "membros veem os hábitos"
  on public.habitos for select to authenticated
  using (public.sou_membro(grupo_id));

create policy "membros veem os participantes"
  on public.habito_participantes for select to authenticated
  using (public.habito_do_meu_grupo(habito_id));

create policy "membros veem os registros"
  on public.habito_registros for select to authenticated
  using (public.habito_do_meu_grupo(habito_id));

-- Marcar e desmarcar: só a própria pessoa, só em hábito de que participa,
-- só hoje ou ontem (regra 5.3).
create policy "marcar meu hábito hoje ou ontem"
  on public.habito_registros for insert to authenticated
  with check (
    usuario_id = (select auth.uid())
    and public.participo_do_habito(habito_id)
    and data between public.hoje_para_mim() - 1 and public.hoje_para_mim()
  );

create policy "desmarcar meu hábito hoje ou ontem"
  on public.habito_registros for delete to authenticated
  using (
    usuario_id = (select auth.uid())
    and data between public.hoje_para_mim() - 1 and public.hoje_para_mim()
  );

-- Permissões: o Supabase dá TODAS as permissões a anon e authenticated em
-- tabelas novas. Tiramos tudo e devolvemos só o necessário.
revoke all on public.habitos, public.habito_participantes, public.habito_registros
  from anon, authenticated;
grant select on public.habitos, public.habito_participantes, public.habito_registros
  to authenticated;
grant insert (habito_id, data), delete on public.habito_registros to authenticated;

revoke all on function public.hoje_para_mim() from public, anon, authenticated;
revoke all on function public.habito_do_meu_grupo(uuid) from public, anon, authenticated;
revoke all on function public.participo_do_habito(uuid) from public, anon, authenticated;
grant execute on function public.hoje_para_mim() to authenticated;
grant execute on function public.habito_do_meu_grupo(uuid) to authenticated;
grant execute on function public.participo_do_habito(uuid) to authenticated;

-------------------------------------------------------------------------------
-- Criar e editar hábito
-------------------------------------------------------------------------------

-- Regras de quem pode editar:
--   * hábito "Só meu" (individual): só quem criou edita;
--   * hábito "Nosso" (compartilhado): os dois editam o nome, mas dias, horário,
--     lembrete e detalhe de cada pessoa só a própria pessoa muda (isso fica em
--     salvar_habito). Quem cria o hábito, ou o transforma em "Nosso", preenche
--     a configuração inicial do outro; depois, só o outro muda;
--   * mudar o tipo: só quem criou.
create function public.pode_editar_habito(p_habito public.habitos)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.sou_membro(p_habito.grupo_id)
     and (p_habito.criado_por = (select auth.uid())
          or (p_habito.tipo = 'compartilhado'
              and exists (select 1 from public.habito_participantes
                          where habito_id = p_habito.id and usuario_id = (select auth.uid()))));
$$;

-- p_participantes: [{ "usuario_id", "dias_semana": [0..6], "horario": "07:00" | null,
--                     "lembrete": bool, "detalhe": text | null }, ...]
-- Devolve o id do hábito. p_habito nulo = criar.
create function public.salvar_habito(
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
    if cardinality(v_dias) = 0 then
      raise exception 'dias_vazios';
    end if;
    v_horario := nullif(item ->> 'horario', '')::time;

    insert into public.habito_participantes
      (habito_id, usuario_id, dias_semana, horario, lembrete, detalhe)
    values (
      v_id,
      (item ->> 'usuario_id')::uuid,
      v_dias,
      v_horario,
      coalesce((item ->> 'lembrete')::boolean, false) and v_horario is not null,
      nullif(left(trim(coalesce(item ->> 'detalhe', '')), 100), '')
    )
    on conflict (habito_id, usuario_id) do update set
      dias_semana = excluded.dias_semana,
      horario     = excluded.horario,
      lembrete    = excluded.lembrete,
      detalhe     = excluded.detalhe;
  end loop;

  return v_id;
end;
$$;

-- Arquivar (some das listas, o histórico fica guardado) ou reativar.
create function public.definir_habito_ativo(p_habito uuid, p_ativo boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  atual public.habitos;
begin
  if auth.uid() is null then
    raise exception 'sem_login';
  end if;
  select * into atual from public.habitos where id = p_habito for update;
  if not found or not public.sou_membro(atual.grupo_id) then
    raise exception 'habito_nao_encontrado';
  end if;
  if not public.pode_editar_habito(atual) then
    raise exception 'so_o_dono_edita';
  end if;
  update public.habitos set ativo = coalesce(p_ativo, true) where id = p_habito;
end;
$$;

revoke all on function public.pode_editar_habito(public.habitos) from public, anon, authenticated;
revoke all on function public.salvar_habito(uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.definir_habito_ativo(uuid, boolean) from public, anon, authenticated;
grant execute on function public.salvar_habito(uuid, text, text, jsonb) to authenticated;
grant execute on function public.definir_habito_ativo(uuid, boolean) to authenticated;
