-- Etapa 1: perfis, grupos e membros (seção 7 da especificação).
-- Cole no Supabase: SQL Editor > New query > Run. Rode uma vez só.

-------------------------------------------------------------------------------
-- Tabelas
-------------------------------------------------------------------------------

create table public.perfis (
  id            uuid primary key references auth.users (id) on delete cascade,
  criado_em     timestamptz not null default now(),
  nome          text not null default '' check (char_length(nome) <= 60),
  fuso_horario  text not null default 'America/Bahia'
);

create table public.grupos (
  id              uuid primary key default gen_random_uuid(),
  criado_em       timestamptz not null default now(),
  nome            text not null default 'Nosso espaço' check (char_length(nome) <= 60),
  codigo_convite  char(6) not null unique,
  criado_por      uuid not null references public.perfis (id)
);

-- O banco aceita qualquer número de membros; o limite de 2 da versão 1 fica
-- só na função entrar_no_grupo (mais abaixo).
create table public.membros_grupo (
  grupo_id    uuid not null references public.grupos (id) on delete cascade,
  usuario_id  uuid not null references public.perfis (id) on delete cascade,
  entrou_em   timestamptz not null default now(),
  primary key (grupo_id, usuario_id)
);

create index membros_grupo_usuario_idx on public.membros_grupo (usuario_id);

-------------------------------------------------------------------------------
-- Perfil criado automaticamente para cada conta nova
-------------------------------------------------------------------------------

create function public.criar_perfil_novo_usuario()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.perfis (id, nome)
  values (new.id, left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'nome'), ''), ''), 60))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger ao_criar_usuario_criar_perfil
  after insert on auth.users
  for each row execute function public.criar_perfil_novo_usuario();

-- Contas que já existiam (criadas na Etapa 0) ganham perfil agora, sem nome.
-- O app pede o nome no primeiro acesso.
insert into public.perfis (id)
select id from auth.users
on conflict (id) do nothing;

-------------------------------------------------------------------------------
-- Funções auxiliares das regras de acesso
-- (security definer evita recursão infinita do RLS em membros_grupo)
-------------------------------------------------------------------------------

create function public.sou_membro(p_grupo uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.membros_grupo
    where grupo_id = p_grupo and usuario_id = (select auth.uid())
  );
$$;

create function public.compartilha_grupo_comigo(p_usuario uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.membros_grupo eu
    join public.membros_grupo outro on outro.grupo_id = eu.grupo_id
    where eu.usuario_id = (select auth.uid()) and outro.usuario_id = p_usuario
  );
$$;

-------------------------------------------------------------------------------
-- RLS
-------------------------------------------------------------------------------

alter table public.perfis enable row level security;
alter table public.grupos enable row level security;
alter table public.membros_grupo enable row level security;

-- Perfis: vejo o meu e o de quem está no meu grupo; só edito o meu.
create policy "ver meu perfil e do meu grupo"
  on public.perfis for select to authenticated
  using (id = (select auth.uid()) or public.compartilha_grupo_comigo(id));

create policy "editar meu perfil"
  on public.perfis for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Grupos: só membros veem. Criar e entrar só pelas funções abaixo.
create policy "membros veem o grupo"
  on public.grupos for select to authenticated
  using (public.sou_membro(id));

create policy "membros editam o nome do grupo"
  on public.grupos for update to authenticated
  using (public.sou_membro(id))
  with check (public.sou_membro(id));

-- Membros: vejo quem está nos meus grupos. Entrar só pela função.
create policy "membros veem os membros"
  on public.membros_grupo for select to authenticated
  using (public.sou_membro(grupo_id));

-- Permissões: o Supabase dá TODAS as permissões a anon e authenticated em
-- tabelas novas. Tiramos tudo e devolvemos só o necessário: visitante anônimo
-- não acessa nada; quem fez login só lê e edita as colunas abaixo.
revoke all on public.perfis, public.grupos, public.membros_grupo from anon, authenticated;
grant select on public.perfis, public.grupos, public.membros_grupo to authenticated;
grant update (nome, fuso_horario) on public.perfis to authenticated;
grant update (nome) on public.grupos to authenticated;

revoke all on function public.sou_membro(uuid) from public, anon, authenticated;
revoke all on function public.compartilha_grupo_comigo(uuid) from public, anon, authenticated;
grant execute on function public.sou_membro(uuid) to authenticated;
grant execute on function public.compartilha_grupo_comigo(uuid) to authenticated;
revoke all on function public.criar_perfil_novo_usuario() from public, anon, authenticated;

-------------------------------------------------------------------------------
-- Criar o espaço e entrar com código
-------------------------------------------------------------------------------

-- Código de 6 caracteres sem letras/números que se confundem (0/O, 1/I/L).
create function public.gerar_codigo_convite()
returns char(6)
language plpgsql
volatile
set search_path = ''
as $$
declare
  alfabeto constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  codigo text;
begin
  loop
    codigo := '';
    for i in 1..6 loop
      codigo := codigo || substr(alfabeto, 1 + floor(random() * length(alfabeto))::int, 1);
    end loop;
    exit when not exists (select 1 from public.grupos where codigo_convite = codigo);
  end loop;
  return codigo;
end;
$$;

create function public.criar_grupo(p_nome text default null)
returns public.grupos
language plpgsql
security definer
set search_path = ''
as $$
declare
  eu uuid := auth.uid();
  novo public.grupos;
begin
  if eu is null then
    raise exception 'sem_login';
  end if;
  -- Versão 1: cada pessoa participa de um espaço só.
  if exists (select 1 from public.membros_grupo where usuario_id = eu) then
    raise exception 'ja_tem_grupo';
  end if;

  insert into public.grupos (nome, codigo_convite, criado_por)
  values (coalesce(nullif(left(trim(p_nome), 60), ''), 'Nosso espaço'), public.gerar_codigo_convite(), eu)
  returning * into novo;

  insert into public.membros_grupo (grupo_id, usuario_id) values (novo.id, eu);
  return novo;
end;
$$;

create function public.entrar_no_grupo(p_codigo text)
returns public.grupos
language plpgsql
security definer
set search_path = ''
as $$
declare
  eu uuid := auth.uid();
  limite_v1 constant int := 2;  -- versão 1: casal. Aumentar aqui quando entrarem grupos maiores.
  alvo public.grupos;
begin
  if eu is null then
    raise exception 'sem_login';
  end if;

  select * into alvo from public.grupos
  where codigo_convite = upper(replace(trim(p_codigo), ' ', ''));
  if not found then
    raise exception 'codigo_invalido';
  end if;

  if exists (select 1 from public.membros_grupo where grupo_id = alvo.id and usuario_id = eu) then
    return alvo;  -- já estava dentro: tudo certo
  end if;
  if exists (select 1 from public.membros_grupo where usuario_id = eu) then
    raise exception 'ja_tem_grupo';
  end if;
  if (select count(*) from public.membros_grupo where grupo_id = alvo.id) >= limite_v1 then
    raise exception 'grupo_cheio';
  end if;

  insert into public.membros_grupo (grupo_id, usuario_id) values (alvo.id, eu);
  return alvo;
end;
$$;

revoke all on function public.gerar_codigo_convite() from public, anon, authenticated;
revoke all on function public.criar_grupo(text) from public, anon, authenticated;
revoke all on function public.entrar_no_grupo(text) from public, anon, authenticated;
grant execute on function public.criar_grupo(text) to authenticated;
grant execute on function public.entrar_no_grupo(text) to authenticated;
