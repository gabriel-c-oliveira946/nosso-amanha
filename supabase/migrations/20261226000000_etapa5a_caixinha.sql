-- Etapa 5a: caixinha do casal (seções 4.5, 5.1, 5.2 e 5.4 da especificação).
-- Meta total, prazo, meta mensal do casal (com histórico: mudar a meta vale
-- a partir do mês atual), depósitos, rendimentos e retiradas.
-- A jornada e os marcos com mensagem secreta ficam para a Etapa 5b.
-- Cole no Supabase: SQL Editor > New query > Run. Rode uma vez só, depois da
-- migração da Etapa 4.2.

-------------------------------------------------------------------------------
-- Tabelas
-------------------------------------------------------------------------------

-- Uma caixinha por grupo. Os dois editam (pela função salvar_caixinha).
create table public.caixinhas (
  id          uuid primary key default gen_random_uuid(),
  criado_em   timestamptz not null default now(),
  grupo_id    uuid not null unique references public.grupos (id) on delete cascade,
  nome        text not null default 'Nossa caixinha' check (char_length(nome) between 1 and 60),
  meta_total  numeric(12, 2) not null check (meta_total > 0 and meta_total < 1000000000),
  prazo       date,
  -- Primeiro mês do histórico (dia 1): o mês em que a caixinha foi criada.
  inicio      date not null check (extract(day from inicio) = 1)
);

-- Meta mensal do casal, mês a mês. A meta de um mês é a da linha mais recente
-- com mes <= aquele mês. Mudar a meta cria (ou troca) a linha do mês atual, e
-- os meses passados continuam com a meta que tinham. valor null = sem meta.
create table public.metas_mensais (
  caixinha_id uuid not null references public.caixinhas (id) on delete cascade,
  mes         date not null check (extract(day from mes) = 1),
  valor       numeric(12, 2) check (valor > 0 and valor < 100000000),
  criado_em   timestamptz not null default now(),
  primary key (caixinha_id, mes)
);

-- Movimentos da caixinha. Valor sempre positivo; o tipo diz se entra ou sai.
-- inicial = saldo que veio da planilha: conta no total, mas não no histórico
-- mês a mês, no "Posso gastar" nem no lembrete do dia de guardar.
create table public.depositos (
  id          uuid primary key default gen_random_uuid(),
  criado_em   timestamptz not null default now(),
  caixinha_id uuid not null references public.caixinhas (id) on delete cascade,
  usuario_id  uuid not null default auth.uid() references public.perfis (id) on delete cascade,
  valor       numeric(12, 2) not null check (valor > 0 and valor < 100000000),
  tipo        text not null check (tipo in ('deposito', 'rendimento', 'retirada')),
  data        date not null,
  obs         text check (char_length(obs) between 1 and 100),
  inicial     boolean not null default false
);

create index depositos_caixinha_data_idx on public.depositos (caixinha_id, data);
create index depositos_usuario_data_idx on public.depositos (usuario_id, data);

-------------------------------------------------------------------------------
-- Regras de acesso: os membros do grupo veem tudo da caixinha; cada um
-- registra, edita e apaga só os próprios movimentos.
-------------------------------------------------------------------------------

create function public.caixinha_do_meu_grupo(p_caixinha uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.caixinhas c
    join public.membros_grupo m on m.grupo_id = c.grupo_id
    where c.id = p_caixinha and m.usuario_id = (select auth.uid())
  );
$$;

alter table public.caixinhas enable row level security;
alter table public.metas_mensais enable row level security;
alter table public.depositos enable row level security;

create policy "ver a caixinha do meu grupo" on public.caixinhas for select to authenticated
  using (public.sou_membro(grupo_id));
create policy "ver as metas da caixinha do meu grupo" on public.metas_mensais for select to authenticated
  using (public.caixinha_do_meu_grupo(caixinha_id));

create policy "ver os movimentos da caixinha do meu grupo" on public.depositos for select to authenticated
  using (public.caixinha_do_meu_grupo(caixinha_id));
create policy "registrar meu movimento" on public.depositos for insert to authenticated
  with check (usuario_id = (select auth.uid()) and public.caixinha_do_meu_grupo(caixinha_id));
create policy "editar meu movimento" on public.depositos for update to authenticated
  using (usuario_id = (select auth.uid()))
  with check (usuario_id = (select auth.uid()) and public.caixinha_do_meu_grupo(caixinha_id));
create policy "apagar meu movimento" on public.depositos for delete to authenticated
  using (usuario_id = (select auth.uid()));

revoke all on public.caixinhas, public.metas_mensais, public.depositos from anon, authenticated;
grant select on public.caixinhas, public.metas_mensais, public.depositos to authenticated;
-- Caixinha e metas só mudam pela função salvar_caixinha. O tipo de um
-- movimento não muda depois de registrado, e "inicial" só vem do SQL inicial.
grant insert (caixinha_id, valor, tipo, data, obs), update (valor, data, obs), delete
  on public.depositos to authenticated;

revoke all on function public.caixinha_do_meu_grupo(uuid) from public, anon;
grant execute on function public.caixinha_do_meu_grupo(uuid) to authenticated;

-------------------------------------------------------------------------------
-- Criar ou editar a caixinha do meu grupo
-------------------------------------------------------------------------------

-- A meta mensal vale a partir do mês atual (no fuso de quem salva); os meses
-- passados continuam com a meta que tinham (seção 5.2).
create function public.salvar_caixinha(
  p_nome text,
  p_meta_total numeric,
  p_prazo date,
  p_meta_mensal numeric
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  eu uuid := auth.uid();
  v_grupo uuid;
  v_id uuid;
  v_mes date := date_trunc('month', public.hoje_para_mim())::date;
begin
  if eu is null then
    raise exception 'sem_login';
  end if;
  -- Versão 1: cada pessoa tem um grupo só.
  select grupo_id into v_grupo
  from public.membros_grupo where usuario_id = eu
  order by entrou_em limit 1;
  if v_grupo is null then
    raise exception 'sem_grupo';
  end if;
  if p_meta_total is null or p_meta_total <= 0 then
    raise exception 'meta_total_invalida';
  end if;
  if p_meta_mensal is not null and p_meta_mensal <= 0 then
    raise exception 'meta_mensal_invalida';
  end if;

  insert into public.caixinhas (grupo_id, nome, meta_total, prazo, inicio)
  values (v_grupo, coalesce(nullif(left(trim(coalesce(p_nome, '')), 60), ''), 'Nossa caixinha'),
          p_meta_total, p_prazo, v_mes)
  on conflict (grupo_id) do update set
    nome = excluded.nome, meta_total = excluded.meta_total, prazo = excluded.prazo
  returning id into v_id;

  if (select valor from public.metas_mensais
      where caixinha_id = v_id and mes <= v_mes order by mes desc limit 1)
     is distinct from p_meta_mensal then
    insert into public.metas_mensais (caixinha_id, mes, valor)
    values (v_id, v_mes, p_meta_mensal)
    on conflict (caixinha_id, mes) do update set valor = excluded.valor;
  end if;

  return v_id;
end;
$$;

revoke all on function public.salvar_caixinha(text, numeric, date, numeric) from public, anon, authenticated;
grant execute on function public.salvar_caixinha(text, numeric, date, numeric) to authenticated;

-------------------------------------------------------------------------------
-- Dia de guardar: só avisa se ainda não houve depósito no mês (seção 4.5)
-------------------------------------------------------------------------------

-- Igual à da Etapa 4.2, mudando só a parte do dia do depósito.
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
  -- Só se a pessoa ainda não guardou nada na caixinha neste mês (Etapa 5).
  -- Rendimento, retirada e o saldo inicial não contam como depósito.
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
    and not exists (
      select 1 from public.depositos dp
      where dp.usuario_id = pf.id
        and dp.tipo = 'deposito'
        and not dp.inicial
        and dp.data >= date_trunc('month', l.agora)::date
        and dp.data <= l.agora::date)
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
