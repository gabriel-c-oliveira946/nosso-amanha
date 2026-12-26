-- Etapa 5b: marcos com mensagem secreta e a jornada da meta (seções 4.5, 6 e 7).
-- Cada pessoa cria marcos (ex.: R$ 15.000) com uma mensagem secreta para o
-- outro. Quando a caixinha chega ao valor, o marco fica "atingido" para
-- sempre (mesmo que depois haja uma retirada), a mensagem é liberada e os
-- dois recebem a notificação "Marco da caixinha atingido" (validade 24 h).
-- Cole no Supabase: SQL Editor > New query > Run. Rode uma vez só, depois da
-- migração da Etapa 5a.

-------------------------------------------------------------------------------
-- Tabela
-------------------------------------------------------------------------------

create table public.marcos (
  id          uuid primary key default gen_random_uuid(),
  criado_em   timestamptz not null default now(),
  caixinha_id uuid not null references public.caixinhas (id) on delete cascade,
  valor       numeric(12, 2) not null check (valor > 0 and valor < 1000000000),
  mensagem    text not null check (char_length(trim(mensagem)) between 1 and 2000),
  escrito_por uuid not null default auth.uid() references public.perfis (id) on delete cascade,
  -- Preenchido pelo banco quando a caixinha chega ao valor. Nunca volta a null.
  atingido_em timestamptz
);

create index marcos_caixinha_idx on public.marcos (caixinha_id, valor);

-------------------------------------------------------------------------------
-- Regras de acesso (seção 7)
-- * Os membros do grupo veem os marcos (valor, quem escreveu, se já foi
--   atingido), mas a coluna "mensagem" não pode ser lida direto por ninguém:
--   só pela função ver_marcos, que esconde a mensagem do parceiro até o
--   marco ser atingido. Quem escreveu sempre lê a própria.
-- * Cada um cria, edita e apaga só os próprios marcos, e só enquanto não
--   foram atingidos: depois disso, a mensagem já foi lida e fica guardada.
-------------------------------------------------------------------------------

alter table public.marcos enable row level security;

create policy "ver os marcos da caixinha do meu grupo" on public.marcos for select to authenticated
  using (public.caixinha_do_meu_grupo(caixinha_id));
create policy "criar meu marco" on public.marcos for insert to authenticated
  with check (escrito_por = (select auth.uid()) and atingido_em is null
              and public.caixinha_do_meu_grupo(caixinha_id));
create policy "editar meu marco ainda não atingido" on public.marcos for update to authenticated
  using (escrito_por = (select auth.uid()) and atingido_em is null)
  with check (escrito_por = (select auth.uid()) and atingido_em is null
              and public.caixinha_do_meu_grupo(caixinha_id));
create policy "apagar meu marco ainda não atingido" on public.marcos for delete to authenticated
  using (escrito_por = (select auth.uid()) and atingido_em is null);

revoke all on public.marcos from anon, authenticated;
-- Sem "mensagem" no select: nem filtro nem "returning" conseguem ler a coluna.
grant select (id, criado_em, caixinha_id, valor, escrito_por, atingido_em) on public.marcos to authenticated;
grant insert (caixinha_id, valor, mensagem), update (valor, mensagem), delete on public.marcos to authenticated;

-- Os marcos da caixinha, com a mensagem só quando posso ler: escrevi eu, ou
-- o marco já foi atingido. mensagem_liberada diz qual é o caso.
create function public.ver_marcos(p_caixinha uuid)
returns table (
  id uuid, criado_em timestamptz, valor numeric, escrito_por uuid,
  atingido_em timestamptz, mensagem text
)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.criado_em, m.valor, m.escrito_por, m.atingido_em,
         case when m.escrito_por = (select auth.uid()) or m.atingido_em is not null
              then m.mensagem end
  from public.marcos m
  where m.caixinha_id = p_caixinha
    and public.caixinha_do_meu_grupo(p_caixinha)
  order by m.valor, m.criado_em;
$$;

revoke all on function public.ver_marcos(uuid) from public, anon, authenticated;
grant execute on function public.ver_marcos(uuid) to authenticated;

-------------------------------------------------------------------------------
-- Conferências ao criar ou mudar o valor de um marco
-------------------------------------------------------------------------------

-- Quanto há na caixinha agora (depósitos + rendimentos − retiradas).
create function public.saldo_da_caixinha(p_caixinha uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(case when tipo = 'retirada' then -valor else valor end), 0)
  from public.depositos where caixinha_id = p_caixinha;
$$;

revoke all on function public.saldo_da_caixinha(uuid) from public, anon, authenticated;

-- O marco precisa estar à frente do saldo (senão a "surpresa" já chegou) e
-- não pode passar da meta total.
create function public.conferir_marco()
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
  end if;
  new.mensagem := trim(new.mensagem);
  return new;
end;
$$;

revoke all on function public.conferir_marco() from public, anon, authenticated;

create trigger conferir_marco before insert or update on public.marcos
  for each row execute function public.conferir_marco();

-------------------------------------------------------------------------------
-- Marco atingido (seção 6): ao registrar o movimento que faz a caixinha
-- chegar ao valor. Vale para depósito, rendimento, saldo inicial, editar um
-- depósito para mais ou apagar uma retirada. Retirada não "desatinge": fases
-- já atingidas continuam atingidas (seção 4.5).
-------------------------------------------------------------------------------

-- "R$ 15.000" ou "R$ 12.500,50", para o texto da notificação.
create function public.formatar_reais(p numeric)
returns text
language sql
immutable
set search_path = ''
as $$
  select 'R$ ' || regexp_replace(
    translate(to_char(p, 'FM999,999,999,990.00'), ',.', '.,'), ',00$', '');
$$;

revoke all on function public.formatar_reais(numeric) from public, anon, authenticated;

create function public.atingir_marcos()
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
    returning m.id, m.valor, m.escrito_por
  )
  -- Os dois são avisados: quem recebe a mensagem e quem escreveu.
  insert into public.notificacoes (usuario_id, chave, tipo, titulo, corpo, url, tag, validade_segundos)
  select mg.usuario_id,
         format('marco:%s:%s', a.id, mg.usuario_id),
         'marco',
         format('Vocês chegaram a %s! 🎉', public.formatar_reais(a.valor)),
         case when mg.usuario_id = a.escrito_por
           then 'Sua mensagem secreta foi liberada 💌'
           else format('%s deixou uma mensagem para você. Toque para ler 💌',
                       coalesce(nullif(pf.nome, ''), 'Seu par'))
         end,
         './#/dinheiro/caixinha',
         'marco-' || a.id,
         24 * 3600
  from atingidos a
  join public.caixinhas c on c.id = v_caixinha
  join public.membros_grupo mg on mg.grupo_id = c.grupo_id
  left join public.perfis pf on pf.id = a.escrito_por
  on conflict (chave) do nothing;
  return null;
end;
$$;

revoke all on function public.atingir_marcos() from public, anon, authenticated;

create trigger atingir_marcos after insert or update or delete on public.depositos
  for each row execute function public.atingir_marcos();

-- Novo tipo de notificação na fila.
alter table public.notificacoes drop constraint notificacoes_tipo_check;
alter table public.notificacoes add constraint notificacoes_tipo_check
  check (tipo in ('lembrete', 'gastos', 'deposito', 'incentivo', 'concluiu', 'novo_nosso', 'marco'));
