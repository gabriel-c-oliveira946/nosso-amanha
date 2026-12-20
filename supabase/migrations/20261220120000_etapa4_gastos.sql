-- Etapa 4: gastos (seções 4.2, 4.4, 5.1 e 7 da especificação).
-- Cole no Supabase: SQL Editor > New query > Run. Rode uma vez só,
-- depois das migrações anteriores.
--
-- Regra de acesso (seção 7 e decisão 1 da seção 10): cada pessoa lê e escreve
-- o próprio plano, gastos fixos e gastos; os outros membros do grupo só leem.
-- O dono de cada linha é sempre quem está logado (usuario_id vem de auth.uid()
-- e o app não pode escolher outro).
--
-- A meta mensal do casal e a comparação com as promessas ficam na caixinha
-- (Etapa 5). Aqui só a promessa de cada um, que entra no cálculo 5.1.

-------------------------------------------------------------------------------
-- Tabelas
-------------------------------------------------------------------------------

-- Plano do mês: renda e promessa para a caixinha.
create table public.planos_mes (
  id              uuid primary key default gen_random_uuid(),
  criado_em       timestamptz not null default now(),
  usuario_id      uuid not null default auth.uid() references public.perfis (id) on delete cascade,
  mes             date not null check (extract(day from mes) = 1),  -- dia 1 do mês
  renda           numeric(12, 2) not null default 0 check (renda >= 0 and renda < 10000000),
  promessa_tipo   text not null default 'valor' check (promessa_tipo in ('valor', 'percentual')),
  promessa_valor  numeric(12, 2) not null default 0 check (promessa_valor >= 0 and promessa_valor < 10000000),
  -- false quando o plano foi copiado do mês anterior e a pessoa ainda não
  -- conferiu (o app mostra "Confira seu plano de <mês>").
  conferido       boolean not null default true,
  unique (usuario_id, mes),
  check (promessa_tipo = 'valor' or promessa_valor <= 100)
);

-- Gastos fixos: lista recorrente (aluguel, celular...). Vale para todo mês
-- enquanto estiver ativo.
create table public.gastos_fixos (
  id          uuid primary key default gen_random_uuid(),
  criado_em   timestamptz not null default now(),
  usuario_id  uuid not null default auth.uid() references public.perfis (id) on delete cascade,
  nome        text not null check (char_length(trim(nome)) between 1 and 60),
  valor       numeric(12, 2) not null check (valor >= 0 and valor < 10000000),
  ativo       boolean not null default true
);

create index gastos_fixos_usuario_idx on public.gastos_fixos (usuario_id);

-- Gastos anotados no dia a dia. Categoria e descrição são opcionais.
create table public.gastos (
  id          uuid primary key default gen_random_uuid(),
  criado_em   timestamptz not null default now(),
  usuario_id  uuid not null default auth.uid() references public.perfis (id) on delete cascade,
  valor       numeric(12, 2) not null check (valor > 0 and valor < 10000000),
  categoria   text check (char_length(categoria) between 1 and 30),
  descricao   text check (char_length(descricao) between 1 and 100),
  data        date not null
);

create index gastos_usuario_data_idx on public.gastos (usuario_id, data);

-------------------------------------------------------------------------------
-- RLS: dono lê e escreve; quem é do mesmo grupo só lê.
-------------------------------------------------------------------------------

alter table public.planos_mes enable row level security;
alter table public.gastos_fixos enable row level security;
alter table public.gastos enable row level security;

create policy "ver meu plano e do meu grupo" on public.planos_mes for select to authenticated
  using (usuario_id = (select auth.uid()) or public.compartilha_grupo_comigo(usuario_id));
create policy "criar meu plano" on public.planos_mes for insert to authenticated
  with check (usuario_id = (select auth.uid()));
create policy "editar meu plano" on public.planos_mes for update to authenticated
  using (usuario_id = (select auth.uid())) with check (usuario_id = (select auth.uid()));

create policy "ver meus fixos e do meu grupo" on public.gastos_fixos for select to authenticated
  using (usuario_id = (select auth.uid()) or public.compartilha_grupo_comigo(usuario_id));
create policy "criar meu fixo" on public.gastos_fixos for insert to authenticated
  with check (usuario_id = (select auth.uid()));
create policy "editar meu fixo" on public.gastos_fixos for update to authenticated
  using (usuario_id = (select auth.uid())) with check (usuario_id = (select auth.uid()));
create policy "apagar meu fixo" on public.gastos_fixos for delete to authenticated
  using (usuario_id = (select auth.uid()));

create policy "ver meus gastos e do meu grupo" on public.gastos for select to authenticated
  using (usuario_id = (select auth.uid()) or public.compartilha_grupo_comigo(usuario_id));
create policy "anotar meu gasto" on public.gastos for insert to authenticated
  with check (usuario_id = (select auth.uid()));
create policy "editar meu gasto" on public.gastos for update to authenticated
  using (usuario_id = (select auth.uid())) with check (usuario_id = (select auth.uid()));
create policy "apagar meu gasto" on public.gastos for delete to authenticated
  using (usuario_id = (select auth.uid()));

-- Permissões: o Supabase dá TODAS as permissões a anon e authenticated em
-- tabelas novas. Tiramos tudo e devolvemos só o necessário. usuario_id não
-- entra em nenhum insert/update: vem sempre do login.
revoke all on public.planos_mes, public.gastos_fixos, public.gastos from anon, authenticated;
grant select on public.planos_mes, public.gastos_fixos, public.gastos to authenticated;
grant insert (mes, renda, promessa_tipo, promessa_valor, conferido),
      update (renda, promessa_tipo, promessa_valor, conferido)
  on public.planos_mes to authenticated;
grant insert (nome, valor, ativo), update (nome, valor, ativo), delete
  on public.gastos_fixos to authenticated;
grant insert (valor, categoria, descricao, data), update (valor, categoria, descricao, data), delete
  on public.gastos to authenticated;
