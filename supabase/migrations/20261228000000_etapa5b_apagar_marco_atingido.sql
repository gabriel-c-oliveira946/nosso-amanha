-- Etapa 5b (ajuste): quem escreveu um marco pode apagá-lo mesmo depois de
-- atingido. Editar continua proibido depois de atingido.
-- Cole no Supabase: SQL Editor > New query > Run. Rode uma vez só, depois da
-- migração 20261227000000_etapa5b_marcos.sql.

drop policy "apagar meu marco ainda não atingido" on public.marcos;

create policy "apagar meu marco" on public.marcos for delete to authenticated
  using (escrito_por = (select auth.uid()));
