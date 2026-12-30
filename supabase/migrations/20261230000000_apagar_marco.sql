-- Apagar marco pela função apagar_marco (correção).
-- Antes, o app apagava direto na tabela e a regra de acesso (RLS) decidia em
-- silêncio: se ela barrava, o DELETE só não achava a linha, e o app dizia
-- "já foi apagado" mesmo com o marco lá. Agora a função confere tudo e, quando
-- não dá para apagar, diz o motivo de verdade.
-- Regra: quem escreveu o marco pode apagá-lo, atingido ou não. Editar continua
-- só antes de atingir.
-- Cole no Supabase: SQL Editor > New query > Run. Rode uma vez só, depois da
-- migração 20261229000000_comeca_em_e_marcos_juntos.sql.

-- As regras antigas de DELETE (qualquer uma que tenha ficado) saem, e a
-- tabela deixa de aceitar DELETE direto do app: só pela função.
drop policy if exists "apagar meu marco ainda não atingido" on public.marcos;
drop policy if exists "apagar meu marco" on public.marcos;
revoke delete on public.marcos from anon, authenticated;

create function public.apagar_marco(p_marco uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  eu uuid := auth.uid();
  m public.marcos;
begin
  if eu is null then
    raise exception 'sem_login';
  end if;
  select * into m from public.marcos where id = p_marco for update;
  if not found or not public.caixinha_do_meu_grupo(m.caixinha_id) then
    raise exception 'marco_nao_encontrado';
  end if;
  if m.escrito_por <> eu then
    raise exception 'marco_de_outra_pessoa';
  end if;
  delete from public.marcos where id = p_marco;
end;
$$;

revoke all on function public.apagar_marco(uuid) from public, anon, authenticated;
grant execute on function public.apagar_marco(uuid) to authenticated;
