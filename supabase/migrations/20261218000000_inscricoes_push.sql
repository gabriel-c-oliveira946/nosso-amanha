-- Etapa 0: tabela de inscrições de Web Push (seção 7 da especificação).
-- Cole no Supabase: SQL Editor > New query > Run.

create table public.inscricoes_push (
  id          uuid primary key default gen_random_uuid(),
  criado_em   timestamptz not null default now(),
  usuario_id  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  aparelho    text,
  ultimo_erro text
);

create index inscricoes_push_usuario_idx on public.inscricoes_push (usuario_id);

-- RLS: cada pessoa só vê e mexe nas próprias inscrições.
-- A Edge Function usa a chave secreta, que ignora o RLS.
alter table public.inscricoes_push enable row level security;

create policy "dono lê as próprias inscrições"
  on public.inscricoes_push for select to authenticated
  using ((select auth.uid()) = usuario_id);

create policy "dono cria as próprias inscrições"
  on public.inscricoes_push for insert to authenticated
  with check ((select auth.uid()) = usuario_id);

create policy "dono atualiza as próprias inscrições"
  on public.inscricoes_push for update to authenticated
  using ((select auth.uid()) = usuario_id)
  with check ((select auth.uid()) = usuario_id);

create policy "dono apaga as próprias inscrições"
  on public.inscricoes_push for delete to authenticated
  using ((select auth.uid()) = usuario_id);

-- Permissões explícitas: só quem fez login acessa; visitante anônimo não.
revoke all on public.inscricoes_push from anon;
grant select, insert, update, delete on public.inscricoes_push to authenticated;
